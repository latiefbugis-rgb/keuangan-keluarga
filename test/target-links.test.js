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

test("API: isi target dari saldo dompet, dibatasi saldo, dan dikurangi pembayaran", async () => {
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
  const spp = (await call("POST", "/api/targets", { name: "SPP", walletId: "w_tabungan", kind: "bulanan", amount: 600_000 })).body;
  const leb = (await call("POST", "/api/targets", { name: "Lebaran", walletId: "w_tabungan", kind: "tabungan", amount: 3_000_000 })).body;
  await call("POST", "/api/transactions", { type: "income", category: "in_gaji", amount: 1_000_000, date: today, splits: [{ walletId: "w_tabungan", amount: 1_000_000 }] });
  let d = (await call("GET", "/api/targets")).body;
  assert.deepEqual(d.wallets.w_tabungan.suggest, { [spp.id]: 600_000, [leb.id]: 400_000 });
  // melebihi saldo ditolak
  assert.equal((await call("POST", "/api/targets/fund", { items: [{ targetId: spp.id, isi: 600_000 }, { targetId: leb.id, isi: 500_000 }] })).status, 400);
  let r = (await call("POST", "/api/targets/fund", { items: [{ targetId: spp.id, isi: 600_000 }, { targetId: leb.id, isi: 400_000 }] })).body;
  assert.equal(r.changed, 2);
  assert.deepEqual([r.wallets.w_tabungan.reserved, r.wallets.w_tabungan.free], [1_000_000, 0]);
  // catatan isi tidak muncul di riwayat transaksi maupun jumlah transaksi
  assert.equal((await call("GET", "/api/transactions")).body.length, 1);
  // bayar SPP: isi SPP habis, saldo bebas tetap 0, lunas
  await call("POST", "/api/transactions", { type: "expense", category: "pendidikan", amount: 600_000, date: today, walletId: "w_tabungan", targetId: spp.id });
  d = (await call("GET", "/api/targets")).body;
  const s = d.targets.find((x) => x.id === spp.id);
  assert.deepEqual([s.isi, s.state, d.wallets.w_tabungan.free], [0, "lunas", 0]);
  // pindahkan isi: kurangi Lebaran → dana kembali bebas
  r = (await call("POST", "/api/targets/fund", { items: [{ targetId: leb.id, isi: 100_000 }] })).body;
  assert.deepEqual([r.targets.find((x) => x.id === leb.id).isi, r.wallets.w_tabungan.free], [100_000, 300_000]);
});

test("rencana: gabungkan dompet & kategori dobel, komentar # diabaikan", () => {
  const cfg = { categories: DEFAULT_CATEGORIES, wallets: DEFAULT_WALLETS, settings: DEFAULT_SETTINGS, targets: [] };
  const mk = DEFAULT_CATEGORIES.find((c) => c.id === "makanan"), tr = DEFAULT_CATEGORIES.find((c) => c.id === "transportasi");
  const cfg2 = applyPlan(parsePlan(`[TARGET]\nBelanja | Keinginan | batas | 100 | kategori: ${tr.name}`), cfg);
  const r = applyPlan(parsePlan(`[DOMPET]\nKebutuhan | 70%  # saldo Rp1 · 3 transaksi\nTabungan | sisa\nKeinginan | gabung ke Kebutuhan\n[PENGELUARAN]\n${tr.name} | gabung ke ${mk.name}`), cfg2);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.deepEqual(r.wallets.map((w) => w.id), ["w_kebutuhan", "w_tabungan"]);
  assert.ok(!r.categories.some((c) => c.id === "transportasi"));
  assert.deepEqual(r.walletMap, [["w_keinginan", "w_kebutuhan"]]);
  assert.deepEqual(r.targets[0].categories, ["makanan"]);
  assert.equal(r.targets[0].walletId, "w_kebutuhan");
  assert.match(applyPlan(parsePlan("[DOMPET]\nKebutuhan | gabung ke Kebutuhan"), cfg).errors[0].msg, /dirinya sendiri/);
  assert.match(applyPlan(parsePlan("[DOMPET]\nHantu | gabung ke Kebutuhan"), cfg).errors[0].msg, /"Hantu" tidak ada/);
});

test("API: gabungkan dompet memindahkan saldo, transaksi, target; pindah dana ke dompet sendiri dihapus", async () => {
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
  await call("POST", "/api/transactions", { type: "income", category: "in_gaji", amount: 1000, date: today, splits: [{ walletId: "w_kebutuhan", amount: 600 }, { walletId: "w_keinginan", amount: 400 }] });
  await call("POST", "/api/transactions", { type: "transfer", amount: 100, date: today, fromWalletId: "w_keinginan", toWalletId: "w_kebutuhan" });
  await call("POST", "/api/transactions", { type: "expense", category: "hiburan", amount: 50, date: today, walletId: "w_keinginan" });
  await call("POST", "/api/targets", { name: "Jajan", walletId: "w_keinginan", kind: "batas", amount: 500 });
  const plan = (await call("GET", "/api/plan?usage=1")).body.text;
  assert.match(plan, /Keinginan \| 30%  # saldo Rp250 · 3 transaksi/);
  const r = (await call("POST", "/api/wallets/w_keinginan/merge", { into: "w_kebutuhan" })).body;
  assert.deepEqual([r.updated, r.removed], [2, 1]);
  const meta = (await call("GET", "/api/meta")).body;
  assert.ok(!meta.wallets.some((w) => w.id === "w_keinginan"));
  assert.equal(meta.wallets.find((w) => w.id === "w_kebutuhan").balance, 950);
  assert.equal(meta.targets[0].walletId, "w_kebutuhan");
  const inc = (await call("GET", "/api/transactions?type=income")).body[0];
  assert.deepEqual(inc.splits, [{ walletId: "w_kebutuhan", amount: 1000 }]);
  // kategori
  const k = (await call("POST", "/api/categories/hiburan/merge", { into: "makanan" })).body;
  assert.equal(k.updated, 1);
  assert.equal((await call("GET", "/api/transactions?type=expense")).body[0].category, "makanan");
});
