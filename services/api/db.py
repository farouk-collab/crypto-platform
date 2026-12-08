"""Accès lecture seule à l'entrepôt (marts dbt + couche brute) pour l'API."""
import os

from sqlalchemy import create_engine, text

DSN = os.getenv("PG_SA_DSN", "postgresql+psycopg2://crypto:crypto@timescaledb:5432/crypto")
engine = create_engine(DSN, pool_pre_ping=True, pool_size=5, max_overflow=5)

# Doit correspondre exactement à l'ordre des features de l'entraînement (services/ml/features.py).
FEATURES = [
    "return_1m", "log_return", "px_vs_sma20", "px_vs_sma50",
    "bb_pos", "volatility_20", "rsi_14", "taker_imbalance",
]


def _rows(sql: str, **params):
    with engine.connect() as conn:
        res = conn.execute(text(sql), params)
        cols = res.keys()
        return [dict(zip(cols, r)) for r in res.fetchall()]


def latest_prices():
    return _rows(
        """
        select distinct on (symbol) symbol, open_time as as_of, close as price, volume
        from analytics.fct_ohlcv
        order by symbol, open_time desc
        """
    )


def ohlcv(symbol: str, limit: int = 200):
    rows = _rows(
        """
        select open_time, open, high, low, close, volume
        from analytics.fct_ohlcv
        where symbol = :s
        order by open_time desc
        limit :n
        """,
        s=symbol, n=limit,
    )
    return list(reversed(rows))


def indicators(symbol: str, limit: int = 200):
    rows = _rows(
        """
        select open_time, close, sma_20, sma_50, bb_upper, bb_lower,
               volatility_20, rsi_14, return_1m
        from analytics.fct_indicators
        where symbol = :s
        order by open_time desc
        limit :n
        """,
        s=symbol, n=limit,
    )
    return list(reversed(rows))


def trade_flow(symbol: str, limit: int = 120):
    rows = _rows(
        """
        select minute, trade_count, volume, taker_buy_volume, taker_sell_volume
        from analytics.fct_trade_flow
        where symbol = :s
        order by minute desc
        limit :n
        """,
        s=symbol, n=limit,
    )
    return list(reversed(rows))


def latest_features(symbol: str):
    """Dernière ligne de features pour l'inférence, dérivée comme à l'entraînement."""
    rows = _rows(
        """
        select distinct on (i.symbol)
            i.symbol, i.open_time, i.close, i.return_1m, i.log_return,
            i.sma_20, i.sma_50, i.bb_upper, i.bb_lower, i.volatility_20, i.rsi_14,
            f.taker_buy_volume, f.taker_sell_volume
        from analytics.fct_indicators i
        left join analytics.fct_trade_flow f
               on f.symbol = i.symbol and f.minute = i.open_time
        where i.symbol = :s
        order by i.symbol, i.open_time desc
        """,
        s=symbol,
    )
    if not rows:
        return None
    r = rows[0]
    span = (r["bb_upper"] - r["bb_lower"]) or None
    tb, ts = r["taker_buy_volume"] or 0.0, r["taker_sell_volume"] or 0.0
    tot = (tb + ts) or None
    r["px_vs_sma20"] = r["close"] / r["sma_20"] - 1 if r["sma_20"] else None
    r["px_vs_sma50"] = r["close"] / r["sma_50"] - 1 if r["sma_50"] else None
    r["bb_pos"] = (r["close"] - r["bb_lower"]) / span if span else None
    r["taker_imbalance"] = (tb - ts) / tot if tot else 0.0
    return r
