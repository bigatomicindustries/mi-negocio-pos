-- Permit removal of an individual catalog photo through the Storage API.
create policy crm_catalogo_foto_eliminar on storage.objects for delete to authenticated
 using (
  bucket_id='crm-catalogo'
  and public.crm_catalogo_foto_permitida(name)
  and coalesce(public.my_trial_end()>now(),true)
  and exists(select 1 from public.crm_acceso_negocios a
    where a.business_id=public.current_business_id() and a.habilitado)
 );
