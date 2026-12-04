alter table public.crm_catalogo add column iva_tasa smallint not null default 16 check (iva_tasa in (0, 8, 16));
grant insert (iva_tasa), update (iva_tasa) on public.crm_catalogo to authenticated;
