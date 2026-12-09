-- Receipt preferences, tenant isolation and immutable sale-time snapshots.
create table public.business_receipt_settings (
 business_id uuid primary key references public.businesses(id) on delete cascade,
 commercial_name text not null default '' check (char_length(commercial_name)<=120),
 legal_name text not null default '' check (char_length(legal_name)<=180),
 rfc text not null default '' check (char_length(rfc)<=13),
 address text not null default '' check (char_length(address)<=500),
 phone text not null default '' check (char_length(phone)<=60),
 email text not null default '' check (char_length(email)<=180),
 website text not null default '' check (char_length(website)<=250),
 footer_message text not null default '¡Gracias por su compra!' check (char_length(footer_message)<=240),
 policies text not null default '' check (char_length(policies)<=500),
 show_branch boolean not null default true,
 show_cashier boolean not null default true,
 paper_mm integer not null default 80 check (paper_mm in (58,80))
);
create table public.branch_receipt_settings (
 branch_id uuid primary key references public.branches(id) on delete cascade,
 address text not null default '' check (char_length(address)<=500),
 phone text not null default '' check (char_length(phone)<=60)
);
alter table public.business_receipt_settings enable row level security;
alter table public.branch_receipt_settings enable row level security;
revoke all on public.business_receipt_settings, public.branch_receipt_settings from public, anon, authenticated;
grant select, insert, update on public.business_receipt_settings, public.branch_receipt_settings to authenticated;
create policy receipt_business_admin on public.business_receipt_settings for all to authenticated
 using (business_id = (select public.current_business_id()) and exists (select 1 from public.profiles p where p.id=(select auth.uid()) and p.active and p.role in ('admin','manager')))
 with check (business_id = (select public.current_business_id()) and exists (select 1 from public.profiles p where p.id=(select auth.uid()) and p.active and p.role in ('admin','manager')));
create policy receipt_branch_admin on public.branch_receipt_settings for all to authenticated
 using (public.has_branch_history_access(branch_id) and exists (select 1 from public.profiles p where p.id=(select auth.uid()) and p.active and p.role in ('admin','manager')))
 with check (public.has_branch_history_access(branch_id) and exists (select 1 from public.profiles p where p.id=(select auth.uid()) and p.active and p.role in ('admin','manager')));
alter table public.sales add column receipt_snapshot jsonb;
create function pos_private.capture_receipt_snapshot() returns trigger language plpgsql security definer set search_path = '' as $$
declare config public.business_receipt_settings%rowtype;
 branch_config public.branch_receipt_settings%rowtype;
 business_name text; branch_name text; cashier_name text;
begin
 if TG_OP = 'UPDATE' then
   if new.receipt_snapshot is distinct from old.receipt_snapshot then raise exception 'No se puede modificar el ticket histórico'; end if;
   return new;
 end if;
 select b.name into business_name from public.businesses b where b.id=new.business_id;
 select s.name into branch_name from public.branches s where s.id=new.branch_id and s.business_id=new.business_id;
 select p.full_name into cashier_name from public.profiles p where p.id=new.user_id and p.business_id=new.business_id;
 select * into config from public.business_receipt_settings where business_id=new.business_id;
 if branch_name is not null then select * into branch_config from public.branch_receipt_settings where branch_id=new.branch_id; end if;
 new.receipt_snapshot := jsonb_build_object(
 'commercial_name',coalesce(nullif(btrim(config.commercial_name),''),business_name,''),
 'legal_name',coalesce(config.legal_name,''),'rfc',coalesce(config.rfc,''),
 'address',coalesce(nullif(btrim(branch_config.address),''),config.address,''),
 'phone',coalesce(nullif(btrim(branch_config.phone),''),config.phone,''),
 'email',coalesce(config.email,''),'website',coalesce(config.website,''),
 'footer_message',coalesce(config.footer_message,'¡Gracias por su compra!'),
 'policies',coalesce(config.policies,''),'show_branch',coalesce(config.show_branch,true),
 'show_cashier',coalesce(config.show_cashier,true),'paper_mm',coalesce(config.paper_mm,80),
 'branch_name',coalesce(branch_name,''),'cashier_name',coalesce(cashier_name,''));
 return new;
end $$;
revoke all on function pos_private.capture_receipt_snapshot() from public, anon, authenticated;
create trigger receipt_snapshot_on_sale before insert or update of receipt_snapshot on public.sales for each row execute function pos_private.capture_receipt_snapshot();
