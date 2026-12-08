"""DAG : backfill incrémental quotidien des bougies OHLCV (Binance → TimescaleDB).

Rejoue les 2 derniers jours chaque nuit (recouvrement volontaire ; l'insertion est
idempotente, donc aucun doublon). Le même script tourne en local et ici.
"""
from datetime import datetime, timedelta

from airflow import DAG
from airflow.operators.bash import BashOperator

default_args = {"retries": 2, "retry_delay": timedelta(minutes=2)}

with DAG(
    dag_id="backfill_klines",
    description="Backfill incrémental des bougies OHLCV Binance vers TimescaleDB",
    schedule="@daily",
    start_date=datetime(2026, 12, 1),
    catchup=False,
    default_args=default_args,
    tags=["ingestion", "binance", "timescaledb"],
) as dag:
    BashOperator(
        task_id="backfill_klines",
        bash_command="python /opt/airflow/ingestion/backfill_klines.py",
        append_env=True,
        env={
            "SYMBOLS": "{{ var.value.get('symbols', 'BTCUSDT,ETHUSDT,SOLUSDT,BNBUSDT,XRPUSDT') }}",
            "PG_DSN": "postgresql://crypto:crypto@timescaledb:5432/crypto",
            "BACKFILL_INTERVAL": "1m",
            "BACKFILL_DAYS": "2",
        },
    )
