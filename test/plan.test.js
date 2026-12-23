import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePlan, applyPlan, exportPlan, parseRupiah } from "../lib/plan.js";
import { allocate } from "../lib/wallets.js";
import { DEFAULT_CATEGORIES, DEFAULT_WALLETS, DEFAULT_SETTINGS } from "../lib/categories.js";

const config = { categories: DEFAULT_CATEGORIES, wallets: DEFAULT_WALLETS, settings: DEFAULT_SETTINGS };
const PLAN = `
[DOMPET]
🏠 Kebutuhan | 50%
🎓 Sekolah Anak | Rp1.000.000
💰 Tabungan | 20%
🎉 Jajan & Hiburan | sisa
🚨 Dana Darurat | manual | 2 jt

[PENGELUARAN]
🍚 Makanan & Belanja Dapur | Kebutuhan | wajib
- 📚 Uang sekolah | Sekolah Anak | wajib
🎬 Nonton | Jajan & Hiburan | keinginan
📈 Reksadana | Tabungan | penting | tabungan

[PEMASUKAN]
💼 Gaji
🏪 Usaha istri | Tabungan
`;

test("angka rupiah dalam berbagai tulisan", () => {
  assert.equal(parseRupiah("Rp1.000.000"), 1_000_000);
  assert.equal(parseRupiah("1 jt"), 1_000_000);
  assert.equal(parseRupiah("1,5jt"), 1_500_000);
  assert.equal(parseRupiah("500rb"), 500_000);
  assert.equal(parseRupiah("750000"), 750_000);
  assert.ok(Number.isNaN(parseRupiah("banyak")));
});

test("tempel rencana: baca, terapkan, dan bagi pemasukan sesuai rencana", () => {
  const plan = parsePlan(PLAN);
  assert.deepEqual(plan.errors, []);
  assert.equal(plan.wallets.length, 5);
  const r = applyPlan(plan, config);
  assert.equal(r.ok, true);

  const w = (name) => r.wallets.find((x) => x.name === name);
  assert.equal(w("Kebutuhan").id, "w_kebutuhan"); // dompet lama diperbarui, bukan dibuat ulang
  assert.deepEqual(w("Kebutuhan").allocation, { mode: "percent", value: 50 });
  assert.deepEqual(w("Sekolah Anak").allocation, { mode: "fixed", value: 1_000_000 });
  assert.equal(w("Dana Darurat").initialBalance, 2_000_000);
  assert.deepEqual(w("Keinginan").allocation, { mode: "none", value: 0 }); // tidak disebut → manual, tetap ada
  assert.equal(r.settings.remainderWalletId, w("Jajan & Hiburan").id);

  const makanan = r.categories.find((c) => c.id === "makanan"); // cocok nama, tanpa beda huruf
  assert.equal(makanan.walletId, "w_kebutuhan");
  assert.equal(makanan.priority, "wajib");
  const nonton = r.categories.find((c) => c.name === "Nonton");
  assert.equal(nonton.group, "keinginan");
  assert.equal(r.categories.find((c) => c.name === "Reksadana").group, "tabungan");
  const usaha = r.categories.find((c) => c.name === "Usaha istri");
  assert.equal(usaha.directWalletId, w("Tabungan").id);
  assert.equal(r.categories.length, DEFAULT_CATEGORIES.length + 4);

  // Gaji 11 jt: 1 jt sekolah, lalu 50%/20% dari 10 jt, sisa 3 jt ke Jajan
  const gaji = r.categories.find((c) => c.id === "in_gaji");
  const splits = Object.fromEntries(allocate(11_000_000, gaji, r.wallets, r.settings).map((s) => [r.wallets.find((x) => x.id === s.walletId).name, s.amount]));
  assert.deepEqual(splits, { "Sekolah Anak": 1_000_000, Kebutuhan: 5_000_000, Tabungan: 2_000_000, "Jajan & Hiburan": 3_000_000 });
  assert.ok(r.changes.some((c) => /Keinginan tidak disebut/.test(c)));
});

test("tempel rencana: kesalahan dijelaskan per baris", () => {
  const p = parsePlan("🍚 Makan\n[DOMPET]\nA | 150%\nB | kira-kira\n[PENGELUARAN]\nX | A | darurat");
  assert.deepEqual(p.errors.map((e) => e.line), [1, 3, 4, 6]);
  const r = applyPlan(parsePlan("[PENGELUARAN]\nBensin | Dompet Hantu | penting"), config);
  assert.equal(r.ok, false);
  assert.match(r.errors[0].msg, /Dompet Hantu/);
  assert.equal(parsePlan("[DOMPET]\nA | sisa\nB | sisa").errors.length, 1);
});

test("rencana saat ini bisa diekspor dan dibaca ulang tanpa perubahan", () => {
  const applied = applyPlan(parsePlan(PLAN), config);
  const text = exportPlan(applied);
  assert.match(text, /🎓 Sekolah Anak \| Rp1\.000\.000/);
  assert.match(text, /🎉 Jajan & Hiburan \| sisa/);
  const again = applyPlan(parsePlan(text), applied);
  assert.equal(again.ok, true);
  assert.deepEqual(again.wallets, applied.wallets);
  assert.deepEqual(again.categories, applied.categories);
  assert.deepEqual(again.settings, applied.settings);
});
