// Target pengeluaran per dompet:
//   bulanan  – tagihan yang harus lunas setiap bulan (SPP, BPJS, cicilan motor)
//   batas    – batas belanja bulanan yang jangan sampai terlewati (belanja harian, bensin)
//   lunas    – utang/cicilan dengan total tertentu yang ingin dilunasi (pinjaman, uang pangkal)
//   tabungan – dana yang dikumpulkan sebelum tenggat (Lebaran, kurban, pajak, dana darurat)
import { newId, balances } from "./wallets.js";

export const TARGET_KINDS = [
  { id: "bulanan", label: "Tagihan bulanan", icon: "🔁", hint: "Harus lunas setiap bulan" },
  { id: "batas", label: "Batas belanja bulanan", icon: "📏", hint: "Jangan sampai terlewati" },
  { id: "lunas", label: "Pelunasan", icon: "🏁", hint: "Total yang ingin dilunasi" },
  { id: "tabungan", label: "Tabungan tujuan", icon: "🏦", hint: "Dikumpulkan sebelum tenggat" },
];
const KIND_IDS = TARGET_KINDS.map((k) => k.id);
const YM = /^\d{4}-(0[1-9]|1[0-2])$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
const clean = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const validDate = (s) => YMD.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z")) && new Date(s + "T00:00:00Z").toISOString().startsWith(s);

// Jenis target yang bisa ditautkan ke kategori (semua pengeluaran kategori itu ikut terhitung).
export const LINKABLE = ["bulanan", "batas"];

export function normalizeTarget(input, wallets, existing = {}, categories = null) {
  const name = clean(input?.name, 60);
  if (!name) throw bad("Nama target wajib diisi.");
  if (!wallets.some((w) => w.id === input?.walletId)) throw bad("Pilih dompet untuk target ini.");
  const kind = input?.kind;
  if (!KIND_IDS.includes(kind)) throw bad("Jenis target tidak dikenal.");
  const amount = Math.round(Number(input?.amount));
  if (!(amount > 0)) throw bad("Jumlah target harus lebih dari 0.");
  const t = { id: existing.id ?? newId("t"), name, icon: clean(input?.icon, 8) || TARGET_KINDS.find((k) => k.id === kind).icon, walletId: input.walletId, kind, amount };
  if (kind === "bulanan" || kind === "batas") {
    for (const k of ["startMonth", "endMonth"]) {
      if (input?.[k] && !YM.test(input[k])) throw bad("Bulan harus berformat YYYY-MM.");
      t[k] = input?.[k] || null;
    }
    if (t.startMonth && t.endMonth && t.startMonth > t.endMonth) throw bad("Bulan mulai harus sebelum bulan selesai.");
    const ids = Array.isArray(input?.categories) ? input.categories : (input?.categories === undefined ? existing.categories ?? [] : []);
    t.categories = [...new Set(ids.filter((id) => typeof id === "string" && (!categories || categories.some((c) => c.id === id && c.type === "expense"))))];
    if (kind === "bulanan") t.manualDone = (Array.isArray(input?.manualDone) ? input.manualDone : existing.manualDone ?? []).filter((m) => YM.test(m));
  } else {
    if (input?.deadline && !validDate(input.deadline)) throw bad("Tenggat harus tanggal yang valid.");
    t.deadline = input?.deadline || null;
    if (kind === "lunas") {
      t.paidBefore = Math.max(0, Math.round(Number(input?.paidBefore) || 0));
    }
  }
  return t;
}

const monthOf = (d) => d.slice(0, 7);
const daysBetween = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
const addMonths = (ym, n) => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};

const monthsBetween = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));

export const isActive = (t, month) =>
  (t.kind !== "bulanan" && t.kind !== "batas") || ((!t.startMonth || month >= t.startMonth) && (!t.endMonth || month <= t.endMonth));

/**
 * Target mana saja yang dihitung untuk sebuah pengeluaran: target yang dipilih langsung (targetId),
 * atau — bila tidak dipilih — target bulanan/batas yang ditautkan ke kategorinya dan aktif pada bulan itu.
 */
export function targetsOfTransaction(tx, targets) {
  if (tx.type !== "expense") return [];
  if (tx.targetId) return [tx.targetId];
  const month = monthOf(tx.date);
  return targets.filter((t) => LINKABLE.includes(t.kind) && t.categories?.includes(tx.category) && isActive(t, month)).map((t) => t.id);
}

/**
 * Hitung kemajuan & status setiap target pada tanggal `today`.
 * state: bulanan → lunas|belum ; batas → kosong|aman|hampir|lewat ; lunas → lunas|berjalan ;
 *        tabungan → terbayar|terkumpul|kurang|terlambat ; di luar masa berlaku → nonaktif
 */
export function targetStatus(targets, transactions, wallets, today) {
  const month = monthOf(today);
  // Isi target (sub-dompet): dana yang disisihkan dari saldo dompet ke target lewat catatan "fund".
  const funds = new Map(); // targetId -> { net, first }
  for (const t of transactions) {
    if (t.type !== "fund" || !t.targetId) continue;
    const f = funds.get(t.targetId) ?? { net: 0, first: null, month: 0 };
    f.net += t.release ? -t.amount : t.amount;
    if (monthOf(t.date) === month) f.month += t.release ? -t.amount : t.amount;
    if (!f.first || monthOf(t.date) < f.first) f.first = monthOf(t.date);
    funds.set(t.targetId, f);
  }
  const spentFromIsi = new Map(); // pengeluaran sejak bulan target pertama kali diisi
  const paid = new Map(); // targetId -> { all, month, byMonth }
  for (const t of transactions) {
    for (const id of targetsOfTransaction(t, targets)) {
      const f = funds.get(id);
      if (f && monthOf(t.date) >= f.first) spentFromIsi.set(id, (spentFromIsi.get(id) ?? 0) + t.amount);
      const p = paid.get(id) ?? { all: 0, month: 0, byMonth: new Map(), count: 0 };
      p.all += t.amount;
      if (monthOf(t.date) === month) { p.month += t.amount; p.count++; }
      p.byMonth.set(monthOf(t.date), (p.byMonth.get(monthOf(t.date)) ?? 0) + t.amount);
      paid.set(id, p);
    }
  }
  const none = { all: 0, month: 0, byMonth: new Map(), count: 0 };

  return targets.map((t) => withFunding(t, month, (() => {
    const p = paid.get(t.id) ?? none;
    const f = funds.get(t.id);
    const raw = f ? f.net - (spentFromIsi.get(t.id) ?? 0) : 0;
    const isi = Math.max(0, raw);
    const base = { ...t, kindLabel: TARGET_KINDS.find((k) => k.id === t.kind)?.label, funded: !!f, isiRaw: raw, isi, overIsi: Math.max(0, -raw), paidMonth: p.month, paidAll: p.all, fundedMonth: f?.month ?? 0 };
    if (!isActive(t, month)) {
      return { ...base, state: "nonaktif", progress: 0, percent: 0, achieved: false,
        detail: t.startMonth && month < t.startMonth ? `Mulai ${monthLabel(t.startMonth)}` : `Berakhir ${monthLabel(t.endMonth)}` };
    }
    if (t.kind === "bulanan") {
      const manual = (t.manualDone ?? []).includes(month);
      const done = manual || p.month >= t.amount;
      return { ...base, progress: p.month, percent: done ? 100 : pct(p.month, t.amount), state: done ? "lunas" : "belum", achieved: done, manual,
        detail: done ? (manual && p.month < t.amount ? "Ditandai lunas" : "Lunas bulan ini") : p.month ? `Kurang Rp${(t.amount - p.month).toLocaleString("id-ID")}` : "Belum dibayar bulan ini" };
    }
    if (t.kind === "batas") {
      const per = pct(p.month, t.amount);
      const state = per > 100 ? "lewat" : per >= 80 ? "hampir" : p.month > 0 ? "aman" : "kosong";
      return { ...base, progress: p.month, percent: per, state, achieved: false, count: p.count,
        detail: state === "lewat" ? `Terlewati Rp${(p.month - t.amount).toLocaleString("id-ID")}` : `Sisa Rp${(t.amount - p.month).toLocaleString("id-ID")}` };
    }
    if (t.kind === "lunas") {
      const total = (t.paidBefore ?? 0) + p.all;
      const done = total >= t.amount;
      let eta = null;
      if (!done) {
        // rata-rata cicilan per bulan selama (paling banyak) 3 bulan terakhir sejak cicilan pertama
        const first = [...p.byMonth.keys()].sort()[0];
        const span = first ? Math.min(3, monthsBetween(first, month) + 1) : 0;
        const recent = span ? [...Array(span).keys()].reduce((s, i) => s + (p.byMonth.get(addMonths(month, -i)) ?? 0), 0) / span : 0;
        if (recent > 0) eta = addMonths(month, Math.ceil((t.amount - total) / recent));
      }
      return { ...base, progress: total, percent: done ? 100 : pct(total, t.amount), state: done ? "lunas" : "berjalan", achieved: done, eta,
        detail: done ? "LUNAS" : `Sisa Rp${(t.amount - total).toLocaleString("id-ID")}${eta ? ` · perkiraan lunas ${monthLabel(eta)}` : ""}${t.deadline ? ` · tenggat ${dateLabel(t.deadline)}` : ""}` };
    }
    // tabungan
    if (p.all >= t.amount) return { ...base, progress: p.all, percent: 100, state: "terbayar", achieved: true, detail: "Sudah dibayar" };
    const collected = p.all + isi;
    if (collected >= t.amount) return { ...base, progress: collected, percent: 100, state: "terkumpul", achieved: true, detail: "Dana sudah terkumpul, siap dibayar" };
    const short = t.amount - collected;
    let state = "kurang", detail = `Kurang Rp${short.toLocaleString("id-ID")}`;
    if (t.deadline) {
      const days = daysBetween(today, t.deadline);
      if (days < 0) { state = "terlambat"; detail += ` · tenggat ${dateLabel(t.deadline)} sudah lewat`; }
      else detail += ` · perlu ±Rp${Math.ceil(short / Math.max(1, days)).toLocaleString("id-ID")}/hari sampai ${dateLabel(t.deadline)}`;
    }
    return { ...base, progress: collected, percent: pct(collected, t.amount), state, achieved: false, detail };
  })()));
}

// Berapa lagi yang sebaiknya disisihkan ke target supaya kebutuhannya tertutup (need), kebutuhan bulan ini
// untuk pembagian otomatis (monthNeed), kebutuhan sebulan penuh (monthReq), dan yang sudah tertutup (covered).
function withFunding(t, month, s) {
  let need = 0;
  if (s.state !== "nonaktif" && !(s.kind === "tabungan" && s.state === "terbayar") && !(s.kind === "lunas" && s.achieved) && !(s.kind === "bulanan" && s.manual)) {
    const covered = s.kind === "bulanan" || s.kind === "batas" ? s.paidMonth : s.kind === "lunas" ? s.progress : s.paidAll;
    need = Math.max(0, t.amount - covered - s.isi);
  }
  let monthNeed = 0, monthReq = 0, covered = 0;
  if (s.state !== "nonaktif") {
    if (s.kind === "bulanan" || s.kind === "batas") {
      monthNeed = need;
      monthReq = t.amount;
      covered = s.kind === "bulanan" && s.manual ? t.amount : Math.min(t.amount, s.isi + s.paidMonth);
    } else if (s.kind === "tabungan" && s.state !== "terbayar") {
      // porsi bulan ini = sisa kebutuhan di awal bulan ÷ sisa bulan sampai tenggat (tanpa tenggat: 12 bulan)
      const monthsLeft = t.deadline ? Math.max(1, monthsBetween(month, monthOf(t.deadline)) + 1) : 12;
      const atStart = Math.max(0, need + Math.max(0, s.fundedMonth));
      monthReq = Math.ceil(atStart / monthsLeft);
      covered = Math.min(monthReq, Math.max(0, s.fundedMonth));
      monthNeed = Math.max(0, Math.min(need, monthReq - covered));
    }
  }
  return { ...s, need, monthNeed, monthReq, covered };
}

// Bagi `budget` ke daftar kebutuhan: penuh bila cukup, proporsional bila kurang. Mengembalikan jumlah terpakai.
function share(list, budget, key, out) {
  const total = list.reduce((a, s) => a + s[key], 0);
  if (!total || budget <= 0) return 0;
  if (total <= budget) {
    for (const s of list) out.set(s.id, (out.get(s.id) ?? 0) + s[key]);
    return total;
  }
  let used = 0;
  const parts = list.map((s) => {
    const exact = (budget * s[key]) / total;
    const v = Math.floor(exact);
    used += v;
    return { s, v, frac: exact - v };
  });
  for (const p of parts.sort((a, b) => b.frac - a.frac)) {
    if (used >= budget) break;
    p.v++; used++;
  }
  for (const p of parts) if (p.v) out.set(p.s.id, (out.get(p.s.id) ?? 0) + p.v);
  return used;
}

/**
 * Pembagian otomatis sesuai target. Kebutuhan bulan ini: tagihan, batas belanja, dan porsi tabungan.
 * - Bila pemasukan diperkirakan cukup (atau perkiraan belum ada): dibagi proporsional ke semua kebutuhan,
 *   sehingga pemasukan harian ikut mengisi belanja harian.
 * - Bila diperkirakan kurang: bertingkat — tagihan dulu, lalu batas belanja, lalu tabungan.
 * Kelebihan: pelunasan (sisa terkecil dulu), lalu dompet sisa (atau "Belum dibagi").
 */
export function allocateByTargets(amount, statuses, { remainderWalletId = null, expected = 0, received = 0 } = {}) {
  let left = Math.max(0, Math.round(Number(amount) || 0));
  const out = new Map();
  const of = (k) => statuses.filter((s) => s.kind === k && s.monthNeed > 0);
  const tiers = [of("bulanan"), of("batas"), of("tabungan")];
  const needs = tiers.flat().reduce((a, s) => a + s.monthNeed, 0);
  const short = expected > 0 && expected - received < needs;
  if (short) for (const tier of tiers) left -= share(tier, left, "monthNeed", out);
  else left -= share(tiers.flat(), left, "monthNeed", out);
  const toNeeds = Math.max(0, Math.round(Number(amount) || 0)) - left;
  for (const s of statuses.filter((x) => x.kind === "lunas" && x.need > 0).sort((a, b) => a.need - b.need || a.name.localeCompare(b.name))) {
    if (left <= 0) break;
    const v = Math.min(s.need, left);
    out.set(s.id, v);
    left -= v;
  }
  const byWallet = new Map();
  const funds = [];
  for (const [id, v] of out) {
    const s = statuses.find((x) => x.id === id);
    funds.push({ targetId: id, walletId: s.walletId, amount: v });
    byWallet.set(s.walletId, (byWallet.get(s.walletId) ?? 0) + v);
  }
  if (left > 0 && remainderWalletId) byWallet.set(remainderWalletId, (byWallet.get(remainderWalletId) ?? 0) + left);
  return {
    splits: [...byWallet].map(([walletId, amount]) => ({ walletId, amount })),
    funds, mode: short ? "prioritas" : "proporsional", needs, toNeeds,
    surplus: Math.max(0, Math.round(Number(amount) || 0) - toNeeds),
  };
}

/**
 * Sesuaikan isi target dengan pembagian dompet yang benar-benar disimpan (bisa diubah manual):
 * bila dompet menerima kurang dari rencana, isi targetnya diperkecil proporsional.
 */
export function fundsForSplits(plannedFunds, splits) {
  const res = [];
  for (const { walletId, amount } of splits) {
    const list = plannedFunds.filter((f) => f.walletId === walletId);
    const planned = list.reduce((a, f) => a + f.amount, 0);
    if (!planned) continue;
    if (amount >= planned) { res.push(...list); continue; }
    const scaled = new Map();
    share(list.map((f) => ({ id: f.targetId, v: f.amount })), amount, "v", scaled);
    for (const f of list) if (scaled.get(f.targetId)) res.push({ ...f, amount: scaled.get(f.targetId) });
  }
  return res;
}

const FILL_ORDER = { bulanan: 0, batas: 1, tabungan: 2, lunas: 3 };
/**
 * Usulan pengisian target dari dana `available` sebuah dompet: tagihan dulu, lalu batas belanja,
 * tabungan (tenggat terdekat dulu), terakhir pelunasan. Mengembalikan Map targetId -> jumlah.
 */
export function suggestFunding(statuses, walletId, available) {
  let left = Math.max(0, Math.round(available));
  const out = new Map();
  const list = statuses.filter((s) => s.walletId === walletId && s.need > 0)
    .sort((a, b) => FILL_ORDER[a.kind] - FILL_ORDER[b.kind] || (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") || a.name.localeCompare(b.name));
  for (const s of list) {
    const v = Math.min(s.need, left);
    if (v > 0) out.set(s.id, v);
    left -= v;
  }
  return out;
}

/** Saldo, dana yang disisihkan ke target, dan saldo bebas per dompet (+ usulan pengisian dari saldo bebas). */
export function fundSummary(statuses, transactions, wallets) {
  const bal = balances(transactions, wallets);
  const res = {};
  for (const w of wallets) {
    const balance = bal.get(w.id) ?? 0;
    const reserved = statuses.filter((s) => s.walletId === w.id).reduce((a, s) => a + s.isi, 0);
    const free = balance - reserved;
    res[w.id] = { balance, reserved, free, suggest: Object.fromEntries(suggestFunding(statuses, w.id, free)) };
  }
  return res;
}

/** Ringkasan untuk kartu Ringkasan dan konsultan. */
export function summarizeTargets(statuses) {
  const active = statuses.filter((s) => s.state !== "nonaktif");
  const of = (kind) => active.filter((s) => s.kind === kind);
  return {
    bills: { done: of("bulanan").filter((s) => s.achieved).length, total: of("bulanan").length },
    limits: { over: of("batas").filter((s) => s.state === "lewat").length, near: of("batas").filter((s) => s.state === "hampir").length, total: of("batas").length },
    payoffs: of("lunas").map(({ id, name, icon, amount, progress, percent, state, detail }) => ({ id, name, icon, amount, progress, percent, state, detail })),
    savings: { done: of("tabungan").filter((s) => s.achieved).length, total: of("tabungan").length, late: of("tabungan").filter((s) => s.state === "terlambat").length },
    attention: active.filter((s) => ["lewat", "terlambat", "hampir"].includes(s.state) || (s.kind === "bulanan" && !s.achieved) || (s.kind === "tabungan" && s.state === "kurang"))
      .sort((a, b) => rank(a) - rank(b)).slice(0, 6)
      .map(({ id, name, icon, state, detail, percent }) => ({ id, name, icon, state, detail, percent })),
  };
}
const rank = (s) => ({ lewat: 0, terlambat: 1, hampir: 2, belum: 3, kurang: 4 })[s.state] ?? 5;

/** Target yang baru tercapai karena perubahan transaksi. */
export function newlyAchieved(before, after) {
  const was = new Map(before.map((s) => [s.id, s.achieved]));
  return after.filter((s) => s.achieved && !was.get(s.id)).map((s) => ({ id: s.id, name: s.name, icon: s.icon, kind: s.kind, state: s.state }));
}

// ---------- Tulisan waktu ("Jan–Jun 2027", "sebelum Mei 2027", "15/05/2027") ----------
const MONTHS = ["jan", "feb", "mar", "apr", "mei", "jun", "jul", "agu", "sep", "okt", "nov", "des"];
const ALIAS = { may: 4, agt: 7, aug: 7, oct: 9, dec: 11, des: 11, ags: 7 };
const NAMES = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
export const monthLabel = (ym) => (ym ? `${NAMES[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}` : "");
export const dateLabel = (d) => `${Number(d.slice(8, 10))} ${NAMES[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const lastDay = (ym) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10);
const dayBefore = (d) => new Date(Date.parse(d + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);

function monthIndex(word) {
  const w = word.toLowerCase().replace(/\.$/, "");
  const i = MONTHS.findIndex((m) => w.startsWith(m));
  if (i >= 0) return i;
  const a = Object.keys(ALIAS).find((k) => w.startsWith(k));
  return a ? ALIAS[a] : -1;
}
/** "Jun 2027" / "Juni" → { m, y } */
function parseMonth(text) {
  const m = text.trim().match(/^([a-zA-Z]+)\.?\s*(\d{4})?$/);
  if (!m) return null;
  const i = monthIndex(m[1]);
  return i < 0 ? null : { m: i, y: m[2] ? Number(m[2]) : null };
}
const ym = ({ m, y }) => `${y}-${String(m + 1).padStart(2, "0")}`;
function parseDate(text) {
  const s = text.trim();
  if (validDate(s)) return s;
  const d = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (d) {
    const iso = `${d[3]}-${d[2].padStart(2, "0")}-${d[1].padStart(2, "0")}`;
    return validDate(iso) ? iso : null;
  }
  const w = s.match(/^(\d{1,2})\s+([a-zA-Z]+)\.?\s+(\d{4})$/);
  if (w && monthIndex(w[2]) >= 0) {
    const iso = `${w[3]}-${String(monthIndex(w[2]) + 1).padStart(2, "0")}-${w[1].padStart(2, "0")}`;
    return validDate(iso) ? iso : null;
  }
  return null;
}

/**
 * Baca kolom waktu target. Mengembalikan { startMonth, endMonth, deadline } atau { error }.
 * bulanan/batas: "Jan–Jun 2027", "sampai Jun 2027", "mulai Jul 2027", "Jul 2027"
 * lunas/tabungan: "sebelum Feb 2027", "Mei 2027" (akhir bulan), "15/05/2027"
 */
export function parseWhen(text, kind) {
  const s = String(text ?? "").trim();
  if (!s || s === "-") return {};
  const low = s.toLowerCase();
  const err = { error: `waktu "${s}" tidak dikenali.` };
  if (kind === "bulanan" || kind === "batas") {
    const pre = low.match(/^(sampai|s\/d|hingga|mulai|sejak)\s+(.+)$/);
    if (pre) {
      const m = parseMonth(pre[2]);
      if (!m?.y) return err;
      return /^(mulai|sejak)/.test(pre[1]) ? { startMonth: ym(m) } : { endMonth: ym(m) };
    }
    const range = s.split(/\s*(?:[–—]|\s-\s|-(?=[a-zA-Z])|s\/d|sampai)\s*/i);
    if (range.length === 2) {
      const a = parseMonth(range[0]), b = parseMonth(range[1]);
      if (!a || !b?.y) return err;
      a.y ??= b.m >= a.m ? b.y : b.y - 1;
      return { startMonth: ym(a), endMonth: ym(b) };
    }
    const one = parseMonth(s);
    return one?.y ? { startMonth: ym(one), endMonth: ym(one) } : err;
  }
  const before = low.match(/^(sebelum|paling lambat|tenggat)\s+(.+)$/);
  const body = before ? s.slice(s.length - before[2].length) : s;
  const date = parseDate(body);
  if (date) return { deadline: before?.[1] === "sebelum" ? dayBefore(date) : date };
  const m = parseMonth(body);
  if (!m?.y) return err;
  if (before?.[1] === "sebelum") return { deadline: dayBefore(`${ym(m)}-01`) };
  return { deadline: lastDay(ym(m)) };
}

/** Kebalikan parseWhen, untuk ekspor rencana. */
export function formatWhen(t) {
  if (t.kind === "bulanan" || t.kind === "batas") {
    const { startMonth: a, endMonth: b } = t;
    if (a && b) return a === b ? monthLabel(a) : a.slice(0, 4) === b.slice(0, 4) ? `${NAMES[Number(a.slice(5)) - 1]}–${monthLabel(b)}` : `${monthLabel(a)}–${monthLabel(b)}`;
    if (b) return `sampai ${monthLabel(b)}`;
    if (a) return `mulai ${monthLabel(a)}`;
    return "";
  }
  if (!t.deadline) return "";
  if (t.deadline === lastDay(t.deadline.slice(0, 7))) return `sebelum ${monthLabel(addMonths(t.deadline.slice(0, 7), 1))}`;
  return `${t.deadline.slice(8, 10)}/${t.deadline.slice(5, 7)}/${t.deadline.slice(0, 4)}`;
}
