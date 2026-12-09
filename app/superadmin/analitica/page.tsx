"use client";
import {useEffect} from "react";
import {useRouter} from "next/navigation";
import {useAuth} from "@/context/AuthContext";
import ExecutiveDashboard from "@/components/superadmin/ExecutiveDashboard";
export default function AnalyticsPage(){
  const router=useRouter();const {cargando,esPlatformAdmin}=useAuth();
  useEffect(()=>{if(!cargando&&!esPlatformAdmin)router.replace("/");},[cargando,esPlatformAdmin,router]);
  if(cargando||!esPlatformAdmin)return null;
  return <main className="min-h-screen bg-slate-50 px-4 py-6 sm:px-6"><div className="mx-auto max-w-7xl"><h1 className="text-2xl font-bold text-slate-900">Analítica</h1><p className="mt-1 text-sm text-slate-500">Comprende la evolución de MyBusiness.</p><ExecutiveDashboard mode="analytics"/></div></main>;
}
