import assert from "node:assert/strict";
import test from "node:test";
import { landingNameTakenInNexobet } from "../lib/landing/landingNameAvailability";

test("the editor asks its own server whether NexoBet holds the name, and fails closed", async () => {
  const asked: string[] = [];
  const send = (async (url: string) => { asked.push(url); return Response.json({ taken: true }); }) as unknown as typeof fetch;
  assert.equal(await landingNameTakenInNexobet("milanding123", send), true);
  assert.deepEqual(asked, ["/api/landing-names/milanding123?scope=nexobet"]);
  assert.equal(await landingNameTakenInNexobet("libre", (async () => Response.json({ taken: false })) as unknown as typeof fetch), false);
  await assert.rejects(landingNameTakenInNexobet("x", (async () => new Response("no", { status: 503 })) as unknown as typeof fetch), /No pudimos comprobar/);
  await assert.rejects(landingNameTakenInNexobet("x", (async () => Response.json({ taken: "yes" })) as unknown as typeof fetch), /No pudimos comprobar/);
});
