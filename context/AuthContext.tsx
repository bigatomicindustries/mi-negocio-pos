"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  ReactNode,
} from "react";

import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { canAccess, type PosModule } from "@/lib/pos-access";

export type RolUsuario =
  | "admin"
  | "manager"
  | "cashier";

export type Perfil = {
  id: string;
  full_name: string;
  role: RolUsuario;
  active: boolean;
};

export type Negocio = {
  id: string;
  name: string;
  slug: string;
  active: boolean;
};

export type Sucursal = {
  id: string;
  name: string;
  code: string | null;
  is_main: boolean;
  active: boolean;
};

type AuthContextType = {
  planSlug: string | null;
  planMaxUsers: number | null;
  canAccessModule: (module: PosModule) => boolean;
  refreshPlan: () => Promise<void>;
  user: User | null;
  perfil: Perfil | null;
  negocio: Negocio | null;

  sucursales: Sucursal[];
  sucursalActiva: Sucursal | null;
  cambiarSucursal: (branchId: string) => void;

cargando: boolean;
cargandoSucursales: boolean;
cerrandoSesion: boolean;

negocioSuspendido: boolean;
puedeOperar: boolean;

  esAdmin: boolean;
  esManager: boolean;
  esCajero: boolean;
  puedeAdministrar: boolean;
  esPlatformAdmin: boolean;

  cerrarSesion: () => Promise<void>;
  actualizarNombre: (nombre: string) => Promise<void>;
};

const AuthContext =
  createContext<AuthContextType | undefined>(
    undefined
  );

export function AuthProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [planSlug, setPlanSlug] = useState<string | null>(null);
  const [planMaxUsers, setPlanMaxUsers] = useState<number | null>(null);
  const planRequest = useRef(0);
  const branchRequest = useRef(0);
  async function refreshPlan() {
    const request = ++planRequest.current;
    const { data, error } = await supabase.rpc("get_my_subscription");
    if (request === planRequest.current) {
      const row = error ? null : data?.[0];
      setPlanSlug(row?.plan_slug ?? null);
      setPlanMaxUsers(typeof row?.max_users === "number" ? row.max_users : null);
    }
  }
  const [user, setUser] =
    useState<User | null>(null);

const userRef = useRef<User | null>(null);

useEffect(() => {
  userRef.current = user;
}, [user]);

  const [perfil, setPerfil] =
    useState<Perfil | null>(null);

  const [negocio, setNegocio] =
    useState<Negocio | null>(null);

const [sucursales, setSucursales] =
  useState<Sucursal[]>([]);

const [sucursalActiva, setSucursalActiva] =
  useState<Sucursal | null>(null);

const [
  cargandoSucursales,
  setCargandoSucursales,
] = useState(false);

  const [cargando, setCargando] =
    useState(true);

    const [cerrandoSesion, setCerrandoSesion] =
  useState(false);

const [
  negocioSuspendido,
  setNegocioSuspendido,
] = useState(false);

const [
  esPlatformAdmin,
  setEsPlatformAdmin,
] = useState(false);

const [
  puedeOperar,
  setPuedeOperar,
] = useState(false);

function limpiarEstado() {
  ++planRequest.current;
  ++branchRequest.current;
  setPlanSlug(null);
  setPlanMaxUsers(null);
  setUser(null);
  setPerfil(null);
  setNegocio(null);

  setSucursales([]);
  setSucursalActiva(null);
  setCargandoSucursales(false);

  setEsPlatformAdmin(false);
  setPuedeOperar(false);
  setNegocioSuspendido(false);
}

async function cargarSucursales(
  businessId: string,
  { background = false }: { background?: boolean } = {}
) {
  const request = ++branchRequest.current;
  try {
    // Returning to the POS must not reset the loading state of every module.
    if (!background) setCargandoSucursales(true);

    const {
      data,
      error,
    } = await supabase.rpc(
      "get_my_branches"
    );

    if (request !== branchRequest.current) return;

    if (error) {
      console.error(
        "No se pudieron cargar las sucursales:",
        error.message
      );

      setSucursales([]);
      setSucursalActiva(null);
      return;
    }

    const disponibles =
      (data ?? []) as Sucursal[];

    // Preserve references when the authorized branches have not changed.
    const sameBranch = (a: Sucursal, b: Sucursal) =>
      a.id === b.id && a.name === b.name && a.code === b.code &&
      a.is_main === b.is_main && a.active === b.active;
    setSucursales(previous =>
      previous.length === disponibles.length &&
      previous.every((branch, index) => sameBranch(branch, disponibles[index]))
        ? previous
        : disponibles
    );

    if (disponibles.length === 0) {
      setSucursalActiva(null);
      return;
    }

    // La selección guardada es solamente una
    // preferencia de interfaz.
    const storageKey =
      `active-branch:${businessId}`;

    const branchGuardada =
      window.localStorage.getItem(
        storageKey
      );

    const guardadaValida =
      disponibles.find(
        (branch) =>
          branch.id === branchGuardada
      );

    const principal =
      disponibles.find(
        (branch) => branch.is_main
      );

    const seleccionada =
      guardadaValida ??
      principal ??
      disponibles[0];

    setSucursalActiva(previous =>
      previous && sameBranch(previous, seleccionada) ? previous : seleccionada
    );

    window.localStorage.setItem(
      storageKey,
      seleccionada.id
    );
  } catch (error) {
    if (request !== branchRequest.current) return;
    console.error(
      "Error inesperado cargando sucursales:",
      error
    );

    setSucursales([]);
    setSucursalActiva(null);
  } finally {
    if (request === branchRequest.current) setCargandoSucursales(false);
  }
}

function cambiarSucursal(
  branchId: string
) {
  if (!negocio?.id) {
    return;
  }

  const nuevaSucursal =
    sucursales.find(
      (branch) => branch.id === branchId
    );

  // No aceptamos una sucursal que no esté
  // entre las devueltas por get_my_branches().
  if (!nuevaSucursal) {
    return;
  }

  setSucursalActiva(nuevaSucursal);

  window.localStorage.setItem(
    `active-branch:${negocio.id}`,
    nuevaSucursal.id
  );
}

  async function validarUsuario(
    usuario: User
  ): Promise<boolean> {
    // 1. Cargar perfil
    const {
      data: perfilData,
      error: perfilError,
    } = await supabase
      .from("profiles")
      .select(
        "id, full_name, role, active, business_id"
      )
      .eq("id", usuario.id)
      .single();

    if (perfilError || !perfilData) {
      console.log(
        "No se pudo cargar el perfil:",
        perfilError?.message
      );

      limpiarEstado();
      return false;
    }

    if (!perfilData.active) {
      limpiarEstado();
      return false;
    }

    const {
  data: platformAdminData,
  error: platformAdminError,
} = await supabase.rpc(
  "is_platform_admin"
);

if (platformAdminError) {
  console.error(
    "No se pudo verificar platform admin:",
    platformAdminError.message
  );
}

setEsPlatformAdmin(
  platformAdminError
    ? false
    : platformAdminData === true
);

    if (!perfilData.business_id) {
      limpiarEstado();
      return false;
    }

    // 2. Cargar exactamente el negocio
    // perteneciente al usuario.
    const {
      data: negocioData,
      error: negocioError,
    } = await supabase
      .from("businesses")
      .select("id, name, slug, active")
      .eq("id", perfilData.business_id)
      .single();

    if (negocioError || !negocioData) {
      console.log(
        "No se pudo cargar el negocio:",
        negocioError?.message
      );

      limpiarEstado();
      return false;
    }

    // 3. Bloquear negocio suspendido
if (!negocioData.active) {
  setNegocioSuspendido(true);

  // Un Platform Admin conserva su sesión para
  // administrar la plataforma aunque su propio
  // negocio esté suspendido.
  if (platformAdminData === true) {
    setUser(usuario);

    setPerfil({
      id: perfilData.id,
      full_name: perfilData.full_name,
      role: perfilData.role as RolUsuario,
      active: perfilData.active,
    });

    setNegocio(
      negocioData as Negocio
    );

    setPuedeOperar(false);

    return true;
  }

  limpiarEstado();
  return false;
}

setNegocioSuspendido(false);

const {
  data: puedeOperarData,
  error: puedeOperarError,
} = await supabase.rpc(
  "has_operational_subscription"
);

if (puedeOperarError) {
  console.error(
    "No se pudo verificar la suscripción:",
    puedeOperarError.message
  );

  setPuedeOperar(false);
} else {
  setPuedeOperar(
    puedeOperarData === true
  );
}

    // 4. SOLO después de validar todo
    // publicamos la sesión dentro de la app.
    setUser(usuario);

    setPerfil({
      id: perfilData.id,
      full_name: perfilData.full_name,
      role: perfilData.role as RolUsuario,
      active: perfilData.active,
    });

setNegocio(
  negocioData as Negocio
);

await Promise.all([refreshPlan(), cargarSucursales(negocioData.id)]);

return true;
  }

  async function revalidarPuedeOperar() {
  const {
    data: puedeOperarData,
    error: puedeOperarError,
  } = await supabase.rpc(
    "has_operational_subscription"
  );

  if (puedeOperarError) {
    console.error(
      "No se pudo revalidar la suscripción:",
      puedeOperarError.message
    );

    return;
  }

  setPuedeOperar(
    puedeOperarData === true
  );
}

  async function cargarUsuario() {
    try {
      setCargando(true);

      const {
        data: { user: usuarioActual },
        error,
      } = await supabase.auth.getUser();

      if (error || !usuarioActual) {
        limpiarEstado();
        return;
      }

      const permitido =
        await validarUsuario(usuarioActual);

      if (!permitido) {
        await supabase.auth.signOut();
        limpiarEstado();
      }
    } finally {
      setCargando(false);
    }
  }

useEffect(() => {
  // Validación inicial al cargar la aplicación.
  void cargarUsuario();

  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange(
    (event, session) => {
      // Inicio de sesión real.
if (event === "SIGNED_IN" && session?.user) {
  // Si esta misma sesión ya está cargada,
  // no volvemos a validar todo el usuario.
  if (userRef.current?.id === session.user.id) {
    return;
  }

  setCargando(true);

  void validarUsuario(session.user).finally(() => {
    setCargando(false);
  });

  return;
}

      if (event === "USER_UPDATED" && session?.user && userRef.current?.id === session.user.id) {
        setUser(session.user);
        return;
      }

      // Cierre de sesión real.
      if (event === "SIGNED_OUT") {
        limpiarEstado();
        setCargando(false);
        return;
      }

      // No hacemos nada en TOKEN_REFRESHED,
      // INITIAL_SESSION, etc.
      //
      // Así evitamos volver a cargar toda la
      // información del usuario simplemente
      // porque Supabase refrescó el token.
    }
  );

  return () => {
    subscription.unsubscribe();
  };
}, []);

useEffect(() => {
  if (!negocio?.id || !user) {
    return;
  }

  const channel = supabase
    .channel(`subscription-${negocio.id}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "subscriptions",
        filter: `business_id=eq.${negocio.id}`,
      },
      () => {
        void revalidarPuedeOperar();
        void refreshPlan();
        void cargarSucursales(negocio.id, { background: true });
      }
    )
    .subscribe();

  const onFocus = () => { void refreshPlan(); void revalidarPuedeOperar(); void cargarSucursales(negocio.id, { background: true }); };
  window.addEventListener("focus", onFocus);
  window.addEventListener("pos-plan-changed", onFocus);
  return () => {
    window.removeEventListener("focus", onFocus);
    window.removeEventListener("pos-plan-changed", onFocus);
    void supabase.removeChannel(channel);
  };
}, [negocio?.id, user?.id]);

// Capture server-derived session metadata once after a validated web sign-in.
useEffect(() => {
  if (!perfil?.id || perfil.id !== user?.id) return;
  void supabase.rpc("record_my_account_access").then(() => {}, () => {});
}, [perfil?.id, user?.id]);

async function actualizarNombre(nombre: string) {
  const id = userRef.current?.id;
  const name = nombre.trim();
  if (!id || !name || Array.from(name).length > 100 || /[\x00-\x1f\x7f]/.test(name)) throw new Error("Escribe un nombre válido de 1 a 100 caracteres.");
  const { data, error } = await supabase.from("profiles").update({ full_name: name }).eq("id", id).select("id, full_name").single();
  if (error || !data || data.id !== id) throw new Error("No se pudo guardar el nombre. Intenta nuevamente.");
  setPerfil(previous => previous?.id === id ? { ...previous, full_name: data.full_name } : previous);
}

async function cerrarSesion() {
  setCerrandoSesion(true);

  try {
    await supabase.auth.signOut({ scope: "local" });
  } finally {
    limpiarEstado();
  }
}

  const esAdmin =
    perfil?.role === "admin";

  const esManager =
    perfil?.role === "manager";

  const esCajero =
    perfil?.role === "cashier";

  const puedeAdministrar =
    esAdmin || esManager;

return (
<AuthContext.Provider
  value={{
    planSlug,
    planMaxUsers,
    canAccessModule: module => canAccess(module, planSlug, perfil?.role),
    refreshPlan,
    user,
    perfil,
    negocio,

    sucursales,
    sucursalActiva,
    cambiarSucursal,

    cargando,
    cargandoSucursales,
    cerrandoSesion,

    negocioSuspendido,
    puedeOperar,

    esAdmin,
    esManager,
    esCajero,
    puedeAdministrar,
    esPlatformAdmin,

    cerrarSesion,
    actualizarNombre,
  }}
>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error(
      "useAuth debe utilizarse dentro de AuthProvider"
    );
  }

  return context;
}