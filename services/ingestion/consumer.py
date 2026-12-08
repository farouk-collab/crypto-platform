"""Consommateur de landing : Kafka → TimescaleDB (table raw.trades).

Lit le topic des trades, insère par lots (performance) avec dédoublonnage
(ON CONFLICT DO NOTHING sur l'index unique). Les offsets Kafka ne sont validés
qu'APRÈS un commit PostgreSQL réussi : garantie « au moins une fois » + idempotence
= exactement une fois en base, même en cas de redémarrage.
"""
import json
import os
import signal
import time

import psycopg2
from confluent_kafka import Consumer
from psycopg2.extras import execute_values

TOPIC = os.getenv("TRADES_TOPIC", "market.trades")
BOOTSTRAP = os.getenv("KAFKA_BOOTSTRAP", "kafka:9092")
GROUP = os.getenv("CONSUMER_GROUP", "trades-timescale-sink")
DSN = os.getenv("PG_DSN", "postgresql://crypto:crypto@timescaledb:5432/crypto")
BATCH = int(os.getenv("BATCH_SIZE", "200"))
FLUSH_SEC = float(os.getenv("FLUSH_SECONDS", "2"))

_running = True


def _stop(*_):
    global _running
    _running = False


signal.signal(signal.SIGINT, _stop)
signal.signal(signal.SIGTERM, _stop)

_INSERT = (
    "INSERT INTO raw.trades "
    "(exchange, symbol, trade_id, price, qty, quote_qty, is_buyer_maker, trade_time, event_time) "
    "VALUES %s ON CONFLICT DO NOTHING"
)
_TEMPLATE = (
    "(%(exchange)s, %(symbol)s, %(trade_id)s, %(price)s, %(qty)s, %(quote_qty)s, "
    "%(is_buyer_maker)s, to_timestamp(%(trade_time)s/1000.0), to_timestamp(%(event_time)s/1000.0))"
)


def connect_pg():
    while _running:
        try:
            conn = psycopg2.connect(DSN)
            conn.autocommit = False
            return conn
        except Exception as e:  # noqa: BLE001
            print(f"[consumer] PostgreSQL indisponible ({e}); nouvelle tentative dans 2s", flush=True)
            time.sleep(2)
    return None


def main():
    consumer = Consumer(
        {
            "bootstrap.servers": BOOTSTRAP,
            "group.id": GROUP,
            "auto.offset.reset": "earliest",
            "enable.auto.commit": False,
        }
    )
    consumer.subscribe([TOPIC])
    pg = connect_pg()
    buf = []
    last = time.time()
    total = 0
    print(f"[consumer] écoute « {TOPIC} » → {DSN.split('@')[-1]}", flush=True)

    try:
        while _running:
            msg = consumer.poll(1.0)
            if msg is not None and not msg.error():
                buf.append(json.loads(msg.value()))

            if buf and (len(buf) >= BATCH or time.time() - last >= FLUSH_SEC):
                try:
                    with pg.cursor() as cur:
                        execute_values(cur, _INSERT, buf, template=_TEMPLATE)
                    pg.commit()
                    consumer.commit(asynchronous=False)
                    total += len(buf)
                    print(f"[consumer] {total} trades en base (+{len(buf)})", flush=True)
                    buf = []
                    last = time.time()
                except Exception as e:  # noqa: BLE001
                    print(f"[consumer] erreur d'insertion ({e}); rollback + reconnexion", flush=True)
                    try:
                        pg.rollback()
                    except Exception:  # noqa: BLE001
                        pass
                    pg = connect_pg()
    finally:
        consumer.close()
        try:
            pg.close()
        except Exception:  # noqa: BLE001
            pass
        print(f"[consumer] arrêt propre — {total} trades insérés au total", flush=True)


if __name__ == "__main__":
    main()
