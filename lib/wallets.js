// Dompet (pos), aturan pembagian pemasukan, saldo, dan pengelolaan kategori.
import crypto from "node:crypto";
import { PRIORITIES, GROUPS, UNASSIGNED } from "./categories.js";

const badRequest = (msg) => Object.assign(new Error(msg), { status: 400 });
const clean = (s, max) => String(s ?? "").trim().slice(0, max);
const HEX = /^#[0-9a-fA-F]{6}$/;
export const newId = (prefix) => `${prefix}_${crypto.randomBytes(5).toString("hex")}`;

/** Nama dompet untuk ditampilkan, termasuk dompet virtual "Belum dibagi". */
export function walletName(wallets, id) {
  if (!id || id === UNASSIGNED) return "Belum dibagi";
  return wallets.find((w) => w.id === id)?.name ?? "Dompet terhapus";
}

/**
 * Usulan pembagian pemasukan ke dompet.
 * 1) Kategori pemasukan dengan directWalletId -> seluruhnya ke dompet itu.
 * 2) Dompet "fixed" diisi dulu (selama dana cukup), lalu dompet "percent" dari jumlah awal.
 * 3) Sisa (termasuk pembulatan) ke dompet sisa (settings.remainderWalletId), atau "Belum dibagi".
 */
export function allocate(amount, category, wallets, settings = {}) {
  amount = Math.max(0, Math.round(Number(amount) || 0));
  if (!amount) return [];
  if (category?.directWalletId && wallets.some((w) => w.id === category.directWalletId)) {
    return [{ walletId: category.directWalletId, amount }];
  }
  const out = new Map();
  let left = amount;
  for (const w of wallets.filter((w) => w.allocation?.mode === "fixed")) {
    const v = Math.min(left, Math.round(w.allocation.value || 0));
    if (v > 0) { out.set(w.id, v); left -= v; }
  }
  // Persentase dihitung dari sisa setelah nominal tetap.
  const base = left;
  for (const w of wallets.filter((w) => w.allocation?.mode === "percent")) {
    const v = Math.min(left, Math.floor((base * (w.allocation.value || 0)) / 100));
    if (v > 0) { out.set(w.id, (out.get(w.id) ?? 0) + v); left -= v; }
  }
  if (left > 0) {
    const rem = wallets.some((w) => w.id === settings.remainderWalletId) ? settings.remainderWalletId : UNASSIGNED;
    out.set(rem, (out.get(rem) ?? 0) + left);
  }
  return [...out].map(([walletId, amount]) => ({ walletId, amount }));
}

/** Pergerakan saldo satu transaksi: [{ walletId, delta }]. Pemasukan yang belum dibagi masuk "Belum dibagi". */
export function movements(t) {
  if (t.type === "income") {
    const splits = (t.splits ?? []).filter((s) => s.amount > 0);
    const assigned = splits.reduce((s, x) => s + x.amount, 0);
    const out = splits.map((s) => ({ walletId: s.walletId, delta: s.amount }));
    if (t.amount - assigned > 0) out.push({ walletId: UNASSIGNED, delta: t.amount - assigned });
    return out;
  }
  if (t.type === "expense") return [{ walletId: t.walletId || UNASSIGNED, delta: -t.amount }];
  if (t.type === "transfer") return [
    { walletId: t.fromWalletId || UNASSIGNED, delta: -t.amount },
    { walletId: t.toWalletId || UNASSIGNED, delta: t.amount },
  ];
  return [];
}

/** Saldo per dompet (hingga tanggal `until`, inklusif, bila diisi). */
export function balances(transactions, wallets, until) {
  const bal = new Map(wallets.map((w) => [w.id, w.initialBalance || 0]));
  bal.set(UNASSIGNED, 0);
  for (const t of transactions) {
    if (until && t.date > until) continue;
    for (const m of movements(t)) {
      const id = bal.has(m.walletId) ? m.walletId : UNASSIGNED; // dompet yang sudah dihapus
      bal.set(id, bal.get(id) + m.delta);
    }
  }
  return bal;
}

// ---------------- Validasi dompet & kategori ----------------

export function normalizeWallet(input, existing = {}) {
  const name = clean(input?.name, 40);
  if (!name) throw badRequest("Nama dompet wajib diisi.");
  const mode = ["percent", "fixed", "none"].includes(input?.allocation?.mode) ? input.allocation.mode : "none";
  const value = Number(input?.allocation?.value) || 0;
  if (mode === "percent" && (value < 0 || value > 100)) throw badRequest("Persentase harus 0–100.");
  if (mode === "fixed" && value < 0) throw badRequest("Nominal tetap tidak boleh negatif.");
  const initialBalance = Math.round(Number(input?.initialBalance) || 0);
  return {
    id: existing.id ?? newId("w"),
    name,
    icon: clean(input?.icon, 8) || "👛",
    color: HEX.test(input?.color) ? input.color : existing.color ?? "#257de0",
    allocation: { mode, value: mode === "none" ? 0 : Math.round(value * 100) / 100 },
    initialBalance,
  };
}

export function normalizeCategory(input, wallets, existing = {}) {
  const type = existing.type ?? input?.type;
  if (type !== "income" && type !== "expense") throw badRequest("Jenis kategori harus pemasukan atau pengeluaran.");
  const name = clean(input?.name, 50);
  if (!name) throw badRequest("Nama kategori wajib diisi.");
  const walletOk = (id) => !id || wallets.some((w) => w.id === id);
  const cat = { id: existing.id ?? newId(type === "income" ? "in" : "ex"), type, name, icon: clean(input?.icon, 8) || (type === "income" ? "💵" : "🏷️") };
  if (type === "income") {
    if (!walletOk(input?.directWalletId)) throw badRequest("Dompet tujuan tidak dikenal.");
    cat.directWalletId = input?.directWalletId || null;
  } else {
    if (!GROUPS.some((g) => g.id === input?.group)) throw badRequest("Kelompok (kebutuhan/keinginan/tabungan) tidak dikenal.");
    if (!PRIORITIES.some((p) => p.id === input?.priority)) throw badRequest("Prioritas tidak dikenal.");
    if (!walletOk(input?.walletId)) throw badRequest("Dompet bawaan tidak dikenal.");
    Object.assign(cat, { group: input.group, priority: input.priority, walletId: input?.walletId || null });
  }
  return cat;
}

/**
 * Membuat kategori dari teks, satu baris satu kategori. Emoji di awal baris dipakai sebagai ikon.
 * Contoh: "🍚 Belanja dapur", "Uang sekolah". Nama yang sudah ada dilewati.
 */
export function parseCategoryList(text, type, existing, defaults = {}) {
  const seen = new Set(existing.filter((c) => c.type === type).map((c) => c.name.toLowerCase()));
  const out = [];
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim();
    if (!line) continue;
    const m = line.match(/^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s*(.*)$/u);
    const icon = m ? m[1] : undefined;
    const name = (m ? m[2] : line).trim().slice(0, 50);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ type, name, icon, ...defaults });
  }
  return out;
}

/** Ubah transaksi versi lama (source/category tetap) ke model kategori baru. */
export function migrateTransaction(t) {
  if (t.type === "income" && !t.category && t.source) {
    const { source, ...rest } = t;
    return { ...rest, category: `in_${source}`, splits: t.splits ?? [] };
  }
  return null;
}
