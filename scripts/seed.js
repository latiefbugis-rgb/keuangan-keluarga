// Mengisi data contoh 3 bulan terakhir untuk mencoba aplikasi: npm run seed
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import { openStore } from "../lib/store.js";
import { DEFAULT_CATEGORIES, DEFAULT_WALLETS, DEFAULT_SETTINGS } from "../lib/categories.js";
import { allocate, balances } from "../lib/wallets.js";
import { toISO } from "../lib/finance.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const store = await openStore(path.join(here, "..", "data", "db.json"));

let seed = 42;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const between = (a, b) => Math.round((a + rand() * (b - a)) / 1000) * 1000;
const randDay = (a, b) => a + Math.floor(rand() * (b - a + 1));

const now = new Date();
const tx = [];
const add = (date, t) => {
  if (date > toISO(now)) return;
  tx.push({ id: crypto.randomUUID(), date, member: "", note: "", createdAt: new Date().toISOString(), ...t });
};
const cat = (id) => DEFAULT_CATEGORIES.find((c) => c.id === id);
const income = (date, source, amount, note, member) => {
  const category = `in_${source}`;
  add(date, { type: "income", category, amount, note, member, splits: allocate(amount, cat(category), DEFAULT_WALLETS, DEFAULT_SETTINGS) });
};
const expense = (date, category, amount, note, member = "") =>
  add(date, { type: "expense", category, priority: cat(category).priority, walletId: cat(category).walletId, amount, note, member });

// Contoh pindah dana antar dompet karena kebutuhan mendadak
const transferDay = toISO(new Date(Date.UTC(now.getFullYear(), now.getMonth(), Math.min(now.getDate(), 8))));
add(transferDay, { type: "transfer", fromWalletId: "w_keinginan", toWalletId: "w_kebutuhan", amount: 500000, note: "Tambahan untuk biaya berobat" });

for (let m = 2; m >= 0; m--) {
  const y = now.getFullYear(), mo = now.getMonth() - m;
  const day = (d) => toISO(new Date(Date.UTC(y, mo, d)));
  const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  income(day(1), "gaji", 9500000, "Gaji Ayah", "Ayah");
  income(day(1), "gaji", 6000000, "Gaji Ibu", "Ibu");
  income(day(randDay(8, 20)), "usaha", between(1500000, 3000000), "Jualan kue online", "Ibu");
  if (rand() > 0.5) income(day(25), "freelance", between(500000, 1500000), "Proyek desain", "Ayah");
  expense(day(2), "tempat_tinggal", 3500000, "Cicilan KPR");
  expense(day(2), "tabungan", 2000000, "Setor tabungan otomatis");
  expense(day(3), "investasi", 1000000, "Reksa dana bulanan");
  expense(day(5), "utilitas", between(700000, 900000), "Listrik + air + internet");
  expense(day(5), "pendidikan", 1250000, "SPP sekolah anak");
  expense(day(10), "cicilan", 1200000, "Cicilan motor");
  expense(day(12), "kesehatan", 450000, "BPJS keluarga");
  expense(day(15), "sosial", 500000, "Sedekah & arisan");
  for (let d = 1; d <= last; d += 3) expense(day(d), "makanan", between(250000, 450000), "Belanja dapur");
  for (let d = 2; d <= last; d += 7) expense(day(d), "transportasi", between(150000, 250000), "Bensin");
  for (let d = 6; d <= last; d += 7) expense(day(d), "makan_luar", between(150000, 400000), "Makan keluarga akhir pekan");
  expense(day(randDay(10, 25)), "hiburan", between(300000, 800000), "Nonton & rekreasi");
  expense(day(randDay(5, 25)), "belanja_pribadi", between(300000, 1200000), "Pakaian");
  expense(day(randDay(5, 25)), "anak", between(200000, 500000), "Mainan & buku anak");
  expense(day(20), "rumah_tangga", between(150000, 350000), "Sabun, deterjen, dll");
}

// Tutup kekurangan dompet Kebutuhan dari dompet Keinginan, seperti yang biasa dilakukan keluarga.
for (let m = 2; m >= 0; m--) {
  const end = toISO(new Date(Date.UTC(now.getFullYear(), now.getMonth() - m + 1, 0)));
  const short = -(balances(tx.filter((t) => t.date <= end), DEFAULT_WALLETS).get("w_kebutuhan") ?? 0);
  if (short > 0) add(m === 0 ? toISO(now) : end, { type: "transfer", fromWalletId: "w_keinginan", toWalletId: "w_kebutuhan", amount: Math.ceil(short / 50000) * 50000, note: "Menutup kekurangan pos kebutuhan" });
}

await store.setConfig("categories", DEFAULT_CATEGORIES);
await store.setConfig("wallets", DEFAULT_WALLETS);
await store.setConfig("settings", DEFAULT_SETTINGS);
await store.replaceAll(tx);
console.log(`Data contoh dibuat: ${tx.length} transaksi -> ${store.description}`);
await store.close();
