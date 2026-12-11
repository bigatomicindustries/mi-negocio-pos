#!/usr/bin/env bash
set -euo pipefail
[[ "${PGHOST:-}" == "127.0.0.1" && "${PGDATABASE:-}" == "pos_test" ]] || { echo "Only the disposable CI database is supported"; exit 1; }
psql -X -v ON_ERROR_STOP=1 -f sql/test/concurrency_fixture.sql
read -r business branch actor product purchase cash cashier branch2 cash2 < <(psql -X -At -F ' ' -c 'select business_id,branch_id,user_id,product_id,cancel_id,session_id,cashier_id,second_branch_id,second_session_id from pos_test.fixture')
logs=$(mktemp -d)
trap 'rm -rf "$logs"' EXIT
run() {
  local operation="$1" suffix="$2" statement="$3" acting_user="${4:-$actor}"
  psql -X -v ON_ERROR_STOP=1 -v VERBOSITY=verbose >"$logs/$operation-$suffix" 2>&1 <<SQL
BEGIN;
SET LOCAL statement_timeout='15s';
SET LOCAL lock_timeout='10s';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','$acting_user',true);
$statement
SELECT pg_sleep(1);
COMMIT;
SQL
}
race() {
  local operation="$1" error="$2" first="$3" second="$4" second_actor="${5:-$actor}"
  run "$operation" a "$first" & local a=$!
  run "$operation" b "$second" "$second_actor" & local b=$!
  local a_status=0 b_status=0
  wait "$a" || a_status=$?
  wait "$b" || b_status=$?
  if [[ "$a_status" == 0 && "$b_status" != 0 ]]; then grep -Ei "$error" "$logs/$operation-b"
  elif [[ "$b_status" == 0 && "$a_status" != 0 ]]; then grep -Ei "$error" "$logs/$operation-a"
  else cat "$logs/$operation-a" "$logs/$operation-b"; echo "Expected one success and one rejection"; return 1; fi
}
sale="SELECT public.create_pos_sale_with_promotions(jsonb_build_array(jsonb_build_object('product_id','$product','quantity',1)),15,'cash','$branch',15,NULL,NULL,gen_random_uuid());"
race sale 'stock|inventario' "$sale" "$sale" "$cashier"
cancel="SELECT public.cancel_purchase('$purchase');"
race cancellation 'cancelada' "$cancel" "$cancel"
psql -X -v ON_ERROR_STOP=1 <<SQL
DO \$test\$
BEGIN
  ASSERT (SELECT count(*) FROM public.sales WHERE business_id='$business')=1, 'only one sale committed';
  ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id='$branch' AND product_id='$product')=0, 'last unit sold once';
  ASSERT (SELECT status FROM public.purchases WHERE id='$purchase')='cancelled', 'purchase cancelled';
  ASSERT (SELECT count(*) FROM public.inventory_movements WHERE business_id='$business' AND movement_type='purchase_cancel')=1, 'one inventory reversal';
  ASSERT (SELECT count(*) FROM public.cash_movements WHERE cash_session_id='$cash' AND movement_type='income' AND amount=3)=1, 'one cash reversal';
END;
\$test\$;
SQL
purchase_op=$(psql -X -At -c 'select gen_random_uuid()')
buy="SELECT public.register_purchase('QA-race-purchase',NULL,NULL,jsonb_build_array(jsonb_build_object('product_id','$product','quantity',4,'unit_cost',3)),NULL,'$branch','$purchase_op');"
run purchase a "$buy" & a=$!
run purchase b "$buy" & b=$!
wait "$a";wait "$b"
read -r bought item < <(psql -X -At -F ' ' -c "select p.id,i.id from public.purchases p join public.purchase_items i on i.purchase_id=p.id where p.business_id='$business' and p.number='QA-race-purchase'")
return_op=$(psql -X -At -c 'select gen_random_uuid()')
ret="SELECT public.register_purchase_return('QA-race-return','$bought',NULL,jsonb_build_array(jsonb_build_object('purchase_item_id','$item','quantity',2)),NULL,'$branch','$return_op');"
run return a "$ret" & a=$!
run return b "$ret" & b=$!
wait "$a";wait "$b"
psql -X -v ON_ERROR_STOP=1 <<SQL
DO \$test\$
BEGIN
  ASSERT (SELECT count(*) FROM public.purchases WHERE business_id='$business' AND number='QA-race-purchase')=1,'one concurrent purchase';
  ASSERT (SELECT count(*) FROM public.purchase_returns WHERE purchase_id='$bought')=1,'one concurrent return';
  ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id='$branch' AND product_id='$product')=2,'concurrent operations applied once';
END;
\$test\$;
SQL
echo "PASS: concurrent sales, cancellation, purchase and supplier return"

# Two distinct till sessions, different users, same catalog item: both sales succeed independently.
sale1="SELECT public.create_pos_sale_with_promotions(jsonb_build_array(jsonb_build_object('product_id','$product','quantity',1)),15,'cash','$branch',15,NULL,NULL,gen_random_uuid());"
sale2="SELECT public.create_pos_sale_with_promotions(jsonb_build_array(jsonb_build_object('product_id','$product','quantity',1)),15,'cash','$branch2',15,NULL,NULL,gen_random_uuid());"
run branches a "$sale1" & a=$!
run branches b "$sale2" "$cashier" & b=$!
wait "$a";wait "$b"
# Two concurrent deliveries of the same inventory and cash request must apply once.
inv_op=$(psql -X -At -c 'select gen_random_uuid()')
inv="SELECT public.register_web_inventory_movement('$product',3,'QA repeated stock','$branch','$inv_op');"
run inv a "$inv" & a=$!
run inv b "$inv" & b=$!
wait "$a";wait "$b"
cash_op=$(psql -X -At -c 'select gen_random_uuid()')
movement="SELECT public.register_web_cash_movement('$cash2','expense',50,'QA repeated cash','$cash_op');"
run cash a "$movement" "$cashier" & a=$!
run cash b "$movement" "$cashier" & b=$!
wait "$a";wait "$b"
w1="SELECT public.register_web_cash_movement('$cash2','expense',600,'QA withdrawal 1',gen_random_uuid());"
w2="SELECT public.register_web_cash_movement('$cash2','expense',600,'QA withdrawal 2',gen_random_uuid());"
race overdraft 'fondos' "$w1" "$w2" "$cashier"
psql -X -v ON_ERROR_STOP=1 <<SQL
DO \$test\$
BEGIN
 ASSERT (SELECT count(*) FROM public.sales WHERE cash_session_id='$cash')=2,'origin till independent sales';
 ASSERT (SELECT count(*) FROM public.sales WHERE cash_session_id='$cash2' AND user_id='$cashier')=1,'destination till cashier sale';
 ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id='$branch' AND product_id='$product')=4,'inventory replay once';
 ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id='$branch2' AND product_id='$product')=0,'destination stock independent';
 ASSERT (SELECT count(*) FROM public.inventory_movements WHERE reference_id='$inv_op')=1,'one repeated inventory movement';
 ASSERT (SELECT count(*) FROM public.cash_movements WHERE reference_id='$cash_op')=1,'one repeated cash movement';
 ASSERT (SELECT count(*) FROM public.cash_movements WHERE cash_session_id='$cash2' AND amount=600)=1,'one concurrent withdrawal';
END;
\$test\$;
SQL
echo "PASS: independent tills, distinct cashiers, repeated inventory and cash movements, concurrent withdrawal guard"
