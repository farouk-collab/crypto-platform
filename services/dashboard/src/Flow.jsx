import { useEffect, useMemo, useRef, useState } from "react";
import { createChart } from "lightweight-charts";
import { base, chartTheme, compact, getJSON, sec } from "./api.js";

const WINDOWS = [30, 60, 120, 240];

/** Flux d'ordres : volume acheteur (taker buy) vs vendeur par minute — endpoint /flow. */
export default function Flow({ symbol }) {
  const [rows, setRows] = useState([]);
  const [limit, setLimit] = useState(120);
  const [error, setError] = useState(null);
  const volRef = useRef(null);
  const cntRef = useRef(null);
  const series = useRef({});

  useEffect(() => {
    const vol = createChart(volRef.current, chartTheme);
    const buy = vol.addHistogramSeries({ color: "rgba(45,212,191,0.85)", priceFormat: { type: "volume" } });
    const sell = vol.addHistogramSeries({ color: "rgba(244,63,94,0.85)", priceFormat: { type: "volume" } });
    const net = vol.addLineSeries({ color: "#fbbf24", lineWidth: 2, priceLineVisible: false, lastValueVisible: false });
    const cnt = createChart(cntRef.current, chartTheme);
    const trades = cnt.addAreaSeries({
      lineColor: "#7dd3fc", topColor: "rgba(125,211,252,0.35)", bottomColor: "rgba(125,211,252,0.02)", lineWidth: 2,
    });
    series.current = { vol, cnt, buy, sell, net, trades };
    return () => { vol.remove(); cnt.remove(); };
  }, []);

  useEffect(() => {
    if (!symbol) return;
    let alive = true;
    const load = () =>
      getJSON(`/flow/${symbol}?limit=${limit}`)
        .then((r) => { if (alive) { setRows(r); setError(null); } })
        .catch((e) => alive && setError(e.message));
    load();
    const id = setInterval(load, 20000);
    return () => { alive = false; clearInterval(id); };
  }, [symbol, limit]);

  useEffect(() => {
    const s = series.current;
    if (!s.buy) return;
    const pts = [...new Map(rows.map((r) => [sec(r.minute), r])).entries()].sort((a, b) => a[0] - b[0]);
    s.buy.setData(pts.map(([t, r]) => ({ time: t, value: r.taker_buy_volume })));
    s.sell.setData(pts.map(([t, r]) => ({ time: t, value: -r.taker_sell_volume })));
    s.net.setData(pts.map(([t, r]) => ({ time: t, value: r.taker_buy_volume - r.taker_sell_volume })));
    s.trades.setData(pts.map(([t, r]) => ({ time: t, value: r.trade_count })));
    s.vol.timeScale().fitContent();
    s.cnt.timeScale().fitContent();
  }, [rows]);

  const kpi = useMemo(() => {
    if (!rows.length) return null;
    const buy = rows.reduce((a, r) => a + r.taker_buy_volume, 0);
    const sell = rows.reduce((a, r) => a + r.taker_sell_volume, 0);
    const trades = rows.reduce((a, r) => a + r.trade_count, 0);
    const peak = rows.reduce((m, r) => (r.trade_count > m.trade_count ? r : m), rows[0]);
    return { buy, sell, trades, ratio: buy / (buy + sell || 1), perMin: trades / rows.length, peak, last: rows[rows.length - 1].minute };
  }, [rows]);

  return (
    <div className="stack">
      <div className="toolbar">
        <h2>{base(symbol)} <em>/USDT</em></h2>
        <div className="seg">
          {WINDOWS.map((w) => (
            <button key={w} className={w === limit ? "on" : ""} onClick={() => setLimit(w)}>{w < 60 ? `${w} min` : `${w / 60} h`}</button>
          ))}
        </div>
      </div>

      {error && <p className="alert">Erreur API : {error}</p>}

      <div className="kpis">
        <div className="kpi"><span>Volume acheteur</span><b className="up">{compact(kpi?.buy)} {base(symbol)}</b></div>
        <div className="kpi"><span>Volume vendeur</span><b className="down">{compact(kpi?.sell)} {base(symbol)}</b></div>
        <div className="kpi">
          <span>Pression acheteuse</span>
          <b className={kpi && kpi.ratio >= 0.5 ? "up" : "down"}>{kpi ? `${(kpi.ratio * 100).toFixed(1)} %` : "—"}</b>
          {kpi && <div className="bar split"><div className="fill" style={{ width: `${kpi.ratio * 100}%` }} /></div>}
        </div>
        <div className="kpi"><span>Trades / minute</span><b>{compact(kpi?.perMin, 0)}</b></div>
      </div>

      <section className="card">
        <div className="chead">
          <h3>Volume par minute · achat ▲ / vente ▼ · net</h3>
          <span className="legend"><i className="lg-up" />achat <i className="lg-down" />vente <i className="lg-net" />net</span>
        </div>
        <div className="chart mid" ref={volRef} />
      </section>

      <section className="card">
        <div className="chead">
          <h3>Nombre de trades par minute</h3>
          {kpi && <span className="muted">pic : {compact(kpi.peak.trade_count, 0)} à {new Date(kpi.peak.minute).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>}
        </div>
        <div className="chart small" ref={cntRef} />
      </section>

      {kpi && <p className="muted center">Dernière minute agrégée : {new Date(kpi.last).toLocaleString("fr-FR")} · source : mart dbt <code>fct_trade_flow</code></p>}
    </div>
  );
}
