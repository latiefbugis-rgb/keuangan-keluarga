import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { normalizeTarget, targetStatus, summarizeTargets, newlyAchieved, parseWhen, formatWhen, fundSummary, suggestFunding } from "../lib/targets.js";
import { parsePlan, applyPlan, exportPlan } from "../lib/plan.js";
import { DEFAULT_CATEGORIES, DEFAULT_WALLETS, DEFAULT_SETTINGS } from "../lib/categories.js";
import { FileStore } from "../lib/store.js";
import { createApp, prepareStore } from "../server.js";

const W = DEFAULT_WALLETS;
const T = (x) => normalizeTarget(x, W);
const exp = (targetId, amount, date, walletId = "w_kebutuhan") => ({ type: "expense", category: "makanan", amount, date, walletId, targetId });
const fund = (targetId, amount, date, release = false) => ({ type: "fund", targetId, amount, date, release });
const inc = (amount, date, walletId) => ({ type: "income", category: "in_gaji", amount, date, splits: [{ walletId, amount }] });

test("tagihan bulanan: lunas bulan ini, lalu kosong lagi bulan berikutnya", () => {
  const spp = T({ name: "SPP Fira", walletId: "w_kebutuhan", kind: "bulanan", amount: 1_203_500 });
  const tx = [exp(spp.id, 1_000_000, "2027-01-05"), exp(spp.id, 203_500, "2027-01-20")];
  let [s] = targetStatus([spp], tx, W, "2027-01-25");
  assert.equal(s.state, "lunas");
  assert.equal(s.achieved, true);
  [s] = targetStatus([spp], tx.slice(0, 1), W, "2027-01-25");
  assert.equal(s.state, "belum");
  assert.match(s.detail, /Kurang Rp203\.500/);
  [s] = targetStatus([spp], tx, W, "2027-02-02");
  assert.equal(s.state, "belum");
  assert.equal(s.progress, 0);
  // ditandai lunas manual (tagihan yang nominalnya berubah-ubah)
  [s] = targetStatus([{ ...spp, manualDone: ["2027-02"] }], tx, W, "2027-02-02");
  assert.equal(s.state, "lunas");
});

test("masa berlaku: SPP Jan–Jun 2027 tidak aktif setelah Juni", () => {
  const spp = T({ name: "SPP Aisyah", walletId: "w_kebutuhan", kind: "bulanan", amount: 1_203_500, startMonth: "2027-01", endMonth: "2027-06" });
  assert.equal(targetStatus([spp], [], W, "2027-06-30")[0].state, "belum");
  const [s] = targetStatus([spp], [], W, "2027-07-01");
  assert.equal(s.state, "nonaktif");
  assert.match(s.detail, /Berakhir Jun 2027/);
});

test("batas belanja: aman, hampir, terlewati", () => {
  const b = T({ name: "Belanja harian", walletId: "w_kebutuhan", kind: "batas", amount: 1_500_000 });
  const st = (amt) => targetStatus([b], [exp(b.id, amt, "2027-01-10")], W, "2027-01-15")[0].state;
  assert.equal(st(1_000_000), "aman");
  assert.equal(st(1_300_000), "hampir");
  assert.equal(st(1_600_000), "lewat");
});

test("pelunasan: cicilan dijumlahkan, perkiraan lunas, lalu LUNAS", () => {
  const p = T({ name: "Pinjaman perorangan", walletId: "w_kebutuhan", kind: "lunas", amount: 10_000_000, paidBefore: 2_000_000 });
  const tx = [exp(p.id, 2_000_000, "2026-11-10"), exp(p.id, 2_000_000, "2026-12-10"), exp(p.id, 2_000_000, "2027-01-10")];
  let [s] = targetStatus([p], tx, W, "2027-01-15");
  assert.equal(s.progress, 8_000_000);
  assert.equal(s.state, "berjalan");
  assert.equal(s.eta, "2027-02");
  // baru satu kali cicilan: perkiraan memakai bulan itu saja (bukan dibagi 3)
  [s] = targetStatus([p], [exp(p.id, 2_000_000, "2027-01-10")], W, "2027-01-15");
  assert.equal(s.eta, "2027-04");
  [s] = targetStatus([p], [...tx, exp(p.id, 2_000_000, "2027-02-10")], W, "2027-02-15");
  assert.equal(s.state, "lunas");
  assert.equal(s.detail, "LUNAS");
});

test("tabungan tujuan: terisi dari dana yang disisihkan, usulan tenggat terdekat dulu, lalu terbayar", () => {
  const lebaran = T({ name: "Lebaran", walletId: "w_tabungan", kind: "tabungan", amount: 3_000_000, deadline: "2027-01-31" });
  const kurban = T({ name: "Kurban", walletId: "w_tabungan", kind: "tabungan", amount: 2_000_000, deadline: "2027-04-30" });
  const tx = [inc(4_000_000, "2027-01-01", "w_tabungan")];
  // belum disisihkan: saldo dompet tidak otomatis mengisi target
  let st = targetStatus([kurban, lebaran], tx, W, "2027-01-11");
  assert.ok(st.every((s) => s.progress === 0 && s.isi === 0));
  // usulan: Lebaran (tenggat terdekat) penuh, sisanya ke Kurban
  const sum = fundSummary(st, tx, W);
  assert.deepEqual(sum.w_tabungan, { balance: 4_000_000, reserved: 0, free: 4_000_000, suggest: { [lebaran.id]: 3_000_000, [kurban.id]: 1_000_000 } });
  const funded = [...tx, fund(lebaran.id, 3_000_000, "2027-01-02"), fund(kurban.id, 1_000_000, "2027-01-02")];
  let [a, b] = targetStatus([kurban, lebaran], funded, W, "2027-01-11").sort((x, y) => x.name.localeCompare(y.name));
  assert.equal(b.state, "terkumpul");
  assert.equal(a.progress, 1_000_000);
  assert.equal(a.state, "kurang");
  assert.match(a.detail, /perlu ±Rp9\.175\/hari sampai 30 Apr 2027/);
  assert.equal(fundSummary([a, b], funded, W).w_tabungan.free, 0);
  // Lebaran dibayar dari isinya: terbayar, isi habis, dana bebas tidak berubah
  const paid = [...funded, exp(lebaran.id, 3_000_000, "2027-01-28", "w_tabungan")];
  [a, b] = targetStatus([kurban, lebaran], paid, W, "2027-02-01").sort((x, y) => x.name.localeCompare(y.name));
  assert.equal(b.state, "terbayar");
  assert.equal(b.isi, 0);
  assert.equal(a.progress, 1_000_000);
  assert.deepEqual(fundSummary([a, b], paid, W).w_tabungan, { balance: 1_000_000, reserved: 1_000_000, free: 0, suggest: {} });
  // lewat tenggat
  assert.equal(targetStatus([lebaran], [], W, "2027-02-02")[0].state, "terlambat");
});

test("isi target: dikurangi pengeluaran sejak diisi; lebih dari isi diberi tanda", () => {
  const spp = T({ name: "SPP", walletId: "w_kebutuhan", kind: "bulanan", amount: 1_000_000 });
  const old = exp(spp.id, 1_000_000, "2026-11-05"); // sebelum target pernah diisi: tidak mengurangi isi
  const tx = [inc(5_000_000, "2026-12-01", "w_kebutuhan"), old, fund(spp.id, 1_000_000, "2026-12-01")];
  let [s] = targetStatus([spp], tx, W, "2026-12-02");
  assert.equal(s.isi, 1_000_000);
  assert.equal(s.need, 0);
  [s] = targetStatus([spp], [...tx, exp(spp.id, 1_200_000, "2026-12-10")], W, "2026-12-11");
  assert.equal(s.isi, 0);
  assert.equal(s.overIsi, 200_000);
  assert.equal(s.state, "lunas");
  // bulan berikutnya butuh diisi lagi; dana yang dikembalikan (release) mengurangi isi
  [s] = targetStatus([spp], [...tx, fund(spp.id, 400_000, "2026-12-03", true)], W, "2027-01-02");
  assert.equal(s.isi, 600_000);
  assert.equal(s.need, 400_000);
  // usulan pengisian: tagihan dulu, baru batas, sesuai dana tersedia
  const lim = T({ name: "Belanja", walletId: "w_kebutuhan", kind: "batas", amount: 2_000_000 });
  const st = targetStatus([lim, spp], [], W, "2027-01-02");
  assert.deepEqual([...suggestFunding(st, "w_kebutuhan", 1_500_000)], [[spp.id, 1_000_000], [lim.id, 500_000]]);
});

test("ringkasan & target yang baru tercapai", () => {
  const spp = T({ name: "SPP", walletId: "w_kebutuhan", kind: "bulanan", amount: 100 });
  const lim = T({ name: "Jajan", walletId: "w_keinginan", kind: "batas", amount: 100 });
  const before = targetStatus([spp, lim], [], W, "2027-01-10");
  const after = targetStatus([spp, lim], [exp(spp.id, 100, "2027-01-10"), exp(lim.id, 150, "2027-01-10", "w_keinginan")], W, "2027-01-10");
  assert.deepEqual(newlyAchieved(before, after).map((x) => x.name), ["SPP"]);
  const sm = summarizeTargets(after);
  assert.deepEqual(sm.bills, { done: 1, total: 1 });
  assert.equal(sm.limits.over, 1);
  assert.equal(sm.attention[0].name, "Jajan");
});

test("tulisan waktu target", () => {
  assert.deepEqual(parseWhen("Jan–Jun 2027", "bulanan"), { startMonth: "2027-01", endMonth: "2027-06" });
  assert.deepEqual(parseWhen("Nov-Feb 2027", "batas"), { startMonth: "2026-11", endMonth: "2027-02" });
  assert.deepEqual(parseWhen("sampai Juni 2027", "bulanan"), { endMonth: "2027-06" });
  assert.deepEqual(parseWhen("mulai Juli 2027", "bulanan"), { startMonth: "2027-07" });
  assert.deepEqual(parseWhen("sebelum Feb 2027", "tabungan"), { deadline: "2027-01-31" });
  assert.deepEqual(parseWhen("Mei 2027", "tabungan"), { deadline: "2027-05-31" });
  assert.deepEqual(parseWhen("15/05/2027", "lunas"), { deadline: "2027-05-15" });
  assert.deepEqual(parseWhen("15 Mei 2027", "lunas"), { deadline: "2027-05-15" });
  assert.ok(parseWhen("kapan-kapan", "tabungan").error);
  for (const t of [{ kind: "bulanan", startMonth: "2027-01", endMonth: "2027-06" }, { kind: "batas", endMonth: "2027-06" }, { kind: "tabungan", deadline: "2027-01-31" }, { kind: "lunas", deadline: "2027-05-15" }]) {
    assert.deepEqual(parseWhen(formatWhen(t), t.kind), Object.fromEntries(Object.entries(t).filter(([k]) => k !== "kind")));
  }
});

test("rencana [TARGET]: dibuat, diekspor, dan dibaca ulang tanpa perubahan", () => {
  const text = `[DOMPET]
🎓 Pendidikan | 21,39%
🏦 Dana Tahunan | 4,15%
💳 Cicilan & Utang | sisa
[TARGET]
🎓 SPP Aisyah | Pendidikan | bulanan | Rp1.203.500 | Jan–Jun 2027
📏 Buku | Pendidikan | batas | 83rb
🤝 Pinjaman perorangan | Cicilan & Utang | lunas | Rp62.247.740 | sudah 1 jt
🌙 Lebaran | Dana Tahunan | tabungan | Rp3.306.000 | sebelum Feb 2027`;
  const cfg = { categories: DEFAULT_CATEGORIES, wallets: DEFAULT_WALLETS, settings: DEFAULT_SETTINGS };
  const r = applyPlan(parsePlan(text), cfg);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.targets.length, 4);
  assert.equal(r.targets[2].paidBefore, 1_000_000);
  assert.equal(r.wallets.find((w) => w.name === "Pendidikan").allocation.value, 21.39);
  const again = applyPlan(parsePlan(exportPlan(r)), r);
  assert.deepEqual(again.targets, r.targets);
  assert.match(applyPlan(parsePlan("[TARGET]\nX | Hantu | bulanan | 100"), cfg).errors[0].msg, /Hantu/);
  assert.match(parsePlan("[TARGET]\nX | Tabungan | rutin | 100").errors[0].msg, /bulanan, batas, lunas, atau tabungan/);
});

test("API: target dibuat, pengeluaran ditautkan, dan target tercapai dilaporkan", async () => {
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
  const t = (await call("POST", "/api/targets", { name: "SPP Fira", walletId: "w_kebutuhan", kind: "bulanan", amount: 500_000 })).body;
  assert.equal((await call("POST", "/api/targets", { name: "spp fira", walletId: "w_kebutuhan", kind: "bulanan", amount: 1 })).status, 409);
  assert.equal((await call("POST", "/api/transactions", { type: "expense", category: "pendidikan", amount: 10, date: today, walletId: "w_kebutuhan", targetId: "t_hantu" })).status, 400);
  const first = (await call("POST", "/api/transactions", { type: "expense", category: "pendidikan", amount: 200_000, date: today, walletId: "w_kebutuhan", targetId: t.id })).body;
  assert.deepEqual(first.achieved, []);
  const second = (await call("POST", "/api/transactions", { type: "expense", category: "pendidikan", amount: 300_000, date: today, walletId: "w_kebutuhan", targetId: t.id })).body;
  assert.deepEqual(second.achieved.map((a) => [a.name, a.state]), [["SPP Fira", "lunas"]]);
  const list = (await call("GET", "/api/targets")).body;
  assert.equal(list.targets[0].state, "lunas");
  assert.deepEqual(list.summary.bills, { done: 1, total: 1 });
  assert.equal((await call("GET", `/api/summary?period=month&date=${today}`)).body.targets.bills.done, 1);
  // tandai manual & batalkan
  const b = (await call("POST", "/api/targets", { name: "Listrik", walletId: "w_kebutuhan", kind: "bulanan", amount: 1_500_000 })).body;
  await call("POST", `/api/targets/${b.id}/done`, {});
  assert.equal((await call("GET", "/api/targets")).body.targets.find((x) => x.id === b.id).state, "lunas");
  await call("POST", `/api/targets/${b.id}/done`, { done: false });
  assert.equal((await call("GET", "/api/targets")).body.targets.find((x) => x.id === b.id).state, "belum");
  // dompet bertarget tidak bisa dihapus; target bisa dihapus
  assert.equal((await call("DELETE", "/api/wallets/w_kebutuhan")).status, 409);
  assert.equal((await call("DELETE", `/api/targets/${b.id}`)).status, 204);
  // rencana mencakup target
  assert.match((await call("GET", "/api/plan")).body.text, /\[TARGET\]\n🔁 SPP Fira \| Kebutuhan \| bulanan \| Rp500\.000/);
});
