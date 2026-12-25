// Penyimpanan transaksi.
// - Tanpa DATABASE_URL: file JSON (data/db.json), cocok dipakai di satu komputer.
// - Dengan DATABASE_URL: PostgreSQL (mis. Neon/Supabase), cocok untuk hosting online.
// Keduanya memiliki antarmuka async yang sama.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const sortTx = (a, b) =>
  a.date === b.date ? b.createdAt.localeCompare(a.createdAt) : b.date.localeCompare(a.date);
const matches = ({ type, from, to }) => (t) =>
  (!type || t.type === type) && (!from || t.date >= from) && (!to || t.date <= to);

export class FileStore {
  constructor(file) {
    this.file = file;
    this.data = { transactions: [], config: {} };
    if (fs.existsSync(file)) this.data = { config: {}, ...JSON.parse(fs.readFileSync(file, "utf8")) };
  }
  get description() { return `file ${this.file}`; }
  async init() {}
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }
  async list(filter = {}) { return this.data.transactions.filter(matches(filter)).sort(sortTx); }
  async all() { return this.data.transactions; }
  async add(t) {
    const rec = { id: crypto.randomUUID(), ...t, createdAt: new Date().toISOString() };
    this.data.transactions.push(rec);
    this.save();
    return rec;
  }
  async update(id, t) {
    const i = this.data.transactions.findIndex((x) => x.id === id);
    if (i < 0) return null;
    this.data.transactions[i] = { id, ...t, createdAt: this.data.transactions[i].createdAt };
    this.save();
    return this.data.transactions[i];
  }
  async remove(id) {
    const before = this.data.transactions.length;
    this.data.transactions = this.data.transactions.filter((x) => x.id !== id);
    if (this.data.transactions.length === before) return false;
    this.save();
    return true;
  }
  async addMany(list) {
    const now = new Date().toISOString();
    const recs = list.map((t) => ({ id: crypto.randomUUID(), ...t, createdAt: now }));
    this.data.transactions.push(...recs);
    this.save();
    return recs;
  }
  async replaceAll(transactions) {
    this.data.transactions = transactions;
    this.save();
  }
  /** Simpan banyak transaksi yang diubah dan hapus beberapa sekaligus. */
  async applyChanges(updates, removals = []) {
    const byId = new Map(updates.map((t) => [t.id, t]));
    const gone = new Set(removals);
    this.data.transactions = this.data.transactions.filter((t) => !gone.has(t.id)).map((t) => byId.get(t.id) ?? t);
    this.save();
  }
  /** Pindahkan semua pengeluaran di kategori tertentu ke satu dompet. Mengembalikan jumlah transaksi yang berubah. */
  async setWalletByCategory(categoryIds, walletId) {
    let n = 0;
    for (const t of this.data.transactions) {
      if (t.type === "expense" && categoryIds.includes(t.category) && t.walletId !== walletId) { t.walletId = walletId; n++; }
    }
    if (n) this.save();
    return n;
  }
  async getConfig(key) { return structuredClone(this.data.config[key]); }
  async setConfig(key, value) {
    this.data.config[key] = structuredClone(value);
    this.save();
  }
  async close() {}
}

export class PgStore {
  constructor(connectionString, pg) {
    const local = /localhost|127\.0\.0\.1|host=\/|@\/|%2F/.test(connectionString);
    this.pool = new pg.Pool({ connectionString, ssl: local ? false : { rejectUnauthorized: false }, max: 5 });
  }
  get description() { return "PostgreSQL"; }
  async init() {
    await this.pool.query(`CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      date TEXT NOT NULL,
      created_at TEXT NOT NULL,
      data JSONB NOT NULL
    )`);
    await this.pool.query(`CREATE INDEX IF NOT EXISTS transactions_date_idx ON transactions (date)`);
    await this.pool.query(`CREATE TABLE IF NOT EXISTS app_config (key TEXT PRIMARY KEY, data JSONB NOT NULL)`);
  }
  static row(r) { return { ...r.data, id: r.id, date: r.date, createdAt: r.created_at }; }
  async list({ type, from, to } = {}) {
    const where = [], args = [];
    if (type) { args.push(type); where.push(`data->>'type' = $${args.length}`); }
    if (from) { args.push(from); where.push(`date >= $${args.length}`); }
    if (to) { args.push(to); where.push(`date <= $${args.length}`); }
    const { rows } = await this.pool.query(
      `SELECT * FROM transactions ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY date DESC, created_at DESC`, args);
    return rows.map(PgStore.row);
  }
  async all() { return this.list(); }
  async add(t) {
    const rec = { id: crypto.randomUUID(), ...t, createdAt: new Date().toISOString() };
    await this.pool.query(`INSERT INTO transactions (id, date, created_at, data) VALUES ($1, $2, $3, $4)`,
      [rec.id, rec.date, rec.createdAt, t]);
    return rec;
  }
  async update(id, t) {
    const { rows } = await this.pool.query(
      `UPDATE transactions SET date = $2, data = $3 WHERE id = $1 RETURNING *`, [id, t.date, t]);
    return rows[0] ? PgStore.row(rows[0]) : null;
  }
  async remove(id) {
    const { rowCount } = await this.pool.query(`DELETE FROM transactions WHERE id = $1`, [id]);
    return rowCount > 0;
  }
  async addMany(list) {
    const now = new Date().toISOString();
    const recs = list.map((t) => ({ id: crypto.randomUUID(), ...t, createdAt: now }));
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // Simpan per 1000 baris dalam satu perintah: ribuan transaksi selesai dalam beberapa detik.
      for (let i = 0; i < recs.length; i += 1000) {
        const part = recs.slice(i, i + 1000).map(({ id, createdAt, ...t }) => ({ id, date: t.date, createdAt, data: JSON.stringify(t) }));
        await client.query(
          `INSERT INTO transactions (id, date, created_at, data)
           SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::jsonb[])`,
          [part.map((r) => r.id), part.map((r) => r.date), part.map((r) => r.createdAt), part.map((r) => r.data)],
        );
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
    return recs;
  }
  async applyChanges(updates, removals = []) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      for (let i = 0; i < updates.length; i += 1000) {
        const part = updates.slice(i, i + 1000).map(({ id, createdAt, ...t }) => ({ id, date: t.date, data: JSON.stringify(t) }));
        await client.query(
          `UPDATE transactions AS x SET date = u.date, data = u.data
           FROM unnest($1::text[], $2::text[], $3::jsonb[]) AS u(id, date, data) WHERE x.id = u.id`,
          [part.map((r) => r.id), part.map((r) => r.date), part.map((r) => r.data)]);
      }
      if (removals.length) await client.query(`DELETE FROM transactions WHERE id = ANY($1::text[])`, [removals]);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }
  async setWalletByCategory(categoryIds, walletId) {
    const { rowCount } = await this.pool.query(
      `UPDATE transactions SET data = jsonb_set(data, '{walletId}', to_jsonb($2::text))
       WHERE data->>'type' = 'expense' AND data->>'category' = ANY($1::text[]) AND data->>'walletId' IS DISTINCT FROM $2`,
      [categoryIds, walletId]);
    return rowCount;
  }
  async getConfig(key) {
    const { rows } = await this.pool.query(`SELECT data FROM app_config WHERE key = $1`, [key]);
    return rows[0]?.data;
  }
  async setConfig(key, value) {
    await this.pool.query(
      `INSERT INTO app_config (key, data) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data`,
      [key, JSON.stringify(value)]);
  }
  async replaceAll(transactions) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("DELETE FROM transactions");
      for (const { id, createdAt, ...t } of transactions) {
        await client.query(`INSERT INTO transactions (id, date, created_at, data) VALUES ($1, $2, $3, $4)`,
          [id, t.date, createdAt, t]);
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }
  async close() { await this.pool.end(); }
}

/** Pilih penyimpanan berdasarkan variabel lingkungan. */
export async function openStore(defaultFile) {
  let store;
  if (process.env.DATABASE_URL) {
    const pg = (await import("pg")).default;
    store = new PgStore(process.env.DATABASE_URL, pg);
  } else {
    store = new FileStore(process.env.DATA_FILE || defaultFile);
  }
  await store.init();
  return store;
}
