// Perhitungan ringkasan keuangan: periode, total, pembagian, alokasi, dan wawasan.
import { PRIORITIES, GROUPS, PERIODS, DEFAULT_CATEGORIES, UNASSIGNED } from "./categories.js";

// ---------- Tanggal (string YYYY-MM-DD, tanpa zona waktu) ----------
const pad = (n) => String(n).padStart(2, "0");
export const toISO = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const parseISO = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
export const isValidDate = (s) =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && toISO(parseISO(s)) === s;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const MONTHS_LONG = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus",
  "September", "Oktober", "November", "Desember"];
const DAYS = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
const fmtDay = (d) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

/** Rentang [start, end] (inklusif) untuk periode yang memuat tanggal acuan. Minggu dimulai Senin. */
export function periodRange(period, dateStr) {
  const d = parseISO(dateStr);
  let start, end, label;
  if (period === "day") {
    start = end = d;
    label = `${DAYS[d.getUTCDay()]}, ${fmtDay(d)}`;
  } else if (period === "week") {
    const offset = (d.getUTCDay() + 6) % 7;
    start = addDays(d, -offset);
    end = addDays(start, 6);
    label = `${fmtDay(start)} – ${fmtDay(end)}`;
  } else if (period === "month") {
    start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
    end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
    label = `${MONTHS_LONG[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  } else if (period === "year") {
    start = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    end = new Date(Date.UTC(d.getUTCFullYear(), 11, 31));
    label = `Tahun ${d.getUTCFullYear()}`;
  } else {
    throw new Error(`Periode tidak dikenal: ${period}`);
  }
  return { start: toISO(start), end: toISO(end), label };
}

/** Geser tanggal acuan satu periode ke depan/belakang. */
export function shiftDate(period, dateStr, step) {
  const d = parseISO(dateStr);
  if (period === "day") return toISO(addDays(d, step));
  if (period === "week") return toISO(addDays(d, 7 * step));
  if (period === "month") return toISO(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + step, 1)));
  return toISO(new Date(Date.UTC(d.getUTCFullYear() + step, 0, 1)));
}

// Ember tren di dalam periode: hari -> 1 ember, minggu/bulan -> per hari, tahun -> per bulan.
function trendBuckets(period, start, end) {
  if (period === "year") {
    const y = Number(start.slice(0, 4));
    return MONTHS.map((m, i) => ({ key: `${y}-${pad(i + 1)}`, label: m, income: 0, expense: 0 }));
  }
  const out = [];
  for (let d = parseISO(start); toISO(d) <= end; d = addDays(d, 1)) {
    const label = period === "week" ? DAYS[d.getUTCDay()] : String(d.getUTCDate());
    out.push({ key: toISO(d), label, income: 0, expense: 0 });
  }
  return out;
}

const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

function breakdown(items, cats, total) {
  const map = new Map();
  for (const t of items) map.set(t.category, (map.get(t.category) ?? 0) + t.amount);
  return [...map.entries()]
    .map(([id, amount]) => {
      const c = cats.find((x) => x.id === id);
      return { id, label: c?.name ?? "Kategori terhapus", icon: c?.icon ?? "🏷️", amount, percent: pct(amount, total) };
    })
    .sort((a, b) => b.amount - a.amount);
}

const groupOf = (t, cats) => cats.find((c) => c.id === t.category)?.group ?? "keinginan";

/** Ringkasan lengkap untuk satu periode. */
export function summarize(transactions, period, dateStr, cats = DEFAULT_CATEGORIES) {
  const range = periodRange(period, dateStr);
  const inRange = transactions.filter((t) => t.date >= range.start && t.date <= range.end);
  const incomes = inRange.filter((t) => t.type === "income");
  const expenses = inRange.filter((t) => t.type === "expense");
  const totalIncome = incomes.reduce((s, t) => s + t.amount, 0);
  const totalExpense = expenses.reduce((s, t) => s + t.amount, 0);
  const savingsSpend = expenses.filter((t) => groupOf(t, cats) === "tabungan").reduce((s, t) => s + t.amount, 0);

  const buckets = trendBuckets(period, range.start, range.end);
  const byKey = new Map(buckets.map((b) => [b.key, b]));
  for (const t of inRange) {
    const b = byKey.get(period === "year" ? t.date.slice(0, 7) : t.date);
    if (b && t.type in b) b[t.type] += t.amount;
  }

  const days = Math.round((parseISO(range.end) - parseISO(range.start)) / 86400000) + 1;
  const byPriority = PRIORITIES.map((p) => {
    const amount = expenses.filter((t) => t.priority === p.id).reduce((s, t) => s + t.amount, 0);
    return { id: p.id, label: p.label, amount, percent: pct(amount, totalExpense), ofIncome: pct(amount, totalIncome) };
  });
  const allocation = GROUPS.map((g) => {
    const amount = expenses.filter((t) => groupOf(t, cats) === g.id).reduce((s, t) => s + t.amount, 0);
    return { id: g.id, label: g.label, amount, target: g.target, ofIncome: pct(amount, totalIncome) };
  });
  const remaining = totalIncome - totalExpense;

  return {
    period, date: dateStr, ...range, days,
    totals: {
      income: totalIncome,
      expense: totalExpense,
      balance: remaining,
      // Rasio tabungan = (sisa uang + yang sengaja ditabung/diinvestasikan) / pemasukan
      savingsRate: pct(Math.max(remaining, 0) + savingsSpend, totalIncome),
      expenseRatio: pct(totalExpense, totalIncome),
      avgDailyIncome: Math.round(totalIncome / days),
      avgDailyExpense: Math.round(totalExpense / days),
      transactionCount: inRange.filter((t) => t.type === "income" || t.type === "expense").length,
    },
    incomeBySource: breakdown(incomes, cats, totalIncome),
    expenseByCategory: breakdown(expenses, cats, totalExpense)
      .map((c) => ({ ...c, ofIncome: pct(c.amount, totalIncome), group: cats.find((x) => x.id === c.id)?.group })),
    expenseByPriority: byPriority,
    allocation,
    unallocated: { amount: Math.max(remaining, 0), ofIncome: pct(Math.max(remaining, 0), totalIncome) },
    trend: buckets,
    topExpenses: [...expenses].sort((a, b) => b.amount - a.amount).slice(0, 5),
  };
}

const rp = (n) => "Rp" + Math.round(n).toLocaleString("id-ID");

/** Wawasan otomatis berbasis aturan (selalu tersedia, tanpa AI). */
export function insights(summary, previous) {
  const out = [];
  const { totals, allocation, expenseByPriority, expenseByCategory, incomeBySource } = summary;
  if (totals.transactionCount === 0) {
    return [{ level: "info", text: "Belum ada transaksi pada periode ini. Mulai catat pemasukan dan pengeluaran keluarga." }];
  }
  if (totals.income === 0 && totals.expense > 0) {
    out.push({ level: "warning", text: `Ada pengeluaran ${rp(totals.expense)} tetapi belum ada pemasukan tercatat di periode ini.` });
  } else if (totals.balance < 0) {
    out.push({ level: "critical", text: `Pengeluaran melebihi pemasukan sebesar ${rp(-totals.balance)}. Tinjau pos "Keinginan" terlebih dahulu.` });
  } else {
    out.push({ level: "good", text: `Arus kas positif: sisa ${rp(totals.balance)} (${pct(totals.balance, totals.income)}% dari pemasukan belum terpakai).` });
  }
  if (totals.income > 0) {
    const need = allocation.find((a) => a.id === "kebutuhan");
    const want = allocation.find((a) => a.id === "keinginan");
    const save = allocation.find((a) => a.id === "tabungan");
    if (need.ofIncome > 60) out.push({ level: "warning", text: `Kebutuhan pokok memakan ${need.ofIncome}% pemasukan (patokan ±50%). Cari pos tetap yang bisa dinegosiasi, mis. cicilan atau langganan.` });
    if (want.ofIncome > 30) out.push({ level: "warning", text: `Belanja keinginan ${want.ofIncome}% dari pemasukan, di atas patokan 30%.` });
    if (save.ofIncome < 10) out.push({ level: "warning", text: `Alokasi tabungan/investasi baru ${save.ofIncome}% dari pemasukan. Usahakan minimal 10–20%, sisihkan di awal bulan.` });
    else if (save.ofIncome >= 20) out.push({ level: "good", text: `Tabungan & investasi ${save.ofIncome}% dari pemasukan — sudah memenuhi patokan 20%.` });
  }
  const wish = expenseByPriority.find((p) => p.id === "keinginan");
  if (wish.percent > 35) out.push({ level: "info", text: `${wish.percent}% pengeluaran berprioritas "keinginan" (${rp(wish.amount)}). Ini ruang hemat terbesar.` });
  if (expenseByCategory[0]) {
    const top = expenseByCategory[0];
    out.push({ level: "info", text: `Pengeluaran terbesar: ${top.label} ${rp(top.amount)} (${top.percent}% dari total pengeluaran).` });
  }
  if (incomeBySource.length === 1 && totals.income > 0) {
    out.push({ level: "info", text: `Seluruh pemasukan berasal dari satu sumber (${incomeBySource[0].label}). Pertimbangkan dana darurat 6× pengeluaran bulanan.` });
  }
  if (previous && previous.totals.expense > 0) {
    const change = pct(totals.expense - previous.totals.expense, previous.totals.expense);
    if (Math.abs(change) >= 10) {
      out.push({ level: change > 0 ? "warning" : "good", text: `Pengeluaran ${change > 0 ? "naik" : "turun"} ${Math.abs(change)}% dibanding periode sebelumnya.` });
    }
  }
  return out;
}

/**
 * Validasi & normalisasi transaksi masukan. Melempar Error berisi pesan Bahasa Indonesia.
 * ctx = { categories, wallets }
 */
export function normalizeTransaction(input, { categories = DEFAULT_CATEGORIES, wallets = [], targets = [] } = {}) {
  const errors = [];
  const type = input?.type;
  if (!["income", "expense", "transfer"].includes(type)) errors.push("Jenis harus pemasukan, pengeluaran, atau pindah dana.");
  const amount = Math.round(Number(input?.amount));
  if (!Number.isFinite(amount) || amount <= 0) errors.push("Jumlah harus angka lebih dari 0.");
  if (!isValidDate(input?.date)) errors.push("Tanggal harus berformat YYYY-MM-DD.");
  const walletOk = (id) => id === UNASSIGNED || wallets.some((w) => w.id === id);
  const t = {
    type, amount, date: input?.date,
    note: String(input?.note ?? "").slice(0, 200).trim(),
    member: String(input?.member ?? "").slice(0, 50).trim(),
  };
  if (type === "income") {
    if (!categories.some((c) => c.id === input.category && c.type === "income")) errors.push("Kategori pemasukan tidak dikenal.");
    t.category = input.category;
    const splits = new Map();
    for (const s of Array.isArray(input.splits) ? input.splits : []) {
      const v = Math.round(Number(s?.amount) || 0);
      if (v < 0) errors.push("Pembagian dompet tidak boleh negatif.");
      if (v > 0 && s.walletId !== UNASSIGNED) {
        if (!walletOk(s.walletId)) errors.push("Dompet pada pembagian tidak dikenal.");
        splits.set(s.walletId, (splits.get(s.walletId) ?? 0) + v);
      }
    }
    t.splits = [...splits].map(([walletId, amount]) => ({ walletId, amount }));
    if (t.splits.reduce((s, x) => s + x.amount, 0) > amount) errors.push("Total pembagian dompet melebihi jumlah pemasukan.");
  } else if (type === "expense") {
    const cat = categories.find((c) => c.id === input.category && c.type === "expense");
    if (!cat) errors.push("Kategori pengeluaran tidak dikenal.");
    t.category = input.category;
    t.priority = input.priority || cat?.priority;
    if (!PRIORITIES.some((p) => p.id === t.priority)) errors.push("Prioritas tidak dikenal.");
    t.walletId = input.walletId || UNASSIGNED;
    if (!walletOk(t.walletId)) errors.push("Dompet tidak dikenal.");
    if (input.targetId) {
      if (!targets.some((x) => x.id === input.targetId)) errors.push("Target tidak dikenal.");
      t.targetId = input.targetId;
    }
  } else if (type === "transfer") {
    t.fromWalletId = input.fromWalletId || UNASSIGNED;
    t.toWalletId = input.toWalletId || UNASSIGNED;
    if (!walletOk(t.fromWalletId) || !walletOk(t.toWalletId)) errors.push("Dompet asal/tujuan tidak dikenal.");
    if (t.fromWalletId === t.toWalletId) errors.push("Dompet asal dan tujuan harus berbeda.");
  }
  if (errors.length) {
    const err = new Error([...new Set(errors)].join(" "));
    err.status = 400;
    throw err;
  }
  return t;
}

export { PERIODS };
