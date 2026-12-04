alter table public.crm_actividades
  add column titulo text check (titulo is null or char_length(btrim(titulo)) between 1 and 240),
  add column fecha_seguimiento date,
  add column medio_seguimiento text check (medio_seguimiento is null or medio_seguimiento in ('whatsapp','llamada','correo','reunion','otro'));
alter table public.crm_actividades drop constraint crm_actividades_tipo_check,
  add constraint crm_actividades_tipo_check check (tipo in ('llamada','whatsapp','correo','reunion','nota','otro','seguimiento')),
  add constraint crm_actividades_seguimiento_check check (
    (tipo = 'seguimiento' and fecha_seguimiento is not null and titulo is not null)
    or (tipo <> 'seguimiento' and fecha_seguimiento is null and medio_seguimiento is null)
  );
grant insert (titulo,fecha_seguimiento,medio_seguimiento) on public.crm_actividades to authenticated;

create or replace view public.crm_prospectos_historial with (security_invoker = true) as
select m.principal_id,m.principal_fuente,p.id,p.fuente,'registro'::text as tipo,
  (case when p.fuente='demo' then 'Solicitud de demostración desde la landing.' else 'Registro desde el formulario completo.' end)
  || (case when nullif(btrim(p.comentarios),'') is not null then E'\n'||p.comentarios else '' end) as detalle,
  p.created_at,'registro'::text as clase,null::text as titulo,null::date as fecha_seguimiento,null::text as medio_seguimiento
from public.crm_prospectos_miembros m join public.crm_prospectos p on p.id=m.id and p.fuente=m.fuente
union all
select m.principal_id,m.principal_fuente,a.id,m.fuente,a.tipo,a.detalle,a.created_at,'actividad'::text,
  a.titulo,a.fecha_seguimiento,a.medio_seguimiento
from public.crm_prospectos_miembros m join public.crm_actividades a on
  (m.fuente='demo' and a.demo_request_id=m.id) or (m.fuente='lead' and a.lead_id=m.id);

create function public.crm_guardar_actividad_prospecto(p_fuente text,p_id uuid,p_estado text,p_notas text,p_prioridad text,
  p_proximo_contacto date,p_updated_at timestamptz,p_tipo text,p_titulo text,p_detalle text,p_medio text)
returns timestamptz language plpgsql security invoker set search_path='' as $$
declare v_updated_at timestamptz;
begin
  if auth.uid() is null or not public.is_platform_admin() then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  if p_tipo is not null then
    if p_tipo not in ('nota','llamada','whatsapp','correo','reunion','otro','seguimiento') then
      raise exception 'Tipo de actividad inválido' using errcode='22023';
    end if;
    if p_tipo='seguimiento' and (p_proximo_contacto is null or nullif(btrim(p_titulo),'') is null) then
      raise exception 'Indica el título y la fecha del seguimiento' using errcode='22023';
    end if;
  end if;
  perform public.crm_actualizar_prospecto_v1_1(p_fuente,p_id,p_estado,p_notas,p_prioridad,p_proximo_contacto,p_updated_at);
  if p_tipo is not null then
    insert into public.crm_actividades(demo_request_id,lead_id,tipo,titulo,detalle,fecha_seguimiento,medio_seguimiento)
    values(case when p_fuente='demo' then p_id end,case when p_fuente='lead' then p_id end,p_tipo,nullif(btrim(p_titulo),''),
      btrim(p_detalle),case when p_tipo='seguimiento' then p_proximo_contacto end,case when p_tipo='seguimiento' then nullif(p_medio,'') end);
  end if;
  if p_fuente='demo' then select updated_at into v_updated_at from public.demo_requests where id=p_id;
  else select updated_at into v_updated_at from public.leads where id=p_id; end if;
  return v_updated_at;
end;
$$;
revoke all on function public.crm_guardar_actividad_prospecto(text,uuid,text,text,text,date,timestamptz,text,text,text,text) from public,anon;
grant execute on function public.crm_guardar_actividad_prospecto(text,uuid,text,text,text,date,timestamptz,text,text,text,text) to authenticated;
