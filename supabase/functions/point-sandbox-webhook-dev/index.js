import { handlePointSandboxWebhook } from "./handler.mjs";
Deno.serve(req=>handlePointSandboxWebhook(req,{
  projectUrl:Deno.env.get("SUPABASE_URL"),
  secret:Deno.env.get("MP_POINT_TEST_WEBHOOK_SECRET"),
  token:Deno.env.get("MP_POINT_TEST_ACCESS_TOKEN")
}));
