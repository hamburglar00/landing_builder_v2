import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(new URL("../frontend/package.json", import.meta.url));
const { PGlite } = require("@electric-sql/pglite");
const db = new PGlite();
const migrations = new URL("../supabase/migrations/", import.meta.url);

try {
  await db.exec(`
    create schema private;
    create role anon;
    create role authenticated;
    create table public.conversions_pixel_configs(
      id integer primary key,
      comment text,
      repeat_purchase_capi_window_days integer
    );
    insert into public.conversions_pixel_configs values (1, 'rolling', 7);
    grant select, insert, update on public.conversions_pixel_configs to authenticated;
  `);
  for (const file of [
    "20261208013953_pixel_purchase_same_calendar_day.sql",
    "20261208035318_validate_pixel_purchase_calendar_timezone.sql",
  ]) {
    await db.exec(readFileSync(new URL(file, migrations), "utf8"));
  }
  await db.exec("set role authenticated");

  const setZone = (id, zone) => db.query(`
    update public.conversions_pixel_configs
    set repeat_purchase_capi_window_days = null, repeat_purchase_capi_calendar_timezone = $2
    where id = $1
  `, [id, zone]);
  const read = async () => (await db.query(
    "select * from public.conversions_pixel_configs where id = 1",
  )).rows[0];
  assert.equal((await read()).repeat_purchase_capi_window_days, 7);
  await assert.rejects(setZone(1, "Invalid/Zone"), { code: "PT422", message: /Zona horaria inválida/ });
  await assert.rejects(db.exec(`
    insert into public.conversions_pixel_configs(id, repeat_purchase_capi_calendar_timezone)
    values (2, '+03:00')
  `), { code: "PT422" });
  await db.exec(`
    insert into public.conversions_pixel_configs(id, repeat_purchase_capi_calendar_timezone)
    values (2, 'america/bogota')
  `);
  await setZone(1, "America/Bogota");

  const saveFromOldTab = (days) => db.query(`
    insert into public.conversions_pixel_configs(id, comment, repeat_purchase_capi_window_days)
    values (1, 'old tab', $1)
    on conflict (id) do update set comment = excluded.comment,
      repeat_purchase_capi_window_days = excluded.repeat_purchase_capi_window_days
  `, [days]);
  await assert.rejects(saveFromOldTab(14), { code: "PT409", message: /Recargá la página/ });
  assert.equal((await read()).comment, "rolling");
  await saveFromOldTab(null);
  assert.equal((await read()).repeat_purchase_capi_calendar_timezone, "America/Bogota");

  await db.exec(`
    update public.conversions_pixel_configs
    set repeat_purchase_capi_calendar_timezone = null, repeat_purchase_capi_window_days = 14
    where id = 1
  `);
  assert.equal((await read()).repeat_purchase_capi_window_days, 14);
} finally {
  await db.close();
}
console.log("PASS calendar timezone validation, legacy tab upserts and switching to a rolling window");
