-- Test-only subset of the CRM schema, copied from crm_1_7.sql and crm_catalog migration.
-- The legacy POS regression snapshot predates CRM. Never apply this fixture to a live database.
CREATE TABLE public.crm_acceso_negocios (
    business_id uuid NOT NULL,
    habilitado boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT crm_acceso_negocios_pkey PRIMARY KEY (business_id)
);
ALTER TABLE public.crm_acceso_negocios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.crm_acceso_negocios FROM PUBLIC, anon, authenticated;

CREATE TABLE public.crm_contactos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    ambito text NOT NULL,
    business_id uuid,
    nombre text,
    apellido text,
    empresa text,
    notas text,
    created_by uuid DEFAULT auth.uid(),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    archivado_at timestamp with time zone,
    direccion text,
    CONSTRAINT crm_contactos_ambito_check CHECK (ambito = ANY (ARRAY['plataforma'::text, 'negocio'::text])),
    CONSTRAINT crm_contactos_ambito_negocio CHECK (ambito = 'plataforma'::text AND business_id IS NULL OR ambito = 'negocio'::text AND business_id IS NOT NULL),
    CONSTRAINT crm_contactos_direccion_longitud CHECK (char_length(direccion) <= 2000),
    CONSTRAINT crm_contactos_identidad CHECK (length(btrim(COALESCE(nombre, ''::text))) > 0 OR length(btrim(COALESCE(empresa, ''::text))) > 0),
    CONSTRAINT crm_contactos_longitudes CHECK (length(COALESCE(nombre, ''::text)) <= 120 AND length(COALESCE(apellido, ''::text)) <= 120 AND length(COALESCE(empresa, ''::text)) <= 180 AND length(COALESCE(notas, ''::text)) <= 4000),
    CONSTRAINT crm_contactos_pkey PRIMARY KEY (id)
);
ALTER TABLE public.crm_contactos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.crm_contactos FROM PUBLIC, anon, authenticated;

CREATE TABLE public.crm_negocio_oportunidades (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    business_id uuid NOT NULL,
    contacto_id uuid NOT NULL,
    titulo text NOT NULL,
    etapa text DEFAULT 'nuevo'::text NOT NULL,
    valor_estimado numeric(14,2) DEFAULT 0 NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT crm_negocio_oportunidades_etapa_check CHECK (etapa = ANY (ARRAY['nuevo'::text, 'contactado'::text, 'propuesta'::text, 'negociacion'::text, 'ganado'::text, 'perdido'::text])),
    CONSTRAINT crm_negocio_oportunidades_pkey PRIMARY KEY (id),
    CONSTRAINT crm_negocio_oportunidades_titulo_check CHECK (length(btrim(titulo)) >= 1 AND length(btrim(titulo)) <= 240),
    CONSTRAINT crm_negocio_oportunidades_valor_estimado_check CHECK (valor_estimado >= 0::numeric)
);
ALTER TABLE public.crm_negocio_oportunidades ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.crm_negocio_oportunidades FROM PUBLIC, anon, authenticated;

create table public.crm_catalogo (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id),
 nombre text not null check(length(trim(nombre)) between 1 and 240),
 tipo text not null check(tipo in ('Producto','Servicio')),
 precio numeric(14,2) not null check(precio >= 0 and precio <> 'NaN'::numeric),
 sku text not null default '', categoria text not null default '', descripcion text not null default '',
 disponibilidad text not null check(disponibilidad in ('Disponible','Sobre pedido','Importación','Sin disponibilidad')),
 campos jsonb not null default '{}' check(jsonb_typeof(campos)='object' and not jsonb_path_exists(campos, '$.* ? (@.type() != "string")')),
 activo boolean not null default true,
 updated_at timestamptz not null default now()
);
alter table public.crm_catalogo enable row level security;
revoke all on public.crm_catalogo from public,anon,authenticated;
alter table public.crm_negocio_oportunidades add column partidas jsonb not null default '[]', add column archivado_at timestamptz;

-- Trial guard dependencies from the real business_trials migration.
create table pos_private.business_trials (
 business_id uuid primary key references public.businesses on delete cascade,
 owner_id uuid unique,
 activated_at timestamptz,
 welcomed_at timestamptz
);

create function pos_private.trial_end(tenant uuid) returns timestamptz language sql stable security definer set search_path='' as $$
 select t.activated_at + interval '720 hours' from pos_private.business_trials t
 where t.business_id=tenant and not exists (
 select from public.subscriptions s join public.plans p on p.id=s.plan_id
 where s.business_id=tenant and p.slug <> 'free' and p.active and s.status in ('active','trialing','past_due'))
$$;
create function public.my_trial_end() returns timestamptz language sql stable security definer set search_path='' as $$
 select pos_private.trial_end(public.current_business_id())
$$;
revoke all on function public.my_trial_end() from public,anon;
grant execute on function public.my_trial_end() to authenticated;
