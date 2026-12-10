# Crypto Platform — plateforme de données marché en temps réel

Plateforme de données de bout en bout sur le marché crypto : **ingestion temps réel**,
**entrepôt séries temporelles**, **transformation**, **MLOps** et **restitution**, le tout
**conteneurisé**, **orchestré** et **déployable sur Kubernetes**, avec **CI/CD** et **monitoring**.

> Projet de démonstration d'ingénierie Data / MLOps. La donnée est réelle (flux public
> Binance) ; l'objectif est la **rigueur de la plateforme**, pas la spéculation : la partie
> ML est une tâche cadrée, évaluée honnêtement (backtest + référence), sans promesse de gain.

## Démo

[![Démo vidéo du dashboard (cliquer pour lire)](docs/demo/poster.jpg)](docs/demo/demo.mp4)

*Vidéo de 1 min 17 ([docs/demo/demo.mp4](docs/demo/demo.mp4)) : vue d'ensemble multi-paires, chandeliers + indicateurs +
RSI, prédiction MLflow, flux d'ordres, explorateur API et santé système — données Binance en direct.*

## Architecture

```mermaid
flowchart LR
  subgraph Sources
    BW[Binance WebSocket<br/>trades publics]
    BR[Binance REST<br/>bougies OHLCV]
  end
  BW --> P[Producteur<br/>Python asyncio]
  P --> K[(Kafka<br/>KRaft)]
  K --> C[Consommateur<br/>Python]
  BR --> BF[Backfill<br/>Airflow / CronJob]
  C --> TS[(TimescaleDB<br/>hypertables)]
  BF --> TS
  TS --> DBT[dbt<br/>staging → marts]
  DBT --> M[Marts<br/>OHLCV · indicateurs · flux]
  M --> ML[ML + MLflow<br/>backtest honnête]
  M --> API[API FastAPI<br/>REST + WebSocket]
  ML --> API
  K -. live .-> API
  API --> DASH[Dashboard React<br/>temps réel]
  API --> PROM[Prometheus]
  PROM --> GRAF[Grafana]
```

## Stack

| Domaine | Outils |
|---|---|
| Ingestion temps réel | Python (asyncio, websockets), **Kafka** (mode KRaft) |
| Entrepôt | **TimescaleDB** (PostgreSQL + hypertables) |
| Orchestration | **Airflow** |
| Transformation | **dbt** |
| ML / MLOps | scikit-learn / LightGBM, **MLflow** (tracking + registre) |
| Service | **FastAPI** (REST + WebSocket) |
| Restitution | Dashboard **React/Vite**, **Grafana** |
| Monitoring | **Prometheus** + Grafana |
| Conteneurs / orchestration | **Docker Compose** (dev), **Kubernetes** (prod-like) |
| CI/CD | **GitHub Actions** |

## Feuille de route

- [x] **P1 — Ingestion temps réel** : producteur → Kafka → consommateur → TimescaleDB (idempotent, « au moins une fois » + dédoublonnage).
- [x] **P2 — Backfill historique** (API REST Binance, bougies OHLCV) + orchestration **Airflow** (DAG quotidien incrémental).
- [x] **P3 — dbt** : staging → marts (OHLCV, indicateurs techniques, flux d'ordres) + tests qualité.
- [x] **P4 — ML + MLflow** : features (marts dbt), split temporel sans fuite, comparaison à une référence naïve, tracking + registre MLflow. *Résultat honnête : pas d'edge sur la direction à 15 min (marché ~efficient) — la valeur est la rigueur du pipeline.*
- [x] **P5 — API FastAPI** : REST (prix, OHLCV, indicateurs, flux, prédiction depuis le registre MLflow), **WebSocket** live (Kafka → clients), `/metrics` Prometheus, doc `/docs`.
- [x] **P6 — Dashboard React** live (chandeliers, prix WebSocket, indicateurs, prédiction) + **Prometheus/Grafana** (monitoring de l'API).
- [x] **P7 — Kubernetes** (Deployments/StatefulSets, Services, HPA, Ingress, CronJobs) + **CI/CD GitHub Actions** + diagramme.

## Démarrage rapide (Docker Compose)

Prérequis : Docker + Docker Compose. Les services lourds sont derrière des **profils** pour ménager la RAM.

```bash
docker compose up -d --build            # cœur : Kafka, TimescaleDB, ingestion temps réel
docker compose run --rm backfill        # backfill historique des bougies (profil tools)
docker compose run --rm dbt build       # transformations dbt (profil transform)
docker compose --profile serving up -d  # API + dashboard
docker compose --profile ml up -d       # MLflow (puis : docker compose run --rm ml-train)
docker compose --profile orchestration up -d  # Airflow
docker compose --profile monitoring up -d      # Prometheus + Grafana
```

| Service | URL |
|---|---|
| Dashboard temps réel | <http://localhost:3000> |
| API (doc interactive) | <http://localhost:8000/docs> |
| Grafana | <http://localhost:3001> |
| Prometheus | <http://localhost:9090> |
| Airflow | <http://localhost:8088> |
| MLflow | <http://localhost:5500> |
| Kafka UI | <http://localhost:8080> |

Arrêt : `docker compose --profile serving --profile ml --profile orchestration --profile monitoring down`
(ajouter `-v` pour effacer les volumes).

## Déploiement Kubernetes

```bash
# Images locales (ou pousser vers un registre et adapter kustomization).
docker build -t crypto-platform/ingestion:latest services/ingestion
docker build -t crypto-platform/api:latest services/api
docker build -t crypto-platform/dashboard:latest services/dashboard
docker build -t crypto-platform/dbt:latest transform/dbt

kubectl kustomize --load-restrictor LoadRestrictionsNone k8s/base | kubectl apply -f -
kubectl -n crypto get pods

# Jobs ponctuels
kubectl -n crypto create job --from=cronjob/backfill-klines backfill-now
kubectl -n crypto create job --from=cronjob/dbt-build dbt-now
kubectl -n crypto port-forward svc/dashboard 3000:80
```

## Structure

```text
.
├── docker-compose.yml          # stack de dev (profils : tools, transform, serving, ml, orchestration, monitoring)
├── db/init/                    # schéma SQL (couche brute + hypertables)
├── services/
│   ├── ingestion/              # producteur, consommateur, backfill
│   ├── api/                    # API FastAPI (REST + WebSocket + /metrics)
│   ├── dashboard/              # dashboard React/Vite (chandeliers live)
│   ├── ml/                     # pipeline ML (features, entraînement, MLflow)
│   └── mlflow/                 # serveur de suivi MLflow
├── transform/dbt/              # projet dbt (staging → marts + tests)
├── orchestration/airflow/      # image + DAGs Airflow
├── monitoring/                 # Prometheus + provisioning Grafana
├── k8s/base/                   # manifestes Kubernetes (kustomize)
└── .github/workflows/ci.yml    # CI : lint, dbt, build images, validation K8s
```
