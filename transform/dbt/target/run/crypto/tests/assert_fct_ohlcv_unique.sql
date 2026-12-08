
    
    select
      count(*) as failures,
      count(*) != 0 as should_warn,
      count(*) != 0 as should_error
    from (
      
    
  -- Test singulier : chaque (symbole, minute) doit être unique dans fct_ohlcv.
-- Le test échoue si cette requête renvoie au moins une ligne.
select symbol, open_time, count(*) as n
from "crypto"."analytics"."fct_ohlcv"
group by symbol, open_time
having count(*) > 1
  
  
      
    ) dbt_internal_test