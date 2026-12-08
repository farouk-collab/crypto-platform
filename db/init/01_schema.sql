-- Schéma de la couche brute (landing). Exécuté une seule fois à l'initialisation du volume.
CREATE EXTENSION IF NOT EXISTS timescaledb;

CREATE SCHEMA IF NOT EXISTS raw;

-- Trades bruts tels que reçus de Binance (une ligne par transaction).
CREATE TABLE IF NOT EXISTS raw.trades (
  exchange        text              NOT NULL,
  symbol          text              NOT NULL,
  trade_id        bigint            NOT NULL,
  price           double precision  NOT NULL,
  qty             double precision  NOT NULL,
  quote_qty       double precision  NOT NULL,
  is_buyer_maker  boolean           NOT NULL,
  trade_time      timestamptz       NOT NULL,
  event_time      timestamptz       NOT NULL,
  ingested_at     timestamptz       NOT NULL DEFAULT now()
);

-- Hypertable TimescaleDB : partitionnement automatique par tranche de temps (séries temporelles).
SELECT create_hypertable('raw.trades', 'trade_time', chunk_time_interval => interval '1 day', if_not_exists => TRUE);

-- Idempotence de l'ingestion : un trade (symbole + id) n'est inséré qu'une fois.
-- (TimescaleDB impose que la colonne de partitionnement figure dans l'index unique.)
CREATE UNIQUE INDEX IF NOT EXISTS uq_trades ON raw.trades (symbol, trade_id, trade_time);
CREATE INDEX IF NOT EXISTS ix_trades_symbol_time ON raw.trades (symbol, trade_time DESC);
