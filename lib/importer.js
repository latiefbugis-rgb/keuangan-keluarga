// Impor transaksi dari file CSV (mis. ekspor Money Lover, Excel/Google Sheets yang disimpan sebagai CSV).
import { UNASSIGNED } from "./categories.js";
import { normalizeCategory, normalizeWallet } from "./wallets.js";
import { isValidDate } from "./finance.js";

/** Pengurai CSV sederhana: mendukung tanda kutip, pemisah , ; atau tab (dideteksi otomatis). */
export function parseCSV(text) {
  text = String(text ?? "").replace(/^\uFEFF/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delim = [";", "\t", ","].map((d) => [d, firstLine.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === delim) { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim()));
}

const HEADERS = {
  date: ["date", "tanggal", "tgl", "waktu"],
  amount: ["amount", "jumlah", "nominal", "nilai", "total"],
  category: ["category", "kategori"],
  wallet: ["wallet", "dompet", "account", "akun", "rekening"],
  note: ["note", "catatan", "keterangan", "deskripsi", "description", "memo"],
  type: ["type", "jenis", "tipe"],
  income: ["income", "pemasukan", "masuk"],
  expense: ["expense", "pengeluaran", "keluar"],
};
function mapHeaders(header) {
  const h = header.map((x) => x.trim().toLowerCase());
  const find = (names) => h.findIndex((x) => names.includes(x));
  return Object.fromEntries(Object.entries(HEADERS).map(([k, names]) => [k, find(names)]));
}

/** "Rp -13.000", "-13,000.00", "1.250.000,50" -> angka (dibulatkan ke rupiah). */
export function parseAmount(raw) {
  let s = String(raw ?? "").trim();
  if (!s) return NaN;
  const neg = /^\(.*\)$/.test(s) || /-/.test(s);
  s = s.replace(/[^\d.,]/g, "");
  const lastDot = s.lastIndexOf("."), lastComma = s.lastIndexOf(",");
  let decimalSep = null;
  if (lastDot >= 0 && lastComma >= 0) decimalSep = lastDot > lastComma ? "." : ",";
  else {
    const sep = lastDot >= 0 ? "." : lastComma >= 0 ? "," : null;
    if (sep && s.split(sep).length === 2 && s.length - s.lastIndexOf(sep) - 1 !== 3) decimalSep = sep;
  }
  if (decimalSep) {
    const thousand = decimalSep === "." ? "," : ".";
    s = s.split(thousand).join("").replace(decimalSep, ".");
  } else s = s.replace(/[.,]/g, "");
  const n = Math.round(Number(s));
  return neg ? -n : n;
}

const MONTHS = {
  jan: 1, january: 1, januari: 1, feb: 2, february: 2, februari: 2, mar: 3, march: 3, maret: 3,
  apr: 4, april: 4, may: 5, mei: 5, jun: 6, june: 6, juni: 6, jul: 7, july: 7, juli: 7,
  aug: 8, august: 8, agu: 8, agt: 8, agustus: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, okt: 10, oktober: 10, nov: 11, november: 11, dec: 12, december: 12, des: 12, desember: 12,
};
const pad = (n) => String(n).padStart(2, "0");
const ymd = (y, m, d) => { y = Number(y); if (y < 100) y += 2000; const s = `${y}-${pad(m)}-${pad(d)}`; return isValidDate(s) ? s : null; };

/** Tanggal format Indonesia (hari/bulan/tahun), ISO, atau "23 Desember 2026". */
export function parseDate(raw) {
  const s = String(raw ?? "").trim();
  let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return ymd(m[1], m[2], m[3]);
  if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/))) return ymd(m[3], m[2], m[1]);
  if ((m = s.toLowerCase().match(/(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})/))) return MONTHS[m[2]] ? ymd(m[3], MONTHS[m[2]], m[1]) : null;
  return null;
}

const isTransferName = (name) => /transfer|pindah dana|pemindahan/i.test(name);

/** Ubah baris CSV menjadi rekaman sederhana, beserta daftar baris yang dilewati. */
export function readRows(text) {
  const rows = parseCSV(text);
  if (rows.length < 2) return { records: [], skipped: [{ line: 1, reason: "File kosong atau tidak ada baris data." }] };
  const col = mapHeaders(rows[0]);
  if (col.date < 0 || (col.amount < 0 && col.income < 0 && col.expense < 0) || col.category < 0) {
    return { records: [], skipped: [{ line: 1, reason: "Kolom wajib tidak ditemukan. Butuh kolom Tanggal/Date, Kategori/Category, dan Jumlah/Amount." }] };
  }
  const records = [], skipped = [];
  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    const get = (k) => (col[k] >= 0 ? (r[col[k]] ?? "").trim() : "");
    const date = parseDate(get("date"));
    if (!date) return skipped.push({ line, reason: `Tanggal tidak terbaca: "${get("date")}"` });
    let amount, type;
    if (col.amount >= 0) {
      amount = parseAmount(get("amount"));
      const t = get("type").toLowerCase();
      type = /income|pemasukan|masuk|kredit/.test(t) ? "income" : /expense|pengeluaran|keluar|debit/.test(t) ? "expense" : amount < 0 ? "expense" : "income";
    } else {
      const inc = parseAmount(get("income")), exp = parseAmount(get("expense"));
      if (Math.abs(inc) > 0) { amount = inc; type = "income"; } else { amount = exp; type = "expense"; }
    }
    amount = Math.abs(amount);
    if (!Number.isFinite(amount) || amount === 0) return skipped.push({ line, reason: "Jumlah kosong atau nol." });
    const category = get("category") || "Lainnya";
    if (isTransferName(category)) return skipped.push({ line, reason: "Transaksi transfer antar dompet dilewati." });
    records.push({ date, amount, type, category: category.slice(0, 50), wallet: get("wallet").slice(0, 40), note: get("note").slice(0, 200) });
  });
  return { records, skipped };
}

/**
 * Siapkan impor: cocokkan nama kategori & dompet (tanpa membedakan huruf besar/kecil),
 * buat yang belum ada, dan ubah rekaman menjadi transaksi.
 */
export function planImport(records, { categories, wallets }) {
  const newCategories = [], newWallets = [];
  const key = (s) => s.trim().toLowerCase();
  const allWallets = [...wallets];
  const allCats = [...categories];

  const walletFor = (name) => {
    if (!name) return UNASSIGNED;
    let w = allWallets.find((x) => key(x.name) === key(name));
    if (!w) {
      w = normalizeWallet({ name, icon: "👛", allocation: { mode: "none" } });
      allWallets.push(w); newWallets.push(w);
    }
    return w.id;
  };
  const categoryFor = (name, type) => {
    let c = allCats.find((x) => x.type === type && key(x.name) === key(name));
    if (!c) {
      c = normalizeCategory(type === "income" ? { type, name } : { type, name, group: "kebutuhan", priority: "penting" }, allWallets);
      allCats.push(c); newCategories.push(c);
    }
    return c;
  };

  const transactions = records.map((r) => {
    const walletId = walletFor(r.wallet);
    const cat = categoryFor(r.category, r.type);
    const base = { type: r.type, amount: r.amount, date: r.date, note: r.note, member: "", category: cat.id };
    if (r.type === "income") return { ...base, splits: walletId === UNASSIGNED ? [] : [{ walletId, amount: r.amount }] };
    return { ...base, priority: cat.priority, walletId };
  });
  return { transactions, newCategories, newWallets };
}
