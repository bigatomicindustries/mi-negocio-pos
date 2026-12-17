"use client";
import {usePathname} from "next/navigation";
import {PageHeader,Skeleton} from "./ui";
const pages:Record<string,{title:string;description:string;metrics?:number;label?:string}>={
 "/":{title:"Punto de venta",description:"Resumen de la operación",metrics:4},
 "/ventas":{title:"Nueva venta",description:"Productos y carrito"},
 "/caja":{title:"Caja",description:"Resumen de ventas de hoy"},
 "/historial":{title:"Historial de ventas",description:"Consulta tus ventas registradas"},
 "/historial-cajas":{title:"Historial de cajas",description:"Consulta los turnos de caja"},
 "/enlaces-de-pago":{title:"Enlaces de pago",description:"Consulta los cobros"},
 "/inventario":{title:"Inventario",description:"Productos y existencias",metrics:4,label:"Cargando inventario"},
 "/inventario/conciliaciones":{title:"Conciliaciones de inventario",description:"Consulta las diferencias de inventario"},
 "/compras":{title:"Compras",description:"Registra compras de mercancía y entradas de inventario."},
 "/movimientos":{title:"Movimientos de inventario",description:"Historial de entradas y salidas de mercancía",metrics:3},
 "/transferencias":{title:"Transferencias",description:"Envía mercancía entre las sucursales de tu negocio."},
 "/promociones":{title:"Promociones",description:"Configura descuentos y precios especiales para todas las sucursales del negocio.",metrics:4},
 "/reportes":{title:"Reportes",description:"Consulta los resultados de tu negocio",metrics:4},
 "/crm":{title:"CRM",description:"Gestiona tus contactos y oportunidades",metrics:4},
 "/mi-presupuesto":{title:"Mi Presupuesto",description:"Controla tus ingresos, gastos y metas.",metrics:3},
 "/configuracion":{title:"Configuración",description:"Administra los recursos, accesos y preferencias de tu negocio."},
 "/configuracion/pagos":{title:"Configuración de pagos",description:"Administra tus medios de pago"},
 "/sucursales":{title:"Sucursales",description:"Administra tus sucursales"},
 "/usuarios":{title:"Empleados",description:"Administra los roles y el acceso de los empleados."},
 "/dispositivos":{title:"Dispositivos",description:"Administra tus dispositivos"},
 "/integraciones":{title:"Integraciones",description:"Administra tus conexiones"},
 "/plan":{title:"Plan y uso",description:"Consulta tu suscripción"},
 "/superadmin":{title:"Administración",description:"Panel de administración de la plataforma"}
};
export function PageLoading({path}:{path?:string}){
 const pathname=usePathname(),spec=pages[path||pathname]||{title:"Mi Negocio",description:"Preparando la sección"};
 const count=spec.metrics??0;
 return <main aria-busy="true" data-page-loading="true" className="mx-auto w-full max-w-7xl space-y-4 px-4 py-6 sm:px-6">
  <PageHeader title={spec.title} description={spec.description}/>
  {count>0&&<Skeleton label={spec.label||"Cargando indicadores de "+spec.title} layout="metrics" count={count}/>}
  <Skeleton label={count?"Cargando contenido de "+spec.title:spec.label||"Cargando "+spec.title.toLowerCase()} count={3}/>
 </main>;
}
export default function RouteLoading(){return <PageLoading/>;}
