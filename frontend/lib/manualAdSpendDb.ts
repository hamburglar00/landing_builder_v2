import type { SpendSource, SpendRow } from "./manualAdSpend";
import { supabase } from "./supabaseClient";
import { templateChannel } from "./landing/channels";

const page = 250;

export function builderSpendSource(userId: string): SpendSource {
  return {
    scope: userId,
    async load({ channel, currency, from, to }) {
      const rows: SpendRow[] = [];
      const landings: { id: string; name: string }[] = [];
      for (let offset = 0; ; offset += page) {
        const { data, error } = await supabase.from("landings").select("id,name,template:config->>template")
          .eq("user_id", userId).eq("workspace_currency", currency).order("id").range(offset, offset + page - 1);
        if (error || !data) throw Error("landings");
        for (const item of data) if (templateChannel(String(item.template ?? "")) === channel) landings.push({ id: item.id, name: item.name });
        if (data.length < page) break;
      }
      for (let offset = 0; ; offset += page) {
        const { data, error } = await supabase.from("ad_spend_daily").select("id,landing_id,day,campaign,advertiser,currency,amount,exchange_rate,notes,revision")
          .eq("user_id", userId).eq("channel", channel).eq("workspace_currency", currency)
          .gte("day", from).lte("day", to).order("day", { ascending: false }).order("id").range(offset, offset + page - 1);
        if (error || !data) throw Error("spend");
        rows.push(...data as SpendRow[]);
        if (data.length < page) break;
      }
      return { landings, rows };
    },
    async change({ channel, currency }, change) {
      const table = supabase.from("ad_spend_daily");
      const request = change.action === "insert"
        ? table.insert({ ...change.input, user_id: userId, channel, workspace_currency: currency })
        : (change.action === "update" ? table.update({ ...change.input, revision: change.revision + 1 }) : table.delete())
          .eq("id", change.id).eq("revision", change.revision).eq("user_id", userId)
          .eq("channel", channel).eq("workspace_currency", currency);
      const { data, error } = await request.select("id").single();
      if (error || !data) throw Error(error?.code === "23505" ? "duplicate" : "save");
    },
  };
}
