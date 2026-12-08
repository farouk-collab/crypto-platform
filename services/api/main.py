"""API de service — FastAPI.

REST : santé, paires, derniers prix, OHLCV, indicateurs, flux d'ordres, prédiction.
WebSocket /ws/trades : diffuse les trades Binance en direct (consommés depuis Kafka).
/metrics : exposition Prometheus. Le modèle est chargé depuis le registre MLflow.
"""
import asyncio
import contextlib
import os

from aiokafka import AIOKafkaConsumer
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from prometheus_fastapi_instrumentator import Instrumentator

import db

KAFKA_BOOTSTRAP = os.getenv("KAFKA_BOOTSTRAP", "kafka:9092")
TRADES_TOPIC = os.getenv("TRADES_TOPIC", "market.trades")
SYMBOLS = [s.strip().upper() for s in os.getenv("SYMBOLS", "BTCUSDT,ETHUSDT,SOLUSDT").split(",") if s.strip()]
MLFLOW_URI = os.getenv("MLFLOW_TRACKING_URI")
MODEL_NAME = os.getenv("ML_MODEL_NAME", "crypto-direction")

_clients: set[WebSocket] = set()


def _load_model():
    if not MLFLOW_URI:
        return None
    try:
        import mlflow

        mlflow.set_tracking_uri(MLFLOW_URI)
        model = mlflow.sklearn.load_model(f"models:/{MODEL_NAME}/latest")
        print(f"[api] modèle « {MODEL_NAME} » chargé depuis MLflow", flush=True)
        return model
    except Exception as e:  # noqa: BLE001
        print(f"[api] modèle indisponible ({e}) — l'endpoint /prediction renverra 503", flush=True)
        return None


async def _broadcaster():
    """Consomme les trades Kafka et les pousse à tous les clients WebSocket."""
    # Sans groupe + depuis la fin : on ne diffuse que les trades en direct (pas l'historique).
    consumer = AIOKafkaConsumer(
        TRADES_TOPIC, bootstrap_servers=KAFKA_BOOTSTRAP, group_id=None, auto_offset_reset="latest"
    )
    await consumer.start()
    print("[api] diffuseur WebSocket démarré (Kafka → clients)", flush=True)
    seen = 0
    try:
        async for msg in consumer:
            try:
                data = msg.value.decode()
            except Exception:  # noqa: BLE001 — message illisible (vieux codec) : on ignore
                continue
            seen += 1
            if seen % 2000 == 0:
                print(f"[api] diffuseur : {seen} trades diffusés, {len(_clients)} client(s)", flush=True)
            for ws in list(_clients):
                try:
                    await ws.send_text(data)
                except Exception:  # noqa: BLE001
                    _clients.discard(ws)
    except asyncio.CancelledError:
        raise
    except Exception as e:  # noqa: BLE001
        print(f"[api] diffuseur ARRÊTÉ sur erreur : {e!r}", flush=True)
    finally:
        await consumer.stop()


@contextlib.asynccontextmanager
async def lifespan(app: FastAPI):
    # Chargement du modèle en tâche de fond : ne bloque pas le démarrage si MLflow est absent.
    app.state.model = None

    async def _load():
        app.state.model = await asyncio.to_thread(_load_model)

    tasks = [asyncio.create_task(_load()), asyncio.create_task(_broadcaster())]
    try:
        yield
    finally:
        for t in tasks:
            t.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await t


app = FastAPI(title="Crypto Platform API", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"]
)
Instrumentator().instrument(app).expose(app)  # /metrics


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/symbols")
def symbols():
    return {"symbols": SYMBOLS}


@app.get("/prices/latest")
def prices_latest():
    return db.latest_prices()


@app.get("/ohlcv/{symbol}")
def ohlcv(symbol: str, limit: int = 200):
    return db.ohlcv(symbol.upper(), min(limit, 1000))


@app.get("/indicators/{symbol}")
def indicators(symbol: str, limit: int = 200):
    return db.indicators(symbol.upper(), min(limit, 1000))


@app.get("/flow/{symbol}")
def flow(symbol: str, limit: int = 120):
    return db.trade_flow(symbol.upper(), min(limit, 1000))


@app.get("/prediction/{symbol}")
def prediction(symbol: str):
    if app.state.model is None:
        raise HTTPException(503, "Modèle indisponible (démarrer le profil « ml » / MLflow).")
    row = db.latest_features(symbol.upper())
    if row is None or any(row.get(f) is None for f in db.FEATURES):
        raise HTTPException(404, "Pas assez de données pour cette paire.")
    x = [[float(row[f]) for f in db.FEATURES]]
    prob_up = float(app.state.model.predict_proba(x)[0, 1])
    return {
        "symbol": symbol.upper(),
        "as_of": row["open_time"],
        "prob_up": prob_up,
        "direction": "up" if prob_up >= 0.5 else "down",
        "horizon": "15m",
        "disclaimer": "Modèle de démonstration (sans edge mesuré) — pas un conseil financier.",
    }


@app.websocket("/ws/trades")
async def ws_trades(ws: WebSocket):
    await ws.accept()
    _clients.add(ws)
    try:
        while True:
            await ws.receive_text()  # maintient la connexion (les messages entrants sont ignorés)
    except WebSocketDisconnect:
        pass
    finally:
        _clients.discard(ws)
