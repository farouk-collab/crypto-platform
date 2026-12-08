
  
    

  create  table "crypto"."analytics"."fct_indicators__dbt_tmp"
  
  
    as
  
  (
    -- Indicateurs techniques par paire, sur bougies 1 minute (table).
-- Rendements, SMA 20/50, bandes de Bollinger, volatilité glissante, RSI 14 (version simple
-- par moyenne mobile des gains/pertes — annoncée comme telle, pas le lissage de Wilder).
with chg as (
    select
        symbol,
        open_time,
        close,
        volume,
        close - lag(close) over w                      as diff,
        ln(close / nullif(lag(close) over w, 0))        as log_return
    from "crypto"."analytics"."fct_ohlcv"
    window w as (partition by symbol order by open_time)
),

ind as (
    select
        symbol,
        open_time,
        close,
        volume,
        log_return,
        case when diff > 0 then diff else 0 end                             as gain,
        case when diff < 0 then -diff else 0 end                            as loss,
        avg(close)             over w20                                     as sma_20,
        avg(close)             over w50                                     as sma_50,
        stddev_samp(close)     over w20                                     as std_20,
        stddev_samp(log_return) over w20                                    as volatility_20
    from chg
    window
        w20 as (partition by symbol order by open_time rows between 19 preceding and current row),
        w50 as (partition by symbol order by open_time rows between 49 preceding and current row)
)

select
    symbol,
    open_time,
    close,
    volume,
    log_return,
    close / nullif(lag(close) over (partition by symbol order by open_time), 0) - 1 as return_1m,
    sma_20,
    sma_50,
    sma_20                                                                  as bb_mid,
    sma_20 + 2 * std_20                                                     as bb_upper,
    sma_20 - 2 * std_20                                                     as bb_lower,
    volatility_20,
    100 - 100 / (1 + (avg(gain) over w14) / nullif(avg(loss) over w14, 0))  as rsi_14
from ind
window w14 as (partition by symbol order by open_time rows between 13 preceding and current row)
  );
  