-- Bougies OHLCV (klines) : historique chargé par backfill REST, et base des marts dbt.
CREATE TABLE IF NOT EXISTS raw.klines (
  exchange        text              NOT NULL,
  symbol          text              NOT NULL,
  interval        text              NOT NULL,
  open_time       timestamptz       NOT NULL,
  open            double precision  NOT NULL,
  high            double precision  NOT NULL,
  low             double precision  NOT NULL,
  close           double precision  NOT NULL,
  volume          double precision  NOT NULL,
  close_time      timestamptz       NOT NULL,
  quote_volume    double precision  NOT NULL,
  trades          integer           NOT NULL,
  taker_buy_base  double precision  NOT NULL,
  taker_buy_quote double precision  NOT NULL,
  ingested_at     timestamptz       NOT NULL DEFAULT now()
);

SELECT create_hypertable('raw.klines', 'open_time', chunk_time_interval => interval '7 days', if_not_exists => TRUE);

CREATE UNIQUE INDEX IF NOT EXISTS uq_klines ON raw.klines (symbol, interval, open_time);
CREATE INDEX IF NOT EXISTS ix_klines_symbol_time ON raw.klines (symbol, open_time DESC);
