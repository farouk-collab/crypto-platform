import { useEffect, useMemo, useRef, useState } from "react";
import { createChart } from "lightweight-charts";
import { TZ, base, chartTheme, compact, fmt, getJSON, sec } from "./api.js";

const RANGES = [
  { n: 60, label: "1 h" },
  { n: 240, label: "4 h" },
  { n: 720, label: "12 h" },
  { n: 1000, label: "16 h" },
];

const uniqSorted = (pts) => [...new Map(pts.map((p) => [p.time, p])).values()].sort((a, b) => a.time - b.time);

/** Graphique principal : chandeliers + Bollinger + SMA 20/50 + volume, puis RSI synchronisé. */
function Charts({ candles, indic, livePoint, show }) {
  const mainRef = useRef(null);
  const rsiRef = useRef(null);
  const s = useRef({});

  useEffect(() => {
    const main = createChart(mainRef.current, chartTheme);
    const rsi = createChart(rsiRef.current, { ...chartTheme, timeScale: { ...chartTheme.timeScale, visible: true } });
    const line = (chart, color, extra = {}) =>
      chart.addLineSeries({ color, lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, ...extra });

    s.current = {
      main, rsi,
      bbU: line(main, "rgba(167,139,250,0.55)", { lineStyle: 2 }),
      bbL: line(main, "rgba(167,139,250,0.55)", { lineStyle: 2 }),
      sma20: line(main, "#5eead4", { lineWidth: 2 }),
      sma50: line(main, "#fbbf24", { lineWidth: 2 }),
      candle: main.addCandlestickSeries({
        upColor: "#2dd4bf", downColor: "#f43f5e", borderVisible: false, wickUpColor: "#2dd4bf", wickDownColor: "#f43f5e",
      }),
      vol: main.addHistogramSeries({ priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false }),
      rsiLine: line(rsi, "#a78bfa", {
        lineWidth: 2, lastValueVisible: true,
        autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
      }),
    };
    main.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    main.priceScale("right").applyOptions({ scaleMargins: { top: 0.06, bottom: 0.22 } });
    s.current.rsiLine.createPriceLine({ price: 70, color: "rgba(244,63,94,0.6)", lineStyle: 2, axisLabelVisible: true });
    s.current.rsiLine.createPriceLine({ price: 30, color: "rgba(45,212,191,0.6)", lineStyle: 2, axisLabelVisible: true });
    rsi.priceScale("right").applyOptions({ scaleMargins: { top: 0.08, bottom: 0.08 }, minimumWidth: 80 });
    main.priceScale("right").applyOptions({ minimumWidth: 80 });

    // Synchronisation des deux échelles par l'heure (les séries n'ont pas le même nombre de points).
    let syncing = false;
    const link = (a, b) => a.timeScale().subscribeVisibleTimeRangeChange((r) => {
      if (syncing || !r) return;
      syncing = true;
      try { b.timeScale().setVisibleRange(r); } catch { /* série vide */ }
      syncing = false;
    });
    link(main, rsi); link(rsi, main);
    return () => { main.remove(); rsi.remove(); };
  }, []);

  useEffect(() => {
    const c = s.current;
    if (!c.candle) return;
    c.candle.setData(candles.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })));
    c.vol.setData(candles.map((k) => ({ time: k.time, value: k.volume, color: k.close >= k.open ? "rgba(45,212,191,0.35)" : "rgba(244,63,94,0.35)" })));
    const pick = (key) => uniqSorted(indic.filter((r) => r[key] != null).map((r) => ({ time: r.time, value: r[key] })));
    c.sma20.setData(show.sma ? pick("sma_20") : []);
    c.sma50.setData(show.sma ? pick("sma_50") : []);
    c.bbU.setData(show.bb ? pick("bb_upper") : []);
    c.bbL.setData(show.bb ? pick("bb_lower") : []);
    c.rsiLine.setData(pick("rsi_14"));
    c.main.timeScale().fitContent();
    requestAnimationFrame(() => {
      const r = c.main.timeScale().getVisibleRange();
      if (r) try { c.rsi.timeScale().setVisibleRange(r); } catch { /* RSI pas encore chargé */ }
    });
  }, [candles, indic, show]);

  useEffect(() => {
    if (livePoint && s.current.candle) s.current.candle.update(livePoint);
  }, [livePoint]);

  return (
    <>
      <div className="chart main" ref={mainRef} />
      <div className="subhead"><span>RSI 14</span><span className="muted">70 surachat · 30 survente</span></div>
      <div className="chart rsi" ref={rsiRef} />
    </>
  );
}

export default function Market({ symbol, prices, trades }) {
  const [range, setRange] = useState(240);
  const [candles, setCandles] = useState([]);
  const [indic, setIndic] = useState([]);
  const [livePoint, setLivePoint] = useState(null);
  const [pred, setPred] = useState(null);
  const [tape, setTape] = useState([]);
  const [show, setShow] = useState({ sma: true, bb: true });
  const lastCandle = useRef(null);

  // Trades live : bougie en cours + ruban des dernières transactions.
  useEffect(() => {
    setTape([]);
    const onTrade = (e) => {
      const t = e.detail;
      if (t.symbol !== symbol) return;
      setTape((p) => [t, ...p].slice(0, 14));
      const last = lastCandle.current;
      if (!last) return;
      const minute = Math.floor(t.trade_time / 60000) * 60 + TZ;
      let next;
      if (minute === last.time) {
        next = { ...last, high: Math.max(last.high, t.price), low: Math.min(last.low, t.price), close: t.price };
      } else if (minute > last.time) {
        next = { time: minute, open: t.price, high: t.price, low: t.price, close: t.price, volume: 0 };
      } else return;
      lastCandle.current = next;
      setLivePoint({ time: next.time, open: next.open, high: next.high, low: next.low, close: next.close });
    };
    trades.addEventListener("trade", onTrade);
    return () => trades.removeEventListener("trade", onTrade);
  }, [symbol, trades]);

  useEffect(() => {
    if (!symbol) return;
    let alive = true;
    const load = () => {
      getJSON(`/ohlcv/${symbol}?limit=${range}`).then((rows) => {
        if (!alive) return;
        const c = uniqSorted(rows.map((r) => ({ time: sec(r.open_time), open: r.open, high: r.high, low: r.low, close: r.close, volume: r.volume })));
        setCandles(c);
        lastCandle.current = c[c.length - 1] ?? null;
      }).catch(() => {});
      getJSON(`/indicators/${symbol}?limit=${range}`).then((rows) => alive && setIndic(rows.map((r) => ({ ...r, time: sec(r.open_time) })))).catch(() => {});
    };
    load();
    const loadPred = () => getJSON(`/prediction/${symbol}`).then((r) => alive && setPred(r)).catch(() => alive && setPred(null));
    loadPred();
    const a = setInterval(load, 60000);
    const b = setInterval(loadPred, 15000);
    return () => { alive = false; clearInterval(a); clearInterval(b); };
  }, [symbol, range]);

  const stats = useMemo(() => {
    if (candles.length < 2) return null;
    const last = prices[symbol]?.price ?? candles[candles.length - 1].close;
    const open = candles[0].open;
    return {
      change: ((last - open) / open) * 100,
      high: Math.max(...candles.map((c) => c.high)),
      low: Math.min(...candles.map((c) => c.low)),
      volume: candles.reduce((a, c) => a + c.volume, 0),
    };
  }, [candles, prices, symbol]);

  const ind = indic[indic.length - 1];
  const rsiTone = ind?.rsi_14 > 70 ? "down" : ind?.rsi_14 < 30 ? "up" : "";
  const rsiText = ind?.rsi_14 > 70 ? "Surachat" : ind?.rsi_14 < 30 ? "Survente" : "Neutre";

  return (
    <div className="grid">
      <section className="card chartcard">
        <div className="chead">
          <div>
            <h2>{base(symbol)} <em>/USDT</em></h2>
            <span className="big">{fmt(prices[symbol]?.price)}</span>
            {stats && <span className={`chg ${stats.change >= 0 ? "up" : "down"}`}>{stats.change >= 0 ? "▲" : "▼"} {Math.abs(stats.change).toFixed(2)} %</span>}
          </div>
          <div className="controls">
            <div className="seg">
              {RANGES.map((r) => <button key={r.n} className={r.n === range ? "on" : ""} onClick={() => setRange(r.n)}>{r.label}</button>)}
            </div>
            <div className="seg">
              <button className={show.sma ? "on" : ""} onClick={() => setShow((v) => ({ ...v, sma: !v.sma }))}>SMA</button>
              <button className={show.bb ? "on" : ""} onClick={() => setShow((v) => ({ ...v, bb: !v.bb }))}>Bollinger</button>
            </div>
          </div>
        </div>
        {stats && (
          <div className="ministats">
            <span>Haut <b>{fmt(stats.high)}</b></span>
            <span>Bas <b>{fmt(stats.low)}</b></span>
            <span>Volume <b>{compact(stats.volume)} {base(symbol)}</b></span>
            <span className="legend"><i className="lg-up" />SMA 20 <i className="lg-net" />SMA 50 <i className="lg-bb" />Bollinger</span>
          </div>
        )}
        <Charts candles={candles} indic={indic} livePoint={livePoint} show={show} />
      </section>

      <aside className="side">
        <div className="card">
          <h3>Indicateurs techniques</h3>
          {ind ? (
            <>
              <div className="gauge">
                <div className="gtrack"><div className="gmark" style={{ left: `${Math.min(100, Math.max(0, ind.rsi_14))}%` }} /></div>
                <div className="glabels"><span>0</span><span>30</span><span>70</span><span>100</span></div>
                <p>RSI <b className={rsiTone}>{ind.rsi_14?.toFixed(1)}</b> · {rsiText}</p>
              </div>
              <ul className="stats">
                <li><span>SMA 20</span><b>{fmt(ind.sma_20)}</b></li>
                <li><span>SMA 50</span><b>{fmt(ind.sma_50)}</b></li>
                <li><span>Tendance</span><b className={ind.sma_20 >= ind.sma_50 ? "up" : "down"}>{ind.sma_20 >= ind.sma_50 ? "Haussière" : "Baissière"}</b></li>
                <li><span>Bollinger haut</span><b>{fmt(ind.bb_upper)}</b></li>
                <li><span>Bollinger bas</span><b>{fmt(ind.bb_lower)}</b></li>
                <li><span>Volatilité 20</span><b>{ind.volatility_20 != null ? `${(ind.volatility_20 * 100).toFixed(3)} %` : "—"}</b></li>
              </ul>
            </>
          ) : <p className="muted">Chargement…</p>}
        </div>

        <div className="card">
          <h3>Prédiction · 15 min</h3>
          {pred ? (
            <>
              <div className="pred">
                <span className={`dir ${pred.direction === "up" ? "up" : "down"}`}>{pred.direction === "up" ? "Hausse" : "Baisse"}</span>
                <span className="prob">{(pred.prob_up * 100).toFixed(1)} % ↑</span>
              </div>
              <div className="bar"><div className="fill" style={{ width: `${pred.prob_up * 100}%` }} /></div>
              <p className="disc">{pred.disclaimer}</p>
            </>
          ) : <p className="muted">Modèle non chargé — lancer le profil « ml » (MLflow).</p>}
        </div>

        <div className="card">
          <h3>Dernières transactions</h3>
          {tape.length ? (
            <ul className="tape">
              {tape.map((t, i) => (
                <li key={`${t.trade_time}-${i}`} className={t.is_buyer_maker ? "down" : "up"}>
                  <span>{fmt(t.price)}</span>
                  <span>{t.qty != null ? Number(t.qty).toLocaleString("fr-FR", { maximumFractionDigits: 5 }) : ""}</span>
                  <span className="muted">{new Date(t.trade_time).toLocaleTimeString("fr-FR")}</span>
                </li>
              ))}
            </ul>
          ) : <p className="muted">En attente du flux live…</p>}
        </div>
      </aside>
    </div>
  );
}
