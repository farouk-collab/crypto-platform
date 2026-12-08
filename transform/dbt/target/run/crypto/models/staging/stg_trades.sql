
  create view "crypto"."analytics"."stg_trades__dbt_tmp"
    
    
  as (
    -- Trades nettoyés (vue). is_buyer_maker = false ⇒ l'acheteur est le preneur (taker buy).
select
    symbol,
    trade_id,
    price,
    qty,
    quote_qty,
    is_buyer_maker,
    trade_time
from "crypto"."raw"."trades"
  );