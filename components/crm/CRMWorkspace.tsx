"use client";
import Link from "next/link";
export type CRMSection="resumen"|"contactos"|"oportunidades"|"catalogo"|"actividades";
const tabs:{id:CRMSection;label:string;icon:string;title:string}[]=[
 {id:"resumen",label:"Resumen",icon:"M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",title:"Resumen comercial"},
 {id:"oportunidades",label:"Oportunidades",icon:"M4 4h16v16H4z M9 4v16 M15 4v16",title:"Oportunidades"},
 {id:"contactos",label:"Contactos",icon:"M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M20 21v-2a4 4 0 0 0-3-4 M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M16 3a4 4 0 0 1 0 8",title:"Contactos"},
 {id:"actividades",label:"Actividades",icon:"M5 5h14v16H5z M9 3v4 M15 3v4 M5 10h14 M9 15l2 2 4-4",title:"Actividades"},
 {id:"catalogo",label:"Catálogo",icon:"M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10",title:"Catálogo"},
];
export default function CRMWorkspace({basePath,section,children,subtitle}:{basePath:string;section:CRMSection;children:React.ReactNode;subtitle:string}){
 const active=tabs.find(tab=>tab.id===section);
 const compact=basePath==="/crm";
 const navigation=<nav aria-label="Secciones del CRM" className={"crm-tabs flex max-w-full gap-1 overflow-x-auto "+(compact?"w-max flex-none":"border-b border-slate-200")}>{tabs.filter(tab=>tab.id!=="actividades"||basePath==="/crm").map(tab=><Link key={tab.id} href={basePath+"?seccion="+tab.id} aria-current={section===tab.id?"page":undefined} className="crm-tab inline-flex shrink-0 items-center gap-2 whitespace-nowrap px-3 py-2.5 text-sm font-semibold"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={tab.icon}/></svg>{tab.label}</Link>)}</nav>;
 return <main className="crm-workspace mx-auto w-full max-w-[1680px] space-y-5 px-4 py-5 md:px-6 lg:px-8">
  {compact?<header className="crm-page-heading flex min-w-0 flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-slate-200 pb-3">
   <div className="min-w-0 flex-[1_1_17rem]"><h1 className="font-semibold tracking-tight text-slate-900">{active?.title??"Relaciones comerciales"}</h1><p className="mt-1 text-sm text-slate-600">{subtitle}</p></div>
   {navigation}
  </header>:<>
  <header className="min-w-0"><h1 className="font-semibold tracking-tight text-slate-900">{active?.title??"Relaciones comerciales"}</h1><p className="mt-1 text-sm text-slate-600">{subtitle}</p></header>
   {navigation}
  </>}
  {children}
 </main>;
}
