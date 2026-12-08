
  
    

  create  table "crypto"."analytics"."fct_ohlcv__dbt_tmp"
  
  
    as
  
  (
    -- OHLCV 1 minute canonique (table), une ligne par (symbole, minute).
select
    symbol,
    open_time,
    open,
    high,
    low,
    close,
    volume,
    quote_volume,
    trade_count,
    taker_buy_base
from "crypto"."analytics"."stg_klines"
  );
  