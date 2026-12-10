import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { createChart } from "lightweight-charts";
import { base, chartTheme, compact, fmt, getJSON, sec } from "./api.js";

export const COLORS = { BTCUSDT: "#f59e0b", ETHUSDT: "#818cf8", SOLUSDT: "#2dd4bf", BNBUSDT: "#facc15", XRPUSDT: "#38bdf8" };
const colorOf = (s, i) => COLORS[s] ?? ["#f472b6", "#a3e635", "#fb923c"][i % 3];

/** Petite courbe d'aire, sans axes. */
function Spark({ points, color }) {
  const ref = useRef(null);
  const series = useRef(null);
  useEffect(() => {
    const c = createChart(ref.current, {
      ...chartTheme,
      handleScroll: false, handleScale: false,
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      timeScale: { visible: false, borderVisible: false },
      rightPriceScale: { visible: false },
      crosshair: { vertLine: { visible: false }, horzLine: { visible: false } },
    });
    series.current = c.addAreaSeries({ lineColor: color, topColor: `${color}55`, bottomColor: `${color}00`, lineWidth: 2, priceLineVisible: false, lastValueVisible: false });
    return () => c.remove();
  }, [color]);
  useEffect(() => {
    series.current?.setData(points);
  }, [points]);
  return <div className="spark" ref={ref} />;
}

/** Comparaison des performances : chaque paire rebasée à 0 % au début de la fenêtre. */
function Compare({ data, symbols }) {
  const ref = useRef(null);
  const chart = useRef(null);
  const lines = useRef({});
  useEffect(() => {
    chart.current = createChart(ref.current, { ...chartTheme, localization: { priceFormatter: (v) => `${v.toFixed(2)} %` } });
    return () => chart.current.remove();
  }, []);
  useEffect(() => {
    symbols.forEach((s, i) => {
      const rows = data[s];
      if (!rows?.length) return;
      lines.current[s] ??= chart.current.addLineSeries({ color: colorOf(s, i), lineWidth: 2, priceLineVisible: false, title: base(s) });
      const p0 = rows[0].close;
      lines.current[s].setData(rows.map((r) => ({ time: r.time, value: ((r.close - p0) / p0) * 100 })));
    });
    chart.current.timeScale().fitContent();
  }, [data, symbols]);
  return <div className="chart mid" ref={ref} />;
}

function pearson(a, b) {
  const n = Math.min(a.length, b.length);
  if (n < 3) return null;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; num += x * y; da += x * x; db += y * y; }
  return num / Math.sqrt(da * db || 1);
}

export default function Overview({ symbols, prices, onOpen }) {
  const [data, setData] = useState({});

  useEffect(() => {
    let alive = true;
    const load = () => Promise.all(symbols.map(async (s) => {
      const rows = await getJSON(`/ohlcv/${s}?limit=1000`);
      const pts = [...new Map(rows.map((r) => [sec(r.open_time), { time: sec(r.open_time), close: r.close, high: r.high, low: r.low, volume: r.volume }])).values()]
        .sort((a, b) => a.time - b.time);
      return [s, pts];
    })).then((entries) => alive && setData(Object.fromEntries(entries))).catch(() => {});
    load();
    const id = setInterval(load, 60000);
    return () => { alive = false; clearInterval(id); };
  }, [symbols]);

  // Corrélation des rendements minute alignés sur les mêmes horodatages.
  const corr = useMemo(() => {
    const ret = {};
    for (const s of symbols) {
      const rows = data[s] ?? [];
      const m = new Map();
      for (let i = 1; i < rows.length; i++) m.set(rows[i].time, rows[i].close / rows[i - 1].close - 1);
      ret[s] = m;
    }
    return symbols.map((a) => symbols.map((b) => {
      const xs = [], ys = [];
      for (const [t, v] of ret[a] ?? []) if (ret[b]?.has(t)) { xs.push(v); ys.push(ret[b].get(t)); }
      return pearson(xs, ys);
    }));
  }, [data, symbols]);

  const span = data[symbols[0]]?.length ?? 0;

  return (
    <div className="stack">
      <div className="cards5">
        {symbols.map((s, i) => {
          const rows = data[s] ?? [];
          const last = prices[s]?.price ?? rows[rows.length - 1]?.close;
          const first = rows[0]?.close;
          const ch = first && last ? ((last - first) / first) * 100 : null;
          const vol = rows.reduce((a, r) => a + r.volume * r.close, 0);
          return (
            <button key={s} className="card mcard" onClick={() => onOpen(s)}>
              <div className="mtop">
                <span className="coin" style={{ background: `${colorOf(s, i)}22`, color: colorOf(s, i) }}>{base(s).slice(0, 1)}</span>
                <span className="sym">{base(s)}<em>/USDT</em></span>
                {ch != null && <span className={`pill ${ch >= 0 ? "up" : "down"}`}>{ch >= 0 ? "+" : ""}{ch.toFixed(2)} %</span>}
              </div>
              <span className="big">{fmt(last)}</span>
              <Spark points={rows.map((r) => ({ time: r.time, value: r.close }))} color={colorOf(s, i)} />
              <span className="muted">Vol. {compact(vol)} $</span>
            </button>
          );
        })}
      </div>

      <div className="grid">
        <section className="card">
          <div className="chead">
            <h3>Performance comparée · {span ? `${Math.round(span / 60)} dernières heures` : "…"}</h3>
            <span className="legend">
              {symbols.map((s, i) => <span key={s}><i style={{ background: colorOf(s, i) }} />{base(s)}</span>)}
            </span>
          </div>
          <Compare data={data} symbols={symbols} />
        </section>

        <section className="card">
          <h3>Corrélation des rendements 1 min</h3>
          <div className="heat" style={{ gridTemplateColumns: `auto repeat(${symbols.length}, 1fr)` }}>
            <span />
            {symbols.map((s) => <span key={s} className="hl">{base(s)}</span>)}
            {symbols.map((a, i) => (
              <Fragment key={a}>
                <span className="hl">{base(a)}</span>
                {symbols.map((b, j) => {
                  const v = corr[i]?.[j];
                  return (
                    <span key={`${a}${b}`} className="cell" title={`${base(a)} / ${base(b)}`}
                      style={{ background: v == null ? "transparent" : `rgba(94,234,212,${Math.max(0, v) * 0.75 + 0.05})` }}>
                      {v == null ? "—" : v.toFixed(2)}
                    </span>
                  );
                })}
              </Fragment>
            ))}
          </div>
          <p className="disc">Coefficient de Pearson sur les rendements minute alignés. Plus la case est claire, plus les deux actifs bougent ensemble.</p>
        </section>
      </div>
    </div>
  );
}
