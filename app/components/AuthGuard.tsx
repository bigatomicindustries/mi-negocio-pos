"use client";
import {ReactNode,useEffect,useState} from "react";
import {useRouter} from "next/navigation";
import {supabase} from "../../lib/supabase";
import RouteLoading from "./RouteLoading";
// The private shell persists across routes. Auth events remain authoritative.
export default function AuthGuard({children}:{children:ReactNode}){
 const router=useRouter();
 const [session,setSession]=useState<"checking"|"authenticated"|"anonymous">("checking");
 useEffect(()=>{
  let live=true, revision=0;
  const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,current)=>{
   revision++;
   if(live)setSession(current?"authenticated":"anonymous");
  });
  const request=revision;
  void supabase.auth.getSession().then(({data,error})=>{
   if(live&&request===revision)setSession(!error&&data.session?"authenticated":"anonymous");
  },()=>{if(live&&request===revision)setSession("anonymous");});
  return()=>{live=false;subscription.unsubscribe();};
 },[]);
 useEffect(()=>{if(session==="anonymous")router.replace("/login");},[session,router]);
 if(session==="checking")return <RouteLoading/>;
 if(session!=="authenticated")return null;
 return <>{children}</>;
}
