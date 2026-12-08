
  
    

  create  table "crypto"."analytics"."fct_trade_flow__dbt_tmp"
  
  
    as
  
  (
    -- Flux d'ordres par minute à partir des trades (pression acheteur/vendeur côté preneur).
-- is_buyer_maker = false ⇒ l'acheteur est preneur (taker buy) ; true ⇒ taker sell.
select
    symbol,
    time_bucket('1 minute', trade_time)                              as minute,
    count(*)                                                         as trade_count,
    sum(qty)                                                         as volume,
    sum(case when not is_buyer_maker then qty else 0 end)            as taker_buy_volume,
    sum(case when is_buyer_maker then qty else 0 end)                as taker_sell_volume,
    sum(quote_qty)                                                   as quote_volume
from "crypto"."analytics"."stg_trades"
group by 1, 2
  );
  