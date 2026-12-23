// Data bawaan: kategori pemasukan/pengeluaran, dompet (pos), prioritas, dan patokan 50/30/20.
// Kategori dan dompet bisa diubah pengguna; nilai di sini hanya dipakai saat pertama kali.

export const PRIORITIES = [
  { id: "wajib", label: "Wajib (kebutuhan pokok)" },
  { id: "penting", label: "Penting" },
  { id: "keinginan", label: "Keinginan (bisa ditunda)" },
];

export const GROUPS = [
  { id: "kebutuhan", label: "Kebutuhan", target: 50 },
  { id: "keinginan", label: "Keinginan", target: 30 },
  { id: "tabungan", label: "Tabungan & Investasi", target: 20 },
];

export const PERIODS = ["day", "week", "month", "year"];

/** Dompet virtual untuk dana yang belum dibagikan ke dompet mana pun. */
export const UNASSIGNED = "_belum_dibagi";

export const DEFAULT_WALLETS = [
  { id: "w_kebutuhan", name: "Kebutuhan", icon: "🏠", color: "#257de0", allocation: { mode: "percent", value: 50 }, initialBalance: 0 },
  { id: "w_keinginan", name: "Keinginan", icon: "🎉", color: "#f47230", allocation: { mode: "percent", value: 30 }, initialBalance: 0 },
  { id: "w_tabungan", name: "Tabungan", icon: "💰", color: "#00b894", allocation: { mode: "percent", value: 20 }, initialBalance: 0 },
];

export const DEFAULT_SETTINGS = { remainderWalletId: "w_kebutuhan" };

const inc = (id, name, icon, directWalletId = null) => ({ id: `in_${id}`, type: "income", name, icon, directWalletId });
export const DEFAULT_INCOME_CATEGORIES = [
  inc("gaji", "Gaji", "💼"),
  inc("usaha", "Usaha / Dagang", "🏪"),
  inc("freelance", "Freelance / Sampingan", "💻"),
  inc("bonus", "Bonus / THR", "🎁"),
  inc("investasi", "Hasil Investasi", "📈", "w_tabungan"),
  inc("sewa", "Sewa / Kontrakan", "🏘️"),
  inc("pemberian", "Pemberian / Hadiah", "🤝"),
  inc("lainnya", "Pemasukan Lainnya", "➕"),
];

const exp = (id, name, icon, group, priority) => ({
  id, type: "expense", name, icon, group, priority,
  walletId: group === "tabungan" ? "w_tabungan" : group === "keinginan" ? "w_keinginan" : "w_kebutuhan",
});
export const DEFAULT_EXPENSE_CATEGORIES = [
  exp("makanan", "Makanan & Belanja Dapur", "🍚", "kebutuhan", "wajib"),
  exp("tempat_tinggal", "Tempat Tinggal (sewa/KPR)", "🏠", "kebutuhan", "wajib"),
  exp("utilitas", "Listrik, Air, Internet & Pulsa", "💡", "kebutuhan", "wajib"),
  exp("pendidikan", "Pendidikan", "🎓", "kebutuhan", "wajib"),
  exp("kesehatan", "Kesehatan & Asuransi", "🏥", "kebutuhan", "wajib"),
  exp("cicilan", "Cicilan & Utang", "💳", "kebutuhan", "wajib"),
  exp("transportasi", "Transportasi", "🛵", "kebutuhan", "penting"),
  exp("rumah_tangga", "Perlengkapan Rumah Tangga", "🧺", "kebutuhan", "penting"),
  exp("anak", "Kebutuhan Anak", "🧸", "kebutuhan", "penting"),
  exp("sosial", "Zakat, Sedekah & Sosial", "🤲", "kebutuhan", "penting"),
  exp("makan_luar", "Makan di Luar & Jajan", "🍜", "keinginan", "keinginan"),
  exp("hiburan", "Hiburan & Liburan", "🎬", "keinginan", "keinginan"),
  exp("belanja_pribadi", "Pakaian & Belanja Pribadi", "👕", "keinginan", "keinginan"),
  exp("tabungan", "Tabungan & Dana Darurat", "🏦", "tabungan", "wajib"),
  exp("investasi", "Investasi", "📈", "tabungan", "penting"),
  exp("lainnya", "Lainnya", "📦", "keinginan", "keinginan"),
];

export const DEFAULT_CATEGORIES = [...DEFAULT_INCOME_CATEGORIES, ...DEFAULT_EXPENSE_CATEGORIES];

export const labelOf = (list, id) => list.find((x) => x.id === id)?.label ?? list.find((x) => x.id === id)?.name ?? id;
