"""Entraînement + évaluation honnête de la direction du prix, tracé dans MLflow.

Split TEMPOREL (80 % passé / 20 % futur) : pas de fuite. On compare la précision du
modèle à une référence naïve (classe majoritaire). Sur ce type de tâche, l'« edge »
attendu est faible (quelques points au mieux) — il est reporté tel quel. Le modèle est
enregistré dans le registre MLflow pour être servi ensuite par l'API.
"""
import os
import time

import mlflow
import mlflow.sklearn
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import accuracy_score, roc_auc_score
from sqlalchemy import create_engine

from features import build, load

TRACKING = os.getenv("MLFLOW_TRACKING_URI", "http://mlflow:5000")
DSN = os.getenv("PG_SA_DSN", "postgresql+psycopg2://crypto:crypto@timescaledb:5432/crypto")
HORIZON = int(os.getenv("ML_HORIZON", "15"))
MODEL_NAME = os.getenv("ML_MODEL_NAME", "crypto-direction")


def wait_for_mlflow(uri: str, retries: int = 30):
    import urllib.request

    for _ in range(retries):
        try:
            urllib.request.urlopen(f"{uri}/health", timeout=3)
            return
        except Exception:  # noqa: BLE001
            time.sleep(2)
    print("[train] MLflow injoignable, on tente quand même", flush=True)


def main():
    engine = create_engine(DSN)
    df, feats = build(load(engine), HORIZON)
    df = df.sort_values("open_time")

    split = int(len(df) * 0.8)
    train, test = df.iloc[:split], df.iloc[split:]
    x_tr, y_tr = train[feats], train["target"]
    x_te, y_te = test[feats], test["target"]

    wait_for_mlflow(TRACKING)
    mlflow.set_tracking_uri(TRACKING)
    mlflow.set_experiment("crypto-direction")

    with mlflow.start_run() as run:
        model = HistGradientBoostingClassifier(
            max_iter=300, max_depth=6, learning_rate=0.05, l2_regularization=1.0, random_state=42
        )
        model.fit(x_tr, y_tr)

        proba = model.predict_proba(x_te)[:, 1]
        pred = (proba >= 0.5).astype(int)
        acc = accuracy_score(y_te, pred)
        auc = roc_auc_score(y_te, proba)
        baseline = float(max(y_te.mean(), 1 - y_te.mean()))

        mlflow.log_params(
            {
                "horizon_min": HORIZON,
                "model": "HistGradientBoostingClassifier",
                "n_train": len(train),
                "n_test": len(test),
                "features": ",".join(feats),
            }
        )
        mlflow.log_metrics(
            {
                "accuracy": acc,
                "roc_auc": auc,
                "baseline_majority": baseline,
                "edge_vs_baseline": acc - baseline,
            }
        )
        mlflow.sklearn.log_model(model, "model", registered_model_name=MODEL_NAME)

        print(
            f"[train] run={run.info.run_id} accuracy={acc:.4f} roc_auc={auc:.4f} "
            f"baseline={baseline:.4f} edge={acc - baseline:+.4f}",
            flush=True,
        )
        print("[train] modèle enregistré dans le registre MLflow :", MODEL_NAME, flush=True)


if __name__ == "__main__":
    main()
