import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp, prepareStore } from "../server.js";
import { FileStore, PgStore } from "../lib/store.js";

process.env.ADVISOR_MODE = "offline";

async function serve(store, opts) {
  await prepareStore(store);
  const server = createApp(store, opts).listen(0);
  await new Promise((r) => server.once("listening", r));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

const sample = { type: "expense", amount: 50000, date: "2026-12-01", category: "makanan", note: "Pasar" };

async function storeContract(store) {
  await store.replaceAll([]);
  const a = await store.add(sample);
  await store.add({ ...sample, type: "income", category: "in_gaji", date: "2026-11-01" });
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
  const store = new FileStore(path.join(dir, "db.json"));
  await storeContract(store);
  await store.setConfig("wallets", [{ id: "a" }]);
  assert.deepEqual(await store.getConfig("wallets"), [{ id: "a" }]);
  assert.deepEqual(await new FileStore(path.join(dir, "db.json")).getConfig("wallets"), [{ id: "a" }]);
});

test("PgStore", { skip: !process.env.TEST_DATABASE_URL && "set TEST_DATABASE_URL untuk menguji PostgreSQL" }, async () => {
  const pg = (await import("pg")).default;
  const store = new PgStore(process.env.TEST_DATABASE_URL, pg);
  await store.init();
  try {
    await storeContract(store);
    await store.setConfig("wallets", [{ id: "a", name: "Dapur" }]);
    assert.deepEqual(await store.getConfig("wallets"), [{ id: "a", name: "Dapur" }]);
    assert.equal((await store.addMany([sample, sample])).length, 2);
  } finally { await store.close(); }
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

test("API dompet, kategori, pindah dana, dan impor", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kk-"));
  const store = new FileStore(path.join(dir, "db.json"));
  // data versi lama ikut dimigrasi
  await store.add({ type: "income", source: "gaji", amount: 1000, date: "2026-12-01", note: "", member: "" });
  const srv = await serve(store, {});
  after(srv.close);
  const call = async (method, p, body, raw) => {
    const r = await fetch(srv.url + p, { method, headers: { "Content-Type": raw ? "text/csv" : "application/json" }, body: raw ?? (body && JSON.stringify(body)) });
    return { status: r.status, body: r.status === 204 ? null : await r.json() };
  };
  let meta = (await call("GET", "/api/meta")).body;
  assert.equal(meta.wallets.length, 3);
  assert.equal(meta.unassigned, 1000); // pemasukan lama belum dibagi
  assert.ok(meta.categories.some((c) => c.id === "in_gaji"));

  // dompet baru dengan nominal tetap
  const w = (await call("POST", "/api/wallets", { name: "Sekolah", icon: "🎓", allocation: { mode: "fixed", value: 1_000_000 } })).body;
  const { splits } = (await call("POST", "/api/allocate", { amount: 11_000_000, category: "in_gaji" })).body;
  assert.equal(splits.find((s) => s.walletId === w.id).amount, 1_000_000);
  assert.equal(splits.find((s) => s.walletId === "w_kebutuhan").amount, 5_000_000); // 50% dari sisa 10 jt
  assert.equal(splits.reduce((a, s) => a + s.amount, 0), 11_000_000);

  // pemasukan dengan pembagian, pengeluaran dari dompet, pindah dana
  assert.equal((await call("POST", "/api/transactions", { type: "income", category: "in_gaji", amount: 11_000_000, date: "2026-12-02", splits })).status, 201);
  assert.equal((await call("POST", "/api/transactions", { type: "expense", category: "pendidikan", amount: 1_200_000, date: "2026-12-03", walletId: w.id })).status, 201);
  const chk = (await call("POST", "/api/transactions/check", { type: "transfer", amount: 999_999_999, date: "2026-12-03", fromWalletId: "w_keinginan", toWalletId: w.id })).body;
  assert.equal(chk.enough, false);
  assert.equal((await call("POST", "/api/transactions", { type: "transfer", amount: 200_000, date: "2026-12-04", fromWalletId: "w_keinginan", toWalletId: w.id })).status, 201);
  meta = (await call("GET", "/api/meta")).body;
  assert.equal(meta.wallets.find((x) => x.id === w.id).balance, 0);
  assert.equal(meta.wallets.find((x) => x.id === "w_keinginan").balance, 2_800_000);

  // dompet yang dipakai tidak bisa dihapus; kategori yang dipakai juga tidak
  assert.equal((await call("DELETE", `/api/wallets/${w.id}`)).status, 409);
  assert.equal((await call("DELETE", "/api/categories/pendidikan")).status, 409);

  // kategori buatan sendiri + dari daftar
  const c = (await call("POST", "/api/categories", { type: "expense", name: "Arisan", icon: "🤝", group: "keinginan", priority: "penting" })).body;
  assert.equal((await call("PUT", `/api/categories/${c.id}`, { name: "Arisan RT", icon: "🏘️", group: "keinginan", priority: "penting" })).body.name, "Arisan RT");
  assert.equal((await call("POST", "/api/categories", { type: "expense", name: "arisan rt", group: "keinginan", priority: "penting" })).status, 409);
  const bulk = (await call("POST", "/api/categories/bulk", { type: "income", text: "🐔 Jual telur\n💼 Gaji" })).body;
  assert.deepEqual(bulk.created.map((x) => x.name), ["Jual telur"]);
  assert.equal((await call("DELETE", `/api/categories/${c.id}`)).status, 204);

  // impor: pratinjau lalu simpan
  const csv = "Date,Category,Amount,Note,Wallet\n20/12/2026,Bensin,-50000,motor,Tunai\n21/12/2026,Gaji,1000000,,Tunai";
  const prev = (await call("POST", "/api/import", null, csv)).body;
  assert.equal(prev.preview, true);
  assert.equal(prev.count, 2);
  assert.deepEqual(prev.newWallets, ["Tunai"]);
  assert.equal((await call("GET", "/api/transactions")).body.length, 4); // belum tersimpan
  assert.equal((await call("POST", "/api/import?commit=1", null, csv)).body.count, 2);
  meta = (await call("GET", "/api/meta")).body;
  assert.equal(meta.wallets.find((x) => x.name === "Tunai").balance, 950_000);

  const s = (await call("GET", "/api/summary?period=month&date=2026-12-15")).body;
  assert.equal(s.totals.expense, 1_250_000);
  assert.ok(s.walletBalances.wallets.length >= 5);
});

test("siap untuk Vercel: tanggal WIB, kunci sesi stabil, cek pengaturan", async () => {
  const { todayIn, sessionSecret, checkEnv } = await import("../server.js");
  // 23 Des 20:30 UTC = 24 Des 03:30 WIB
  assert.equal(todayIn("Asia/Jakarta", new Date("2026-12-23T20:30:00Z")), "2026-12-24");
  assert.equal(todayIn("Asia/Jakarta", new Date("2026-12-23T16:59:00Z")), "2026-12-23");
  const a = sessionSecret({ DATABASE_URL: "postgresql://u:p@h/db" });
  assert.equal(a, sessionSecret({ DATABASE_URL: "postgresql://u:p@h/db" }));
  assert.notEqual(a, sessionSecret({ DATABASE_URL: "postgresql://u:q@h/db" }));
  assert.equal(sessionSecret({ SESSION_SECRET: "x", DATABASE_URL: "y" }), "x");
  assert.match(checkEnv({}, { requirePassword: true }), /APP_PASSWORD/);
  assert.match(checkEnv({ APP_PASSWORD: "pendek" }, { requirePassword: false }), /minimal 8/);
  assert.equal(checkEnv({ APP_PASSWORD: "rahasia123" }, { requirePassword: true }), null);

  // Tanpa pengaturan, handler Vercel menampilkan petunjuk (bukan crash)
  const saved = { ...process.env };
  delete process.env.APP_PASSWORD; delete process.env.DATABASE_URL;
  const { default: handler } = await import("../api/index.js");
  let body = "", status = 0;
  await handler({}, { setHeader() {}, set statusCode(v) { status = v; }, end(b) { body = b; } });
  Object.assign(process.env, saved);
  assert.equal(status, 500);
  assert.match(body, /APP_PASSWORD wajib/);
});
