import { test } from "node:test";
import assert from "node:assert/strict";
import { allocate, balances, normalizeWallet, normalizeCategory, parseCategoryList, migrateTransaction } from "../lib/wallets.js";
import { normalizeTransaction, summarize } from "../lib/finance.js";
import { parseAmount, parseDate, readRows, planImport } from "../lib/importer.js";
import { DEFAULT_CATEGORIES, DEFAULT_WALLETS, DEFAULT_SETTINGS, UNASSIGNED } from "../lib/categories.js";

const cat = (id) => DEFAULT_CATEGORIES.find((c) => c.id === id);
const ctx = { categories: DEFAULT_CATEGORIES, wallets: DEFAULT_WALLETS };

test("pemasukan dibagi otomatis 50/30/20", () => {
  assert.deepEqual(allocate(10_000_000, cat("in_gaji"), DEFAULT_WALLETS, DEFAULT_SETTINGS), [
    { walletId: "w_kebutuhan", amount: 5_000_000 },
    { walletId: "w_keinginan", amount: 3_000_000 },
    { walletId: "w_tabungan", amount: 2_000_000 },
  ]);
  // pembulatan masuk dompet sisa
  const s = allocate(1001, cat("in_gaji"), DEFAULT_WALLETS, DEFAULT_SETTINGS);
  assert.equal(s.reduce((a, x) => a + x.amount, 0), 1001);
});

test("kategori pemasukan bisa langsung ke satu dompet", () => {
  assert.deepEqual(allocate(500_000, cat("in_investasi"), DEFAULT_WALLETS, DEFAULT_SETTINGS), [{ walletId: "w_tabungan", amount: 500_000 }]);
});

test("nominal tetap diisi dulu, lalu persen dari sisanya, sisa ke 'Belum dibagi' bila tidak ada dompet sisa", () => {
  const wallets = [
    { id: "a", allocation: { mode: "fixed", value: 1_250_000 } },
    { id: "b", allocation: { mode: "percent", value: 40 } },
  ];
  assert.deepEqual(allocate(5_000_000, null, wallets, {}), [
    { walletId: "a", amount: 1_250_000 },
    { walletId: "b", amount: 1_500_000 }, // 40% dari sisa 3.750.000
    { walletId: UNASSIGNED, amount: 2_250_000 },
  ]);
  // dana tidak cukup untuk nominal tetap
  assert.deepEqual(allocate(1_000_000, null, wallets, {}), [{ walletId: "a", amount: 1_000_000 }]);
});

test("saldo dompet: pemasukan, pengeluaran, pindah dana, sisa belum dibagi", () => {
  const tx = [
    normalizeTransaction({ type: "income", category: "in_gaji", amount: 10_000_000, date: "2026-12-01",
      splits: [{ walletId: "w_kebutuhan", amount: 6_000_000 }, { walletId: "w_tabungan", amount: 2_000_000 }] }, ctx),
    normalizeTransaction({ type: "expense", category: "makanan", amount: 1_000_000, date: "2026-12-02", walletId: "w_kebutuhan" }, ctx),
    normalizeTransaction({ type: "transfer", amount: 500_000, date: "2026-12-03", fromWalletId: "w_tabungan", toWalletId: "w_kebutuhan" }, ctx),
    normalizeTransaction({ type: "transfer", amount: 2_000_000, date: "2026-12-04", fromWalletId: UNASSIGNED, toWalletId: "w_keinginan" }, ctx),
  ];
  const b = balances(tx, DEFAULT_WALLETS);
  assert.equal(b.get("w_kebutuhan"), 5_500_000);
  assert.equal(b.get("w_tabungan"), 1_500_000);
  assert.equal(b.get("w_keinginan"), 2_000_000);
  assert.equal(b.get(UNASSIGNED), 0);
  // Pindah dana tidak dihitung sebagai pemasukan/pengeluaran
  const s = summarize(tx, "month", "2026-12-10");
  assert.equal(s.totals.income, 10_000_000);
  assert.equal(s.totals.expense, 1_000_000);
  assert.equal(s.totals.transactionCount, 2);
  // Saldo awal ikut dihitung
  assert.equal(balances([], [{ id: "x", initialBalance: 750_000 }]).get("x"), 750_000);
});

test("validasi transaksi dompet", () => {
  assert.throws(() => normalizeTransaction({ type: "income", category: "in_gaji", amount: 100, date: "2026-12-01", splits: [{ walletId: "w_kebutuhan", amount: 200 }] }, ctx), /melebihi/);
  assert.throws(() => normalizeTransaction({ type: "transfer", amount: 100, date: "2026-12-01", fromWalletId: "w_kebutuhan", toWalletId: "w_kebutuhan" }, ctx), /berbeda/);
  assert.throws(() => normalizeTransaction({ type: "expense", category: "makanan", amount: 100, date: "2026-12-01", walletId: "zzz" }, ctx), /Dompet/);
  const t = normalizeTransaction({ type: "expense", category: "makanan", amount: 100, date: "2024-01-15" }, ctx);
  assert.equal(t.walletId, UNASSIGNED);
  assert.equal(t.date, "2024-01-15"); // transaksi lampau boleh
});

test("dompet & kategori buatan sendiri", () => {
  const w = normalizeWallet({ name: "Sekolah Anak", icon: "🎓", color: "#6a4ce2", allocation: { mode: "fixed", value: 1_250_000 } });
  assert.equal(w.allocation.mode, "fixed");
  assert.throws(() => normalizeWallet({ name: "X", allocation: { mode: "percent", value: 150 } }), /0–100/);
  const c = normalizeCategory({ type: "expense", name: "Arisan", icon: "🤝", group: "keinginan", priority: "penting", walletId: w.id }, [w]);
  assert.equal(c.walletId, w.id);
  assert.throws(() => normalizeCategory({ type: "expense", name: "Y", group: "abc", priority: "wajib" }, []), /Kelompok/);
});

test("kategori dari daftar teks", () => {
  const list = parseCategoryList("🍚 Belanja dapur\n- Uang sekolah\n\n⛽ Bensin\nmakanan & belanja dapur\nBensin", "expense", DEFAULT_CATEGORIES, { group: "kebutuhan", priority: "penting" });
  assert.deepEqual(list.map((c) => [c.icon, c.name]), [["🍚", "Belanja dapur"], [undefined, "Uang sekolah"], ["⛽", "Bensin"]]);
});

test("migrasi transaksi versi lama", () => {
  assert.deepEqual(migrateTransaction({ type: "income", source: "gaji", amount: 1, date: "2026-01-01" }),
    { type: "income", category: "in_gaji", amount: 1, date: "2026-01-01", splits: [] });
  assert.equal(migrateTransaction({ type: "expense", category: "makanan" }), null);
});

test("impor CSV Money Lover", () => {
  assert.equal(parseAmount("-13,000.00"), -13000);
  assert.equal(parseAmount("Rp 1.250.000"), 1250000);
  assert.equal(parseAmount("1.250.000,50"), 1250001);
  assert.equal(parseAmount("15000"), 15000);
  assert.equal(parseDate("23/12/2026"), "2026-12-23");
  assert.equal(parseDate("2026-12-23"), "2026-12-23");
  assert.equal(parseDate("Tuesday, 23 December 2026"), "2026-12-23");
  assert.equal(parseDate("23 Desember 2026"), "2026-12-23");
  assert.equal(parseDate("31/02/2026"), null);

  const csv = [
    '"Id";"Date";"Category";"Amount";"Currency";"Note";"Wallet"',
    '1;23/12/2026;"Tagihan telepon";"-100,000.00";IDR;"kartu telkomsel";"Dompet Bank"',
    '2;23/12/2026;"Jajan";-13000;IDR;"";"Dompet Bank"',
    '3;01/12/2026;"Gaji";18425000;IDR;"";"Dompet Bank"',
    '4;02/12/2026;"Outgoing Transfer";-50000;IDR;"";"Dompet Bank"',
    '5;bukan-tanggal;"Jajan";-1000;IDR;"";"Dompet Bank"',
  ].join("\n");
  const { records, skipped } = readRows(csv);
  assert.equal(records.length, 3);
  assert.equal(skipped.length, 2);
  assert.deepEqual(records[0], { date: "2026-12-23", amount: 100000, type: "expense", category: "Tagihan telepon", wallet: "Dompet Bank", note: "kartu telkomsel" });

  const plan = planImport(records, ctx);
  assert.deepEqual(plan.newWallets.map((w) => w.name), ["Dompet Bank"]);
  assert.deepEqual(plan.newCategories.map((c) => `${c.type}:${c.name}`).sort(), ["expense:Jajan", "expense:Tagihan telepon"]);
  const gaji = plan.transactions.find((t) => t.type === "income");
  assert.equal(gaji.category, "in_gaji"); // cocok dengan kategori yang sudah ada (tanpa beda huruf besar/kecil)
  assert.deepEqual(gaji.splits, [{ walletId: plan.newWallets[0].id, amount: 18425000 }]);
  const all = { categories: [...DEFAULT_CATEGORIES, ...plan.newCategories], wallets: [...DEFAULT_WALLETS, ...plan.newWallets] };
  for (const t of plan.transactions) normalizeTransaction(t, all); // semua valid
});
