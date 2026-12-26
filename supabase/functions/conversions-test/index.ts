import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { handleTestEvent } from "./submit_test_event.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const url = new URL(req.url);
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? url.origin.replace(/\/functions\/v1.*$/, "");
  const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const db = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false } });

  const authHeader = req.headers.get("authorization") ?? req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return jsonResponse({ error: "Missing authorization header" }, 401);
  }

  const { data: userData, error: userErr } = await db.auth.getUser(token);
  const userId = userData.user?.id ?? "";
  if (userErr || !userId) {
    return jsonResponse({ error: "Invalid JWT" }, 401);
  }

  const result = await handleTestEvent(req, db, userId);
  return jsonResponse(result.body, result.status);
});
