# Crypto Platform — plateforme de données marché en temps réel

Plateforme de données de bout en bout sur le marché crypto : **ingestion temps réel**,
**entrepôt séries temporelles**, **transformation**, **MLOps** et **restitution**, le tout
**conteneurisé**, **orchestré** et **déployable sur Kubernetes**, avec **CI/CD** et **monitoring**.

> Projet de démonstration d'ingénierie Data / MLOps. La donnée est réelle (flux public
> Binance) ; l'objectif est la **rigueur de la plateforme**, pas la spéculation : la partie
> ML est une tâche cadrée, évaluée honnêtement (backtest + référence), sans promesse de gain.

## Architecture cible

```
Binance WebSocket ──► Producteur ──► Kafka ──► Consommateur ──► TimescaleDB ──► dbt ──► Marts
  (trades publics)     (Python)      (KRaft)     (Python)        (entrepôt)   (SQL)   (OHLCV,
                                        │                                              indicateurs,
                                        │                                              features)
                                        ▼                                                 │
                                   (backfill REST + Airflow)                              ▼
                                                                              ML + MLflow (backtest)
                                                                                          │
                                                                                          ▼
                                                              API FastAPI (REST/WS) ──► Dashboard React
                                                                                          +
                                                              Prometheus ──────────────► Grafana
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
- [ ] **P7 — Kubernetes** (Deployments, Services, HPA, Ingress) + **CI/CD** + diagrammes.

## Démarrage rapide (Phase 1)

Prérequis : Docker + Docker Compose.

```bash
cp .env.example .env         # déjà présent
docker compose up -d --build # démarre Kafka, TimescaleDB et l'ingestion
```

Vérifier que la donnée coule :

```bash
# Trades reçus en base, par paire
docker compose exec timescaledb psql -U crypto -d crypto -c \
  "SELECT symbol, count(*), max(trade_time) FROM raw.trades GROUP BY symbol ORDER BY 2 DESC;"
```

- Interface Kafka : <http://localhost:8080>
- TimescaleDB : `localhost:5433` (utilisateur/mot de passe `crypto`)

Arrêt : `docker compose down` (ajouter `-v` pour effacer aussi les données).

## Structure

```
.
├── docker-compose.yml        # stack de développement
├── db/init/                  # schéma SQL (couche brute + hypertable)
└── services/ingestion/       # producteur (Binance→Kafka) et consommateur (Kafka→TimescaleDB)
```
