import VentaWorkspace from "./VentaWorkspace";
import OfflineSales from "./OfflineSales";

export default function VentasPage() {
  const enabled = process.env.NEXT_PUBLIC_SUPABASE_URL === "https://pablbrladwjuczhazsms.supabase.co"
    || process.env.NEXT_PUBLIC_OFFLINE_JOURNAL === "1";
  return <>
    {enabled && <OfflineSales />}
    <VentaWorkspace />
  </>;
}
