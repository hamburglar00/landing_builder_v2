import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { workspaceCapiEnabled } from "../conversions/workspace_capi.ts";
import { submitTestEvent } from "./submit_test_event.ts";
import {
  buildFakeConversionRow,
  buildMetaRequest,
  type ConversionRow,
  type ConversionsConfig,
  type MetaEventName,
  generateEventId,
  hasPreviousSuccessfulPurchases,
} from "../conversions/shared.ts";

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

interface TestRequestBody {
  event: MetaEventName;
  test_event_code: string;
}

async function loadConfigByUserId(db: SupabaseClient, userId: string): Promise<ConversionsConfig | null> {
  const { data, error } = await db
    .from("conversions_config")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) return null;
  return data as unknown as ConversionsConfig;
}

async function pickRandomConversionRowByUser(
  db: SupabaseClient,
  userId: string,
): Promise<ConversionRow | null> {
  const { data, error } = await db
    .from("conversions")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error || !data || data.length === 0) return null;
  const idx = Math.floor(Math.random() * data.length);
  return data[idx] as unknown as ConversionRow;
}

function deriveEventIdentity(row: ConversionRow, event: MetaEventName): { id: string; time: number } {
  const nowSec = Math.floor(Date.now() / 1000);
  if (event === "Contact") {
    const id = row.contact_event_id || generateEventId();
    const time = row.contact_event_time ?? nowSec;
    return { id, time };
  }
  if (event === "Lead") {
    const id = row.lead_event_id || generateEventId();
    const time = row.lead_event_time ?? nowSec;
    return { id, time };
  }
  const id = row.purchase_event_id || generateEventId();
  const time = row.purchase_event_time ?? nowSec;
  return { id, time };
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

  let body: TestRequestBody;
  try {
    body = (await req.json()) as TestRequestBody;
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }

  const event = body.event;
  const testCode = (body.test_event_code || "").trim();
  if (!event || !["Contact", "Lead", "Purchase"].includes(event)) {
    return jsonResponse({ error: "Invalid event type" }, 400);
  }
  if (!testCode) {
    return jsonResponse({ error: "test_event_code is required" }, 400);
  }

  const config = await loadConfigByUserId(db, userId);
  if (!config || !config.pixel_id || !config.meta_access_token) {
    return jsonResponse({ error: "No hay configuracion valida de Meta CAPI (conversions_config)" }, 400);
  }

  let row: ConversionRow | null = await pickRandomConversionRowByUser(db, userId);
  let usedFake = false;
  if (!row) {
    row = buildFakeConversionRow(event);
    row.user_id = userId;
    usedFake = true;
  }

  if (!workspaceCapiEnabled(config, row.currency)) {
    return jsonResponse({ error: "El envío CAPI está desactivado para este workspace.", error_code: "workspace_capi_disabled" }, 409);
  }
  const identity = deriveEventIdentity(row, event);

  let customData: Record<string, unknown> | undefined;
  if (event === "Purchase") {
    const isRepeat = !usedFake && (await hasPreviousSuccessfulPurchases(db, row.user_id, row.phone));
    customData = {
      currency: config.meta_currency,
      value: row.valor || 0,
      purchase_type: isRepeat ? "repeat" : "first",
    };
  }

  const metaReq = await buildMetaRequest(config, row, event, identity.id, identity.time, customData, testCode);

  const result = await submitTestEvent(metaReq);
  return jsonResponse({
    event,
    sampleRowSource: usedFake ? "fake" : "real",
    ...result,
  }, result.ok ? 200 : 500);
});
