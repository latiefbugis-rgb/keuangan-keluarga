import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Store } from "./lib/store.js";
import { INCOME_SOURCES, EXPENSE_CATEGORIES, PRIORITIES, GROUPS } from "./lib/categories.js";
import { summarize, insights, shiftDate, normalizeTransaction, isValidDate, toISO, PERIODS } from "./lib/finance.js";
import { streamAdvice, sanitizeHistory } from "./lib/advisor.js";

const here = path.dirname(fileURLToPath(import.meta.url));

export function createApp(store) {
  const app = express();
  app.use(express.json({ limit: "200kb" }));
  app.use(express.static(path.join(here, "public")));

  const today = () => toISO(new Date(Date.now() - new Date().getTimezoneOffset() * 60000));

  app.get("/api/meta", (_req, res) => {
    res.json({ incomeSources: INCOME_SOURCES, expenseCategories: EXPENSE_CATEGORIES, priorities: PRIORITIES, groups: GROUPS, today: today() });
  });

  app.get("/api/transactions", (req, res) => {
    const { type, from, to } = req.query;
    res.json(store.list({ type, from, to }));
  });

  app.post("/api/transactions", (req, res) => {
    res.status(201).json(store.add(normalizeTransaction(req.body)));
  });

  app.put("/api/transactions/:id", (req, res) => {
    const rec = store.update(req.params.id, normalizeTransaction(req.body));
    if (!rec) return res.status(404).json({ error: "Transaksi tidak ditemukan." });
    res.json(rec);
  });

  app.delete("/api/transactions/:id", (req, res) => {
    if (!store.remove(req.params.id)) return res.status(404).json({ error: "Transaksi tidak ditemukan." });
    res.status(204).end();
  });

  app.get("/api/summary", (req, res) => {
    const period = PERIODS.includes(req.query.period) ? req.query.period : "month";
    const date = isValidDate(req.query.date) ? req.query.date : today();
    const all = store.all();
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
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    try {
      const { source } = await streamAdvice(history, store.all(), (text) => send("text", text), today());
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
  const store = new Store(process.env.DATA_FILE || path.join(here, "data", "db.json"));
  const port = Number(process.env.PORT) || 3000;
  createApp(store).listen(port, () => console.log(`Keuangan Keluarga berjalan di http://localhost:${port}`));
}
