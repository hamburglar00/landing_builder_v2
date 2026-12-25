import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { recoveredAdPlayers, spendCents, spendPeriod, spendRatio, summarizeSpend, validSpendInput, type SpendRow } from "../lib/manualAdSpend";

const period = spendPeriod({ start: new Date(2026, 0, 1), end: new Date(2026, 0, 2) })!;
const base: SpendRow = { id: "1", landing_id: "A", campaign: "norte", advertiser: "Leo", day: "2026-01-01",
  currency: "USD", amount: 4.05, exchange_rate: 1000.1, notes: "", revision: 1 };
const data = { landings: [{ id: "A", name: "Landing A" }, { id: "B", name: "Landing B" }], rows: [
  base, { ...base, id: "2", landing_id: "B", campaign: "sur", advertiser: "Ana", amount: 120, exchange_rate: 1, currency: "ARS" as const },
  { ...base, id: "3", day: "2026-01-02", campaign: "", amount: 10, exchange_rate: 1 },
  { ...base, id: "4", day: "2025-12-31", campaign: "", amount: 18, exchange_rate: 1 },
  { ...base, id: "5", day: "2026-01-03", amount: 9999 },
] };
const filters = { campaigns: [], unsupported: false };
test("Recuperación exige dos recorridos con carga, cuenta idéntica y orden comprobado", () => {
  const original = { player: "cuenta A", journey: "viaje A", time: 1, first: true };
  const second = { ...original, journey: "viaje B", time: 2 };
  const history = [original, second];
  assert.equal(recoveredAdPlayers(history, [second, second], row => row), 1);
  for (const patch of [{ player: "cuenta B" }, { first: false }, { time: 1 }, { journey: "viaje A" }]) {
    assert.equal(recoveredAdPlayers(history, [{ ...second, ...patch }], row => row), 0);
  }
});
test("El importe se redondea por día, moneda y fila. Se comparan períodos del mismo largo", () => {
  assert.deepEqual(period, { from: "2026-01-01", to: "2026-01-02", previousFrom: "2025-12-30", previousTo: "2025-12-31" });
  assert.equal(spendCents(base), 405041);
  const result = summarizeSpend(data, period, filters);
  assert.equal(result.money, 4180.41);
  assert.equal(result.previousMoney, 18);
  assert.deepEqual(result.advertisers.get("Leo"), { current: 406041, previous: 1800 });
  assert.deepEqual(result.advertisers.get("Ana"), { current: 12000, previous: 0 });
  assert.deepEqual(result.missingDays("A"), []);
  assert.deepEqual(result.missingDays("B"), ["2026-01-02"]);
  assert.deepEqual(summarizeSpend({ ...data, rows: [{...base, amount: 0}] }, period, filters).missingDays("A"), ["2026-01-02"]);
});
test("Un cero declarado cuenta como día registrado, pero no da costo cero con días pendientes", () => {
  const report = summarizeSpend({ ...data, rows: [{ ...base, amount: 0 }, data.rows[3]] }, period, filters);
  assert.equal(report.previousMoney, 18);
  assert.equal(report.current.length, 1);
  assert.deepEqual(report.missingDays("A"), ["2026-01-02"]);
  assert.equal(report.cost(2), null);
  const zero = { ...base, amount: 0 };
  const rows = [zero, { ...zero, day: period.to }];
  const coverage = { ...data, rows };
  assert.equal(summarizeSpend(coverage, period, filters).cost(2), null);
  const single = { ...filters, landingId: "A" };
  const complete = summarizeSpend(coverage, period, single);
  assert.equal(complete.cost(2), 0);
  assert.equal(complete.cost(0), null);
  assert.equal(summarizeSpend({ ...data, rows: [] }, period, single).cost(2), null);
  assert.equal(summarizeSpend(data, period, { ...single, unsupported: true }).cost(2), null);
  assert.equal(summarizeSpend(data, period, filters).cost(3), 4180.41 / 3);
  assert.equal(spendRatio(report.money, 0), null);
  assert.equal(spendRatio(100, report.denominator()), null);
});
test("El desglose y el detalle distinguen homónimos sin alterar el texto de edición", () => {
  const report = summarizeSpend({ ...data, rows: [base, { ...base, id: "2", advertiserLabel: "Leo · 2" }] }, period, filters);
  assert.equal(report.advertisers.size, 2);
  assert.equal(report.advertisers.get("Leo · 2")?.current, spendCents(base));
  assert.equal(report.current[1].advertiser, "Leo");
});
test("ROAS por landing y campaña nunca reutiliza el importe global", () => {
  const report = summarizeSpend(data, period, filters);
  assert.equal(report.denominator({ landing: "Landing A" }), 4060.41);
  assert.equal(report.denominator({ campaign: "norte" }), 4050.41);
  assert.equal(spendRatio(600, report.denominator({ campaign: "sur" })), 5);
  assert.equal(spendRatio(0, report.denominator({ campaign: "sur" })), 0);
  assert.equal(spendRatio(600, report.denominator({ campaign: "Sin campaña" })), null);
  assert.equal(spendRatio(130, report.denominator({ landing: "Otra" })), null);
  assert.equal(summarizeSpend(data, period, { ...filters, campaigns: ["sur"], landingId: "A" }).money, 0);
  assert.equal(summarizeSpend(data, period, { ...filters, landingId: "B" }).money, 120);
  assert.equal(summarizeSpend(data, period, { ...filters, landingName: "Landing A" }).money, 4060.41);
  assert.equal(summarizeSpend(data, period, { ...filters, unsupported: true }).denominator(), 0);
});
test("Valida importes, fecha, moneda y cotización sin conversiones implícitas", () => {
  assert.ok(validSpendInput(base, "ARS"));
  for (const patch of [{ day: "2026-02-29" }, { exchange_rate: 0 }, { amount: -1 }, { amount: NaN }, { amount: .001 },
    { currency: "PYG" as const }, { currency: "ARS" as const }, { notes: "a".repeat(501) }]) {
    assert.equal(validSpendInput({ ...base, ...patch }, "ARS"), false);
  }
});
test("El acceso de Builder a inversión exige titularidad, canal y moneda. Otra cuenta no puede leer, editar ni eliminar", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema auth; create role authenticated; create role anon;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql as $$ select current_setting('app.actor')::uuid $$;
      create table public.landings(id uuid primary key, user_id uuid, workspace_currency text, config jsonb);
      grant usage on schema auth to authenticated; grant select on public.landings to authenticated;
      insert into auth.users values('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
      insert into public.landings select id,id,'ARS','{"template":"template9"}' from auth.users;`);
    await db.exec(await readFile(new URL("../../supabase/migrations/20261224213000_manual_ad_spend.sql", import.meta.url), "utf8"));
    await db.exec("set role authenticated; set app.actor = '00000000-0000-4000-8000-000000000001';");
    const insert = `insert into public.ad_spend_daily(user_id,landing_id,workspace_currency,channel,day,currency,amount,exchange_rate)
      values(auth.uid(),auth.uid(),'ARS','atrio','2026-12-01','USD',20,1000)`;
    await db.exec(insert);
    await assert.rejects(db.exec(insert), /duplicate/);
    await assert.rejects(db.exec(insert.replace("'atrio'", "'whatsapp'")), /row-level security/);
    await assert.rejects(db.exec(insert.replace("'ARS'", "'PYG'")), /row-level security/);
    await db.exec("update public.ad_spend_daily set amount=25, revision=2; set app.actor = '00000000-0000-4000-8000-000000000002';");
    await assert.rejects(db.exec(insert.replace(",auth.uid(),", ",'00000000-0000-4000-8000-000000000001',")), /row-level security/);
    await db.exec("update public.ad_spend_daily set amount=300; delete from public.ad_spend_daily;");
    assert.deepEqual((await db.query("select * from public.ad_spend_daily")).rows, []);
    await db.exec("set app.actor = '00000000-0000-4000-8000-000000000001';");
    assert.deepEqual((await db.query("select amount::int,revision from public.ad_spend_daily")).rows, [{ amount: 25, revision: 2 }]);
  } finally { await db.close(); }
});
