import express from "express";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { openStore } from "./lib/store.js";
import { createAuth } from "./lib/auth.js";
import { PRIORITIES, GROUPS, UNASSIGNED, DEFAULT_CATEGORIES, DEFAULT_WALLETS, DEFAULT_SETTINGS } from "./lib/categories.js";
import { summarize, insights, shiftDate, normalizeTransaction, isValidDate, toISO, PERIODS } from "./lib/finance.js";
import { allocate, balances, normalizeWallet, normalizeCategory, parseCategoryList, migrateTransaction } from "./lib/wallets.js";
import { readRows, planImport } from "./lib/importer.js";
import { parsePlan, applyPlan, exportPlan } from "./lib/plan.js";
import { remapConfig, remapStore } from "./lib/merge.js";
import { normalizeTarget, targetStatus, summarizeTargets, newlyAchieved, fundSummary, allocateByTargets, fundsForSplits, targetsOfTransaction, TARGET_KINDS } from "./lib/targets.js";
import { streamAdvice, sanitizeHistory } from "./lib/advisor.js";

/** Tanggal hari ini (YYYY-MM-DD) di zona waktu keluarga, tidak bergantung zona waktu server. */
export function todayIn(timeZone, now = new Date()) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return toISO(new Date(now.getTime() + 7 * 3600_000)); // zona tidak dikenal: pakai WIB
  }
}

/** Periksa konfigurasi lingkungan; kembalikan pesan kesalahan atau null. */
export function checkEnv(env, { requirePassword }) {
  if (!env.APP_PASSWORD && requirePassword) return "APP_PASSWORD wajib diisi saat aplikasi dijalankan online.";
  if (env.APP_PASSWORD && env.APP_PASSWORD.length < 8) return "APP_PASSWORD minimal 8 karakter.";
  return null;
}

/** Kunci sesi: SESSION_SECRET bila ada; kalau tidak, diturunkan dari DATABASE_URL (rahasia & sama di semua server). */
export const sessionSecret = (env) =>
  env.SESSION_SECRET || (env.DATABASE_URL ? crypto.createHash("sha256").update("kk-session:" + env.DATABASE_URL).digest("hex") : undefined);

const httpError = (status, message) => Object.assign(new Error(message), { status });

/** Isi kategori/dompet bawaan bila belum ada, dan ubah transaksi versi lama ke model baru. */
export async function prepareStore(store) {
  if (!(await store.getConfig("categories"))) await store.setConfig("categories", DEFAULT_CATEGORIES);
  if (!(await store.getConfig("wallets"))) await store.setConfig("wallets", DEFAULT_WALLETS);
  if (!(await store.getConfig("settings"))) await store.setConfig("settings", DEFAULT_SETTINGS);
  for (const t of await store.all()) {
    const m = migrateTransaction(t);
    if (m) await store.update(t.id, (({ id, createdAt, ...rest }) => rest)(m));
  }
}

async function loadConfig(store) {
  const [categories, wallets, settings, targets] = await Promise.all(
    ["categories", "wallets", "settings", "targets"].map((k) => store.getConfig(k)));
  return { categories: categories ?? DEFAULT_CATEGORIES, wallets: wallets ?? DEFAULT_WALLETS, settings: settings ?? DEFAULT_SETTINGS, targets: targets ?? [] };
}

/** Dompet beserta saldo terkini; dompet "Belum dibagi" disertakan bila saldonya tidak nol. */
function walletsWithBalance(transactions, wallets) {
  const bal = balances(transactions, wallets);
  const list = wallets.map((w) => ({ ...w, balance: bal.get(w.id) ?? 0 }));
  const un = bal.get(UNASSIGNED) ?? 0;
  return { wallets: list, unassigned: un, total: list.reduce((s, w) => s + w.balance, 0) + un };
}

const usesWallet = (t, id) =>
  t.walletId === id || t.fromWalletId === id || t.toWalletId === id || (t.splits ?? []).some((s) => s.walletId === id);

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * @param store   penyimpanan transaksi (FileStore / PgStore)
 * @param options { password, secret } — jika password diisi, aplikasi dilindungi kata sandi
 */
export function createApp(store, { password, secret } = {}) {
  const app = express();
  app.set("trust proxy", 1); // di belakang proxy hosting (HTTPS)
  app.disable("x-powered-by");
  app.use(express.json({ limit: "200kb" }));
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader("X-Frame-Options", "DENY");
    next();
  });

  app.get("/healthz", (_req, res) => res.send("ok"));

  if (password) {
    const auth = createAuth({ password, secret: secret || crypto.randomBytes(32).toString("hex") });
    app.post("/api/login", auth.login);
    app.post("/api/logout", auth.logout);
    app.use(auth.guard);
  }
  app.use(express.static(path.join(here, "public")));

  const today = () => todayIn(process.env.APP_TIMEZONE || "Asia/Jakarta");

  app.get("/api/meta", async (_req, res) => {
    const cfg = await loadConfig(store);
    const w = walletsWithBalance(await store.all(), cfg.wallets);
    res.json({
      priorities: PRIORITIES, groups: GROUPS, unassignedId: UNASSIGNED,
      categories: cfg.categories, ...w, settings: cfg.settings,
      targets: cfg.targets, targetKinds: TARGET_KINDS,
      today: today(), authEnabled: Boolean(password),
    });
  });

  // ---------- Dompet ----------
  app.get("/api/wallets", async (_req, res) => {
    const cfg = await loadConfig(store);
    res.json({ ...walletsWithBalance(await store.all(), cfg.wallets), settings: cfg.settings });
  });
  app.post("/api/wallets", async (req, res) => {
    const { wallets } = await loadConfig(store);
    const w = normalizeWallet(req.body);
    if (wallets.some((x) => x.name.toLowerCase() === w.name.toLowerCase())) throw httpError(409, "Nama dompet sudah dipakai.");
    await store.setConfig("wallets", [...wallets, w]);
    res.status(201).json(w);
  });
  app.put("/api/wallets/:id", async (req, res) => {
    const { wallets } = await loadConfig(store);
    const i = wallets.findIndex((x) => x.id === req.params.id);
    if (i < 0) throw httpError(404, "Dompet tidak ditemukan.");
    const w = normalizeWallet(req.body, wallets[i]);
    if (wallets.some((x) => x.id !== w.id && x.name.toLowerCase() === w.name.toLowerCase())) throw httpError(409, "Nama dompet sudah dipakai.");
    wallets[i] = w;
    await store.setConfig("wallets", wallets);
    res.json(w);
  });
  app.delete("/api/wallets/:id", async (req, res) => {
    const cfg = await loadConfig(store);
    const id = req.params.id;
    if (!cfg.wallets.some((w) => w.id === id)) throw httpError(404, "Dompet tidak ditemukan.");
    if (cfg.targets.some((t) => t.walletId === id)) {
      throw httpError(409, "Dompet ini masih punya target. Pindahkan atau hapus targetnya dulu.");
    }
    if ((await store.all()).some((t) => usesWallet(t, id))) {
      throw httpError(409, "Dompet ini sudah dipakai di transaksi. Pindahkan saldonya lalu ubah/hapus transaksinya dulu, atau cukup ganti namanya.");
    }
    await store.setConfig("wallets", cfg.wallets.filter((w) => w.id !== id));
    await store.setConfig("categories", cfg.categories.map((c) => ({
      ...c, ...(c.walletId === id ? { walletId: null } : {}), ...(c.directWalletId === id ? { directWalletId: null } : {}),
    })));
    if (cfg.settings.remainderWalletId === id) await store.setConfig("settings", { ...cfg.settings, remainderWalletId: null });
    res.status(204).end();
  });
  // Gabungkan dompet ke dompet lain: transaksi, target, dan kategori ikut pindah, lalu dompet ini dihapus.
  const mergeRoute = (kind) => async (req, res) => {
    const cfg = await loadConfig(store);
    const list = kind === "wallet" ? cfg.wallets : cfg.categories;
    const from = list.find((x) => x.id === req.params.id);
    const into = list.find((x) => x.id === req.body?.into);
    if (!from) throw httpError(404, kind === "wallet" ? "Dompet tidak ditemukan." : "Kategori tidak ditemukan.");
    if (!into || into.id === from.id || (kind === "category" && into.type !== from.type)) throw httpError(400, "Pilih tujuan penggabungan yang lain.");
    const walletMap = new Map(kind === "wallet" ? [[from.id, into.id]] : []);
    const categoryMap = new Map(kind === "category" ? [[from.id, into.id]] : []);
    const moved = await remapStore(store, walletMap, categoryMap);
    const next = remapConfig(cfg, walletMap, categoryMap);
    for (const k of ["wallets", "categories", "settings", "targets"]) await store.setConfig(k, next[k]);
    res.json({ merged: from.name, into: into.name, ...moved });
  };
  app.post("/api/wallets/:id/merge", mergeRoute("wallet"));
  app.post("/api/categories/:id/merge", mergeRoute("category"));
  app.put("/api/settings", async (req, res) => {
    const { wallets, settings } = await loadConfig(store);
    const next = { ...settings };
    if ("remainderWalletId" in (req.body ?? {})) {
      const rem = req.body.remainderWalletId || null;
      if (rem && !wallets.some((w) => w.id === rem)) throw httpError(400, "Dompet sisa tidak dikenal.");
      next.remainderWalletId = rem;
    }
    if ("allocMode" in (req.body ?? {})) {
      if (!["percent", "target"].includes(req.body.allocMode)) throw httpError(400, "Cara pembagian tidak dikenal.");
      next.allocMode = req.body.allocMode;
    }
    if ("expectedIncome" in (req.body ?? {})) {
      const v = Math.round(Number(req.body.expectedIncome) || 0);
      if (v < 0) throw httpError(400, "Perkiraan pemasukan tidak boleh negatif.");
      next.expectedIncome = v;
    }
    await store.setConfig("settings", next);
    res.json(next);
  });

  // ---------- Pembagian otomatis sesuai target ----------
  const splittable = (cfg, t) => t.type === "income" && !cfg.categories.find((c) => c.id === t.category)?.directWalletId;
  // Perkiraan pemasukan sebulan: isian sendiri, atau rata-rata 3 bulan penuh terakhir yang ada pemasukannya.
  function incomeOutlook(cfg, all, date, excludeId = null) {
    const month = date.slice(0, 7);
    const per = new Map();
    for (const t of all) if (t.id !== excludeId && splittable(cfg, t)) per.set(t.date.slice(0, 7), (per.get(t.date.slice(0, 7)) ?? 0) + t.amount);
    const past = [...per].filter(([m]) => m < month).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 3);
    const avg = past.length ? Math.round(past.reduce((a, [, v]) => a + v, 0) / past.length) : 0;
    return { expected: cfg.settings.expectedIncome || avg, expectedSource: cfg.settings.expectedIncome ? "manual" : past.length ? "rata-rata" : "belum ada", received: per.get(month) ?? 0 };
  }
  const targetMode = (cfg, category) => cfg.settings.allocMode === "target" && cfg.targets.length > 0 && !cfg.categories.find((c) => c.id === category)?.directWalletId;
  function planIncome(cfg, all, { amount, date, excludeId = null }) {
    const base = all.filter((t) => !(excludeId && (t.id === excludeId || t.sourceId === excludeId)));
    const statuses = targetStatus(cfg.targets, base, cfg.wallets, date);
    const out = incomeOutlook(cfg, base, date);
    return { ...allocateByTargets(amount, statuses, { remainderWalletId: cfg.settings.remainderWalletId, ...out }), ...out };
  }
  // Setelah pemasukan disimpan (mode otomatis): isi target sesuai pembagian dompet yang disimpan.
  async function autoFund(cfg, rec) {
    if (rec?.type !== "income" || !targetMode(cfg, rec.category)) return 0;
    const plan = planIncome(cfg, await store.all(), { amount: rec.amount, date: rec.date, excludeId: rec.id });
    const funds = fundsForSplits(plan.funds, rec.splits ?? []);
    if (funds.length) await store.addMany(funds.map((f) => ({ type: "fund", date: rec.date, targetId: f.targetId, walletId: f.walletId, amount: f.amount, release: false, sourceId: rec.id, note: "otomatis" })));
    return funds.length;
  }
  async function dropAutoFunds(id) {
    const ids = (await store.all()).filter((t) => t.type === "fund" && t.sourceId === id).map((t) => t.id);
    if (ids.length) await store.applyChanges([], ids);
  }

  app.post("/api/allocate", async (req, res) => {
    const cfg = await loadConfig(store);
    const cat = cfg.categories.find((c) => c.id === req.body?.category && c.type === "income");
    if ((cat || !req.body?.category) && targetMode(cfg, cat?.id)) {
      const date = isValidDate(req.body?.date) ? req.body.date : today();
      return res.json({ auto: true, ...planIncome(cfg, await store.all(), { amount: req.body?.amount, date, excludeId: req.body?.id || null }) });
    }
    res.json({ auto: false, splits: allocate(req.body?.amount, cat, cfg.wallets, cfg.settings) });
  });

  // ---------- Kategori ----------
  app.post("/api/categories", async (req, res) => {
    const { categories, wallets } = await loadConfig(store);
    const c = normalizeCategory(req.body, wallets);
    if (categories.some((x) => x.type === c.type && x.name.toLowerCase() === c.name.toLowerCase())) throw httpError(409, "Nama kategori sudah ada.");
    await store.setConfig("categories", [...categories, c]);
    res.status(201).json(c);
  });
  app.post("/api/categories/bulk", async (req, res) => {
    const { categories, wallets } = await loadConfig(store);
    const type = req.body?.type;
    const defaults = type === "expense"
      ? { group: req.body?.group || "kebutuhan", priority: req.body?.priority || "penting", walletId: req.body?.walletId || null }
      : { directWalletId: req.body?.directWalletId || null };
    const created = parseCategoryList(req.body?.text, type, categories, defaults).map((c) => normalizeCategory(c, wallets));
    await store.setConfig("categories", [...categories, ...created]);
    res.status(201).json({ created });
  });
  app.put("/api/categories/:id", async (req, res) => {
    const { categories, wallets } = await loadConfig(store);
    const i = categories.findIndex((x) => x.id === req.params.id);
    if (i < 0) throw httpError(404, "Kategori tidak ditemukan.");
    const c = normalizeCategory(req.body, wallets, categories[i]);
    if (categories.some((x) => x.id !== c.id && x.type === c.type && x.name.toLowerCase() === c.name.toLowerCase())) throw httpError(409, "Nama kategori sudah ada.");
    categories[i] = c;
    await store.setConfig("categories", categories);
    res.json(c);
  });
  app.delete("/api/categories/:id", async (req, res) => {
    const { categories } = await loadConfig(store);
    const cat = categories.find((x) => x.id === req.params.id);
    if (!cat) throw httpError(404, "Kategori tidak ditemukan.");
    const used = (await store.all()).filter((t) => t.category === cat.id).length;
    if (used) throw httpError(409, `Kategori ini dipakai di ${used} transaksi. Ubah kategori transaksinya dulu, atau cukup ganti nama/ikonnya.`);
    if (categories.filter((c) => c.type === cat.type).length <= 1) throw httpError(409, "Minimal harus ada satu kategori.");
    await store.setConfig("categories", categories.filter((c) => c.id !== cat.id));
    const { targets } = await loadConfig(store);
    if (targets.some((t) => t.categories?.includes(cat.id))) {
      await store.setConfig("targets", targets.map((t) => ({ ...t, categories: (t.categories ?? []).filter((id) => id !== cat.id) })));
    }
    res.status(204).end();
  });

  // Kebutuhan target bulan ini vs yang sudah tertutup, perkiraan pemasukan, dan bagian tiap dompet bulan ini.
  function monthPlan(cfg, all, statuses, date) {
    const month = date.slice(0, 7);
    const act = statuses.filter((s) => s.monthReq > 0);
    const needs = act.reduce((a, s) => a + s.monthReq, 0);
    const covered = act.reduce((a, s) => a + s.covered, 0);
    const remainingNeeds = statuses.reduce((a, s) => a + s.monthNeed, 0);
    const out = incomeOutlook(cfg, all, date);
    const byWallet = {};
    let income = 0;
    for (const t of all) {
      if (t.date.slice(0, 7) !== month || !splittable(cfg, t)) continue;
      income += t.amount;
      for (const s of t.splits ?? []) byWallet[s.walletId] = (byWallet[s.walletId] ?? 0) + s.amount;
    }
    return { allocMode: cfg.settings.allocMode ?? "percent", needs, covered, remainingNeeds, ...out, income, byWallet,
      short: out.expected > 0 && out.expected - out.received < remainingNeeds };
  }

  // ---------- Target ----------
  // Opsional saat menyimpan target bertaut kategori: jadikan dompet target sebagai dompet bawaan kategori itu
  // dan pindahkan pengeluaran lama di kategori itu ke dompet target.
  async function moveCategoryWallet(cfg, t, wanted) {
    if (!wanted || !t.categories?.length) return 0;
    const cats = cfg.categories.map((c) => (t.categories.includes(c.id) ? { ...c, walletId: t.walletId } : c));
    await store.setConfig("categories", cats);
    return store.setWalletByCategory(t.categories, t.walletId);
  }
  app.get("/api/targets", async (req, res) => {
    const cfg = await loadConfig(store);
    const date = isValidDate(req.query.date) ? req.query.date : today();
    const all = await store.all();
    const statuses = targetStatus(cfg.targets, all, cfg.wallets, date);
    // Pengeluaran bulan ini yang tidak dihitung ke target mana pun, per kategori (untuk tab Anggaran).
    const month = date.slice(0, 7), untracked = new Map();
    for (const t of all) {
      if (t.type !== "expense" || t.date.slice(0, 7) !== month || targetsOfTransaction(t, cfg.targets).length) continue;
      const u = untracked.get(t.category) ?? { category: t.category, amount: 0, count: 0 };
      u.amount += t.amount; u.count++;
      untracked.set(t.category, u);
    }
    res.json({ date, targets: statuses, summary: summarizeTargets(statuses), wallets: fundSummary(statuses, all, cfg.wallets), plan: monthPlan(cfg, all, statuses, date),
      untracked: [...untracked.values()].sort((a, b) => b.amount - a.amount) });
  });
  // Isi target (sub-dompet): tetapkan isi baru tiap target; selisihnya dicatat sebagai penyisihan/pengembalian dana.
  app.post("/api/targets/fund", async (req, res) => {
    const cfg = await loadConfig(store);
    const date = isValidDate(req.body?.date) ? req.body.date : today();
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const all = await store.all();
    const statuses = targetStatus(cfg.targets, all, cfg.wallets, today());
    const byId = new Map(statuses.map((s) => [s.id, s]));
    const wanted = new Map();
    for (const it of items) {
      const s = byId.get(it?.targetId);
      if (!s) throw httpError(400, "Target tidak dikenal.");
      const v = Math.round(Number(it.isi));
      if (!Number.isFinite(v) || v < 0) throw httpError(400, `Isi ${s.name} harus angka 0 atau lebih.`);
      wanted.set(s.id, v);
    }
    const sum = fundSummary(statuses, all, cfg.wallets);
    for (const w of cfg.wallets) {
      const reserved = statuses.filter((s) => s.walletId === w.id).reduce((a, s) => a + (wanted.has(s.id) ? wanted.get(s.id) : s.isi), 0);
      const balance = sum[w.id].balance;
      if (reserved > balance && reserved > sum[w.id].reserved) {
        throw httpError(400, `Isi target di dompet ${w.icon} ${w.name} (Rp${reserved.toLocaleString("id-ID")}) melebihi saldonya (Rp${Math.max(0, balance).toLocaleString("id-ID")}).`);
      }
    }
    const recs = [];
    for (const [id, v] of wanted) {
      const s = byId.get(id);
      const delta = v - s.isiRaw;
      if (v === s.isi || delta === 0) continue;
      recs.push({ type: "fund", date, targetId: id, walletId: s.walletId, amount: Math.abs(delta), release: delta < 0, note: String(req.body?.note ?? "").slice(0, 200) });
    }
    if (recs.length) await store.addMany(recs);
    const after = await store.all();
    const st = targetStatus(cfg.targets, after, cfg.wallets, today());
    res.json({ changed: recs.length, targets: st, wallets: fundSummary(st, after, cfg.wallets) });
  });
  app.post("/api/targets", async (req, res) => {
    const cfg = await loadConfig(store);
    const t = normalizeTarget(req.body, cfg.wallets, {}, cfg.categories);
    if (cfg.targets.some((x) => x.name.toLowerCase() === t.name.toLowerCase())) throw httpError(409, "Nama target sudah dipakai.");
    await store.setConfig("targets", [...cfg.targets, t]);
    res.status(201).json({ ...t, moved: await moveCategoryWallet(cfg, t, req.body?.moveWallet) });
  });
  app.put("/api/targets/:id", async (req, res) => {
    const cfg = await loadConfig(store);
    const i = cfg.targets.findIndex((x) => x.id === req.params.id);
    if (i < 0) throw httpError(404, "Target tidak ditemukan.");
    const t = normalizeTarget(req.body, cfg.wallets, cfg.targets[i], cfg.categories);
    if (cfg.targets.some((x) => x.id !== t.id && x.name.toLowerCase() === t.name.toLowerCase())) throw httpError(409, "Nama target sudah dipakai.");
    cfg.targets[i] = t;
    await store.setConfig("targets", cfg.targets);
    res.json({ ...t, moved: await moveCategoryWallet(cfg, t, req.body?.moveWallet) });
  });
  // Tandai / batalkan "lunas bulan ini" untuk tagihan bulanan yang nominalnya berubah-ubah.
  app.post("/api/targets/:id/done", async (req, res) => {
    const cfg = await loadConfig(store);
    const t = cfg.targets.find((x) => x.id === req.params.id);
    if (!t || t.kind !== "bulanan") throw httpError(404, "Tagihan bulanan tidak ditemukan.");
    const month = (isValidDate(req.body?.date) ? req.body.date : today()).slice(0, 7);
    const set = new Set(t.manualDone ?? []);
    if (req.body?.done === false) set.delete(month); else set.add(month);
    t.manualDone = [...set].sort();
    await store.setConfig("targets", cfg.targets);
    res.json(t);
  });
  app.delete("/api/targets/:id", async (req, res) => {
    const cfg = await loadConfig(store);
    if (!cfg.targets.some((x) => x.id === req.params.id)) throw httpError(404, "Target tidak ditemukan.");
    await store.setConfig("targets", cfg.targets.filter((x) => x.id !== req.params.id));
    res.status(204).end();
  });

  // ---------- Tempel Rencana ----------
  app.get("/api/plan", async (req, res) => {
    const cfg = await loadConfig(store);
    let usage = null;
    if (req.query.usage === "1") {
      // saldo & jumlah transaksi per dompet/kategori, sebagai komentar (# …) untuk membantu merapikan
      const all = await store.all();
      const bal = balances(all, cfg.wallets);
      usage = { wallets: {}, categories: {} };
      for (const w of cfg.wallets) usage.wallets[w.id] = { balance: bal.get(w.id) ?? 0, count: all.filter((t) => t.type !== "fund" && usesWallet(t, w.id)).length };
      for (const t of all) if (t.category) usage.categories[t.category] = (usage.categories[t.category] ?? 0) + 1;
    }
    res.json({ text: exportPlan(cfg, usage) });
  });
  app.post("/api/plan", async (req, res) => {
    const result = applyPlan(parsePlan(req.body?.text), await loadConfig(store));
    if (!result.ok) return res.status(400).json({ error: "Rencana belum bisa diterapkan.", errors: result.errors });
    const { changes, warnings } = result;
    if (req.query.commit !== "1") return res.json({ preview: true, changes, warnings });
    const moved = await remapStore(store, new Map(result.walletMap), new Map(result.categoryMap));
    await store.setConfig("wallets", result.wallets);
    await store.setConfig("categories", result.categories);
    await store.setConfig("settings", result.settings);
    await store.setConfig("targets", result.targets);
    res.json({ preview: false, changes, warnings, moved });
  });

  // ---------- Impor CSV ----------
  app.post("/api/import", express.text({ type: "*/*", limit: "5mb" }), async (req, res) => {
    const text = typeof req.body === "string" ? req.body : "";
    const { records, skipped } = readRows(text);
    const cfg = await loadConfig(store);
    const plan = planImport(records, cfg);
    const summary = {
      count: plan.transactions.length,
      income: plan.transactions.filter((t) => t.type === "income").reduce((s, t) => s + t.amount, 0),
      expense: plan.transactions.filter((t) => t.type === "expense").reduce((s, t) => s + t.amount, 0),
      from: plan.transactions.map((t) => t.date).sort()[0] ?? null,
      to: plan.transactions.map((t) => t.date).sort().at(-1) ?? null,
      newCategories: plan.newCategories.map((c) => `${c.icon} ${c.name}`),
      newWallets: plan.newWallets.map((w) => w.name),
      skipped,
    };
    if (req.query.commit !== "1") return res.json({ preview: true, ...summary });
    if (!plan.transactions.length) throw httpError(400, "Tidak ada transaksi yang bisa diimpor.");
    // Transaksi disimpan dulu (satu transaksi database); kategori/dompet baru baru disimpan setelah berhasil.
    await store.addMany(plan.transactions);
    await store.setConfig("wallets", [...cfg.wallets, ...plan.newWallets]);
    await store.setConfig("categories", [...cfg.categories, ...plan.newCategories]);
    res.json({ preview: false, ...summary });
  });

  app.get("/api/transactions", async (req, res) => {
    const { type, from, to } = req.query;
    const list = await store.list({ type, from, to });
    res.json(type ? list : list.filter((t) => t.type !== "fund")); // catatan isi target tidak tampil di riwayat
  });

  app.post("/api/transactions/check", async (req, res) => {
    // Cek saldo dompet sebelum pengeluaran/pindah dana disimpan.
    const cfg = await loadConfig(store);
    const t = normalizeTransaction(req.body, cfg);
    const others = (await store.all()).filter((x) => x.id !== req.body?.id);
    const bal = balances(others, cfg.wallets);
    const from = t.type === "expense" ? t.walletId : t.type === "transfer" ? t.fromWalletId : null;
    const available = from ? bal.get(from) ?? 0 : null;
    res.json({ walletId: from, available, enough: from ? available >= t.amount : true });
  });

  // Simpan transaksi, lalu laporkan target yang baru tercapai karenanya.
  const withAchieved = async (cfg, change) => {
    const date = today();
    const before = targetStatus(cfg.targets, await store.all(), cfg.wallets, date);
    const rec = await change();
    if (!rec) return null;
    const after = targetStatus(cfg.targets, await store.all(), cfg.wallets, date);
    return { ...rec, achieved: newlyAchieved(before, after) };
  };
  app.post("/api/transactions", async (req, res) => {
    const cfg = await loadConfig(store);
    const t = normalizeTransaction(req.body, cfg);
    let funded = 0;
    const rec = await withAchieved(cfg, async () => { const r = await store.add(t); if (req.body?.autoFund !== false) funded = await autoFund(cfg, r); return r; });
    res.status(201).json({ ...rec, funded });
  });

  app.put("/api/transactions/:id", async (req, res) => {
    const cfg = await loadConfig(store);
    const t = normalizeTransaction(req.body, cfg);
    let funded = 0;
    const rec = await withAchieved(cfg, async () => {
      const r = await store.update(req.params.id, t);
      if (r) { await dropAutoFunds(r.id); if (req.body?.autoFund !== false) funded = await autoFund(cfg, r); }
      return r;
    });
    if (!rec) return res.status(404).json({ error: "Transaksi tidak ditemukan." });
    res.json({ ...rec, funded });
  });

  app.delete("/api/transactions/:id", async (req, res) => {
    if (!(await store.remove(req.params.id))) return res.status(404).json({ error: "Transaksi tidak ditemukan." });
    await dropAutoFunds(req.params.id); // isi target otomatis dari pemasukan ini ikut dibatalkan
    res.status(204).end();
  });

  app.get("/api/summary", async (req, res) => {
    const period = PERIODS.includes(req.query.period) ? req.query.period : "month";
    const date = isValidDate(req.query.date) ? req.query.date : today();
    const all = await store.all();
    const cfg = await loadConfig(store);
    const current = summarize(all, period, date, cfg.categories);
    const previous = summarize(all, period, shiftDate(period, date, -1), cfg.categories);
    res.json({
      ...current,
      walletBalances: walletsWithBalance(all, cfg.wallets),
      targets: cfg.targets.length ? summarizeTargets(targetStatus(cfg.targets, all, cfg.wallets, date < today() ? date : today())) : null,
      targetPlan: cfg.targets.length && cfg.settings.allocMode === "target" ? (() => { const d = date < today() ? date : today(); return monthPlan(cfg, all, targetStatus(cfg.targets, all, cfg.wallets, d), d); })() : null,
      previousTotals: previous.totals,
      prevDate: shiftDate(period, date, -1),
      nextDate: shiftDate(period, date, 1),
      insights: insights(current, previous),
    });
  });

  // Dialog dengan penasihat keuangan, dialirkan sebagai Server-Sent Events.
  app.post("/api/chat", async (req, res) => {
    const history = sanitizeHistory(req.body?.messages);
    if (!history.length || history.at(-1).role !== "user") {
      return res.status(400).json({ error: "Kirim minimal satu pesan dari pengguna." });
    }
    const data = { transactions: await store.all(), ...(await loadConfig(store)) };
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    try {
      const { source } = await streamAdvice(history, data, (text) => send("text", text), today());
      send("done", { source });
    } catch (err) {
      console.error("[chat]", err);
      send("error", { error: "Maaf, terjadi kesalahan saat menyusun jawaban." });
    }
    res.end();
  });

  app.use((err, _req, res, _next) => {
    res.status(err.status || 500).json({ error: err.status ? err.message : "Terjadi kesalahan server." });
    if (!err.status) console.error(err);
  });

  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const password = process.env.APP_PASSWORD;
  const problem = checkEnv(process.env, { requirePassword: process.env.NODE_ENV === "production" });
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
  const store = await openStore(path.join(here, "data", "db.json"));
  await prepareStore(store);
  const port = Number(process.env.PORT) || 3000;
  createApp(store, { password, secret: sessionSecret(process.env) }).listen(port, () => {
    console.log(`Keuangan Keluarga berjalan di http://localhost:${port}`);
    console.log(`Penyimpanan: ${store.description}. Kata sandi: ${password ? "aktif" : "TIDAK aktif"}.`);
  });
}
