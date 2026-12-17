import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const owner = "10000000-0000-0000-0000-000000000001";
const otherOwner = "20000000-0000-0000-0000-000000000002";
const signature = "public.purchase_account_history(uuid,text,integer,text,text)";
const readMigration = (name: string) => readFile(new URL("../../supabase/migrations/" + name, import.meta.url), "utf8");
let db: PGlite;

before(async () => {
  db = new PGlite();
  await db.exec(`
    create schema private;
    create role anon;
    create role authenticated;
    create role service_role;
    create table public.conversions (
      id uuid primary key default gen_random_uuid(),
      seq int not null,
      user_id uuid not null,
      currency text,
      phone text,
      purchase_player_username text,
      purchase_gerencia_id integer,
      estado text,
      purchase_event_id text default '',
      purchase_starts_legacy_journey boolean,
      lead_gerencia_id integer,
      assigned_gerencia_id integer,
      contact_event_id text default '',
      contact_payload_raw text default '',
      promo_code text default ''
    );
    create index idx_conversions_purchase_player_username
      on public.conversions (user_id,purchase_player_username) where purchase_player_username <> '';
    create index idx_conversions_phone
      on public.conversions (phone) where phone <> '';
    create index conversions_purchase_ingest_recovery_idx
      on public.conversions (user_id,purchase_event_id) include (id) where estado = 'purchase';
    insert into public.conversions
      (seq,user_id,currency,phone,purchase_player_username,purchase_gerencia_id,estado)
    values
      (1,'${owner}','ARS','123','ana',7,'purchase'),
      (2,'${owner}','ARS','999','ana',7,'purchase'),
      (3,'${owner}','ARS','123','',7,'purchase'),
      (4,'${owner}','ARS','123','  ',7,'purchase'),
      (5,'${owner}','ARS','123','+1 23',7,'purchase'),
      (6,'${owner}','ARS','123','123',7,'purchase'),
      (7,'${owner}','ARS','999','123',7,'purchase'),
      (8,'${owner}','ARS','123','luis',7,'purchase'),
      (9,'${owner}','ARS','123','ana',8,'purchase'),
      (10,'${owner}','USD','123','ana',7,'purchase'),
      (11,'${owner}','ARS','123','ana',7,'lead'),
      (12,'${otherOwner}','ARS','123','ana',7,'purchase'),
      (13,'${owner}','ARS','123',null,7,'purchase'),
      (14,'${owner}','ARS',null,'123',7,'purchase'),
      (15,'${owner}',null,'123','ana',7,'purchase'),
      (16,'${owner}','ARS','','',7,'purchase');
  `);
  await db.exec(await readMigration("20261205043657_classify_purchases_by_promotion_journey.sql"));
});

after(async () => db?.close());

test("the optimized purchase history preserves the original matches, multiplicity and grants", async () => {
  const cases = `
    select u.owner, a.agency, c.currency, p.phone, n.login,
      array(select seq from public.purchase_account_history(u.owner,c.currency,a.agency,p.phone,n.login)
        order by seq) as matches
    from (values ('${owner}'::uuid),('${otherOwner}'::uuid),(null::uuid)) u(owner)
    cross join (values (7),(8),(0),(-1),(null::int)) a(agency)
    cross join (values ('ARS'),(' ars '),('USD'),(''),(null::text)) c(currency)
    cross join (values ('123'),('+1 23'),('999'),(''),(null::text)) p(phone)
    cross join (values ('ana'),(' ana '),('123'),('+1 23'),('luis'),(''),(null::text)) n(login)
    order by 1,2,3,4,5
  `;
  const historical = (await db.query(cases)).rows;
  const history = `select seq from public.purchase_account_history($1,$2,7,$3,$4) order by seq`;
  await db.exec(await readMigration("20261212023526_optimize_purchase_account_history_lookup.sql"));
  assert.deepEqual((await db.query(cases)).rows, historical);

  const allIds = async (phone: string, login: string) =>
    (await db.query<{ seq: number }>(history, [owner, "ARS", phone, login])).rows.map(row => row.seq);
  assert.deepEqual(await allIds("+1 23", "ana"), [1, 2, 3, 4, 5, 6, 13]);
  assert.deepEqual(await allIds("123", "123"), [3, 4, 5, 6, 13]);
  assert.deepEqual(await allIds("", "123"), [7]);

  const { rows } = await db.query(
    `select has_function_privilege('anon', $1, 'execute') as anon,
      has_function_privilege('authenticated', $1, 'execute') as authenticated,
      has_function_privilege('service_role', $1, 'execute') as service_role`,
    [signature],
  );
  assert.deepEqual(rows, [{ anon: false, authenticated: false, service_role: true }]);
});

test("the parameterized lookup can use each existing partial index", async () => {
  await db.exec(`
    insert into public.conversions
      (seq,user_id,currency,phone,purchase_player_username,purchase_gerencia_id,estado)
    select n,'${owner}','ARS',(800000 + n)::text,'player-' || n,7,'purchase'
    from generate_series(100, 20100) n;
    analyze public.conversions;
    set plan_cache_mode = force_generic_plan;
  `);
  const migration = await readMigration("20261212023526_optimize_purchase_account_history_lookup.sql");
  await db.exec(migration);
  const { rows: [definition] } = await db.query<{ prosrc: string }>(
    "select prosrc from pg_proc where oid = $1::regprocedure", [signature],
  );
  const parameters = ["p_user_id", "p_currency", "p_gerencia_id", "p_phone", "p_username"];
  const parameterizedQuery = definition.prosrc.replace(
    /\bp_(user_id|currency|gerencia_id|phone|username)\b/g,
    (parameter) => "$" + (parameters.indexOf(parameter) + 1),
  );
  await db.exec("prepare account_history(uuid,text,integer,text,text) as " + parameterizedQuery);
  const { rows: plan } = await db.query<{ "QUERY PLAN": string }>(
    `explain (costs off) execute account_history('${owner}','ARS',7,'123','ana')`,
  );
  const explanation = plan.map(row => row["QUERY PLAN"]).join("\n");
  assert.match(explanation, /(?:Index Scan|Bitmap Index Scan) (?:using |on )idx_conversions_purchase_player_username/);
  assert.match(explanation, /(?:Index Scan|Bitmap Index Scan) (?:using |on )idx_conversions_phone/);
});
