"""Backfill historique : bougies OHLCV via l'API REST Binance → TimescaleDB.

Récupère les klines (par défaut 1 minute, N jours d'historique) pour chaque paire,
en paginant par fenêtres de temps, et les insère de façon idempotente dans raw.klines.
Conçu pour tourner seul (`python backfill_klines.py`) comme depuis un DAG Airflow.
"""
import os
import time

import psycopg2
import requests
from psycopg2.extras import execute_values

SYMBOLS = [s.strip().upper() for s in os.getenv("SYMBOLS", "BTCUSDT,ETHUSDT,SOLUSDT").split(",") if s.strip()]
INTERVAL = os.getenv("BACKFILL_INTERVAL", "1m")
DAYS = int(os.getenv("BACKFILL_DAYS", "7"))
DSN = os.getenv("PG_DSN", "postgresql://crypto:crypto@timescaledb:5432/crypto")
REST = os.getenv("BINANCE_REST", "https://api.binance.com/api/v3/klines")
LIMIT = 1000

_INSERT = (
    "INSERT INTO raw.klines "
    "(exchange, symbol, interval, open_time, open, high, low, close, volume, "
    "close_time, quote_volume, trades, taker_buy_base, taker_buy_quote) "
    "VALUES %s ON CONFLICT DO NOTHING"
)
_TEMPLATE = (
    "(%s, %s, %s, to_timestamp(%s/1000.0), %s, %s, %s, %s, %s, "
    "to_timestamp(%s/1000.0), %s, %s, %s, %s)"
)


def fetch(symbol: str, start_ms: int, end_ms: int) -> list:
    """Télécharge toutes les bougies de [start_ms, end_ms] en paginant."""
    rows = []
    cursor = start_ms
    while cursor < end_ms:
        resp = requests.get(
            REST,
            params={"symbol": symbol, "interval": INTERVAL, "startTime": cursor, "endTime": end_ms, "limit": LIMIT},
            timeout=20,
        )
        resp.raise_for_status()
        batch = resp.json()
        if not batch:
            break
        rows.extend(batch)
        cursor = batch[-1][0] + 1  # openTime de la dernière bougie + 1 ms
        if len(batch) < LIMIT:
            break
        time.sleep(0.25)  # ménager les limites de débit de l'API
    return rows


def to_record(symbol: str, k: list) -> tuple:
    return (
        "binance", symbol, INTERVAL,
        k[0], float(k[1]), float(k[2]), float(k[3]), float(k[4]), float(k[5]),
        k[6], float(k[7]), int(k[8]), float(k[9]), float(k[10]),
    )


def main():
    end = int(time.time() * 1000)
    start = end - DAYS * 86_400 * 1000
    conn = psycopg2.connect(DSN)
    total = 0
    try:
        for symbol in SYMBOLS:
            klines = fetch(symbol, start, end)
            records = [to_record(symbol, k) for k in klines]
            if records:
                with conn.cursor() as cur:
                    execute_values(cur, _INSERT, records, template=_TEMPLATE)
                conn.commit()
            total += len(records)
            print(f"[backfill] {symbol} : {len(records)} bougies {INTERVAL}", flush=True)
    finally:
        conn.close()
    print(f"[backfill] terminé — {total} bougies sur {DAYS} jours", flush=True)


if __name__ == "__main__":
    main()
