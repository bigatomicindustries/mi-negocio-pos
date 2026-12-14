begin;
set local plpgsql.check_asserts=on;
do $test$
declare definition text:=pg_get_functiondef('public.set_inventory_movement_business_id()'::regprocedure);
begin
 assert position('o.operation_type = ''product''' in definition)>0, 'Mobile initial inventory guard missing';
 assert position('o.operation_type = ''inventory''' in definition)>0, 'Mobile inventory guard missing';
 assert position('public.pos_payment_attempts' in definition)>0, 'Verified Checkout Pro guard missing';
 assert position('s.origin = ''offline_sync''' in definition)>0, 'Offline sale guard missing';
end $test$;
select 'Inventory compatibility guards present' as result;
rollback;
