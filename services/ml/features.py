"""Construction des features et de la cible pour la prévision de direction.

Features dérivées des marts dbt (indicateurs + flux d'ordres), rendues stationnaires
(ratios au lieu de niveaux de prix). Cible : signe du rendement à `horizon` minutes.
Aucune fuite : la cible utilise uniquement le futur, les features uniquement le passé.
"""
import os

import pandas as pd

HORIZON = int(os.getenv("ML_HORIZON", "15"))

FEATURES = [
    "return_1m",
    "log_return",
    "px_vs_sma20",
    "px_vs_sma50",
    "bb_pos",
    "volatility_20",
    "rsi_14",
    "taker_imbalance",
]


def load(engine) -> pd.DataFrame:
    ind = pd.read_sql("select * from analytics.fct_indicators order by symbol, open_time", engine)
    flow = pd.read_sql(
        "select symbol, minute as open_time, taker_buy_volume, taker_sell_volume from analytics.fct_trade_flow",
        engine,
    )
    return ind.merge(flow, on=["symbol", "open_time"], how="left")


def build(df: pd.DataFrame, horizon: int = HORIZON):
    df = df.sort_values(["symbol", "open_time"]).copy()

    # Features stationnaires (ratios / positions relatives plutôt que niveaux de prix).
    df["px_vs_sma20"] = df["close"] / df["sma_20"] - 1
    df["px_vs_sma50"] = df["close"] / df["sma_50"] - 1
    span = (df["bb_upper"] - df["bb_lower"]).replace(0, pd.NA)
    df["bb_pos"] = (df["close"] - df["bb_lower"]) / span
    taker_tot = (df["taker_buy_volume"] + df["taker_sell_volume"]).replace(0, pd.NA)
    df["taker_imbalance"] = (df["taker_buy_volume"] - df["taker_sell_volume"]) / taker_tot
    df["taker_imbalance"] = df["taker_imbalance"].fillna(0)

    # Cible : le prix dans `horizon` minutes est-il plus haut ? (par paire)
    df["future_close"] = df.groupby("symbol")["close"].shift(-horizon)
    df["target"] = (df["future_close"] > df["close"]).astype(int)

    df = df.dropna(subset=FEATURES + ["future_close"])
    return df, FEATURES
