
    
    select
      count(*) as failures,
      count(*) != 0 as should_warn,
      count(*) != 0 as should_error
    from (
      
    
  
    
    



select minute
from "crypto"."analytics"."fct_trade_flow"
where minute is null



  
  
      
    ) dbt_internal_test