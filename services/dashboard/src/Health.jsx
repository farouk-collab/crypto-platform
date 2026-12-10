import { useEffect, useState } from "react";
import { API, ago, base, compact, getJSON } from "./api.js";

/** Analyse minimale du format texte Prometheus : [{name, labels, value}]. */
function parseMetrics(text) {
  const out = [];
  for (const line of text.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^([a-zA-Z_:][\w:]*)(\{(.*)\})?\s+(\S+)/);
    if (!m) continue;
    const labels = {};
    (m[3] ?? "").replace(/(\w+)="((?:[^"\\]|\\.)*)"/g, (_, k, v) => { labels[k] = v; });
    out.push({ name: m[1], labels, value: parseFloat(m[4]) });
  }
  return out;
}

function summarize(samples) {
  const one = (n) => samples.find((s) => s.name === n)?.value;
  const byHandler = {};
  const row = (h) => (byHandler[h] ??= { handler: h, total: 0, errors: 0, sum: 0, count: 0 });
  for (const s of samples) {
    const h = s.labels.handler;
    if (!h) continue;
    if (s.name === "http_requests_total") {
      row(h).total += s.value;
      if (/^[45]/.test(s.labels.status ?? "")) row(h).errors += s.value;
    } else if (s.name === "http_request_duration_seconds_sum") row(h).sum += s.value;
    else if (s.name === "http_request_duration_seconds_count") row(h).count += s.value;
  }
  const handlers = Object.values(byHandler).sort((a, b) => b.total - a.total);
  const start = one("process_start_time_seconds");
  return {
    handlers,
    total: handlers.reduce((a, h) => a + h.total, 0),
    errors: handlers.reduce((a, h) => a + h.errors, 0),
    memory: one("process_resident_memory_bytes"),
    cpu: one("process_cpu_seconds_total"),
    uptime: start ? Date.now() / 1000 - start : null,
    python: samples.find((s) => s.name === "python_info")?.labels.version,
  };
}

/** État du système : sonde /health, métriques /metrics et fraîcheur des marts dbt. */
export default function Health({ symbols }) {
  const [health, setHealth] = useState(null);
  const [m, setM] = useState(null);
  const [fresh, setFresh] = useState({});
  const [checked, setChecked] = useState(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const t0 = performance.now();
      try {
        const h = await getJSON("/health");
        alive && setHealth({ ok: h.status === "ok", ms: performance.now() - t0 });
      } catch { alive && setHealth({ ok: false }); }
      try {
        const txt = await (await fetch(`${API}/metrics`)).text();
        alive && setM(summarize(parseMetrics(txt)));
      } catch { alive && setM(null); }
      const f = {};
      await Promise.all(symbols.map(async (s) => {
        try {
          const r = await getJSON(`/ohlcv/${s}?limit=1`);
          f[s] = r.length ? r[r.length - 1].open_time : null;
        } catch { f[s] = null; }
      }));
      if (alive) { setFresh(f); setChecked(new Date()); }
    };
    load();
    const id = setInterval(load, 5000);
    return () => { alive = false; clearInterval(id); };
  }, [symbols]);

  const maxAvg = Math.max(1e-9, ...(m?.handlers ?? []).map((h) => (h.count ? h.sum / h.count : 0)));

  return (
    <div className="stack">
      <div className="kpis">
        <div className="kpi">
          <span>Statut API</span>
          <b className={health?.ok ? "up" : "down"}>{health == null ? "…" : health.ok ? "Opérationnelle" : "Hors service"}</b>
          {health?.ms != null && <small>/health en {health.ms.toFixed(0)} ms</small>}
        </div>
        <div className="kpi"><span>Requêtes servies</span><b>{compact(m?.total, 1)}</b><small>{m ? `${m.errors} en erreur 4xx/5xx` : ""}</small></div>
        <div className="kpi"><span>Mémoire (RSS)</span><b>{m?.memory ? `${(m.memory / 2 ** 20).toFixed(0)} Mo` : "—"}</b><small>CPU cumulé {m?.cpu?.toFixed(1) ?? "—"} s</small></div>
        <div className="kpi"><span>Disponibilité</span><b>{ago(m?.uptime)}</b><small>Python {m?.python ?? "—"}</small></div>
      </div>

      <div className="grid2">
        <section className="card">
          <h3>Fraîcheur des données (mart fct_ohlcv)</h3>
          <ul className="stats">
            {symbols.map((s) => {
              const lag = fresh[s] ? Date.now() / 1000 - Date.parse(fresh[s]) / 1000 : null;
              const cls = lag == null ? "down" : lag < 600 ? "up" : lag < 7200 ? "warn" : "down";
              return (
                <li key={s}>
                  <span>{base(s)}/USDT</span>
                  <b className={cls}>{lag == null ? "aucune donnée" : `il y a ${ago(lag)}`}</b>
                </li>
              );
            })}
          </ul>
          <p className="disc">Le flux temps réel alimente la table brute en continu ; les marts sont recalculés par dbt (Airflow / CronJob). Un retard important signifie que <code>dbt build</code> n'a pas tourné récemment.</p>
        </section>

        <section className="card">
          <h3>Latence moyenne par endpoint</h3>
          {m?.handlers.length ? (
            <ul className="lat">
              {m.handlers.map((h) => {
                const avg = h.count ? h.sum / h.count : 0;
                return (
                  <li key={h.handler}>
                    <code>{h.handler}</code>
                    <div className="bar"><div className="fill" style={{ width: `${(avg / maxAvg) * 100}%` }} /></div>
                    <span>{(avg * 1000).toFixed(1)} ms</span>
                    <span className="muted">{compact(h.total, 1)} req.</span>
                  </li>
                );
              })}
            </ul>
          ) : <p className="muted">Pas encore de métriques.</p>}
        </section>
      </div>

      {checked && <p className="muted center">Actualisé toutes les 5 s · dernière mesure {checked.toLocaleTimeString("fr-FR")} · source : <code>/health</code>, <code>/metrics</code>, <code>/ohlcv</code></p>}
    </div>
  );
}
