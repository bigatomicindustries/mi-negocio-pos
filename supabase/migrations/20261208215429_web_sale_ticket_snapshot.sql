-- Persist the sale unit at the time of recording a web sale.
-- Historical rows remain NULL because the original unit cannot be reconstructed.
alter table public.sale_items add column if not exists sale_unit text
  check (sale_unit in ('piece', 'kg'));

grant select (sale_unit) on public.sale_items to authenticated;

create or replace function pos_internal.snapshot_web_sale_item_unit()
returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.sales s
      where s.id = new.sale_id and s.business_id = new.business_id and s.origin = 'web') then
    select p.sale_unit into new.sale_unit
      from public.products p
      where p.id = new.product_id and p.business_id = new.business_id;
  end if;
  return new;
end;
$$;
revoke all on function pos_internal.snapshot_web_sale_item_unit() from public, anon, authenticated;
create trigger snapshot_web_sale_item_unit
before insert on public.sale_items for each row
execute function pos_internal.snapshot_web_sale_item_unit();

notify pgrst, 'reload schema';
