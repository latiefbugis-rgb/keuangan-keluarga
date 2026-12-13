// Master data: sumber pemasukan, jenis pengeluaran, dan tingkat prioritas.

export const INCOME_SOURCES = [
  { id: "gaji", label: "Gaji" },
  { id: "usaha", label: "Usaha / Dagang" },
  { id: "freelance", label: "Freelance / Sampingan" },
  { id: "bonus", label: "Bonus / THR" },
  { id: "investasi", label: "Hasil Investasi (dividen, bunga)" },
  { id: "sewa", label: "Sewa / Kontrakan" },
  { id: "pemberian", label: "Pemberian / Hadiah" },
  { id: "lainnya", label: "Lainnya" },
];

// group = alokasi ala 50/30/20: kebutuhan, keinginan, tabungan
export const EXPENSE_CATEGORIES = [
  { id: "makanan", label: "Makanan & Belanja Dapur", group: "kebutuhan", priority: "wajib" },
  { id: "tempat_tinggal", label: "Tempat Tinggal (sewa/KPR)", group: "kebutuhan", priority: "wajib" },
  { id: "utilitas", label: "Listrik, Air, Internet & Pulsa", group: "kebutuhan", priority: "wajib" },
  { id: "pendidikan", label: "Pendidikan", group: "kebutuhan", priority: "wajib" },
  { id: "kesehatan", label: "Kesehatan & Asuransi", group: "kebutuhan", priority: "wajib" },
  { id: "cicilan", label: "Cicilan & Utang", group: "kebutuhan", priority: "wajib" },
  { id: "transportasi", label: "Transportasi", group: "kebutuhan", priority: "penting" },
  { id: "rumah_tangga", label: "Perlengkapan Rumah Tangga", group: "kebutuhan", priority: "penting" },
  { id: "anak", label: "Kebutuhan Anak", group: "kebutuhan", priority: "penting" },
  { id: "sosial", label: "Zakat, Sedekah & Sosial", group: "kebutuhan", priority: "penting" },
  { id: "makan_luar", label: "Makan di Luar & Jajan", group: "keinginan", priority: "keinginan" },
  { id: "hiburan", label: "Hiburan & Liburan", group: "keinginan", priority: "keinginan" },
  { id: "belanja_pribadi", label: "Pakaian & Belanja Pribadi", group: "keinginan", priority: "keinginan" },
  { id: "tabungan", label: "Tabungan & Dana Darurat", group: "tabungan", priority: "wajib" },
  { id: "investasi", label: "Investasi", group: "tabungan", priority: "penting" },
  { id: "lainnya", label: "Lainnya", group: "keinginan", priority: "keinginan" },
];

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

export const findCategory = (id) => EXPENSE_CATEGORIES.find((c) => c.id === id);
export const findSource = (id) => INCOME_SOURCES.find((s) => s.id === id);
export const labelOf = (list, id) => list.find((x) => x.id === id)?.label ?? id;
