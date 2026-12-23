import { test } from "node:test";
import assert from "node:assert/strict";
import { periodRange, shiftDate, summarize, insights, normalizeTransaction } from "../lib/finance.js";
import { sanitizeHistory, offlineAdvice } from "../lib/advisor.js";

const tx = [
  { type: "income", category: "in_gaji", amount: 10_000_000, date: "2026-12-01" },
  { type: "income", category: "in_usaha", amount: 2_000_000, date: "2026-12-10" },
  { type: "expense", category: "makanan", priority: "wajib", amount: 3_000_000, date: "2026-12-02" },
  { type: "expense", category: "hiburan", priority: "keinginan", amount: 1_000_000, date: "2026-12-09" },
  { type: "expense", category: "tabungan", priority: "wajib", amount: 2_000_000, date: "2026-12-03" },
  { type: "expense", category: "makanan", priority: "wajib", amount: 500_000, date: "2026-11-30" },
];

test("rentang periode", () => {
  assert.deepEqual(periodRange("week", "2026-12-13").start, "2026-12-07"); // Minggu -> Senin sebelumnya
  assert.deepEqual(periodRange("week", "2026-12-13").end, "2026-12-13");
  assert.equal(periodRange("month", "2026-02-10").end, "2026-02-28");
  assert.equal(periodRange("year", "2026-06-01").start, "2026-01-01");
  assert.equal(shiftDate("month", "2026-01-31", 1), "2026-02-01");
});

test("ringkasan bulanan", () => {
  const s = summarize(tx, "month", "2026-12-13");
  assert.equal(s.totals.income, 12_000_000);
  assert.equal(s.totals.expense, 6_000_000);
  assert.equal(s.totals.balance, 6_000_000);
  assert.equal(s.incomeBySource[0].id, "in_gaji");
  assert.equal(s.incomeBySource[0].icon, "💼");
  assert.equal(s.expenseByCategory[0].id, "makanan");
  assert.equal(s.expenseByPriority.find((p) => p.id === "wajib").amount, 5_000_000);
  assert.equal(s.allocation.find((a) => a.id === "tabungan").ofIncome, 16.7);
  assert.equal(s.trend.length, 31);
  assert.equal(s.totals.savingsRate, 66.7); // (6jt sisa + 2jt tabungan) / 12jt
});

test("ringkasan harian & tahunan", () => {
  assert.equal(summarize(tx, "day", "2026-12-02").totals.expense, 3_000_000);
  const y = summarize(tx, "year", "2026-12-02");
  assert.equal(y.trend.length, 12);
  assert.equal(y.trend[10].expense, 500_000);
});

test("wawasan otomatis", () => {
  const out = insights(summarize(tx, "month", "2026-12-13"));
  assert.ok(out.some((i) => i.level === "good"));
  assert.equal(insights(summarize([], "month", "2026-12-13"))[0].level, "info");
});

test("validasi transaksi", () => {
  const t = normalizeTransaction({ type: "expense", amount: "15000", date: "2026-12-01", category: "makan_luar" });
  assert.equal(t.priority, "keinginan");
  assert.throws(() => normalizeTransaction({ type: "expense", amount: -1, date: "2026-13-01", category: "x" }), /Jumlah/);
  assert.throws(() => normalizeTransaction({ type: "income", amount: 1, date: "2026-12-01", category: "x" }), /Kategori pemasukan/);
});

test("penasihat offline & riwayat", () => {
  assert.deepEqual(sanitizeHistory([{ role: "assistant", content: "hai" }, { role: "user", content: "x" }, { role: "system", content: "y" }]),
    [{ role: "user", content: "x" }]);
  assert.match(offlineAdvice("berapa dana darurat?", tx, "2026-12-13"), /Dana darurat/);
  assert.match(offlineAdvice("mau hemat", tx, "2026-12-13"), /Hiburan/);
});
