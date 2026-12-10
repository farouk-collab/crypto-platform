import { useState } from "react";
import { API } from "./api.js";

// Catalogue des endpoints exposés par l'API FastAPI.
const ENDPOINTS = [
  { path: "/health", desc: "Sonde de vie du service." },
  { path: "/symbols", desc: "Paires suivies par la plateforme." },
  { path: "/prices/latest", desc: "Dernier prix connu de chaque paire." },
  { path: "/ohlcv/{symbol}", desc: "Bougies 1 min (mart dbt fct_ohlcv).", limit: 50 },
  { path: "/indicators/{symbol}", desc: "RSI, SMA, Bollinger, volatilité (fct_indicators).", limit: 20 },
  { path: "/flow/{symbol}", desc: "Volumes acheteur / vendeur par minute (fct_trade_flow).", limit: 30 },
  { path: "/prediction/{symbol}", desc: "Probabilité de hausse à 15 min (modèle du registre MLflow)." },
  { path: "/metrics", desc: "Métriques Prometheus (texte brut)." },
];

export default function Explorer({ symbols }) {
  const [sel, setSel] = useState(ENDPOINTS[3]);
  const [symbol, setSymbol] = useState(symbols[0] ?? "BTCUSDT");
  const [limit, setLimit] = useState(50);
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);

  const needsSym = sel.path.includes("{symbol}");
  const query = sel.limit ? `?limit=${limit}` : "";
  const url = sel.path.replace("{symbol}", symbol) + query;

  const pick = (e) => { setSel(e); setRes(null); if (e.limit) setLimit(e.limit); };

  async function send() {
    setBusy(true);
    const t0 = performance.now();
    try {
      const r = await fetch(`${API}${url}`);
      const text = await r.text();
      let body = text, count = null;
      try {
        const json = JSON.parse(text);
        body = JSON.stringify(json, null, 2);
        if (Array.isArray(json)) count = json.length;
      } catch { /* texte brut (ex. /metrics) */ }
      setRes({ status: r.status, ok: r.ok, ms: performance.now() - t0, size: text.length, body, count });
    } catch (e) {
      setRes({ status: "réseau", ok: false, ms: performance.now() - t0, size: 0, body: String(e) });
    }
    setBusy(false);
  }

  const curl = `curl "http://${location.hostname}:8000${url}"`;

  return (
    <div className="explorer">
      <nav className="card eplist">
        <h3>Endpoints</h3>
        {ENDPOINTS.map((e) => (
          <button key={e.path} className={`ep ${e === sel ? "sel" : ""}`} onClick={() => pick(e)}>
            <span className="verb">GET</span>
            <span className="epath">{e.path}</span>
          </button>
        ))}
      </nav>

      <section className="card epmain">
        <div className="reqline">
          <span className="verb">GET</span>
          <code className="url">{url}</code>
        </div>
        <p className="muted">{sel.desc}</p>

        <div className="params">
          {needsSym && (
            <label>symbol
              <select value={symbol} onChange={(e) => setSymbol(e.target.value)}>
                {symbols.map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
          )}
          {sel.limit && (
            <label>limit
              <input type="number" min="1" max="1000" value={limit} onChange={(e) => setLimit(Math.max(1, Math.min(1000, +e.target.value || 1)))} />
            </label>
          )}
          <button className="send" onClick={send} disabled={busy}>{busy ? "Envoi…" : "Envoyer la requête"}</button>
        </div>

        <div className="curl">
          <code>{curl}</code>
          <button onClick={() => navigator.clipboard?.writeText(curl)}>Copier</button>
        </div>

        {res && (
          <>
            <div className="resmeta">
              <span className={`badge ${res.ok ? "ok" : "ko"}`}>{res.status}</span>
              <span>{res.ms.toFixed(0)} ms</span>
              <span>{(res.size / 1024).toFixed(1)} Ko</span>
              {res.count != null && <span>{res.count} lignes</span>}
            </div>
            <pre className="json">{res.body.length > 60000 ? `${res.body.slice(0, 60000)}\n… (tronqué)` : res.body}</pre>
          </>
        )}
      </section>
    </div>
  );
}
