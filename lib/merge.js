// Gabungkan dompet / kategori yang dobel: semua transaksi, target, dan pengaturan yang memakai
// dompet/kategori lama dipindah ke yang baru, lalu yang lama dihapus. Saldo total tidak berubah.

const mapId = (map, id) => (id && map.has(id) ? map.get(id) : id);

/** Ganti rujukan dompet/kategori di pengaturan, lalu buang dompet/kategori yang digabung. */
export function remapConfig({ wallets, categories, settings, targets = [] }, walletMap, categoryMap) {
  const w = (id) => mapId(walletMap, id);
  return {
    wallets: wallets.filter((x) => !walletMap.has(x.id)),
    categories: categories.filter((c) => !categoryMap.has(c.id)).map((c) => ({
      ...c,
      ...(c.walletId !== undefined ? { walletId: w(c.walletId) } : {}),
      ...(c.directWalletId !== undefined ? { directWalletId: w(c.directWalletId) } : {}),
    })),
    settings: { ...settings, remainderWalletId: w(settings?.remainderWalletId) ?? null },
    targets: targets.map((t) => ({
      ...t,
      walletId: w(t.walletId),
      ...(t.categories ? { categories: [...new Set(t.categories.map((id) => mapId(categoryMap, id)))] } : {}),
    })),
  };
}

/**
 * Ganti rujukan dompet/kategori di satu transaksi.
 * Mengembalikan { t, changed } — t = null bila transaksinya jadi tidak berarti (pindah dana ke dompet yang sama).
 */
export function remapTransaction(tx, walletMap, categoryMap) {
  const hitW = (id) => !!id && walletMap.has(id);
  const changed = (tx.category && categoryMap.has(tx.category)) || hitW(tx.walletId) || hitW(tx.fromWalletId) || hitW(tx.toWalletId)
    || (tx.type === "income" && (tx.splits ?? []).some((s) => hitW(s.walletId)));
  if (!changed) return { t: tx, changed: false };
  const w = (id) => mapId(walletMap, id);
  const t = { ...tx };
  if (t.category) t.category = mapId(categoryMap, t.category);
  if (t.walletId) t.walletId = w(t.walletId);
  if (t.type === "income" && Array.isArray(t.splits)) {
    const sum = new Map();
    for (const s of t.splits) sum.set(w(s.walletId), (sum.get(w(s.walletId)) ?? 0) + s.amount);
    t.splits = [...sum].map(([walletId, amount]) => ({ walletId, amount }));
  }
  if (t.type === "transfer") {
    t.fromWalletId = w(t.fromWalletId);
    t.toWalletId = w(t.toWalletId);
    if (t.fromWalletId === t.toWalletId) return { t: null, changed: true };
  }
  return { t, changed: true };
}

/** Terapkan penggabungan ke semua transaksi di penyimpanan. Mengembalikan jumlah yang berubah/dihapus. */
export async function remapStore(store, walletMap, categoryMap) {
  if (!walletMap.size && !categoryMap.size) return { updated: 0, removed: 0 };
  const updates = [], removals = [];
  for (const tx of await store.all()) {
    const { t, changed } = remapTransaction(tx, walletMap, categoryMap);
    if (!changed) continue;
    if (t) updates.push(t); else removals.push(tx.id);
  }
  await store.applyChanges(updates, removals);
  return { updated: updates.length, removed: removals.length };
}
