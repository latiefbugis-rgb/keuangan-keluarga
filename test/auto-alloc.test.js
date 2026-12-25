import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { normalizeTarget, targetStatus, allocateByTargets, fundsForSplits } from "../lib/targets.js";
import { DEFAULT_WALLETS } from "../lib/categories.js";
import { FileStore } from "../lib/store.js";
import { createApp, prepareStore } from "../server.js";

const W = DEFAULT_WALLETS;
const T = (x) => normalizeTarget(x, W);
const targets = [
  T({ name: "SPP", walletId: "w_kebutuhan", kind: "bulanan", amount: 1_000_000 }),
  T({ name: "Belanja", walletId: "w_kebutuhan", kind: "batas", amount: 2_000_000 }),
  T({ name: "Lebaran", walletId: "w_tabungan", kind: "tabungan", amount: 1_200_000, deadline: "2027-03-31" }),
  T({ name: "Pinjaman", walletId: "w_keinginan", kind: "lunas", amount: 5_000_000 }),
];
const st = (tx = [], date = "2027-01-10") => targetStatus(targets, tx, W, date);
const sum = (xs) => xs.reduce((a, x) => a + x.amount, 0);
const fundOf = (r, name) => r.funds.find((f) => f.targetId === targets.find((t) => t.name === name).id)?.amount ?? 0;

test("porsi tabungan bulan ini = sisa kebutuhan ÷ sisa bulan sampai tenggat", () => {
  const s = st().find((x) => x.name === "Lebaran");
  assert.equal(s.monthReq, 400_000); // Jan, Feb, Mar
  assert.equal(s.monthNeed, 400_000);
  // setelah diisi 150 rb bulan ini, sisa porsi bulan ini 250 rb (bukan dihitung ulang dari awal)
  const f = { type: "fund", date: "2027-01-05", targetId: s.id, walletId: "w_tabungan", amount: 150_000 };
  const s2 = st([f]).find((x) => x.name === "Lebaran");
  assert.equal(s2.monthReq, 400_000);
  assert.equal(s2.monthNeed, 250_000);
});

test("cukup: dibagi proporsional ke semua kebutuhan (cocok untuk pemasukan harian)", () => {
  const r = allocateByTargets(340_000, st(), { remainderWalletId: "w_kebutuhan", expected: 10_000_000, received: 0 });
  assert.equal(r.mode, "proporsional");
  assert.equal(r.needs, 3_400_000);
  assert.equal(fundOf(r, "SPP"), 100_000);
  assert.equal(fundOf(r, "Belanja"), 200_000);
  assert.equal(fundOf(r, "Lebaran"), 40_000);
  assert.equal(fundOf(r, "Pinjaman"), 0);
  assert.equal(sum(r.splits), 340_000);
  assert.deepEqual(Object.fromEntries(r.splits.map((s) => [s.walletId, s.amount])), { w_kebutuhan: 300_000, w_tabungan: 40_000 });
});

test("kurang: tagihan dulu, lalu batas, lalu tabungan", () => {
  const r = allocateByTargets(1_500_000, st(), { expected: 2_000_000, received: 0 });
  assert.equal(r.mode, "prioritas");
  assert.equal(fundOf(r, "SPP"), 1_000_000);
  assert.equal(fundOf(r, "Belanja"), 500_000);
  assert.equal(fundOf(r, "Lebaran"), 0);
});

test("kelebihan: ke pelunasan, lalu dompet sisa; pembulatan tidak hilang", () => {
  const r = allocateByTargets(10_000_001, st(), { remainderWalletId: "w_kebutuhan" });
  assert.equal(fundOf(r, "Pinjaman"), 5_000_000);
  assert.equal(r.surplus, 6_600_001);
  assert.equal(sum(r.splits), 10_000_001);
  const odd = allocateByTargets(7, st(), {});
  assert.equal(sum(odd.funds), 7);
});

test("pembagian diubah manual: isi target menyesuaikan dompet", () => {
  const funds = [{ targetId: "a", walletId: "w1", amount: 300 }, { targetId: "b", walletId: "w1", amount: 100 }, { targetId: "c", walletId: "w2", amount: 50 }];
  const r = fundsForSplits(funds, [{ walletId: "w1", amount: 200 }, { walletId: "w2", amount: 80 }]);
  assert.deepEqual(r, [{ targetId: "a", walletId: "w1", amount: 150 }, { targetId: "b", walletId: "w1", amount: 50 }, { targetId: "c", walletId: "w2", amount: 50 }]);
});

test("API: mode otomatis membagi, mengisi target, dan membatalkan isi saat dihapus", async () => {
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
  const date = (await call("GET", "/api/targets")).body.date;
  await call("POST", "/api/targets", { name: "SPP", walletId: "w_kebutuhan", kind: "bulanan", amount: 1_000_000 });
  await call("POST", "/api/targets", { name: "Belanja", walletId: "w_keinginan", kind: "batas", amount: 3_000_000 });

  // mode persentase (bawaan): tidak berubah
  assert.equal((await call("POST", "/api/allocate", { amount: 1_000_000, category: "in_gaji" })).body.auto, false);
  assert.equal((await call("PUT", "/api/settings", { allocMode: "aneh" })).status, 400);
  await call("PUT", "/api/settings", { allocMode: "target", expectedIncome: 8_000_000 });
  // kategori dengan dompet langsung tetap tidak dibagi
  assert.equal((await call("POST", "/api/allocate", { amount: 1_000, category: "in_investasi" })).body.auto, false);

  const a = (await call("POST", "/api/allocate", { amount: 400_000, category: "in_gaji", date })).body;
  assert.equal(a.auto, true);
  assert.deepEqual(Object.fromEntries(a.splits.map((s) => [s.walletId, s.amount])), { w_kebutuhan: 100_000, w_keinginan: 300_000 });

  const inc = (await call("POST", "/api/transactions", { type: "income", category: "in_gaji", amount: 400_000, date, splits: a.splits })).body;
  assert.equal(inc.funded, 2);
  let d = (await call("GET", "/api/targets")).body;
  assert.equal(d.targets.find((t) => t.name === "SPP").isi, 100_000);
  assert.equal(d.plan.needs, 4_000_000);
  assert.equal(d.plan.covered, 400_000);
  assert.equal(d.plan.byWallet.w_keinginan, 300_000);
  // catatan isi tidak tampil di daftar transaksi
  assert.equal((await call("GET", "/api/transactions")).body.length, 1);

  // pemasukan berikutnya memperhitungkan isi yang sudah ada
  const b = (await call("POST", "/api/allocate", { amount: 3_600_000, category: "in_gaji", date })).body;
  assert.equal(b.toNeeds, 3_600_000);
  assert.equal(b.funds.find((f) => f.walletId === "w_kebutuhan").amount, 900_000);

  // diubah: isi lama diganti, tidak dobel
  await call("PUT", `/api/transactions/${inc.id}`, { type: "income", category: "in_gaji", amount: 400_000, date, splits: [{ walletId: "w_kebutuhan", amount: 400_000 }] });
  d = (await call("GET", "/api/targets")).body;
  assert.equal(d.targets.find((t) => t.name === "SPP").isi, 100_000);
  assert.equal(d.targets.find((t) => t.name === "Belanja").isi, 0);

  // dihapus: isi otomatis ikut hilang
  assert.equal((await call("DELETE", `/api/transactions/${inc.id}`)).status, 204);
  d = (await call("GET", "/api/targets")).body;
  assert.equal(d.targets.reduce((x, t) => x + t.isi, 0), 0);
});
