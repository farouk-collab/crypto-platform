FROM apache/airflow:2.10.3-python3.12

# Dépendances utilisées par les DAGs (appel du backfill, accès TimescaleDB).
RUN pip install --no-cache-dir requests==2.32.3 psycopg2-binary==2.9.10
