-- Web sale retries use the existing sales.client_operation_id unique index.
-- The private receipt stores the exact request and original RPC response.
create schema if not exists pos_internal;
revoke all on schema pos_internal from public, anon, authenticated;

create table pos_internal.web_sale_operations (
  business_id uuid not null,
  client_operation_id uuid not null,
  user_id uuid not null,
  branch_id uuid not null,
  request jsonb not null,
  response jsonb not null,
  primary key (business_id, client_operation_id)
);
alter table pos_internal.web_sale_operations enable row level security;
revoke all on table pos_internal.web_sale_operations from public, anon, authenticated;

create function pos_internal.create_web_sale(
  p_client_operation_id uuid, p_items jsonb, p_paid_amount numeric,
  p_payment_method text, p_branch_id uuid, p_expected_total numeric,
  p_manual_kind text, p_manual_value numeric, p_promotions boolean
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_business uuid;
  v_user uuid := auth.uid();
  v_request jsonb;
  v_result jsonb;
  v_saved pos_internal.web_sale_operations%rowtype;
  v_created_at timestamptz;
begin
  if v_user is null or public.is_active_user() is not true then
    raise exception 'Usuario no autenticado o sin autorización';
  end if;
  v_business := public.current_business_id();
  if v_business is null or p_branch_id is null
     or public.has_branch_access(p_branch_id) is not true
     or not exists (select 1 from public.branches
       where id = p_branch_id and business_id = v_business) then
    raise exception 'No tienes acceso a esta sucursal';
  end if;
  if p_client_operation_id is null then
    raise exception 'El identificador de operación es obligatorio';
  end if;

  v_request := jsonb_build_object('items', p_items, 'paid_amount', p_paid_amount,
    'payment_method', p_payment_method, 'branch_id', p_branch_id,
    'expected_total', p_expected_total, 'manual_kind', p_manual_kind,
    'manual_value', p_manual_value, 'promotions', p_promotions);

  -- Same business/operation serializes across both web RPCs; lock is transactional.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'web-sale:' || v_business::text || ':' || p_client_operation_id::text, 0));
  select * into v_saved from pos_internal.web_sale_operations
    where business_id = v_business and client_operation_id = p_client_operation_id;
  if found then
    if v_saved.user_id is distinct from v_user
       or v_saved.branch_id is distinct from p_branch_id
       or v_saved.request is distinct from v_request then
      raise exception using errcode = '23505', message = 'La operación ya existe con otros datos';
    end if;
    return v_saved.response;
  end if;

  -- An operation from mobile/offline or another writer must never be reused.
  if exists (select 1 from public.sales
      where business_id = v_business and client_operation_id = p_client_operation_id) then
    raise exception using errcode = '23505', message = 'El identificador ya pertenece a otra venta';
  end if;

  -- The original functions validate subscription, open cash register, stock,
  -- prices and discounts. Only a known rolled-back new sale is safe to edit.
  begin
    if p_promotions then
      v_result := public.create_pos_sale_with_promotions(p_items, p_paid_amount,
        p_payment_method, p_branch_id, p_expected_total, p_manual_kind, p_manual_value);
    else
      v_result := public.create_sale(p_items, p_paid_amount, p_payment_method, p_branch_id);
    end if;
  exception when raise_exception then
    raise exception using errcode = 'P0001', message = SQLERRM,
      detail = 'POS_WEB_SALE_REJECTED';
  end;

  update public.sales set client_operation_id = p_client_operation_id
    where id = (v_result->>'sale_id')::uuid and business_id = v_business
      and branch_id = p_branch_id and user_id = v_user and origin = 'web'
      and client_operation_id is null
    returning created_at into v_created_at;
  if not found then
    raise exception 'No se pudo asociar la venta a la operación';
  end if;
  v_result := v_result || jsonb_build_object('created_at', v_created_at);
  insert into pos_internal.web_sale_operations
    (business_id, client_operation_id, user_id, branch_id, request, response)
    values (v_business, p_client_operation_id, v_user, p_branch_id, v_request, v_result);
  return v_result;
end;
$$;
revoke all on function pos_internal.create_web_sale(uuid,jsonb,numeric,text,uuid,numeric,text,numeric,boolean)
  from public, anon, authenticated;

-- Required UUID overloads preserve legacy clients during the rollout.
create function public.create_pos_sale_with_promotions(
  p_items jsonb, p_paid_amount numeric, p_payment_method text, p_branch_id uuid,
  p_expected_total numeric, p_manual_kind text, p_manual_value numeric,
  p_client_operation_id uuid
) returns jsonb language sql security definer set search_path = ''
as $$
  select pos_internal.create_web_sale(p_client_operation_id, p_items, p_paid_amount,
    p_payment_method, p_branch_id, p_expected_total, p_manual_kind, p_manual_value, true)
$$;
revoke all on function public.create_pos_sale_with_promotions(jsonb,numeric,text,uuid,numeric,text,numeric,uuid)
  from public, anon, authenticated;
grant execute on function public.create_pos_sale_with_promotions(jsonb,numeric,text,uuid,numeric,text,numeric,uuid)
  to authenticated, service_role;

create function public.create_sale(
  p_items jsonb, p_paid_amount numeric, p_payment_method text, p_branch_id uuid,
  p_client_operation_id uuid
) returns jsonb language sql security definer set search_path = ''
as $$
  select pos_internal.create_web_sale(p_client_operation_id, p_items, p_paid_amount,
    p_payment_method, p_branch_id, null, null, null, false)
$$;
revoke all on function public.create_sale(jsonb,numeric,text,uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.create_sale(jsonb,numeric,text,uuid,uuid)
  to authenticated, service_role;

notify pgrst, 'reload schema';
