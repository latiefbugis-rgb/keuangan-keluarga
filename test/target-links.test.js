import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { normalizeTarget, targetStatus, targetsOfTransaction } from "../lib/targets.js";
import { parsePlan, applyPlan, exportPlan } from "../lib/plan.js";
import { DEFAULT_CATEGORIES, DEFAULT_WALLETS, DEFAULT_SETTINGS } from "../lib/categories.js";
import { FileStore } from "../lib/store.js";
import { createApp, prepareStore } from "../server.js";

const W = DEFAULT_WALLETS;
const exp = (category, amount, date, extra = {}) => ({ type: "expense", category, amount, date, walletId: "w_kebutuhan", ...extra });

test("batas bertaut kategori menghitung semua pengeluaran kategorinya", () => {
  const b = normalizeTarget({ name: "Belanja dapur", walletId: "w_kebutuhan", kind: "batas", amount: 1_500_000, categories: ["makanan", "hantu"] }, W, {}, DEFAULT_CATEGORIES);
  assert.deepEqual(b.categories, ["makanan"]); // kategori tak dikenal dibuang
  const tx = [exp("makanan", 20_000, "2026-12-24"), exp("makanan", 75_000, "2026-12-24"), exp("transportasi", 50_000, "2026-12-24"), exp("makanan", 99_000, "2026-11-30")];
  const [s] = targetStatus([b], tx, W, "2026-12-25");
  assert.equal(s.progress, 95_000);
  assert.equal(s.count, 2);
  assert.equal(s.state, "aman");
  assert.equal(targetStatus([b], [], W, "2026-12-25")[0].state, "kosong");
  // pengeluaran yang memilih target lain tidak ikut dihitung dua kali
  const other = normalizeTarget({ name: "Telur", walletId: "w_kebutuhan", kind: "bulanan", amount: 1_350_000 }, W);
  assert.deepEqual(targetsOfTransaction(exp("makanan", 42_386, "2026-12-24", { targetId: other.id }), [b, other]), [other.id]);
  // di luar masa berlaku tidak dihitung
  const old = { ...b, endMonth: "2026-11" };
  assert.deepEqual(targetsOfTransaction(exp("makanan", 1, "2026-12-24"), [old]), []);
});

test("rencana: kolom kategori dibaca, dicek, dan diekspor", () => {
  const cfg = { categories: DEFAULT_CATEGORIES, wallets: DEFAULT_WALLETS, settings: DEFAULT_SETTINGS };
  const name = DEFAULT_CATEGORIES.find((c) => c.id === "makanan").name;
  const r = applyPlan(parsePlan(`[TARGET]\n🛒 Belanja harian | Kebutuhan | batas | 1,5 jt | kategori: ${name}`), cfg);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.deepEqual(r.targets[0].categories, ["makanan"]);
  assert.match(exportPlan(r), new RegExp(`kategori: ${name}`));
  assert.deepEqual(applyPlan(parsePlan(exportPlan(r)), r).targets, r.targets);
  assert.match(applyPlan(parsePlan("[TARGET]\nX | Kebutuhan | batas | 100 | kategori: Hantu"), cfg).errors[0].msg, /kategori "Hantu" tidak ada/);
  assert.match(parsePlan("[TARGET]\nX | Tabungan | tabungan | 100 | kategori: Makanan").errors[0].msg, /bulanan atau batas/);
});

test("API: tautan kategori + pindahkan pengeluaran lama ke dompet target", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kk-"));
  const store = new FileStore(path.join(dir, "db.json"));
  await prepareStore(store);
  const server = createApp(store).listen(0);
  after(() => server.close());
  const url = `http://localhost:${server.address().port}`;
  const call = async (method, p, body) => {
    const r = await fetch(url + p, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
    return { status: r.status, body: r.status === 204 ? null : await r.json() };
  };
  const today = (await call("GET", "/api/meta")).body.today;
  for (const a of [20_000, 51_000]) await call("POST", "/api/transactions", { type: "expense", category: "makanan", amount: a, date: today, walletId: "w_kebutuhan" });
  const t = (await call("POST", "/api/targets", { name: "Belanja dapur", walletId: "w_keinginan", kind: "batas", amount: 100_000, categories: ["makanan"], moveWallet: true })).body;
  assert.equal(t.moved, 2);
  const meta = (await call("GET", "/api/meta")).body;
  assert.equal(meta.categories.find((c) => c.id === "makanan").walletId, "w_keinginan");
  assert.ok((await call("GET", "/api/transactions")).body.every((x) => x.walletId === "w_keinginan"));
  let st = (await call("GET", "/api/targets")).body.targets[0];
  assert.equal(st.progress, 71_000);
  assert.equal(st.state, "aman");
  // pengeluaran baru tanpa memilih target: terhitung otomatis & melaporkan bila batas terlewati
  const r = (await call("POST", "/api/transactions", { type: "expense", category: "makanan", amount: 40_000, date: today, walletId: "w_keinginan" })).body;
  st = (await call("GET", "/api/targets")).body.targets[0];
  assert.equal(st.state, "lewat");
  assert.deepEqual(r.achieved, []);
  // menyimpan ulang tanpa field categories mempertahankan tautan
  await call("PUT", `/api/targets/${t.id}`, { name: "Belanja dapur", walletId: "w_keinginan", kind: "batas", amount: 200_000 });
  assert.deepEqual((await call("GET", "/api/targets")).body.targets[0].categories, ["makanan"]);
});
