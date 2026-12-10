import { useEffect, useMemo, useState } from "react";
import { base, fmt, getJSON } from "./api.js";
import Overview, { COLORS } from "./Overview.jsx";
import Market from "./Market.jsx";
import Flow from "./Flow.jsx";
import Explorer from "./Explorer.jsx";
import Health from "./Health.jsx";

// Icônes SVG inline (pas de CDN : compatible CSP stricte).
const I = {
  overview: "M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z",
  market: "M4 19V9m0 0V5m0 4h3M10 21V11m0 0V3m0 8h3M16 19v-6m0 0V7m0 6h3",
  flow: "M3 12h4l3-8 4 16 3-8h4",
  api: "M8 6l-6 6 6 6M16 6l6 6-6 6M14 4l-4 16",
  health: "M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z",
};
const Icon = ({ d }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

const TABS = [
  { id: "accueil", label: "Vue d'ensemble", icon: I.overview, sub: "Toutes les paires en un coup d'œil" },
  { id: "marche", label: "Marché", icon: I.market, sub: "Chandeliers, indicateurs et flux live" },
  { id: "flux", label: "Flux d'ordres", icon: I.flow, sub: "Pression acheteuse et vendeuse par minute" },
  { id: "api", label: "Explorateur API", icon: I.api, sub: "Tester les endpoints REST en direct" },
  { id: "sante", label: "Santé système", icon: I.health, sub: "Disponibilité, latences et fraîcheur des données" },
];

const tabFromHash = () => {
  const h = location.hash.slice(1);
  return TABS.some((t) => t.id === h) ? h : "accueil";
};

export default function App() {
  const [tab, setTab] = useState(tabFromHash);
  const [symbols, setSymbols] = useState([]);
  const [active, setActive] = useState(null);
  const [prices, setPrices] = useState({}); // {SYM: {price, prev}}
  const [wsOk, setWsOk] = useState(false);
  const [rate, setRate] = useState(0);
  // Bus d'événements : chaque trade du WebSocket est rediffusé aux écrans qui écoutent.
  const trades = useMemo(() => new EventTarget(), []);

  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    getJSON("/symbols").then((d) => {
      setSymbols(d.symbols);
      setActive((a) => a ?? d.symbols[0]);
    }).catch(() => {});
    getJSON("/prices/latest").then((rows) => {
      const m = {};
      rows.forEach((r) => (m[r.symbol] = { price: r.price, prev: r.price }));
      setPrices(m);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/trades`;
    let ws, stop = false, count = 0;
    // Les prix sont regroupés et rendus 4 fois par seconde (le flux peut dépasser 100 trades/s).
    let pending = {};
    const flush = setInterval(() => {
      if (!Object.keys(pending).length) return;
      const batch = pending; pending = {};
      setPrices((p) => {
        const n = { ...p };
        for (const [s, price] of Object.entries(batch)) n[s] = { price, prev: p[s]?.price ?? price };
        return n;
      });
    }, 250);
    const meter = setInterval(() => { setRate(count); count = 0; }, 1000);
    const connect = () => {
      ws = new WebSocket(url);
      ws.onopen = () => setWsOk(true);
      ws.onclose = () => { setWsOk(false); if (!stop) setTimeout(connect, 2000); };
      ws.onmessage = (e) => {
        const t = JSON.parse(e.data);
        count++;
        pending[t.symbol] = t.price;
        trades.dispatchEvent(new CustomEvent("trade", { detail: t }));
      };
    };
    connect();
    return () => { stop = true; clearInterval(flush); clearInterval(meter); ws && ws.close(); };
  }, [trades]);

  const go = (id) => { location.hash = id; };
  const open = (s) => { setActive(s); go("marche"); };
  const current = TABS.find((t) => t.id === tab);
  const pickSymbol = tab === "marche" || tab === "flux";

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="logo">◆</span>
          <div className="bname"><b>Crypto Platform</b><small>Data · MLOps</small></div>
        </div>
        <nav>
          {TABS.map((t) => (
            <button key={t.id} className={`nav ${tab === t.id ? "on" : ""}`} onClick={() => go(t.id)} title={t.label}>
              <Icon d={t.icon} /><span>{t.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidefoot">
          <div className="live"><span className={`dot ${wsOk ? "on" : "off"}`} />{wsOk ? "Flux live" : "Reconnexion…"}</div>
          <small>{rate} trades/s</small>
          <a href={`http://${location.hostname}:8000/docs`} target="_blank" rel="noreferrer">Swagger ↗</a>
        </div>
      </aside>

      <div className="content">
        <div className="marquee" aria-label="Prix en direct">
          <div className="track">
            {[0, 1].map((k) => (
              <div className="run" key={k} aria-hidden={k === 1}>
                {symbols.map((s) => {
                  const p = prices[s];
                  const up = p && p.price >= p.prev;
                  return (
                    <span key={s} className="tick">
                      <i style={{ background: COLORS[s] }} />{base(s)}
                      <b className={up ? "up" : "down"}>{p ? fmt(p.price) : "—"}</b>
                      <em className={up ? "up" : "down"}>{up ? "▲" : "▼"}</em>
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        <header className="pagehead">
          <div>
            <h1>{current.label}</h1>
            <p>{current.sub}</p>
          </div>
          {pickSymbol && (
            <div className="seg symseg">
              {symbols.map((s) => (
                <button key={s} className={s === active ? "on" : ""} onClick={() => setActive(s)}>{base(s)}</button>
              ))}
            </div>
          )}
        </header>

        <main>
          {tab === "accueil" && symbols.length > 0 && <Overview symbols={symbols} prices={prices} onOpen={open} />}
          {tab === "marche" && active && <Market symbol={active} prices={prices} trades={trades} />}
          {tab === "flux" && active && <Flow symbol={active} />}
          {tab === "api" && symbols.length > 0 && <Explorer symbols={symbols} />}
          {tab === "sante" && symbols.length > 0 && <Health symbols={symbols} />}
        </main>

        <footer className="foot">Binance → Kafka → TimescaleDB → dbt → FastAPI → React · projet de démonstration Data Engineering / MLOps</footer>
      </div>
    </div>
  );
}
