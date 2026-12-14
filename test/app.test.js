import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../server.js";
import { FileStore, PgStore } from "../lib/store.js";

process.env.ADVISOR_MODE = "offline";

async function serve(store, opts) {
  const server = createApp(store, opts).listen(0);
  await new Promise((r) => server.once("listening", r));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

const sample = { type: "expense", amount: 50000, date: "2026-12-01", category: "makanan", note: "Pasar" };

async function storeContract(store) {
  await store.replaceAll([]);
  const a = await store.add(sample);
  await store.add({ ...sample, type: "income", source: "gaji", category: undefined, date: "2026-11-01" });
  assert.equal((await store.all()).length, 2);
  assert.equal((await store.list({ type: "expense" })).length, 1);
  assert.equal((await store.list({ from: "2026-12-01", to: "2026-12-31" }))[0].id, a.id);
  const u = await store.update(a.id, { ...sample, amount: 70000 });
  assert.equal(u.amount, 70000);
  assert.equal(u.createdAt, a.createdAt);
  assert.equal(await store.update("tidak-ada", sample), null);
  assert.equal(await store.remove(a.id), true);
  assert.equal(await store.remove(a.id), false);
}

test("FileStore", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kk-"));
  await storeContract(new FileStore(path.join(dir, "db.json")));
});

test("PgStore", { skip: !process.env.TEST_DATABASE_URL && "set TEST_DATABASE_URL untuk menguji PostgreSQL" }, async () => {
  const pg = (await import("pg")).default;
  const store = new PgStore(process.env.TEST_DATABASE_URL, pg);
  await store.init();
  try { await storeContract(store); } finally { await store.close(); }
});

test("kata sandi melindungi halaman & API", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kk-"));
  const srv = await serve(new FileStore(path.join(dir, "db.json")), { password: "rahasia-keluarga", secret: "s" });
  after(srv.close);

  assert.equal((await fetch(`${srv.url}/api/summary`)).status, 401);
  const page = await fetch(`${srv.url}/`, { redirect: "manual" });
  assert.equal(page.status, 302);
  assert.equal(page.headers.get("location"), "/login.html");
  assert.equal((await fetch(`${srv.url}/login.html`)).status, 200);

  const bad = await fetch(`${srv.url}/api/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"password":"salah"}' });
  assert.equal(bad.status, 401);

  const ok = await fetch(`${srv.url}/api/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"password":"rahasia-keluarga"}' });
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get("set-cookie").split(";")[0];
  assert.match(ok.headers.get("set-cookie"), /HttpOnly/);

  const h = { cookie, "Content-Type": "application/json" };
  assert.equal((await fetch(`${srv.url}/api/transactions`, { method: "POST", headers: h, body: JSON.stringify(sample) })).status, 201);
  const s = await (await fetch(`${srv.url}/api/summary?period=month&date=2026-12-05`, { headers: h })).json();
  assert.equal(s.totals.expense, 50000);

  // Cookie palsu ditolak
  assert.equal((await fetch(`${srv.url}/api/summary`, { headers: { cookie: "kk_session=9999999999999.palsu" } })).status, 401);
});

test("tanpa kata sandi (pemakaian lokal) API terbuka", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kk-"));
  const srv = await serve(new FileStore(path.join(dir, "db.json")), {});
  after(srv.close);
  const meta = await (await fetch(`${srv.url}/api/meta`)).json();
  assert.equal(meta.authEnabled, false);
});
