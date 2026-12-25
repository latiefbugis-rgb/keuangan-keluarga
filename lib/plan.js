// "Tempel Rencana": dompet, aturan pembagian, dan kategori dalam satu blok teks.
//
// Contoh:
//   [DOMPET]
//   🏠 Kebutuhan Pokok | 50%
//   🎓 Sekolah Anak | Rp1.000.000
//   💰 Tabungan | 20%
//   🎉 Jajan & Hiburan | sisa
//   🚨 Dana Darurat | manual
//
//   [PENGELUARAN]
//   🍚 Belanja dapur | Kebutuhan Pokok | wajib
//   🎬 Nonton | Jajan & Hiburan | keinginan
//   📈 Investasi | Tabungan | penting | tabungan
//
//   [PEMASUKAN]
//   💼 Gaji
//   🏪 Usaha istri | Tabungan
//
//   [TARGET]
//   🎓 SPP Fira | Sekolah Anak | bulanan | Rp1.203.500
//   🎓 SPP Aisyah | Sekolah Anak | bulanan | Rp1.203.500 | Jan–Jun 2027
//   🛒 Belanja harian | Kebutuhan | batas | 1,5 jt
//   🤝 Pinjaman perorangan | Cicilan | lunas | Rp62.247.740 | sudah Rp0
//   🌙 Lebaran | Tabungan | tabungan | Rp3.306.000 | sebelum Feb 2027
import { PRIORITIES, GROUPS } from "./categories.js";
import { normalizeWallet, normalizeCategory } from "./wallets.js";
import { normalizeTarget, parseWhen, formatWhen, TARGET_KINDS } from "./targets.js";
import { remapConfig } from "./merge.js";

const PALETTE = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const EMOJI = /^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\uFE0F?\u20E3)*)\s*/u;
const SECTIONS = { dompet: "wallets", wallet: "wallets", pos: "wallets", pengeluaran: "expense", expense: "expense", pemasukan: "income", income: "income", target: "targets", targets: "targets" };
const key = (s) => s.trim().toLowerCase();

/** Ubah "Rp1.250.000", "1,25 jt", "500rb", "1250000" menjadi angka rupiah. */
export function parseRupiah(raw) {
  let s = String(raw).toLowerCase().replace(/rp\.?|\s/g, "");
  let mult = 1;
  const unit = s.match(/(jt|juta|rb|ribu|k|m)$/);
  if (unit) {
    mult = { jt: 1e6, juta: 1e6, m: 1e6, rb: 1e3, ribu: 1e3, k: 1e3 }[unit[1]];
    s = s.slice(0, -unit[1].length).replace(",", ".");
  } else {
    s = s.replace(/[.,](?=\d{3}(\D|$))/g, "").replace(",", ".");
  }
  const n = Number(s);
  return Number.isFinite(n) && s !== "" ? Math.round(n * mult) : NaN;
}

function splitIcon(text) {
  const m = text.match(EMOJI);
  return m ? { icon: m[1], name: text.slice(m[0].length).trim() } : { icon: undefined, name: text.trim() };
}

/** Baca teks rencana. Mengembalikan bagian-bagiannya beserta kesalahan per baris. */
export function parsePlan(text) {
  const plan = { wallets: [], expense: [], income: [], targets: [], merges: [], errors: [] };
  let section = null;
  String(text ?? "").split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").replace(/\s+#\s.*$/, "").trim();
    const n = i + 1;
    if (!line || line.startsWith("#") || line.startsWith("//")) return;
    const head = line.match(/^\[?\s*([a-zA-Z ]+?)\s*\]?\s*:?$/);
    if (head && SECTIONS[key(head[1])] !== undefined) { section = SECTIONS[key(head[1])]; return; }
    if (!section) { plan.errors.push({ line: n, msg: "Tulis judul bagian dulu: [DOMPET], [PENGELUARAN], atau [PEMASUKAN]." }); return; }
    const parts = line.split("|").map((p) => p.trim());
    const { icon, name } = splitIcon(parts[0]);
    if (!name) { plan.errors.push({ line: n, msg: "Nama kosong." }); return; }
    const err = (msg) => plan.errors.push({ line: n, msg: `${name}: ${msg}` });

    const mergeM = (parts[1] ?? "").match(/^gabung(?:kan)?\s*(?:ke|dengan|:)?\s*(.+)$/i);
    if (mergeM && section !== "targets") {
      plan.merges.push({ line: n, section, name, into: splitIcon(mergeM[1].trim()).name });
      return;
    }
    if (section === "wallets") {
      const rule = key(parts[1] ?? "manual");
      const w = { line: n, icon, name, mode: "none", value: 0, remainder: false };
      if (/^(sisa|remainder|sisanya)$/.test(rule)) w.remainder = true;
      else if (/^(manual|-|tidak|tanpa|none|0)$/.test(rule) || rule === "") w.mode = "none";
      else if (rule.endsWith("%")) {
        const v = Number(rule.slice(0, -1).replace(",", "."));
        if (!(v > 0 && v <= 100)) return err("persentase harus antara 0 dan 100.");
        Object.assign(w, { mode: "percent", value: v });
      } else {
        const v = parseRupiah(rule);
        if (!(v > 0)) return err(`aturan "${parts[1]}" tidak dikenali. Pakai mis. 30%, Rp1.000.000, sisa, atau manual.`);
        Object.assign(w, { mode: "fixed", value: v });
      }
      if (parts[2]) {
        const b = parseRupiah(parts[2].replace(/^saldo\s*(awal)?\s*:?\s*/i, ""));
        if (Number.isFinite(b)) w.initialBalance = b;
      }
      plan.wallets.push(w);
    } else if (section === "expense") {
      const words = parts.slice(2).map(key);
      const priority = words.find((x) => PRIORITIES.some((p) => p.id === x)) ?? "penting";
      const group = words.find((x) => x !== priority && GROUPS.some((g) => g.id === x))
        ?? (priority === "keinginan" ? "keinginan" : "kebutuhan");
      const bad = words.filter((x) => x && x !== priority && x !== group);
      if (bad.length) return err(`"${bad.join(", ")}" tidak dikenal. Prioritas: wajib/penting/keinginan; kelompok: kebutuhan/keinginan/tabungan.`);
      plan.expense.push({ line: n, icon, name, wallet: parts[1] && parts[1] !== "-" ? parts[1] : null, priority, group });
    } else if (section === "targets") {
      const kind = key(parts[2] ?? "");
      if (!TARGET_KINDS.some((k) => k.id === kind)) return err(`jenis "${parts[2] ?? ""}" tidak dikenal. Pakai bulanan, batas, lunas, atau tabungan.`);
      if (!parts[1]) return err("tulis nama dompetnya di kolom kedua.");
      const amount = parseRupiah(parts[3] ?? "");
      if (!(amount > 0)) return err(`jumlah "${parts[3] ?? ""}" tidak dikenali.`);
      const t = { line: n, icon, name, wallet: parts[1], kind, amount };
      for (const extra of parts.slice(4)) {
        const catM = extra.match(/^kategori\s*:?\s*(.+)$/i);
        if (catM) {
          if (!["bulanan", "batas"].includes(kind)) return err("kategori hanya bisa ditautkan ke target bulanan atau batas.");
          t.categoryNames = catM[1].split(/[,;]/).map((x) => x.trim()).filter(Boolean);
          continue;
        }
        const paidM = extra.match(/^(sudah|terbayar|dibayar)\s*:?\s*(.+)$/i);
        if (paidM) {
          const v = parseRupiah(paidM[2]);
          if (!(v >= 0)) return err(`"${extra}" tidak dikenali.`);
          t.paidBefore = v;
          continue;
        }
        const when = parseWhen(extra, kind);
        if (when.error) return err(when.error);
        Object.assign(t, when);
      }
      plan.targets.push(t);
    } else {
      plan.income.push({ line: n, icon, name, wallet: parts[1] && parts[1] !== "-" ? parts[1] : null });
    }
  });
  if (plan.wallets.filter((w) => w.remainder).length > 1) plan.errors.push({ line: 0, msg: "Hanya boleh satu dompet bertanda \"sisa\"." });
  if (!plan.wallets.length && !plan.expense.length && !plan.income.length && !plan.targets.length && !plan.merges.length && !plan.errors.length) {
    plan.errors.push({ line: 0, msg: "Rencana masih kosong." });
  }
  return plan;
}

/**
 * Terapkan rencana ke pengaturan saat ini. Dompet & kategori dicocokkan berdasarkan nama
 * (tanpa membedakan huruf besar/kecil); yang belum ada dibuat. Tidak ada yang dihapus.
 * Bila bagian [DOMPET] diisi, dompet lain yang tidak disebut dijadikan "tidak dibagi otomatis".
 */
export function applyPlan(plan, config) {
  if (plan.errors.length) return { ok: false, errors: plan.errors };
  const wallets = config.wallets.map((w) => ({ ...w }));
  const categories = config.categories.map((c) => ({ ...c }));
  const settings = { ...config.settings };
  const targets = (config.targets ?? []).map((t) => ({ ...t }));
  const changes = [];
  const warnings = [];
  const walletMap = new Map(), categoryMap = new Map();

  const byName = (list, name) => list.find((x) => key(x.name) === key(name));
  try {
    if (plan.wallets.length) {
      const named = new Set([...plan.wallets, ...plan.merges.filter((m) => m.section === "wallets")].map((w) => key(w.name)));
      for (const p of plan.wallets) {
        const cur = byName(wallets, p.name);
        const next = normalizeWallet({
          name: p.name, icon: p.icon ?? cur?.icon, color: cur?.color ?? PALETTE[wallets.length % PALETTE.length],
          allocation: { mode: p.mode, value: p.value }, initialBalance: p.initialBalance ?? cur?.initialBalance ?? 0,
        }, cur ?? {});
        const rule = p.remainder ? "menerima sisa pembagian" : p.mode === "percent" ? `${p.value}%` : p.mode === "fixed" ? `Rp${p.value.toLocaleString("id-ID")} tetap` : "tidak dibagi otomatis";
        if (cur) Object.assign(cur, next); else wallets.push(next);
        changes.push(`${cur ? "Ubah" : "Buat"} dompet ${next.icon} ${next.name}: ${rule}`);
        if (p.remainder) settings.remainderWalletId = next.id;
      }
      if (!plan.wallets.some((w) => w.remainder)) settings.remainderWalletId = null;
      for (const w of wallets) {
        if (!named.has(key(w.name)) && w.allocation?.mode !== "none") {
          w.allocation = { mode: "none", value: 0 };
          changes.push(`Dompet ${w.icon} ${w.name} tidak disebut: tidak lagi dibagi otomatis (saldo tetap)`);
        }
      }
      const pct = wallets.filter((w) => w.allocation.mode === "percent").reduce((s, w) => s + w.allocation.value, 0);
      if (pct > 100) warnings.push(`Total persentase ${pct}% (lebih dari 100%). Dompet terakhir bisa tidak kebagian.`);
      if (pct < 100 && !settings.remainderWalletId) warnings.push(`Total persentase ${pct}%; sisanya masuk "Belum dibagi". Tandai satu dompet dengan "sisa" bila ingin otomatis.`);
    }

    const walletId = (name, line) => {
      if (!name) return null;
      const w = byName(wallets, name);
      if (!w) throw Object.assign(new Error(`Baris ${line}: dompet "${name}" tidak ada. Tulis di bagian [DOMPET] dulu.`), { status: 400 });
      return w.id;
    };
    for (const [type, list] of [["expense", plan.expense], ["income", plan.income]]) {
      for (const p of list) {
        const cur = categories.find((c) => c.type === type && key(c.name) === key(p.name));
        const input = { type, name: p.name, icon: p.icon ?? cur?.icon };
        if (type === "expense") Object.assign(input, { group: p.group, priority: p.priority, walletId: walletId(p.wallet, p.line) });
        else input.directWalletId = walletId(p.wallet, p.line);
        const next = normalizeCategory(input, wallets, cur ?? {});
        if (cur) Object.assign(cur, next); else categories.push(next);
        const detail = type === "expense"
          ? `${p.priority}${p.wallet ? ` · dari ${p.wallet}` : ""}`
          : p.wallet ? `langsung ke ${p.wallet}` : "dibagi sesuai aturan";
        changes.push(`${cur ? "Ubah" : "Buat"} kategori ${type === "expense" ? "pengeluaran" : "pemasukan"} ${next.icon} ${next.name} (${detail})`);
      }
    }
    const kindLabel = (k) => TARGET_KINDS.find((x) => x.id === k).label.toLowerCase();
    for (const p of plan.targets) {
      const cur = byName(targets, p.name);
      let cats;
      if (p.categoryNames) {
        cats = p.categoryNames.map((nm) => {
          const c = categories.find((x) => x.type === "expense" && key(x.name) === key(splitIcon(nm).name));
          if (!c) throw new Error(`Baris ${p.line}: kategori "${nm}" tidak ada. Tulis di bagian [PENGELUARAN] dulu, atau samakan namanya.`);
          return c.id;
        });
      }
      const next = normalizeTarget({ ...p, categories: cats, icon: p.icon ?? cur?.icon, walletId: walletId(p.wallet, p.line), manualDone: cur?.manualDone }, wallets, cur ?? {}, categories);
      if (cur) Object.assign(cur, next); else targets.push(next);
      const when = formatWhen(next);
      const linked = next.categories?.length ? ` · kategori ${next.categories.map((id) => categories.find((c) => c.id === id)?.name).join(", ")}` : "";
      changes.push(`${cur ? "Ubah" : "Buat"} target ${next.icon} ${next.name} (${kindLabel(next.kind)} Rp${next.amount.toLocaleString("id-ID")}${when ? `, ${when}` : ""} · ${p.wallet}${linked})`);
    }
    // Gabungkan dompet/kategori dobel ke yang lain (yang lama dihapus; transaksi, target, dan kategori ikut pindah)
    for (const m of plan.merges) {
      const list = m.section === "wallets" ? wallets : categories.filter((c) => c.type === m.section);
      const what = m.section === "wallets" ? "dompet" : "kategori";
      const from = byName(list, m.name);
      if (!from) throw new Error(`Baris ${m.line}: ${what} "${m.name}" tidak ada.`);
      const into = byName(list, m.into);
      if (!into) throw new Error(`Baris ${m.line}: ${what} tujuan "${m.into}" tidak ada.`);
      if (into.id === from.id) throw new Error(`Baris ${m.line}: ${what} tidak bisa digabung ke dirinya sendiri.`);
      (m.section === "wallets" ? walletMap : categoryMap).set(from.id, into.id);
      changes.push(`Gabungkan ${what} ${from.icon} ${from.name} ke ${into.icon} ${into.name} (${m.section === "wallets" ? "saldo, transaksi, target, dan kategori" : "transaksi dan target"} ikut pindah; ${from.name} dihapus)`);
    }
    // gabungan berantai (A→B, B→C) diarahkan langsung ke tujuan akhir
    for (const map of [walletMap, categoryMap]) {
      for (const [k] of map) {
        let v = map.get(k), guard = 0;
        while (map.has(v) && guard++ < 50) v = map.get(v);
        if (v === k) throw new Error("Penggabungan berputar (A ke B dan B ke A).");
        map.set(k, v);
      }
    }
    if (walletMap.size || categoryMap.size) {
      const next = remapConfig({ wallets, categories, settings, targets }, walletMap, categoryMap);
      return { ok: true, ...next, walletMap: [...walletMap], categoryMap: [...categoryMap], changes, warnings };
    }
  } catch (e) {
    return { ok: false, errors: [{ line: 0, msg: e.message }] };
  }
  return { ok: true, wallets, categories, settings, targets, walletMap: [], categoryMap: [], changes, warnings };
}

/** Tulis pengaturan saat ini sebagai teks rencana (untuk disalin, diubah, atau didiskusikan). */
export function exportPlan({ wallets, categories, settings, targets = [] }, usage = null) {
  const wUse = (id) => {
    const u = usage?.wallets?.[id];
    return u ? `  # saldo Rp${u.balance.toLocaleString("id-ID")} · ${u.count} transaksi` : "";
  };
  const cUse = (id) => (usage ? `  # ${usage.categories?.[id] ?? 0} transaksi` : "");
  const name = (id) => wallets.find((w) => w.id === id)?.name;
  const rule = (w) => w.id === settings?.remainderWalletId ? "sisa"
    : w.allocation?.mode === "percent" ? `${w.allocation.value}%`
    : w.allocation?.mode === "fixed" ? `Rp${w.allocation.value.toLocaleString("id-ID")}` : "manual";
  const lines = ["[DOMPET]", ...wallets.map((w) => `${w.icon} ${w.name} | ${rule(w)}${wUse(w.id)}`), "", "[PENGELUARAN]"];
  for (const c of categories.filter((c) => c.type === "expense")) {
    lines.push(`${c.icon} ${c.name} | ${name(c.walletId) ?? "-"} | ${c.priority}${c.group !== (c.priority === "keinginan" ? "keinginan" : "kebutuhan") ? ` | ${c.group}` : ""}${cUse(c.id)}`);
  }
  lines.push("", "[PEMASUKAN]");
  for (const c of categories.filter((c) => c.type === "income")) lines.push(`${c.icon} ${c.name}${name(c.directWalletId) ? ` | ${name(c.directWalletId)}` : ""}${cUse(c.id)}`);
  if (targets.length) {
    lines.push("", "[TARGET]");
    for (const t of targets) {
      const cols = [`${t.icon} ${t.name}`, name(t.walletId) ?? "-", t.kind, `Rp${t.amount.toLocaleString("id-ID")}`];
      const when = formatWhen(t);
      if (when) cols.push(when);
      if (t.paidBefore) cols.push(`sudah Rp${t.paidBefore.toLocaleString("id-ID")}`);
      const cn = (t.categories ?? []).map((id) => categories.find((c) => c.id === id)?.name).filter(Boolean);
      if (cn.length) cols.push(`kategori: ${cn.join(", ")}`);
      lines.push(cols.join(" | "));
    }
  }
  return lines.join("\n");
}
