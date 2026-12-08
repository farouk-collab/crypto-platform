FROM python:3.12-slim

RUN pip install --no-cache-dir dbt-postgres==1.9.0

WORKDIR /dbt
ENV DBT_PROFILES_DIR=/dbt
# Projet embarqué (utilisé par Kubernetes ; en Compose il est surchargé par un bind-mount).
COPY . /dbt
ENTRYPOINT ["dbt"]
CMD ["build"]
