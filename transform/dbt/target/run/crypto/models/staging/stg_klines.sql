
  create view "crypto"."analytics"."stg_klines__dbt_tmp"
    
    
  as (
    -- Bougies 1 minute nettoyées (vue). Base des marts OHLCV et indicateurs.
select
    symbol,
    "interval"        as kline_interval,
    open_time,
    open,
    high,
    low,
    close,
    volume,
    quote_volume,
    trades            as trade_count,
    taker_buy_base,
    taker_buy_quote
from "crypto"."raw"."klines"
where "interval" = '1m'
  );