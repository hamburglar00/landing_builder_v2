import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type Notice = { delivery_id: number; lease: string; chat_id: string; landing: string; stage: "signup" | "chat"; phase: "opened" | "recovered"; affected: number };
const json = (status: number, body: object) => Response.json(body, { status });

Deno.serve(async (request) => {
  if (request.method !== "POST") return json(405, { ok: false });
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return json(503, { ok: false });
  const db = createClient(url, key, { auth: { persistSession: false } });
  const input = await request.json().catch(() => null);
  if (typeof input?.cron_secret !== "string" || !input.cron_secret) return json(401, { ok: false });
  const cfg = await db.from("cron_config").select("value").eq("key", "sync_phones_cron_secret").maybeSingle();
  if (cfg.error) return json(503, { ok: false });
  if (cfg.data?.value !== input.cron_secret) return json(401, { ok: false });
  const evaluated = await db.rpc("evaluate_t9_journey_alerts");
  if (evaluated.error) return json(503, { ok: false });
  const bot = await db.from("notification_bot_config").select("telegram_bot_token").eq("id", 1).maybeSingle();
  if (!bot.data?.telegram_bot_token) return json(503, { ok: false });
  const token = bot.data.telegram_bot_token;
  const claimed = await db.rpc("claim_t9_journey_alerts");
  if (claimed.error) return json(503, { ok: false });
  const notices = (claimed.data || []) as Notice[];
  async function deliver(item: Notice) {
    const label = item.stage === "signup" ? "clics sin alta observada" : "ingresos sin chat disponible";
    const text = item.phase === "opened"
      ? `Template 9 · ${item.landing}\n${item.affected} ${label} en la ventana de 30 minutos. Revisá el recorrido de la landing.`
      : `Template 9 · ${item.landing}\nVolvimos a observar ${item.stage === "signup" ? "un alta" : "un chat disponible"}.`;
    try {
      const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: item.chat_id, text }), signal: AbortSignal.timeout(6000),
      });
      const result = await response.json();
      const accepted = response.ok && result.ok === true;
      const patch = accepted ? { sent_at: new Date().toISOString() }
        : response.status === 429
          ? { available_at: new Date(Date.now() + Math.max(60, Number(result.parameters?.retry_after) || 60) * 1000).toISOString() }
          : response.status === 400 || response.status === 403 ? { attempts: 5 } : null;
      if (!patch) return false;
      const updated = await db.from("t9_journey_alert_deliveries").update(patch).eq("id", item.delivery_id).eq("lease_id", item.lease);
      return accepted && !updated.error;
    } catch { return false; } // A timed-out send stays leased until the next retry.
  }
  let sent = 0;
  for (let i = 0; i < notices.length; i += 4) {
    sent += (await Promise.all(notices.slice(i, i + 4).map(deliver))).filter(Boolean).length;
  }
  return json(200, { claimed: notices.length, sent });
});
