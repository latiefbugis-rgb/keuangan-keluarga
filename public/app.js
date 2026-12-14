// Antarmuka Keuangan Keluarga (tanpa framework).
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const rp = (n) => "Rp" + Math.round(n).toLocaleString("id-ID");
const rpShort = (n) => {
  const a = Math.abs(n);
  if (a >= 1e9) return (n / 1e9).toLocaleString("id-ID", { maximumFractionDigits: 1 }) + " M";
  if (a >= 1e6) return (n / 1e6).toLocaleString("id-ID", { maximumFractionDigits: 1 }) + " jt";
  if (a >= 1e3) return (n / 1e3).toLocaleString("id-ID", { maximumFractionDigits: 0 }) + " rb";
  return String(n);
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmtDate = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });

async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...opts });
  if (res.status === 401 && path !== "/api/login") { location.replace("/login.html"); throw new Error("Sesi berakhir."); }
  if (res.status === 204) return null;
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || "Terjadi kesalahan.");
  return body;
}

const state = { meta: null, period: "month", date: null, txType: "expense", editingId: null };
const label = (list, id) => state.meta[list].find((x) => x.id === id)?.label ?? id;

// ---------------- Tab ----------------
function showTab(name) {
  $$(".tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
  $$(".tab-panel").forEach((p) => (p.hidden = p.id !== `tab-${name}`));
  if (name === "dashboard") loadSummary();
  if (name === "transactions") loadTransactions();
  if (name === "chat") $("#chat-input").focus();
}
$$(".tabs button").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));

// ---------------- Ringkasan ----------------
$$("#period button").forEach((b) =>
  b.addEventListener("click", () => {
    state.period = b.dataset.period;
    $$("#period button").forEach((x) => x.classList.toggle("active", x === b));
    loadSummary();
  }),
);
$("#prev").addEventListener("click", () => { state.date = state.prevDate; loadSummary(); });
$("#next").addEventListener("click", () => { state.date = state.nextDate; loadSummary(); });
$("#today").addEventListener("click", () => { state.date = state.meta.today; loadSummary(); });
$("#ask-advisor").addEventListener("click", () => showTab("chat"));

async function loadSummary() {
  const s = await api(`/api/summary?period=${state.period}&date=${state.date}`);
  state.prevDate = s.prevDate;
  state.nextDate = s.nextDate;
  $("#period-label").textContent = s.label;
  renderKpis(s);
  renderTrend(s);
  renderBarList($("#income-sources"), s.incomeBySource, (x) => `${x.percent}% dari pemasukan`, "Belum ada pemasukan.");
  renderBarList($("#expense-categories"), s.expenseByCategory, (x) => `${x.ofIncome}% dari pemasukan`, "Belum ada pengeluaran.");
  renderBarList($("#expense-priorities"), s.expenseByPriority.filter((x) => x.amount > 0),
    (x) => `${x.percent}% pengeluaran · ${x.ofIncome}% pemasukan`, "Belum ada pengeluaran.");
  renderAllocation(s);
  $("#top-expenses").innerHTML = s.topExpenses.length
    ? s.topExpenses.map((t) => `<li><span>${esc(t.note || label("expenseCategories", t.category))} <span class="muted small">· ${fmtDate(t.date)}</span></span><strong>${rp(t.amount)}</strong></li>`).join("")
    : `<li class="empty">Belum ada pengeluaran.</li>`;
  $("#insights").innerHTML = s.insights.map((i) => `<li class="${i.level}">${esc(i.text)}</li>`).join("");
}

function change(cur, prev) {
  if (!prev) return "";
  const p = Math.round(((cur - prev) / prev) * 100);
  return `${p >= 0 ? "▲" : "▼"} ${Math.abs(p)}% vs periode lalu`;
}

function renderKpis(s) {
  const t = s.totals, p = s.previousTotals;
  const per = s.days > 1 ? `rata-rata ${rp(t.avgDailyIncome)}/hari` : "";
  $("#kpis").innerHTML = [
    { label: "Pemasukan", value: rp(t.income), sub: [change(t.income, p.income), per].filter(Boolean).join(" · ") },
    { label: "Pengeluaran", value: rp(t.expense), sub: [change(t.expense, p.expense), s.days > 1 ? `rata-rata ${rp(t.avgDailyExpense)}/hari` : ""].filter(Boolean).join(" · ") },
    { label: "Sisa (pemasukan − pengeluaran)", value: rp(t.balance), neg: t.balance < 0, sub: `${t.transactionCount} transaksi` },
    { label: "Rasio tabungan", value: `${t.savingsRate}%`, sub: "sisa + tabungan & investasi" },
  ].map((k) => `<div class="kpi"><div class="label">${k.label}</div><div class="value ${k.neg ? "neg" : ""}">${k.value}</div><div class="sub">${esc(k.sub)}</div></div>`).join("");
}

function renderBarList(el, items, subFn, emptyText) {
  if (!items.length) { el.innerHTML = `<div class="empty">${emptyText}</div>`; return; }
  const max = Math.max(...items.map((x) => x.amount));
  el.innerHTML = items.map((x) => `
    <div class="row" title="${esc(x.label)}: ${rp(x.amount)}">
      <span class="name">${esc(x.label)}</span>
      <span class="track"><span class="fill" style="display:block;width:${max ? (x.amount / max) * 100 : 0}%"></span></span>
      <span class="amt">${rp(x.amount)}<small>${esc(subFn(x))}</small></span>
    </div>`).join("");
}

const GROUP_COLORS = { kebutuhan: "var(--series-income)", keinginan: "var(--series-expense)", tabungan: "var(--series-save)" };
function renderAllocation(s) {
  const el = $("#allocation");
  const income = s.totals.income;
  if (!income) {
    el.innerHTML = `<div class="empty">Catat pemasukan untuk melihat pembagiannya.</div>`;
    return;
  }
  const segs = [...s.allocation.map((a) => ({ ...a, color: GROUP_COLORS[a.id] })),
    { id: "sisa", label: "Belum terpakai", amount: s.unallocated.amount, ofIncome: s.unallocated.ofIncome, color: "var(--neutral)" }];
  const base = Math.max(income, s.totals.expense);
  const status = (a) => {
    if (a.id === "tabungan") return a.ofIncome >= a.target ? ["good", "✓ sesuai"] : ["warning", "! kurang"];
    return a.ofIncome <= a.target ? ["good", "✓ sesuai"] : ["warning", "! melebihi"];
  };
  el.innerHTML = `
    <div class="stack" role="img" aria-label="Pembagian pemasukan">
      ${segs.filter((x) => x.amount > 0).map((x) => `<div data-tip="${esc(x.label)}: ${rp(x.amount)} (${x.ofIncome}%)" style="width:${(x.amount / base) * 100}%;background:${x.color}"></div>`).join("")}
    </div>
    <table class="alloc-table">
      <thead><tr><th>Pos</th><th class="num">Jumlah</th><th class="num">% pemasukan</th><th class="num">Patokan</th><th></th></tr></thead>
      <tbody>
      ${segs.map((x) => {
        const st = x.target != null ? status(x) : null;
        return `<tr><td><i class="sw" style="background:${x.color}"></i>${esc(x.label)}</td><td class="num">${rp(x.amount)}</td><td class="num">${x.ofIncome}%</td>
          <td class="num">${x.target != null ? (x.id === "tabungan" ? "≥" : "≤") + x.target + "%" : "—"}</td>
          <td>${st ? `<span class="status ${st[0]}">${st[1]}</span>` : ""}</td></tr>`;
      }).join("")}
      </tbody>
    </table>
    ${s.totals.balance < 0 ? `<p class="error">Pengeluaran melebihi pemasukan ${rp(-s.totals.balance)}.</p>` : ""}`;
  bindTips(el);
}

function renderTrend(s) {
  const data = s.trend;
  const box = $("#trend");
  const W = Math.max(280, Math.round(box.clientWidth || 900));
  const H = W < 500 ? 190 : 240, L = 50, R = 6, T = 12, B = 26;
  const max = Math.max(1, ...data.flatMap((d) => [d.income, d.expense]));
  const nice = niceMax(max);
  const y = (v) => T + (H - T - B) * (1 - v / nice);
  const band = (W - L - R) / data.length;
  const bw = Math.max(2, Math.min(28, (band - 6) / 2));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => nice * f);
  const every = Math.ceil(data.length / Math.max(4, Math.floor((W - L) / 44)));
  let svg = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Grafik pemasukan dan pengeluaran">`;
  for (const t of ticks) svg += `<line class="gridline" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/><text class="axis" x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${rpShort(t)}</text>`;
  data.forEach((d, i) => {
    const cx = L + band * i + band / 2;
    const bar = (v, x, color) => {
      if (!v) return "";
      const top = y(v), h = y(0) - top, r = Math.min(4, bw / 2, h);
      return `<path d="M${x},${y(0)} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${y(0)} Z" fill="${color}"/>`;
    };
    svg += bar(d.income, cx - bw - 1, "var(--series-income)") + bar(d.expense, cx + 1, "var(--series-expense)");
    if (i % every === 0) svg += `<text class="axis" x="${cx}" y="${H - 8}" text-anchor="middle">${esc(d.label)}</text>`;
    svg += `<rect class="hit" x="${L + band * i}" y="${T}" width="${band}" height="${H - T - B}" data-tip="${esc(d.label)} — Pemasukan ${rp(d.income)} · Pengeluaran ${rp(d.expense)}"/>`;
  });
  svg += `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" stroke="var(--text-secondary)"/></svg>`;
  box.innerHTML = svg;
  state.lastSummary = s;
  bindTips($("#trend"));
  $("#trend-table").innerHTML = `<table><thead><tr><th>${s.period === "year" ? "Bulan" : "Tanggal"}</th><th class="num">Pemasukan</th><th class="num">Pengeluaran</th><th class="num">Selisih</th></tr></thead><tbody>${
    data.map((d) => `<tr><td>${esc(d.label)}</td><td class="num">${rp(d.income)}</td><td class="num">${rp(d.expense)}</td><td class="num">${rp(d.income - d.expense)}</td></tr>`).join("")}</tbody></table>`;
}
function niceMax(v) {
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v);
}

let resizeTimer;
addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => state.lastSummary && !$("#tab-dashboard").hidden && renderTrend(state.lastSummary), 150);
});

const tip = $("#tooltip");
function bindTips(root) {
  $$("[data-tip]", root).forEach((el) => {
    el.addEventListener("mousemove", (e) => {
      tip.hidden = false;
      tip.textContent = el.dataset.tip;
      const x = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8);
      tip.style.left = x + "px";
      tip.style.top = e.clientY + 14 + "px";
    });
    el.addEventListener("mouseleave", () => (tip.hidden = true));
  });
}

// ---------------- Transaksi ----------------
const form = $("#tx-form");
function setTxType(type) {
  state.txType = type;
  form.classList.toggle("is-income", type === "income");
  form.classList.toggle("is-expense", type === "expense");
  $$("#tx-type button").forEach((b) => b.classList.toggle("active", b.dataset.type === type));
}
$$("#tx-type button").forEach((b) => b.addEventListener("click", () => setTxType(b.dataset.type)));
form.category.addEventListener("change", () => {
  const cat = state.meta.expenseCategories.find((c) => c.id === form.category.value);
  if (cat) form.priority.value = cat.priority;
});
form.amount.addEventListener("input", () => {
  const digits = form.amount.value.replace(/\D/g, "");
  form.amount.value = digits ? Number(digits).toLocaleString("id-ID") : "";
});

function resetForm() {
  state.editingId = null;
  form.reset();
  form.date.value = state.meta.today;
  form.category.dispatchEvent(new Event("change"));
  $("#form-title").textContent = "Catat Transaksi";
  $("#submit-btn").textContent = "Simpan";
  $("#cancel-edit").hidden = true;
  $("#form-error").textContent = "";
}
$("#cancel-edit").addEventListener("click", resetForm);

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const body = {
    type: state.txType,
    amount: Number(form.amount.value.replace(/\D/g, "")),
    date: form.date.value,
    note: form.note.value,
    member: form.member.value,
    ...(state.txType === "income" ? { source: form.source.value } : { category: form.category.value, priority: form.priority.value }),
  };
  try {
    if (state.editingId) await api(`/api/transactions/${state.editingId}`, { method: "PUT", body: JSON.stringify(body) });
    else await api("/api/transactions", { method: "POST", body: JSON.stringify(body) });
    const keepType = state.txType;
    resetForm();
    setTxType(keepType);
    loadTransactions();
  } catch (err) {
    $("#form-error").textContent = err.message;
  }
});

$("#filter-month").addEventListener("change", loadTransactions);
$("#filter-type").addEventListener("change", loadTransactions);

async function loadTransactions() {
  const m = $("#filter-month").value;
  const params = new URLSearchParams();
  if (m) {
    const [y, mo] = m.split("-").map(Number);
    params.set("from", `${m}-01`);
    params.set("to", `${m}-${String(new Date(y, mo, 0).getDate()).padStart(2, "0")}`);
  }
  if ($("#filter-type").value) params.set("type", $("#filter-type").value);
  const list = await api(`/api/transactions?${params}`);
  state.list = list;
  $("#members").innerHTML = [...new Set(list.map((t) => t.member).filter(Boolean))].map((m) => `<option value="${esc(m)}">`).join("");
  const tbody = $("#tx-table tbody");
  tbody.innerHTML = list.length ? list.map((t) => `
    <tr>
      <td>${fmtDate(t.date)}</td>
      <td>${esc(t.note) || '<span class="muted">—</span>'}${t.member ? ` <span class="muted small">· ${esc(t.member)}</span>` : ""}</td>
      <td>${t.type === "income" ? `<span class="tag">Pemasukan</span> ${esc(label("incomeSources", t.source))}` : esc(label("expenseCategories", t.category))}</td>
      <td>${t.type === "expense" ? esc(label("priorities", t.priority).split(" (")[0]) : ""}</td>
      <td class="num ${t.type}">${t.type === "income" ? "+" : "−"}${rp(t.amount)}</td>
      <td class="row-actions"><button data-edit="${t.id}">Ubah</button> <button data-del="${t.id}">Hapus</button></td>
    </tr>`).join("") : `<tr><td colspan="6" class="empty">Belum ada transaksi.</td></tr>`;
}

$("#tx-table").addEventListener("click", async (e) => {
  const editId = e.target.dataset.edit, delId = e.target.dataset.del;
  if (delId && confirm("Hapus transaksi ini?")) {
    await api(`/api/transactions/${delId}`, { method: "DELETE" });
    loadTransactions();
  }
  if (editId) {
    const t = state.list.find((x) => x.id === editId);
    setTxType(t.type);
    state.editingId = t.id;
    form.amount.value = t.amount.toLocaleString("id-ID");
    form.date.value = t.date;
    form.note.value = t.note;
    form.member.value = t.member;
    if (t.type === "income") form.source.value = t.source;
    else { form.category.value = t.category; form.priority.value = t.priority; }
    $("#form-title").textContent = "Ubah Transaksi";
    $("#submit-btn").textContent = "Simpan perubahan";
    $("#cancel-edit").hidden = false;
    form.scrollIntoView({ behavior: "smooth" });
  }
});

// ---------------- Konsultan (chat) ----------------
const CHAT_KEY = "kk-chat";
let chat = JSON.parse(localStorage.getItem(CHAT_KEY) || "[]");
const saveChat = () => localStorage.setItem(CHAT_KEY, JSON.stringify(chat.slice(-40)));

function md(text) {
  // Markdown ringan: **tebal**, _miring_, daftar "- ", paragraf.
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/(^|\W)_(.+?)_(?=\W|$)/g, "$1<em>$2</em>");
  const out = [];
  let list = null;
  for (const line of text.split("\n")) {
    const m = line.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)/);
    if (m) { (list ??= []).push(`<li>${inline(m[1])}</li>`); continue; }
    if (list) { out.push(`<ul>${list.join("")}</ul>`); list = null; }
    const h = line.match(/^#{1,4}\s+(.*)/);
    if (h) out.push(`<p><strong>${inline(h[1])}</strong></p>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push(`<ul>${list.join("")}</ul>`);
  return out.join("");
}

function renderChat() {
  const log = $("#chat-log");
  if (!chat.length) {
    log.innerHTML = `<div class="msg assistant">${md("Halo! Saya konsultan keuangan keluarga Anda. Saya bisa membaca ringkasan pemasukan dan pengeluaran keluarga Anda, lalu membantu menjawab pertanyaan seperti **ke mana uang paling banyak keluar**, **berapa yang sebaiknya ditabung**, atau **bagaimana menyusun anggaran bulan depan**. Silakan bertanya!")}</div>`;
  } else {
    log.innerHTML = chat.map((m) => `<div class="msg ${m.role}">${m.role === "user" ? esc(m.content).replace(/\n/g, "<br>") : md(m.content)}</div>`).join("");
  }
  log.scrollTop = log.scrollHeight;
}

async function sendChat(text) {
  if (!text.trim()) return;
  chat.push({ role: "user", content: text.trim() });
  const reply = { role: "assistant", content: "" };
  chat.push(reply);
  renderChat();
  const bubble = $("#chat-log").lastElementChild;
  bubble.classList.add("pending");
  $("#chat-send").disabled = true;
  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: chat.slice(0, -1) }),
    });
    if (res.status === 401) { location.replace("/login.html"); return; }
    if (!res.ok) throw new Error((await res.json()).error);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const events = buf.split("\n\n");
      buf = events.pop();
      for (const ev of events) {
        const type = ev.match(/^event: (.*)$/m)?.[1];
        const data = JSON.parse(ev.match(/^data: (.*)$/m)?.[1] ?? "null");
        if (type === "text") reply.content += data;
        if (type === "error") reply.content += `\n\n_${data.error}_`;
      }
      bubble.innerHTML = md(reply.content);
      $("#chat-log").scrollTop = $("#chat-log").scrollHeight;
    }
  } catch (err) {
    reply.content += `\n\n_Gagal menghubungi server: ${err.message}_`;
  } finally {
    if (!reply.content) reply.content = "_Tidak ada jawaban._";
    bubble.classList.remove("pending");
    bubble.innerHTML = md(reply.content);
    $("#chat-send").disabled = false;
    saveChat();
  }
}

$("#chat-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("#chat-input").value;
  $("#chat-input").value = "";
  sendChat(text);
});
$("#chat-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#chat-form").requestSubmit(); }
});
$$("#chips button").forEach((b) => b.addEventListener("click", () => sendChat(b.textContent)));
$("#clear-chat").addEventListener("click", () => { chat = []; saveChat(); renderChat(); });

// ---------------- Mulai ----------------
(async function init() {
  state.meta = await api("/api/meta");
  state.date = state.meta.today;
  if (state.meta.authEnabled) {
    $("#logout").hidden = false;
    $("#logout").addEventListener("click", async () => {
      await api("/api/logout", { method: "POST" });
      location.replace("/login.html");
    });
  }
  const opts = (list) => list.map((x) => `<option value="${x.id}">${esc(x.label)}</option>`).join("");
  form.source.innerHTML = opts(state.meta.incomeSources);
  form.category.innerHTML = opts(state.meta.expenseCategories);
  form.priority.innerHTML = opts(state.meta.priorities);
  $("#filter-month").value = state.meta.today.slice(0, 7);
  setTxType("expense");
  resetForm();
  renderChat();
  loadSummary();
})();
