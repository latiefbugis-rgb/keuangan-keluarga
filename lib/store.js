// Penyimpanan sederhana berbasis file JSON (data/db.json). Cocok untuk satu keluarga.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export class Store {
  constructor(file) {
    this.file = file;
    this.data = { transactions: [] };
    if (fs.existsSync(file)) this.data = JSON.parse(fs.readFileSync(file, "utf8"));
  }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }
  list({ type, from, to } = {}) {
    return this.data.transactions
      .filter((t) => (!type || t.type === type) && (!from || t.date >= from) && (!to || t.date <= to))
      .sort((a, b) => (a.date === b.date ? b.createdAt.localeCompare(a.createdAt) : b.date.localeCompare(a.date)));
  }
  all() { return this.data.transactions; }
  add(t) {
    const rec = { id: crypto.randomUUID(), ...t, createdAt: new Date().toISOString() };
    this.data.transactions.push(rec);
    this.save();
    return rec;
  }
  update(id, t) {
    const i = this.data.transactions.findIndex((x) => x.id === id);
    if (i < 0) return null;
    const { id: _, createdAt } = this.data.transactions[i];
    this.data.transactions[i] = { id, ...t, createdAt };
    this.save();
    return this.data.transactions[i];
  }
  remove(id) {
    const before = this.data.transactions.length;
    this.data.transactions = this.data.transactions.filter((x) => x.id !== id);
    if (this.data.transactions.length === before) return false;
    this.save();
    return true;
  }
  replaceAll(transactions) {
    this.data.transactions = transactions;
    this.save();
  }
}
