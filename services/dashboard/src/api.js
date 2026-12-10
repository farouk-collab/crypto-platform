// Accès à l'API (proxifiée par Nginx sous /api) + utilitaires de formatage.
export const API = "/api";

export async function getJSON(path) {
  const r = await fetch(`${API}${path}`);
  if (!r.ok) throw new Error(`${path} → ${r.status}`);
  return r.json();
}

export const fmt = (v) => {
  if (v == null || Number.isNaN(v)) return "—";
  const d = v >= 1000 ? 2 : v >= 1 ? 3 : 5;
  return v.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
};

export const compact = (v, digits = 2) =>
  v == null || Number.isNaN(v)
    ? "—"
    : v.toLocaleString("fr-FR", { notation: "compact", maximumFractionDigits: digits });

// lightweight-charts affiche les horodatages en UTC : on les décale pour afficher l'heure locale.
export const TZ = -new Date().getTimezoneOffset() * 60;
export const sec = (iso) => Math.floor(Date.parse(iso) / 1000) + TZ;

export const base = (s) => s?.replace("USDT", "");

/** Durée lisible depuis un nombre de secondes. */
export function ago(seconds) {
  if (seconds == null) return "—";
  if (seconds < 90) return `${Math.round(seconds)} s`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`;
  if (seconds < 172800) return `${(seconds / 3600).toFixed(1)} h`;
  return `${(seconds / 86400).toFixed(1)} j`;
}

/** Options communes des graphiques lightweight-charts (thème sombre). */
export const chartTheme = {
  autoSize: true,
  layout: { background: { color: "transparent" }, textColor: "#94a3b8", fontFamily: "JetBrains Mono, monospace" },
  grid: { vertLines: { color: "rgba(148,163,184,0.06)" }, horzLines: { color: "rgba(148,163,184,0.06)" } },
  timeScale: { timeVisible: true, secondsVisible: false, borderColor: "rgba(148,163,184,0.15)" },
  rightPriceScale: { borderColor: "rgba(148,163,184,0.15)" },
  crosshair: { mode: 0 },
};
