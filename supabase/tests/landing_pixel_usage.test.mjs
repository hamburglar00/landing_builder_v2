import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";

const { PGlite } = createRequire(new URL("../../frontend/package.json", import.meta.url))("@electric-sql/pglite");
const readMigration = (name) => readFile(new URL(`../migrations/${name}.sql`, import.meta.url), "utf8");
const owner = "10000000-0000-0000-0000-000000000001";
const other = "10000000-0000-0000-0000-000000000002";
const admin = "10000000-0000-0000-0000-000000000003";

test("landing pixel assignments and removal", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const query = async (sql, args = []) => (await db.query(sql, args)).rows;
  const login = (id) => query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  const usage = (id, pixel) => query("select * from get_pixel_landing_usage($1,$2)", [id, pixel]);
  const dropPixel = (id, pixel) => query("delete from conversions_pixel_configs where user_id=$1 and pixel_id=$2", [id, pixel]);
  function checkBlocked(expected) {
    return (err) => {
      assert.equal(err.code, "23503");
      assert.equal(err.message, "pixel_in_use_by_landing");
      assert.deepEqual(JSON.parse(err.detail), expected);
      return true;
    };
  }

  await db.exec(`
    create schema private;
    create schema auth;
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create table auth.users(id uuid primary key);
    create table public.profiles(id uuid primary key references auth.users on delete cascade, role text);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    insert into auth.users values ('${owner}'), ('${other}'), ('${admin}');
    insert into public.profiles values ('${owner}','client'), ('${other}','client'), ('${admin}','admin');
  `);
  for (const name of [
    "20260227100000_landings",
    "20260306120000_add_landing_config_column",
    "20260416100000_conversions_config",
    "20260330160000_conversions_multi_pixel_configs",
    "20260416100002_sync_pixel_trigger",
  ]) await db.exec(await readMigration(name));
  await db.exec(`
    alter table public.landings add column pixel_id text not null default '';
    grant usage on schema public, auth to anon, authenticated, service_role;
    grant select on public.profiles to authenticated, service_role;
    grant select,insert,update,delete on public.landings,public.conversions_config,public.conversions_pixel_configs to authenticated, service_role;
    insert into public.conversions_pixel_configs(user_id,pixel_id,meta_access_token) values
      ('${owner}','111','one'), ('${owner}','222','two'), ('${owner}','333','three'), ('${other}','111','other');
    insert into public.conversions_config(user_id,pixel_id,meta_access_token) values
      ('${owner}','111','legacy'), ('${other}','111','other');
    insert into public.landings(user_id,name,pixel_id,landing_config) values
      ('${owner}','B guardada','111',null),
      ('${owner}','A publicada','222','{"tracking":{"pixelId":"111"}}'),
      ('${owner}','C ambas','111','{"tracking":{"pixelId":"111"}}'),
      ('${other}','Otro cliente','111','{"tracking":{"pixelId":"111"}}');
  `);
  await db.exec(await readMigration("20261205010453_guard_landing_pixel_in_use"));
  await db.exec("set role authenticated");
  await login(owner);
  const original = await usage(owner, "111");

  await t.test("saved or published use blocks deletion and reports each affected landing once", async () => {
    assert.deepEqual(original.map(row => row.name), ["A publicada", "B guardada", "C ambas"]);
    await assert.rejects(dropPixel(owner, "111"), checkBlocked(original));
    await assert.rejects(query("update conversions_pixel_configs set pixel_id='999' where user_id=$1 and pixel_id='111'", [owner]), checkBlocked(original));
    await query("update conversions_pixel_configs set meta_access_token='rotated', pixel_id='111' where user_id=$1 and pixel_id='111'", [owner]);
    assert.equal((await usage(owner, "111")).length, 3);
  });
  await t.test("another customer's same pixel stays isolated; admin sees usage for the selected customer", async () => {
    assert.deepEqual(await usage(other, "111"), []);
    await dropPixel(other, "111"); // denied by RLS
    await login(admin);
    assert.deepEqual(await usage(owner, "111"), original);
    const theirs = await usage(other, "111");
    assert.deepEqual(theirs.map(row => row.name), ["Otro cliente"]);
    await assert.rejects(dropPixel(other, "111"), checkBlocked(theirs));
    await login(owner);
  });
  await t.test("changing default preserves both saved and published choices; deleting a free old pixel preserves the new default", async () => {
    await query("update conversions_config set pixel_id='333',meta_access_token='new-default' where user_id=$1", [owner]);
    assert.deepEqual(await usage(owner, "111"), original);
    assert.deepEqual(await usage(owner, "333"), []);
    await query("update landings set pixel_id='222', landing_config=jsonb_build_object('tracking',jsonb_build_object('pixelId','222')) where user_id=$1", [owner]);
    await dropPixel(owner, "111");
    assert.deepEqual(await query("select pixel_id,meta_access_token from conversions_config where user_id=$1", [owner]),
      [{pixel_id:"333", meta_access_token:"new-default"}]);
  });
  await t.test("a landing saved after a clean preflight blocks deletion until reassigned", async () => {
    assert.deepEqual(await usage(owner, "333"), []);
    const inserted = await query("insert into landings(user_id,name,pixel_id) values ($1,'Nueva','333') returning id,name", [owner]);
    await assert.rejects(dropPixel(owner, "333"), checkBlocked(inserted));
    await query("update landings set pixel_id='987654' where id=$1", [inserted[0].id]); // standalone browser pixel
    await dropPixel(owner, "333");
    assert.deepEqual(await query("select pixel_id,meta_access_token from conversions_config where user_id=$1", [owner]),
      [{pixel_id:"", meta_access_token:""}]);
  });
  await t.test("an unused registration can be removed even if another customer has the same published pixel", async () => {
    await query("insert into conversions_pixel_configs(user_id,pixel_id,meta_access_token) values ($1,'111','new')", [owner]);
    await dropPixel(owner, "111");
    assert.equal((await query("select id from conversions_pixel_configs where user_id=$1 and pixel_id='111'", [owner])).length, 0);
  });
  await t.test("anonymous users cannot call the usage RPC; deleting the owner still cascades", async () => {
    await db.exec("reset role; set role anon");
    await assert.rejects(usage(owner, "222"), (err) => err.code === "42501");
    await db.exec("reset role");
    await query("delete from auth.users where id=$1", [owner]);
    assert.deepEqual(await usage(owner, "222"), []);
    assert.equal((await usage(other, "111")).length, 1);
  });
});
