"""Producteur temps réel : flux de trades Binance (WebSocket public) → Kafka.

Se connecte au flux combiné de Binance, normalise chaque trade et le publie sur
le topic Kafka, clé = symbole (garantit l'ordre par paire). Reconnexion avec
backoff exponentiel. Arrêt propre sur SIGTERM/SIGINT (flush avant sortie).
"""
import asyncio
import json
import os
import signal
import time

import websockets
from confluent_kafka import Producer

SYMBOLS = [s.strip().lower() for s in os.getenv("SYMBOLS", "btcusdt,ethusdt,solusdt").split(",") if s.strip()]
TOPIC = os.getenv("TRADES_TOPIC", "market.trades")
BOOTSTRAP = os.getenv("KAFKA_BOOTSTRAP", "kafka:9092")
WS_BASE = os.getenv("BINANCE_WS", "wss://stream.binance.com:9443/stream")

producer = Producer(
    {
        "bootstrap.servers": BOOTSTRAP,
        "linger.ms": 50,
        "compression.type": "gzip",
        "enable.idempotence": True,
        "acks": "all",
        "client.id": "crypto-ingestion",
    }
)

_running = True


def _stop(*_):
    global _running
    _running = False


signal.signal(signal.SIGINT, _stop)
signal.signal(signal.SIGTERM, _stop)


def _on_delivery(err, _msg):
    if err is not None:
        print(f"[producer] échec de livraison : {err}", flush=True)


async def run():
    streams = "/".join(f"{s}@trade" for s in SYMBOLS)
    url = f"{WS_BASE}?streams={streams}"
    backoff = 1
    count = 0
    t0 = time.time()

    while _running:
        try:
            async with websockets.connect(url, ping_interval=20, ping_timeout=20, max_queue=2048) as ws:
                print(f"[producer] connecté à Binance — {len(SYMBOLS)} flux : {', '.join(SYMBOLS)}", flush=True)
                backoff = 1
                async for raw in ws:
                    if not _running:
                        break
                    msg = json.loads(raw)
                    d = msg.get("data")
                    if not d or d.get("e") != "trade":
                        continue
                    price = float(d["p"])
                    qty = float(d["q"])
                    event = {
                        "exchange": "binance",
                        "symbol": d["s"],
                        "trade_id": d["t"],
                        "price": price,
                        "qty": qty,
                        "quote_qty": price * qty,
                        "is_buyer_maker": d["m"],
                        "trade_time": d["T"],
                        "event_time": d["E"],
                    }
                    producer.produce(TOPIC, key=d["s"], value=json.dumps(event), callback=_on_delivery)
                    producer.poll(0)
                    count += 1
                    if count % 1000 == 0:
                        rate = count / (time.time() - t0)
                        print(f"[producer] {count} trades publiés (~{rate:.0f}/s)", flush=True)
        except Exception as e:  # noqa: BLE001 — on veut survivre à toute coupure réseau
            if not _running:
                break
            print(f"[producer] déconnexion ({e}); reconnexion dans {backoff}s", flush=True)
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2, 30)

    producer.flush(10)
    print(f"[producer] arrêt propre — {count} trades publiés au total", flush=True)


if __name__ == "__main__":
    asyncio.run(run())
