// Konsultan keuangan: dialog dengan Claude (jika kredensial tersedia) atau saran berbasis aturan.
import Anthropic from "@anthropic-ai/sdk";
import { summarize, insights, shiftDate, toISO } from "./finance.js";
import { balances } from "./wallets.js";
import { targetStatus } from "./targets.js";
import { DEFAULT_CATEGORIES, UNASSIGNED } from "./categories.js";

/** data = { transactions, categories, wallets } atau array transaksi (kategori bawaan). */
const unpack = (data) => (Array.isArray(data) ? { transactions: data, categories: DEFAULT_CATEGORIES, wallets: [] } : data);

const MODEL = process.env.CLAUDE_MODEL || "claude-opus-5-5";
const rp = (n) => "Rp" + Math.round(n).toLocaleString("id-ID");

const SYSTEM_PROMPT = `Kamu adalah "Penasihat Keuangan Keluarga", asisten yang ramah dan praktis untuk sebuah keluarga di Indonesia.
Tugasmu: menjawab pertanyaan dan memberi saran pengelolaan uang keluarga berdasarkan data transaksi yang diberikan.

Pedoman:
- Jawab dalam Bahasa Indonesia yang hangat, jelas, dan ringkas. Gunakan format Rupiah (mis. Rp1.250.000).
- Selalu rujuk angka nyata dari data keluarga bila relevan; jangan mengarang angka yang tidak ada di data.
- Jika data tidak cukup untuk menjawab, katakan apa yang perlu dicatat dulu.
- Gunakan kerangka yang dikenal: alokasi 50/30/20 (kebutuhan/keinginan/tabungan), dana darurat 3–6× (lajang/menikah) hingga 6–12× pengeluaran bulanan untuk keluarga dengan anak, cicilan sebaiknya ≤30% pemasukan, prioritas pengeluaran (wajib → penting → keinginan).
- Beri langkah konkret yang bisa dilakukan minggu ini. Hindari jargon; jelaskan istilah bila perlu.
- Untuk produk investasi, beri gambaran umum dan risikonya, sarankan produk yang terdaftar/diawasi OJK, dan jangan menjanjikan imbal hasil.
- Bukan pengganti perencana keuangan bersertifikat untuk keputusan besar (pajak, warisan, kredit rumah); sarankan konsultasi bila relevan.`;

/** Menyusun ringkasan data keluarga (teks) sebagai konteks percakapan. */
export function buildContext(data, today = toISO(new Date())) {
  const { transactions, categories, wallets, targets = [] } = unpack(data);
  const targetLines = targetStatus(targets, transactions, wallets, today).filter((t) => t.state !== "nonaktif")
    .map((t) => `- ${t.icon} ${t.name} [${t.kindLabel}, ${wallets.find((w) => w.id === t.walletId)?.name ?? "-"}]: ${rp(t.progress)} / ${rp(t.amount)} (${t.state}) — ${t.detail}`);
  const month = summarize(transactions, "month", today, categories);
  const prev1 = summarize(transactions, "month", shiftDate("month", today, -1), categories);
  const prev2 = summarize(transactions, "month", shiftDate("month", today, -2), categories);
  const week = summarize(transactions, "week", today, categories);
  const year = summarize(transactions, "year", today, categories);
  const bal = balances(transactions, wallets);
  const walletLines = [...wallets.map((w) => {
    const rule = w.allocation?.mode === "percent" ? `${w.allocation.value}% dari pemasukan` : w.allocation?.mode === "fixed" ? `${rp(w.allocation.value)} tetap per pemasukan` : "tanpa aturan otomatis";
    return `- ${w.icon} ${w.name}: saldo ${rp(bal.get(w.id) ?? 0)} (${rule})`;
  }), ...(bal.get(UNASSIGNED) ? [`- Belum dibagi: ${rp(bal.get(UNASSIGNED))}`] : [])];
  const tips = insights(month, prev1);

  const block = (s) => {
    const lines = [
      `Periode: ${s.label} (${s.start} s.d. ${s.end})`,
      `Pemasukan ${rp(s.totals.income)}, pengeluaran ${rp(s.totals.expense)}, sisa ${rp(s.totals.balance)}, rasio tabungan ${s.totals.savingsRate}%`,
    ];
    if (s.incomeBySource.length)
      lines.push("Sumber pemasukan: " + s.incomeBySource.map((x) => `${x.label} ${rp(x.amount)} (${x.percent}%)`).join("; "));
    if (s.expenseByCategory.length)
      lines.push("Pengeluaran per jenis: " + s.expenseByCategory.map((x) => `${x.label} ${rp(x.amount)} (${x.ofIncome}% dari pemasukan)`).join("; "));
    lines.push("Per prioritas: " + s.expenseByPriority.map((x) => `${x.label} ${rp(x.amount)}`).join("; "));
    lines.push("Alokasi vs patokan: " + s.allocation.map((x) => `${x.label} ${x.ofIncome}% (patokan ${x.target}%)`).join("; "));
    return lines.join("\n");
  };

  return [
    `Tanggal hari ini: ${today}`,
    `## Bulan ini\n${block(month)}`,
    `## Minggu ini\n${block(week)}`,
    `## Bulan lalu\n${block(prev1)}`,
    `## Dua bulan lalu\n${block(prev2)}`,
    `## Tahun ini\n${block(year)}`,
    `## Pengeluaran terbesar bulan ini\n` +
      (month.topExpenses.map((t) => `- ${t.date} ${rp(t.amount)} ${t.note || t.category} [${t.priority}]`).join("\n") || "-"),
    `## Dompet/pos keluarga (saldo saat ini)\n` + (walletLines.join("\n") || "-"),
    `## Target pengeluaran (status hari ini)\n` + (targetLines.join("\n") || "-"),
    `## Catatan otomatis\n` + tips.map((t) => `- ${t.text}`).join("\n"),
  ].join("\n\n");
}

/** Bersihkan riwayat chat dari klien: hanya {role, content} teks, mulai dari user, maksimal 20 pesan. */
export function sanitizeHistory(messages) {
  if (!Array.isArray(messages)) return [];
  const clean = messages
    .filter((m) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }))
    .slice(-20);
  while (clean.length && clean[0].role !== "user") clean.shift();
  return clean;
}

let client;
function getClient() {
  if (process.env.ADVISOR_MODE === "offline") return null;
  try {
    client ??= new Anthropic();
    return client;
  } catch {
    return null; // tidak ada kredensial
  }
}

/**
 * Mengalirkan jawaban penasihat. onText dipanggil untuk setiap potongan teks.
 * Mengembalikan { source: "claude" | "offline" }.
 */
export async function streamAdvice(history, data, onText, today) {
  const context = buildContext(data, today);
  const c = getClient();
  if (c) {
    let sentAny = false;
    try {
      const stream = c.beta.messages.stream({
        model: MODEL,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default", // jika model menolak, API melanjutkan dengan model cadangan
        output_config: { effort: "low" }, // percakapan santai: cepat & hemat
        system: [
          { type: "text", text: SYSTEM_PROMPT },
          { type: "text", text: `Data keuangan keluarga terbaru:\n\n${context}` },
        ],
        messages: history,
      });
      for await (const event of stream) {
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
          sentAny = true;
          onText(event.delta.text);
        }
      }
      const final = await stream.finalMessage();
      if (final.stop_reason === "refusal") {
        onText("\n\n_Maaf, saya tidak dapat membantu permintaan itu. Coba tanyakan hal lain seputar keuangan keluarga._");
      } else if (final.stop_reason === "max_tokens") {
        onText("\n\n_(jawaban terpotong)_");
      }
      return { source: "claude" };
    } catch (err) {
      if (sentAny) throw err;
      const reason =
        err instanceof Anthropic.AuthenticationError ? "kredensial Claude tidak valid"
        : err instanceof Anthropic.RateLimitError ? "batas penggunaan Claude tercapai"
        : err instanceof Anthropic.APIConnectionError ? "tidak dapat terhubung ke Claude"
        : err instanceof Anthropic.APIError ? `Claude API error ${err.status}`
        : "Claude tidak tersedia";
      console.warn("[advisor] fallback ke mode offline:", err.message);
      onText(`_(Mode offline: ${reason}. Berikut saran otomatis dari data Anda.)_\n\n`);
    }
  }
  onText(offlineAdvice(history.at(-1)?.content ?? "", data, today));
  return { source: "offline" };
}

/** Saran berbasis aturan ketika Claude tidak tersedia. */
export function offlineAdvice(question, data, today = toISO(new Date())) {
  const { transactions, categories, wallets } = unpack(data);
  const q = question.toLowerCase();
  const month = summarize(transactions, "month", today, categories);
  const prev = summarize(transactions, "month", shiftDate("month", today, -1), categories);
  const t = month.totals;
  const lines = [];
  const monthlyExpense = Math.max(t.expense, prev.totals.expense);

  const tStat = targetStatus(data.targets ?? [], transactions, wallets, today).filter((t) => t.state !== "nonaktif");
  if (/target|tagihan|lunas|spp|cicilan|utang|pinjam|tabungan tujuan/.test(q) && tStat.length) {
    const unpaid = tStat.filter((t) => t.kind === "bulanan" && !t.achieved);
    const over = tStat.filter((t) => t.state === "lewat" || t.state === "hampir");
    const goals = tStat.filter((t) => t.kind === "lunas" || t.kind === "tabungan");
    lines.push(`**Tagihan bulan ini:** ${tStat.filter((t) => t.kind === "bulanan" && t.achieved).length} dari ${tStat.filter((t) => t.kind === "bulanan").length} lunas.`);
    if (unpaid.length) lines.push("Belum lunas:", ...unpaid.slice(0, 8).map((t) => `- ${t.icon} ${t.name}: ${t.detail}`));
    if (over.length) lines.push("**Batas belanja yang perlu diawasi:**", ...over.map((t) => `- ${t.icon} ${t.name}: ${t.percent}% terpakai — ${t.detail}`));
    if (goals.length) lines.push("**Pelunasan & tabungan tujuan:**", ...goals.map((t) => `- ${t.icon} ${t.name}: ${t.percent}% — ${t.detail}`));
    lines.push("Dahulukan tagihan wajib (SPP, cicilan, tagihan rumah) sebelum pos keinginan, dan sisihkan tabungan tujuan sedikit demi sedikit sesuai angka per hari di atas.");
  } else if (/dompet|pos|saldo|amplop|pindah/.test(q) && wallets.length) {
    const bal = balances(transactions, wallets);
    lines.push("**Saldo dompet/pos saat ini:**",
      ...wallets.map((w) => `- ${w.icon} ${w.name}: ${rp(bal.get(w.id) ?? 0)}`),
      ...(bal.get(UNASSIGNED) ? [`- Belum dibagi: ${rp(bal.get(UNASSIGNED))} — bagikan lewat tombol "Pindahkan" di tab Dompet.`] : []));
    const neg = wallets.filter((w) => (bal.get(w.id) ?? 0) < 0);
    if (neg.length) lines.push(`Dompet minus: ${neg.map((w) => w.name).join(", ")}. Tutup dengan memindahkan dana dari dompet "Keinginan" atau sisa dana, bukan dari tabungan darurat.`);
  } else if (/darurat|emergency/.test(q)) {
    lines.push(`**Dana darurat** untuk keluarga idealnya 6–12× pengeluaran bulanan.`,
      `Dengan pengeluaran sekitar ${rp(monthlyExpense)}/bulan, targetnya ${rp(monthlyExpense * 6)} – ${rp(monthlyExpense * 12)}.`,
      `Simpan di instrumen likuid & aman (tabungan terpisah, deposito, reksa dana pasar uang).`);
  } else if (/utang|cicilan|kredit|pinjam/.test(q)) {
    const debt = month.expenseByCategory.find((c) => /cicil|utang|kredit|kpr/i.test(c.label));
    lines.push(`**Cicilan** sebaiknya tidak lebih dari 30% pemasukan.`,
      debt ? `Bulan ini cicilan ${rp(debt.amount)} = ${debt.ofIncome}% dari pemasukan.` : `Belum ada cicilan tercatat bulan ini.`,
      `Jika lebih dari satu utang, lunasi yang bunganya tertinggi dulu (metode avalanche) sambil tetap membayar minimum yang lain.`);
  } else if (/investasi|invest|saham|reksa/.test(q)) {
    lines.push(`Sebelum **investasi**, pastikan dana darurat sudah terkumpul dan utang konsumtif lunas.`,
      `Mulai dari instrumen sederhana yang diawasi OJK (reksa dana pasar uang/pendapatan tetap, SBN ritel), lalu bertahap ke yang berisiko lebih tinggi sesuai tujuan dan jangka waktu.`,
      `Saat ini alokasi tabungan & investasi Anda ${month.allocation.find((a) => a.id === "tabungan").ofIncome}% dari pemasukan (patokan 20%).`);
  } else if (/hemat|kurang|boros|irit|potong/.test(q)) {
    const wants = month.expenseByCategory.filter((c) => c.group === "keinginan").slice(0, 3);
    lines.push(`**Langkah berhemat** dimulai dari pengeluaran berprioritas "keinginan":`);
    if (wants.length) wants.forEach((c) => lines.push(`- ${c.label}: ${rp(c.amount)} — coba pangkas 20–30% (hemat ±${rp(c.amount * 0.25)}).`));
    else lines.push(`- Belum ada pengeluaran keinginan bulan ini. Periksa pos kebutuhan yang bisa dinegosiasi (paket internet, langganan, belanja dapur grosir).`);
    lines.push(`Tips: belanja dengan daftar, masak di rumah, dan tetapkan "uang jajan" mingguan per anggota keluarga.`);
  } else {
    lines.push(`**Ringkasan ${month.label}:** pemasukan ${rp(t.income)}, pengeluaran ${rp(t.expense)}, sisa ${rp(t.balance)}.`,
      `Alokasi: ` + month.allocation.map((a) => `${a.label} ${a.ofIncome}% (patokan ${a.target}%)`).join(", ") + ".");
  }
  lines.push("", "**Catatan dari data Anda:**", ...insights(month, prev).map((i) => `- ${i.text}`));
  lines.push("", "_Untuk dialog yang lebih cerdas, jalankan server dengan ANTHROPIC_API_KEY (lihat README)._");
  return lines.join("\n");
}
