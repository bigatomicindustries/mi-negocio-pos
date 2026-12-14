import { handle } from "./handler.mjs";
import { pointOrderBody, pointEventBody, VIRTUAL_TERMINAL } from "../../../lib/pointOrders.ts";
Deno.serve(request => handle(request, {
  project: Deno.env.get("SUPABASE_URL"),
  service: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
  token: Deno.env.get("MP_POINT_TEST_ACCESS_TOKEN"),
  pointOrderBody, pointEventBody, terminal: VIRTUAL_TERMINAL
}));
