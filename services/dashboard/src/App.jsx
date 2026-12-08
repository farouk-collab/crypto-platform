import { useEffect, useMemo, useRef, useState } from "react";
import { createChart } from "lightweight-charts";

const API = "/api";
const fmt = (v) => {
  if (v == null || Number.isNaN(v)) return "—";
  const d = v >= 1000 ? 2 : v >= 1 ? 3 : 5;
  return v.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
};
const sec = (iso) => Math.floor(Date.parse(iso) / 1000);

async function getJSON(path) {
  const r = await fetch(`${API}${path}`);
  if (!r.ok) throw new Error(`${path} → ${r.status}`);
  return r.json();
}

/** Graphique en chandeliers + moyenne mobile, mis à jour en direct. */
function Chart({ symbol, candles, livePoint }) {
  const ref = useRef(null);
  const chartRef = useRef(null);
  const candleRef = useRef(null);
  const smaRef = useRef(null);

  useEffect(() => {
    const chart = createChart(ref.current, {
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: "#94a3b8", fontFamily: "JetBrains Mono, monospace" },
      grid: { vertLines: { color: "rgba(148,163,184,0.06)" }, horzLines: { color: "rgba(148,163,184,0.06)" } },
      timeScale: { timeVisible: true, secondsVisible: false, borderColor: "rgba(148,163,184,0.15)" },
      rightPriceScale: { borderColor: "rgba(148,163,184,0.15)" },
      crosshair: { mode: 0 },
    });
    const candle = chart.addCandlestickSeries({
      upColor: "#2dd4bf", downColor: "#f43f5e", borderVisible: false,
      wickUpColor: "#2dd4bf", wickDownColor: "#f43f5e",
    });
    const sma = chart.addLineSeries({ color: "#5eead4", lineWidth: 2, priceLineVisible: false, lastValueVisible: false });
    chartRef.current = chart;
    candleRef.current = candle;
    smaRef.current = sma;
    return () => chart.remove();
  }, []);

  // Chargement d'une nouvelle paire.
  useEffect(() => {
    if (!candleRef.current || !candles.length) return;
    candleRef.current.setData(candles);
    // SMA 20 simple côté client pour l'habillage du graphique.
    const sma = [];
    for (let i = 19; i < candles.length; i++) {
      const avg = candles.slice(i - 19, i + 1).reduce((s, c) => s + c.close, 0) / 20;
      sma.push({ time: candles[i].time, value: avg });
    }
    smaRef.current.setData(sma);
    chartRef.current.timeScale().fitContent();
  }, [symbol, candles]);

  // Mise à jour live de la dernière bougie.
  useEffect(() => {
    if (!livePoint || !candleRef.current) return;
    candleRef.current.update(livePoint);
  }, [livePoint]);

  return <div className="chart" ref={ref} />;
}

export default function App() {
  const [symbols, setSymbols] = useState([]);
  const [active, setActive] = useState(null);
  const [prices, setPrices] = useState({}); // {SYM: {price, prev}}
  const [candles, setCandles] = useState([]);
  const [livePoint, setLivePoint] = useState(null);
  const [indic, setIndic] = useState(null);
  const [pred, setPred] = useState(null);
  const [wsOk, setWsOk] = useState(false);
  const lastCandle = useRef(null);

  // Paires + prix initiaux.
  useEffect(() => {
    getJSON("/symbols").then((d) => {
      setSymbols(d.symbols);
      setActive((a) => a ?? d.symbols[0]);
    });
    getJSON("/prices/latest").then((rows) => {
      const m = {};
      rows.forEach((r) => (m[r.symbol] = { price: r.price, prev: r.price }));
      setPrices(m);
    });
  }, []);

  // WebSocket live (tous symboles pour le bandeau ; bougie live pour l'actif).
  useEffect(() => {
    const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/trades`;
    let ws, stop = false;
    const connect = () => {
      ws = new WebSocket(url);
      ws.onopen = () => setWsOk(true);
      ws.onclose = () => { setWsOk(false); if (!stop) setTimeout(connect, 2000); };
      ws.onmessage = (e) => {
        const t = JSON.parse(e.data);
        setPrices((p) => ({ ...p, [t.symbol]: { price: t.price, prev: p[t.symbol]?.price ?? t.price } }));
        if (t.symbol === active && lastCandle.current) {
          const minute = Math.floor(t.trade_time / 60000) * 60;
          const last = lastCandle.current;
          let next;
          if (minute === last.time) {
            next = { time: minute, open: last.open, high: Math.max(last.high, t.price), low: Math.min(last.low, t.price), close: t.price };
          } else if (minute > last.time) {
            next = { time: minute, open: t.price, high: t.price, low: t.price, close: t.price };
          } else return;
          lastCandle.current = next;
          setLivePoint(next);
        }
      };
    };
    connect();
    return () => { stop = true; ws && ws.close(); };
  }, [active]);

  // Données de la paire active.
  useEffect(() => {
    if (!active) return;
    let alive = true;
    getJSON(`/ohlcv/${active}?limit=240`).then((rows) => {
      if (!alive) return;
      const c = rows.map((r) => ({ time: sec(r.open_time), open: r.open, high: r.high, low: r.low, close: r.close }));
      // Dédoublonnage/tri de sécurité pour lightweight-charts.
      const uniq = [...new Map(c.map((x) => [x.time, x])).values()].sort((a, b) => a.time - b.time);
      setCandles(uniq);
      lastCandle.current = uniq[uniq.length - 1] ?? null;
    });
    const loadSide = () => {
      getJSON(`/indicators/${active}?limit=1`).then((r) => alive && setIndic(r[r.length - 1] ?? null));
      getJSON(`/prediction/${active}`).then((r) => alive && setPred(r)).catch(() => alive && setPred(null));
    };
    loadSide();
    const id = setInterval(loadSide, 15000);
    return () => { alive = false; clearInterval(id); };
  }, [active]);

  const change = useMemo(() => {
    if (candles.length < 2) return null;
    const a = candles[0].open, b = prices[active]?.price ?? candles[candles.length - 1].close;
    return ((b - a) / a) * 100;
  }, [candles, prices, active]);

  const livePrice = prices[active]?.price;

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <span className="logo">◆</span>
          <div>
            <h1>Crypto Platform</h1>
            <p>Tableau de bord temps réel · Binance → Kafka → TimescaleDB</p>
          </div>
        </div>
        <div className="links">
          <span className={`dot ${wsOk ? "on" : "off"}`} />{wsOk ? "Live" : "Reconnexion…"}
          <a href={`http://${location.hostname}:8000/docs`} target="_blank" rel="noreferrer">API</a>
        </div>
      </header>

      <div className="tickers">
        {symbols.map((s) => {
          const p = prices[s];
          const up = p && p.price >= p.prev;
          return (
            <button key={s} className={`ticker ${s === active ? "sel" : ""}`} onClick={() => setActive(s)}>
              <span className="sym">{s.replace("USDT", "")}<em>/USDT</em></span>
              <span className={`px ${up ? "up" : "down"}`}>{p ? fmt(p.price) : "—"}</span>
            </button>
          );
        })}
      </div>

      <div className="grid">
        <section className="card chartcard">
          <div className="chead">
            <div>
              <h2>{active?.replace("USDT", "")} <em>/USDT</em></h2>
              <span className="big">{fmt(livePrice)}</span>
              {change != null && <span className={`chg ${change >= 0 ? "up" : "down"}`}>{change >= 0 ? "▲" : "▼"} {Math.abs(change).toFixed(2)} %</span>}
            </div>
            <span className="muted">bougies 1 min · SMA 20</span>
          </div>
          <Chart symbol={active} candles={candles} livePoint={livePoint} />
        </section>

        <aside className="side">
          <div className="card">
            <h3>Prédiction direction · 15 min</h3>
            {pred ? (
              <>
                <div className="pred">
                  <span className={`dir ${pred.direction === "up" ? "up" : "down"}`}>{pred.direction === "up" ? "Hausse" : "Baisse"}</span>
                  <span className="prob">{(pred.prob_up * 100).toFixed(1)} % ↑</span>
                </div>
                <div className="bar"><div className="fill" style={{ width: `${pred.prob_up * 100}%` }} /></div>
                <p className="disc">{pred.disclaimer}</p>
              </>
            ) : <p className="muted">Modèle indisponible (profil ml).</p>}
          </div>

          <div className="card">
            <h3>Indicateurs</h3>
            {indic ? (
              <ul className="stats">
                <li><span>RSI 14</span><b className={indic.rsi_14 > 70 ? "down" : indic.rsi_14 < 30 ? "up" : ""}>{indic.rsi_14?.toFixed(1)}</b></li>
                <li><span>SMA 20</span><b>{fmt(indic.sma_20)}</b></li>
                <li><span>SMA 50</span><b>{fmt(indic.sma_50)}</b></li>
                <li><span>Bollinger haut</span><b>{fmt(indic.bb_upper)}</b></li>
                <li><span>Bollinger bas</span><b>{fmt(indic.bb_lower)}</b></li>
                <li><span>Volatilité 20</span><b>{(indic.volatility_20 * 100)?.toFixed(3)} %</b></li>
              </ul>
            ) : <p className="muted">Chargement…</p>}
          </div>
        </aside>
      </div>
      <footer className="foot">Projet de démonstration Data Engineering / MLOps — données réelles, finalité pédagogique.</footer>
    </div>
  );
}
