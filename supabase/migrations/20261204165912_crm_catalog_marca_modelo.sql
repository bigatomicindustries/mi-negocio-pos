alter table public.crm_catalogo add column if not exists marca text not null default '', add column if not exists modelo text not null default '';
grant insert (marca, modelo), update (marca, modelo) on public.crm_catalogo to authenticated;
