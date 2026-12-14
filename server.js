import express from "express";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { openStore } from "./lib/store.js";
import { createAuth } from "./lib/auth.js";
import { INCOME_SOURCES, EXPENSE_CATEGORIES, PRIORITIES, GROUPS } from "./lib/categories.js";
import { summarize, insights, shiftDate, normalizeTransaction, isValidDate, toISO, PERIODS } from "./lib/finance.js";
import { streamAdvice, sanitizeHistory } from "./lib/advisor.js";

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

  const today = () => toISO(new Date(Date.now() - new Date().getTimezoneOffset() * 60000));

  app.get("/api/meta", (_req, res) => {
    res.json({
      incomeSources: INCOME_SOURCES, expenseCategories: EXPENSE_CATEGORIES, priorities: PRIORITIES, groups: GROUPS,
      today: today(), authEnabled: Boolean(password),
    });
  });

  app.get("/api/transactions", async (req, res) => {
    const { type, from, to } = req.query;
    res.json(await store.list({ type, from, to }));
  });

  app.post("/api/transactions", async (req, res) => {
    res.status(201).json(await store.add(normalizeTransaction(req.body)));
  });

  app.put("/api/transactions/:id", async (req, res) => {
    const rec = await store.update(req.params.id, normalizeTransaction(req.body));
    if (!rec) return res.status(404).json({ error: "Transaksi tidak ditemukan." });
    res.json(rec);
  });

  app.delete("/api/transactions/:id", async (req, res) => {
    if (!(await store.remove(req.params.id))) return res.status(404).json({ error: "Transaksi tidak ditemukan." });
    res.status(204).end();
  });

  app.get("/api/summary", async (req, res) => {
    const period = PERIODS.includes(req.query.period) ? req.query.period : "month";
    const date = isValidDate(req.query.date) ? req.query.date : today();
    const all = await store.all();
    const current = summarize(all, period, date);
    const previous = summarize(all, period, shiftDate(period, date, -1));
    res.json({
      ...current,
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
    const transactions = await store.all();
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    try {
      const { source } = await streamAdvice(history, transactions, (text) => send("text", text), today());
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
  if (!password && process.env.NODE_ENV === "production") {
    console.error("APP_PASSWORD wajib diisi saat aplikasi dijalankan online (NODE_ENV=production).");
    process.exit(1);
  }
  if (password && password.length < 8) {
    console.error("APP_PASSWORD minimal 8 karakter.");
    process.exit(1);
  }
  const store = await openStore(path.join(here, "data", "db.json"));
  const port = Number(process.env.PORT) || 3000;
  createApp(store, { password, secret: process.env.SESSION_SECRET }).listen(port, () => {
    console.log(`Keuangan Keluarga berjalan di http://localhost:${port}`);
    console.log(`Penyimpanan: ${store.description}. Kata sandi: ${password ? "aktif" : "TIDAK aktif"}.`);
  });
}
