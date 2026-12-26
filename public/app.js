// Antarmuka Keuangan Keluarga (tanpa framework).
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const rp = (n) => (n < 0 ? "−" : "") + "Rp" + Math.abs(Math.round(n)).toLocaleString("id-ID");
const rpShort = (n) => {
  const a = Math.abs(n);
  if (a >= 1e9) return (n / 1e9).toLocaleString("id-ID", { maximumFractionDigits: 1 }) + " M";
  if (a >= 1e6) return (n / 1e6).toLocaleString("id-ID", { maximumFractionDigits: 1 }) + " jt";
  if (a >= 1e3) return (n / 1e3).toLocaleString("id-ID", { maximumFractionDigits: 0 }) + " rb";
  return String(n);
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmtDate = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
const digits = (v) => Number(String(v ?? "").replace(/\D/g, "")) || 0;
const fmtInput = (n) => (n ? Number(n).toLocaleString("id-ID") : "");
const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const DAYS = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const PALETTE = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const EMOJIS = ["🏠", "🍚", "🛒", "🍜", "☕", "💡", "💧", "📱", "🌐", "🛵", "🚗", "⛽", "🅿️", "🎓", "📚", "🧸", "👶", "🏥", "💊", "🛡️", "💳", "🏦", "💰", "📈", "🎁", "🤲", "🕌", "🎉", "🎬", "✈️", "👕", "💄", "🧺", "🔧", "🐱", "📦", "💼", "🏪", "💻", "🤝", "👛", "🪙"];

async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...opts });
  if (res.status === 401 && path !== "/api/login") { location.replace("/login.html"); throw new Error("Sesi berakhir."); }
  if (res.status === 204) return null;
  let body;
  try { body = await res.json(); }
  catch {
    throw new Error(res.status === 504 || res.status === 502
      ? "Server terlalu lama memproses (batas waktu habis). Coba lagi; bila tetap gagal, bagi file menjadi beberapa bagian."
      : res.status === 413 ? "File terlalu besar untuk sekali kirim. Bagi file menjadi beberapa bagian."
      : `Server tidak memberi jawaban yang dikenali (kode ${res.status}). Coba lagi sebentar lagi.`);
  }
  if (!res.ok) throw new Error(body.error || "Terjadi kesalahan.");
  return body;
}

let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2600);
}

const state = { meta: null, period: "month", date: null, txMonth: null };
const cats = (type) => state.meta.categories.filter((c) => c.type === type);
const catOf = (id) => state.meta.categories.find((c) => c.id === id);
const walletOf = (id) => state.meta.wallets.find((w) => w.id === id);
const walletLabel = (id) => (!id || id === state.meta.unassignedId ? "Belum dibagi" : walletOf(id)?.name ?? "Dompet terhapus");
const walletIcon = (id) => (!id || id === state.meta.unassignedId ? "📥" : walletOf(id)?.icon ?? "👛");
const balanceOf = (id) => (id === state.meta.unassignedId ? state.meta.unassigned : walletOf(id)?.balance ?? 0);
const opts = (list, selected, fmt = (x) => `${x.icon ?? ""} ${x.name ?? x.label}`) =>
  list.map((x) => `<option value="${x.id}" ${x.id === selected ? "selected" : ""}>${esc(fmt(x).trim())}</option>`).join("");
const walletOpts = (selected, { withUnassigned = true, withBalance = true } = {}) => {
  const list = [...state.meta.wallets];
  if (withUnassigned) list.push({ id: state.meta.unassignedId, name: "Belum dibagi", icon: "📥", balance: state.meta.unassigned });
  return opts(list, selected, (w) => `${w.icon} ${w.name}${withBalance ? ` — ${rp(w.balance)}` : ""}`);
};

async function refreshMeta() {
  state.meta = await api("/api/meta");
}

// ---------------- Tab ----------------
function showTab(name) {
  $$(".tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
  $$(".tab-panel").forEach((p) => (p.hidden = p.id !== `tab-${name}`));
  scrollTo(0, 0);
  if (name === "dashboard") loadSummary();
  if (name === "transactions") loadTransactions();
  if (name === "wallets") renderWallets();
  if (name === "budget") loadBudget();
  if (name === "settings") renderSettings();
  if (name === "chat") $("#chat-input").focus();
}
$$(".tabs button").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));
document.addEventListener("click", (e) => {
  const link = e.target.closest("[data-tab-link]");
  if (link) showTab(link.dataset.tabLink);
  if (e.target.closest("[data-close]")) e.target.closest("dialog").close();
});
const currentTab = () => $(".tab-panel:not([hidden])").id.replace("tab-", "");
async function refreshAll() {
  await refreshMeta();
  showTab(currentTab());
}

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

const withIcon = (x) => ({ ...x, label: `${x.icon ?? ""} ${x.label}`.trim() });

async function loadSummary() {
  const s = await api(`/api/summary?period=${state.period}&date=${state.date}`);
  state.prevDate = s.prevDate;
  state.nextDate = s.nextDate;
  $("#period-label").textContent = s.label;
  renderKpis(s);
  renderWalletStrip($("#dash-wallets"), s.walletBalances);
  renderDashTargets(s.targets, s.targetPlan);
  renderTrend(s);
  renderBarList($("#income-sources"), s.incomeBySource.map(withIcon), (x) => `${x.percent}% dari pemasukan`, "Belum ada pemasukan.");
  renderBarList($("#expense-categories"), s.expenseByCategory.map(withIcon), (x) => `${x.ofIncome}% dari pemasukan`, "Belum ada pengeluaran.");
  renderBarList($("#expense-priorities"), s.expenseByPriority.filter((x) => x.amount > 0),
    (x) => `${x.percent}% pengeluaran · ${x.ofIncome}% pemasukan`, "Belum ada pengeluaran.");
  renderAllocation(s);
  $("#top-expenses").innerHTML = s.topExpenses.length
    ? s.topExpenses.map((t) => `<li><span>${esc(catOf(t.category)?.icon ?? "")} ${esc(t.note || catOf(t.category)?.name)} <span class="muted small">· ${fmtDate(t.date)}</span></span><strong>${rp(t.amount)}</strong></li>`).join("")
    : `<li class="empty">Belum ada pengeluaran.</li>`;
  $("#insights").innerHTML = s.insights.map((i) => `<li class="${i.level}">${esc(i.text)}</li>`).join("");
}

function renderWalletStrip(el, wb) {
  const items = [...wb.wallets];
  if (wb.unassigned) items.push({ id: state.meta.unassignedId, name: "Belum dibagi", icon: "📥", balance: wb.unassigned, color: "#9c9c9c" });
  el.innerHTML = items.map((w) => `
    <button class="wallet-chip" data-tab-link="wallets" style="--wc:${w.color}">
      <span class="wi">${esc(w.icon)}</span>
      <span><span class="wn">${esc(w.name)}</span><span class="wb ${w.balance < 0 ? "neg" : ""}">${rp(w.balance)}</span></span>
    </button>`).join("") + `<div class="wallet-chip total"><span><span class="wn">Total</span><span class="wb">${rp(wb.total)}</span></span></div>`;
}

// ---------------- Transaksi: daftar per hari ----------------
const monthRange = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return { from: `${ym}-01`, to: `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`, label: `${MONTHS[m - 1]} ${y}` };
};
const shiftMonth = (ym, step) => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + step, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
$("#tx-prev").addEventListener("click", () => { state.txMonth = shiftMonth(state.txMonth, -1); loadTransactions(); });
$("#tx-next").addEventListener("click", () => { state.txMonth = shiftMonth(state.txMonth, 1); loadTransactions(); });
$("#tx-this-month").addEventListener("click", () => { state.txMonth = state.meta.today.slice(0, 7); loadTransactions(); });
["#tx-type", "#tx-wallet"].forEach((s) => $(s).addEventListener("change", renderTransactions));
$("#tx-search").addEventListener("input", renderTransactions);

async function loadTransactions() {
  const r = monthRange(state.txMonth);
  $("#tx-month-label").textContent = r.label;
  const wSel = $("#tx-wallet").value;
  $("#tx-wallet").innerHTML = `<option value="">Semua dompet</option>` + walletOpts(wSel, { withBalance: false });
  $("#tx-wallet").value = wSel;
  state.list = await api(`/api/transactions?from=${r.from}&to=${r.to}`);
  $("#members").innerHTML = [...new Set(state.list.map((t) => t.member).filter(Boolean))].map((m) => `<option value="${esc(m)}">`).join("");
  renderTransactions();
}

const touchesWallet = (t, w) =>
  t.walletId === w || t.fromWalletId === w || t.toWalletId === w || (t.splits ?? []).some((s) => s.walletId === w) ||
  (w === state.meta.unassignedId && t.type === "income" && (t.splits ?? []).reduce((s, x) => s + x.amount, 0) < t.amount);

function txTitle(t) {
  if (t.type === "transfer") return { icon: "⇄", name: "Pindah dana", sub: `${walletIcon(t.fromWalletId)} ${walletLabel(t.fromWalletId)} → ${walletIcon(t.toWalletId)} ${walletLabel(t.toWalletId)}` };
  const c = catOf(t.category);
  const tg = targetsOfTx(t);
  const sub = t.type === "expense"
    ? `${walletIcon(t.walletId)} ${walletLabel(t.walletId)}${tg.length ? ` · 🎯 ${tg.map((x) => x.name).join(", ")}` : ""}`
    : (t.splits?.length ? t.splits.map((s) => `${walletIcon(s.walletId)} ${rpShort(s.amount)}`).join(" · ") : "📥 Belum dibagi");
  return { icon: c?.icon ?? "🏷️", name: c?.name ?? "Kategori terhapus", sub };
}

function renderTransactions() {
  const type = $("#tx-type").value, w = $("#tx-wallet").value, q = $("#tx-search").value.trim().toLowerCase();
  const list = (state.list ?? []).filter((t) =>
    (!type || t.type === type) && (!w || touchesWallet(t, w)) &&
    (!q || `${t.note} ${t.member} ${txTitle(t).name} ${t.amount}`.toLowerCase().includes(q)));
  const inc = list.filter((t) => t.type === "income").reduce((s, t) => s + t.amount, 0);
  const exp = list.filter((t) => t.type === "expense").reduce((s, t) => s + t.amount, 0);
  $("#tx-summary").innerHTML = `
    <div class="row"><span>Pemasukan</span><span class="pos">+${rp(inc)}</span></div>
    <div class="row"><span>Pengeluaran</span><span class="negc">−${rp(exp)}</span></div>
    <div class="row total"><span>Selisih</span><strong>${inc - exp >= 0 ? "+" : ""}${rp(inc - exp)}</strong></div>`;
  if (!list.length) {
    $("#tx-days").innerHTML = `<div class="card empty-state">Belum ada transaksi di bulan ini.<br><button class="primary" id="empty-add">+ Catat transaksi</button></div>`;
    $("#empty-add").addEventListener("click", () => openTx());
    return;
  }
  const byDay = new Map();
  for (const t of list) (byDay.get(t.date) ?? byDay.set(t.date, []).get(t.date)).push(t);
  $("#tx-days").innerHTML = [...byDay].map(([date, items]) => {
    const d = new Date(date + "T00:00:00");
    const net = items.reduce((s, t) => s + (t.type === "income" ? t.amount : t.type === "expense" ? -t.amount : 0), 0);
    const rel = date === state.meta.today ? "Hari ini" : DAYS[d.getDay()];
    return `<div class="card day">
      <div class="day-head">
        <span class="day-num">${d.getDate()}</span>
        <span class="day-label"><b>${rel}</b><span>${MONTHS[d.getMonth()]} ${d.getFullYear()}</span></span>
        <span class="day-total ${net < 0 ? "negc" : net > 0 ? "pos" : ""}">${net > 0 ? "+" : ""}${rp(net)}</span>
      </div>
      ${items.map((t) => {
        const ti = txTitle(t);
        const cls = t.type === "income" ? "pos" : t.type === "expense" ? "negc" : "muted";
        const sign = t.type === "income" ? "+" : t.type === "expense" ? "−" : "";
        return `<button class="tx-row" data-id="${t.id}">
          <span class="tx-icon">${esc(ti.icon)}</span>
          <span class="tx-main"><b>${esc(ti.name)}</b>${t.note ? `<span>${esc(t.note)}</span>` : ""}<small>${esc(ti.sub)}${t.member ? ` · ${esc(t.member)}` : ""}</small></span>
          <span class="tx-amt ${cls}">${sign}${rp(t.amount)}</span>
        </button>`;
      }).join("")}
    </div>`;
  }).join("");
}
$("#tx-days").addEventListener("click", (e) => {
  const row = e.target.closest(".tx-row");
  if (row) openTx(state.list.find((t) => t.id === row.dataset.id));
});

// ---------------- Dialog transaksi ----------------
const txDlg = $("#tx-dialog"), txForm = $("#tx-form");
const tx = { type: "expense", editing: null, splitsTouched: false, manual: localStorage.getItem("splitManual") === "1" };

function setKind(type) {
  tx.type = type;
  txForm.dataset.kind = type;
  $$("#tx-kind button").forEach((b) => b.classList.toggle("active", b.dataset.type === type));
  if (type !== "transfer") {
    const keep = catOf(txForm.category.value)?.type === type ? txForm.category.value : cats(type)[0]?.id;
    txForm.category.innerHTML = opts(cats(type), keep);
  }
  onCategoryChange(false);
  updateHints();
}
$$("#tx-kind button").forEach((b) => b.addEventListener("click", () => setKind(b.dataset.type)));

function onCategoryChange(user = true) {
  const c = catOf(txForm.category.value);
  if (tx.type === "expense" && c) {
    if (user || !tx.editing) {
      txForm.priority.value = c.priority;
      if (c.walletId) txForm.walletId.value = c.walletId;
    }
  }
  if (tx.type === "income" && !tx.splitsTouched && !tx.manual) recalcSplits();
  updateHints();
}
txForm.category.addEventListener("change", () => onCategoryChange(true));
txForm.amount.addEventListener("input", () => {
  txForm.amount.value = fmtInput(digits(txForm.amount.value));
  if (tx.type === "income" && !tx.splitsTouched && !tx.manual) recalcSplitsDebounced();
  if (tx.type === "income" && tx.manual) updateSplitLeft();
  updateHints();
});
["walletId", "fromWalletId", "toWalletId"].forEach((n) => txForm[n].addEventListener("change", updateHints));

function updateHints() {
  const amt = digits(txForm.amount.value);
  const hint = $("#wallet-hint");
  hint.className = "hint";
  hint.textContent = "";
  const from = tx.type === "expense" ? txForm.walletId.value : tx.type === "transfer" ? txForm.fromWalletId.value : null;
  if (!from) return;
  let bal = balanceOf(from);
  if (tx.editing) { // saldo sebelum transaksi yang sedang diubah
    const e = tx.editing;
    if (e.type === "expense" && e.walletId === from) bal += e.amount;
    if (e.type === "transfer" && e.fromWalletId === from) bal += e.amount;
    if (e.type === "transfer" && e.toWalletId === from) bal -= e.amount;
  }
  hint.textContent = `Saldo ${walletLabel(from)}: ${rp(bal)}`;
  if (amt > bal) {
    hint.classList.add("warn");
    hint.textContent += ` — kurang ${rp(amt - bal)}. Anda bisa memindahkan dana dari dompet lain dulu.`;
  }
}

let splitTimer;
const recalcSplitsDebounced = () => { clearTimeout(splitTimer); splitTimer = setTimeout(recalcSplits, 250); };
async function recalcSplits() {
  const amount = digits(txForm.amount.value);
  const res = amount ? await api("/api/allocate", { method: "POST", body: JSON.stringify({ amount, category: txForm.category.value, date: txForm.date.value, id: tx.editing?.id }) }) : { splits: [] };
  tx.splitsTouched = false;
  tx.autoPlan = res.auto ? res : null;
  renderSplitRows(res.splits);
  renderSplitFunds();
}
const autoMode = () => state.meta.settings.allocMode === "target" && state.meta.targets.length > 0;
function renderSplitFunds() {
  const p = tx.autoPlan, box = $("#split-funds");
  $("#recalc").textContent = autoMode() ? "↻ Hitung ulang sesuai target" : "↻ Hitung ulang sesuai aturan";
  $("#split-mode").textContent = !p ? "" : p.needs === 0 && p.funds.length === 0
    ? "🎯 Kebutuhan target bulan ini sudah terpenuhi semua — pemasukan ini masuk ke pelunasan/dompet sisa."
    : p.mode === "prioritas"
      ? `🎯 Pemasukan bulan ini diperkirakan kurang dari kebutuhan, jadi tagihan didahulukan, lalu batas belanja, lalu tabungan.`
      : `🎯 Dibagi proporsional ke semua kebutuhan target bulan ini (sisa kebutuhan ${rp(p.needs)}).`;
  box.hidden = !p || !p.funds.length;
  if (!p || !p.funds.length) return;
  const tg = (id) => state.meta.targets.find((t) => t.id === id);
  box.querySelector("summary").textContent = `Rincian ke ${p.funds.length} target`;
  $("#split-fund-list").innerHTML = p.funds.slice().sort((a, b) => b.amount - a.amount).map((f) => {
    const t = tg(f.targetId);
    return `<li><span>${esc(t?.icon ?? "🎯")} ${esc(t?.name ?? "")} <small class="muted">· ${walletIcon(f.walletId)} ${esc(walletLabel(f.walletId))}</small></span><span>${rp(f.amount)}</span></li>`;
  }).join("");
}
$("#recalc").addEventListener("click", recalcSplits);

function renderSplitRows(splits) {
  const val = (id) => splits.find((s) => s.walletId === id)?.amount ?? 0;
  $("#split-rows").innerHTML = state.meta.wallets.map((w) => `
    <label class="split-row"><span>${esc(w.icon)} ${esc(w.name)} <small class="muted">${autoMode() ? (w.id === state.meta.settings.remainderWalletId ? "sisa" : "") : w.allocation.mode === "percent" ? w.allocation.value + "%" : w.allocation.mode === "fixed" ? rpShort(w.allocation.value) + " tetap" : w.id === state.meta.settings.remainderWalletId ? "sisa" : ""}</small></span>
      <span class="split-input">${tx.manual ? `<button type="button" class="link small" data-split-rest="${w.id}">Sisa</button>` : ""}<input data-wallet="${w.id}" inputmode="${tx.manual ? "text" : "numeric"}" value="${fmtInput(val(w.id))}" placeholder="0"></span></label>`).join("");
  updateSplitLeft();
}
// Pilihan cara membagi di formulir pemasukan: otomatis (sesuai aturan/target) atau manual (ketik sendiri).
function syncSplitHow() {
  $$("#split-how button").forEach((b) => b.classList.toggle("active", (b.dataset.how === "manual") === tx.manual));
  $("#recalc").hidden = tx.manual;
  $("#split-manual-tools").hidden = !tx.manual;
}
$("#split-how").addEventListener("click", (e) => {
  const b = e.target.closest("[data-how]");
  if (!b) return;
  tx.manual = b.dataset.how === "manual";
  localStorage.setItem("splitManual", tx.manual ? "1" : "0");
  syncSplitHow();
  if (tx.manual) {
    tx.autoPlan = null;
    tx.splitsTouched = true;
    renderSplitRows(readSplits());
    $("#split-mode").textContent = "✍️ Manual: tentukan sendiri berapa yang masuk ke tiap dompet.";
    $("#split-funds").hidden = true;
  } else {
    recalcSplits();
  }
});
$("#split-clear").addEventListener("click", () => { $$("#split-rows input").forEach((i) => { i.value = ""; }); updateSplitLeft(); });
$("#split-rows").addEventListener("click", (e) => {
  const b = e.target.closest("[data-split-rest]");
  if (!b) return;
  e.preventDefault();
  const input = $(`#split-rows input[data-wallet="${b.dataset.splitRest}"]`);
  const others = readSplits().filter((s) => s.walletId !== b.dataset.splitRest).reduce((a, s) => a + s.amount, 0);
  input.value = fmtInput(Math.max(0, digits(txForm.amount.value) - others));
  tx.splitsTouched = true;
  updateSplitLeft();
});
// "20%" → 20% dari jumlah pemasukan
$("#split-rows").addEventListener("change", (e) => {
  const i = e.target;
  if (!i.dataset.wallet || !/%\s*$/.test(i.value)) return;
  const pct = Number(i.value.replace("%", "").replace(",", ".").replace(/[^\d.]/g, ""));
  i.value = fmtInput(Math.round((digits(txForm.amount.value) * (pct || 0)) / 100));
  updateSplitLeft();
});
$("#split-rows").addEventListener("input", (e) => {
  if (!e.target.dataset.wallet) return;
  if (!/%/.test(e.target.value)) e.target.value = fmtInput(digits(e.target.value));
  tx.splitsTouched = true;
  updateSplitLeft();
  if (tx.autoPlan) $("#split-mode").textContent = "✏️ Pembagian diubah manual — isi target menyesuaikan jumlah yang masuk ke tiap dompet.";
});
const readSplits = () => $$("#split-rows input").map((i) => ({ walletId: i.dataset.wallet, amount: digits(i.value) })).filter((s) => s.amount > 0);
function updateSplitLeft() {
  const left = digits(txForm.amount.value) - readSplits().reduce((s, x) => s + x.amount, 0);
  const el = $("#split-left");
  el.className = "hint" + (left < 0 ? " warn" : "");
  el.textContent = left > 0 ? `Belum dibagi: ${rp(left)} (masuk ke "Belum dibagi", bisa dipindahkan nanti)`
    : left < 0 ? `Pembagian melebihi jumlah pemasukan sebesar ${rp(-left)}.` : "✓ Seluruh pemasukan sudah dibagi.";
}

function openTx(t = null, preset = {}) {
  tx.editing = t;
  tx.splitsTouched = Boolean(t);
  txForm.reset();
  $("#tx-error").textContent = "";
  $("#tx-title").textContent = t ? "Ubah Transaksi" : "Catat Transaksi";
  $("#tx-delete").hidden = !t;
  txForm.priority.innerHTML = opts(state.meta.priorities, null, (p) => p.label);
  txForm.walletId.innerHTML = walletOpts();
  fillTargetSelect(t?.targetId ?? preset.targetId ?? "", (t?.date ?? state.meta.today));
  if (state.meta.targets.length) api("/api/targets").then((d) => { state.targetData = d; updateAutoTargetHint(); }).catch(() => {});
  txForm.fromWalletId.innerHTML = walletOpts();
  txForm.toWalletId.innerHTML = walletOpts(null, { withBalance: true });
  const d = t ?? { type: preset.type ?? "expense", date: state.meta.today, ...preset };
  txForm.date.value = d.date;
  txForm.amount.value = fmtInput(d.amount);
  txForm.note.value = d.note ?? "";
  txForm.member.value = d.member ?? "";
  txForm.category.innerHTML = "";
  if (d.category) txForm.category.innerHTML = opts(cats(d.type), d.category);
  setKind(d.type);
  if (d.type === "expense") {
    if (d.priority) txForm.priority.value = d.priority;
    if (d.walletId) txForm.walletId.value = d.walletId;
    if (d.targetId) txForm.targetId.value = d.targetId;
  }
  if (d.type === "transfer") {
    txForm.fromWalletId.value = d.fromWalletId ?? state.meta.wallets[0]?.id;
    txForm.toWalletId.value = d.toWalletId ?? state.meta.wallets[1]?.id ?? state.meta.unassignedId;
  }
  syncSplitHow();
  if (d.type === "income") t || tx.manual ? renderSplitRows(t?.splits ?? []) : recalcSplits();
  if (d.type === "income" && tx.manual) { $("#split-mode").textContent = "✍️ Manual: tentukan sendiri berapa yang masuk ke tiap dompet."; $("#split-funds").hidden = true; tx.autoPlan = null; }
  updateHints();
  txDlg.showModal();
  if (!t) txForm.amount.focus();
}
$("#fab").addEventListener("click", () => openTx());

txForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const body = {
    type: tx.type, amount: digits(txForm.amount.value), date: txForm.date.value,
    note: txForm.note.value, member: txForm.member.value,
  };
  if (tx.type === "income") Object.assign(body, { category: txForm.category.value, splits: readSplits(), autoFund: !tx.manual });
  if (tx.type === "expense") Object.assign(body, { category: txForm.category.value, priority: txForm.priority.value, walletId: txForm.walletId.value, targetId: txForm.targetId.value || null });
  if (tx.type === "transfer") Object.assign(body, { fromWalletId: txForm.fromWalletId.value, toWalletId: txForm.toWalletId.value });
  try {
    if (tx.type !== "income") {
      const chk = await api("/api/transactions/check", { method: "POST", body: JSON.stringify({ ...body, id: tx.editing?.id }) });
      if (!chk.enough && !confirm(`Saldo ${walletLabel(chk.walletId)} hanya ${rp(chk.available)}. Tetap simpan? Saldo dompet akan minus.`)) return;
    }
    const saved = tx.editing
      ? await api(`/api/transactions/${tx.editing.id}`, { method: "PUT", body: JSON.stringify(body) })
      : await api("/api/transactions", { method: "POST", body: JSON.stringify(body) });
    txDlg.close();
    if (saved.achieved?.length) celebrate(saved.achieved);
    else if (saved.funded) toast(`💰 ${rp((saved.splits ?? []).reduce((a, s) => a + s.amount, 0))} dibagi · ${saved.funded} target terisi otomatis`);
    else toast(tx.editing ? "Perubahan disimpan" : "Transaksi dicatat");
    if (!tx.editing && body.date.slice(0, 7) !== state.txMonth) state.txMonth = body.date.slice(0, 7);
    await refreshAll();
    if (saved.type === "income" && !saved.funded && (tx.manual || (!tx.editing && !autoMode()))) {
      const incoming = new Map((saved.splits ?? []).map((s) => [s.walletId, s.amount]));
      const withTargets = [...incoming.keys()].filter((id) => state.meta.targets.some((t) => t.walletId === id));
      if (withTargets.length) openFund(withTargets, incoming);
    }
  } catch (err) {
    $("#tx-error").textContent = err.message;
  }
});
$("#tx-delete").addEventListener("click", async () => {
  if (!tx.editing || !confirm("Hapus transaksi ini?")) return;
  await api(`/api/transactions/${tx.editing.id}`, { method: "DELETE" });
  txDlg.close();
  toast("Transaksi dihapus");
  await refreshAll();
});

// ---------------- Dompet ----------------
const ruleText = (w) =>
  autoMode() ? (w.id === state.meta.settings.remainderWalletId ? "Menerima kelebihan setelah target terpenuhi" : state.meta.targets.some((t) => t.walletId === w.id) ? "Diisi otomatis sesuai target" : "Tidak dibagi otomatis")
  : w.id === state.meta.settings.remainderWalletId && w.allocation.mode === "none" ? "Menerima sisa pembagian"
  : w.allocation.mode === "percent" ? `${w.allocation.value}% dari setiap pemasukan`
  : w.allocation.mode === "fixed" ? `${rp(w.allocation.value)} tetap dari setiap pemasukan` : "Tidak dibagi otomatis";

function renderWallets() {
  const m = state.meta;
  $("#wallet-total").textContent = rp(m.total);
  $("#unassigned-box").innerHTML = m.unassigned ? `
    <div class="card unassigned">
      <span class="wi">📥</span>
      <div><b>Belum dibagi: ${rp(m.unassigned)}</b><div class="muted small">${m.unassigned > 0 ? "Dana pemasukan yang belum masuk dompet mana pun." : "Ada pengeluaran yang belum diambil dari dompet tertentu."}</div></div>
      <button class="primary" data-move-from="${m.unassignedId}">${m.unassigned > 0 ? "Bagikan" : "Tutup"}</button>
    </div>` : "";
  $("#wallet-list").innerHTML = m.wallets.map((w) => `
    <div class="card wallet-card" style="--wc:${w.color}">
      <div class="wallet-top"><span class="wi">${esc(w.icon)}</span><div><b>${esc(w.name)}</b><div class="muted small" data-wallet-rule="${w.id}">${ruleText(w)}</div></div></div>
      <div class="big-number ${w.balance < 0 ? "neg" : ""}">${rp(w.balance)}</div>
      <div class="actions">
        <button data-move-from="${w.id}">⇄ Pindahkan</button>
        <button data-edit-wallet="${w.id}">Ubah</button>
      </div>
      <div class="wallet-targets" data-wallet-targets="${w.id}"></div>
    </div>`).join("") || `<div class="card empty-state">Belum ada dompet.</div>`;
  loadTargets();

  const pct = Math.round(m.wallets.filter((w) => w.allocation.mode === "percent").reduce((s, w) => s + w.allocation.value, 0) * 100) / 100;
  const fixed = m.wallets.filter((w) => w.allocation.mode === "fixed").reduce((s, w) => s + w.allocation.value, 0);
  $("#rules-summary").innerHTML = `<ul class="plain">${m.wallets.map((w) => `<li><span>${esc(w.icon)} ${esc(w.name)}</span><span>${ruleText(w)}</span></li>`).join("")}</ul>
    <p class="hint ${pct > 100 ? "warn" : ""}">Total persentase: <b>${pct}%</b>${fixed ? ` · nominal tetap: <b>${rp(fixed)}</b>` : ""}${pct > 100 ? " — lebih dari 100%, dompet terakhir bisa tidak kebagian." : pct < 100 ? ` — sisa ${Math.round((100 - pct) * 100) / 100}% masuk ke dompet sisa di bawah.` : ""}</p>`;
  $("#remainder-wallet").innerHTML = `<option value="">📥 Belum dibagi</option>` + opts(m.wallets, m.settings.remainderWalletId);
  $("#alloc-mode").value = m.settings.allocMode === "target" ? "target" : "percent";
  $("#auto-box").hidden = m.settings.allocMode !== "target";
  $("#percent-box").hidden = m.settings.allocMode === "target";
  if (document.activeElement !== $("#expected-income")) $("#expected-income").value = m.settings.expectedIncome ? fmtInput(m.settings.expectedIncome) : "";
  $("#sim-category").innerHTML = opts(cats("income"), $("#sim-category").value || cats("income")[0]?.id);
  runSim();
}
$("#alloc-mode").addEventListener("change", async (e) => {
  if (e.target.value === "target" && !state.meta.targets.length) toast("Belum ada target — pembagian tetap memakai persentase sampai target dibuat.");
  await api("/api/settings", { method: "PUT", body: JSON.stringify({ allocMode: e.target.value }) });
  toast(e.target.value === "target" ? "🎯 Pemasukan kini dibagi otomatis sesuai target" : "📊 Pemasukan kembali dibagi dengan persentase");
  await refreshAll();
});
$("#expected-income").addEventListener("input", (e) => { e.target.value = e.target.value ? fmtInput(digits(e.target.value)) : ""; });
$("#expected-income").addEventListener("change", async (e) => {
  await api("/api/settings", { method: "PUT", body: JSON.stringify({ expectedIncome: digits(e.target.value) }) });
  toast("Perkiraan pemasukan disimpan");
  await refreshAll();
});
$("#remainder-wallet").addEventListener("change", async (e) => {
  await api("/api/settings", { method: "PUT", body: JSON.stringify({ remainderWalletId: e.target.value || null }) });
  await refreshMeta();
  toast("Aturan disimpan");
  renderWallets();
});
$("#sim-amount").addEventListener("input", (e) => { e.target.value = fmtInput(digits(e.target.value)); runSim(); });
$("#sim-category").addEventListener("change", runSim);
async function runSim() {
  const amount = digits($("#sim-amount").value);
  if (!amount) { $("#sim-result").innerHTML = `<div class="empty">Isi jumlah untuk melihat pembagiannya.</div>`; return; }
  const { splits } = await api("/api/allocate", { method: "POST", body: JSON.stringify({ amount, category: $("#sim-category").value }) });
  splits.sort((a, b) => b.amount - a.amount);
  renderBarList($("#sim-result"), splits.map((s) => ({ label: `${walletIcon(s.walletId)} ${walletLabel(s.walletId)}`, amount: s.amount, percent: Math.round((s.amount / amount) * 1000) / 10 })),
    (x) => `${x.percent}%`, "—");
}

$("#wallet-list").addEventListener("click", (e) => {
  const ed = e.target.closest("[data-edit-wallet]");
  if (ed) openWallet(walletOf(ed.dataset.editWallet));
});
document.addEventListener("click", (e) => {
  const mv = e.target.closest("[data-move-from]");
  if (!mv) return;
  const from = mv.dataset.moveFrom;
  const bal = balanceOf(from);
  if (from === state.meta.unassignedId && bal > 0) return openDistribute();
  const to = from === state.meta.unassignedId ? state.meta.wallets[0]?.id : state.meta.wallets.find((w) => w.id !== from)?.id ?? state.meta.unassignedId;
  openTx(null, bal < 0
    ? { type: "transfer", toWalletId: from, fromWalletId: state.meta.wallets.find((w) => w.id !== from && w.balance > 0)?.id, amount: -bal }
    : { type: "transfer", fromWalletId: from, toWalletId: to, amount: from === state.meta.unassignedId ? bal : undefined });
});
$("#btn-transfer").addEventListener("click", () => openTx(null, { type: "transfer" }));
$("#btn-new-wallet").addEventListener("click", () => openWallet());

// Pemilih ikon & warna (dipakai dialog dompet dan kategori)
function iconField(container, icon, color) {
  container.innerHTML = `
    <span class="field-label">Ikon & warna</span>
    <div class="icon-pick"><input name="icon" maxlength="8" value="${esc(icon)}" aria-label="Ikon (emoji)" class="icon-input">
      <span class="muted small">ketik emoji sendiri atau pilih:</span></div>
    <div class="emoji-grid">${EMOJIS.map((e) => `<button type="button" data-emoji="${e}">${e}</button>`).join("")}</div>
    ${color !== undefined ? `<div class="color-row">${PALETTE.map((c) => `<button type="button" data-color="${c}" style="background:${c}" aria-label="Warna ${c}" class="${c === color ? "on" : ""}"></button>`).join("")}<input type="hidden" name="color" value="${color}"></div>` : ""}`;
  container.onclick = (e) => {
    const em = e.target.closest("[data-emoji]");
    if (em) container.querySelector("[name=icon]").value = em.dataset.emoji;
    const co = e.target.closest("[data-color]");
    if (co) {
      container.querySelector("[name=color]").value = co.dataset.color;
      $$("[data-color]", container).forEach((b) => b.classList.toggle("on", b === co));
    }
  };
}

const wDlg = $("#wallet-dialog"), wForm = $("#wallet-form");
let editingWallet = null;
function openWallet(w = null) {
  editingWallet = w;
  wForm.reset();
  $("#wallet-error").textContent = "";
  $("#wallet-title").textContent = w ? "Ubah Dompet" : "Dompet Baru";
  $("#wallet-delete").hidden = !w;
  $("#wallet-merge").hidden = !w;
  $("#wallet-merge").open = false;
  if (w) $("#wallet-merge-into").innerHTML = state.meta.wallets.filter((x) => x.id !== w.id).map((x) => `<option value="${x.id}">${esc(x.icon)} ${esc(x.name)}</option>`).join("");
  wForm.name.value = w?.name ?? "";
  wForm.mode.value = w?.allocation.mode ?? "percent";
  wForm.value.value = w ? (w.allocation.mode === "fixed" ? fmtInput(w.allocation.value) : w.allocation.value || "") : "";
  wForm.initialBalance.value = fmtInput(w?.initialBalance);
  iconField($("[data-icon-field]", wForm), w?.icon ?? "👛", w?.color ?? PALETTE[state.meta.wallets.length % PALETTE.length]);
  syncRuleField();
  wDlg.showModal();
}
function syncRuleField() {
  const m = wForm.mode.value;
  $(".rule-value", wForm).hidden = m === "none";
  wForm.value.placeholder = m === "fixed" ? "cth. 1.250.000" : "cth. 30";
  $(".rule-value", wForm).firstChild.textContent = m === "fixed" ? "Nominal (Rp)" : "Persen (%)";
}
wForm.mode.addEventListener("change", syncRuleField);
wForm.initialBalance.addEventListener("input", (e) => (e.target.value = fmtInput(digits(e.target.value))));
wForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const mode = wForm.mode.value;
  const body = {
    name: wForm.name.value, icon: wForm.icon.value, color: wForm.color.value,
    initialBalance: digits(wForm.initialBalance.value),
    allocation: { mode, value: mode === "fixed" ? digits(wForm.value.value) : Number(String(wForm.value.value).replace(",", ".")) || 0 },
  };
  try {
    if (editingWallet) await api(`/api/wallets/${editingWallet.id}`, { method: "PUT", body: JSON.stringify(body) });
    else await api("/api/wallets", { method: "POST", body: JSON.stringify(body) });
    wDlg.close();
    toast("Dompet disimpan");
    await refreshAll();
  } catch (err) { $("#wallet-error").textContent = err.message; }
});
async function mergeInto(kind, from, intoId, dlg, errEl) {
  const list = kind === "wallets" ? state.meta.wallets : state.meta.categories;
  const into = list.find((x) => x.id === intoId);
  if (!into || !confirm(`Gabungkan "${from.name}" ke "${into.name}"? Semua transaksi${kind === "wallets" ? ", saldo, target, dan kategori" : " dan tautan target"} ikut pindah, lalu "${from.name}" dihapus. Ini tidak bisa dibatalkan.`)) return;
  try {
    const r = await api(`/api/${kind}/${from.id}/merge`, { method: "POST", body: JSON.stringify({ into: intoId }) });
    dlg.close();
    toast(`🔀 ${r.merged} digabung ke ${r.into} (${r.updated} transaksi dipindah)`);
    await refreshMeta();
    await refreshAll();
  } catch (err) { errEl.textContent = err.message; }
}
$("#wallet-merge-btn").addEventListener("click", () => mergeInto("wallets", editingWallet, $("#wallet-merge-into").value, $("#wallet-dialog"), $("#wallet-error")));
$("#cat-merge-btn").addEventListener("click", () => mergeInto("categories", editingCat, $("#cat-merge-into").value, $("#cat-dialog"), $("#cat-error")));
$("#wallet-delete").addEventListener("click", async () => {
  if (!editingWallet || !confirm(`Hapus dompet "${editingWallet.name}"?`)) return;
  try {
    await api(`/api/wallets/${editingWallet.id}`, { method: "DELETE" });
    wDlg.close();
    toast("Dompet dihapus");
    await refreshAll();
  } catch (err) { $("#wallet-error").textContent = err.message; }
});

// ---------------- Target ----------------
const STATE_BADGE = {
  lunas: ["✅", "Lunas", "good"], belum: ["⏳", "Belum lunas", "todo"],
  aman: ["🟢", "Aman", "good"], hampir: ["⚠️", "Hampir habis", "warn"], lewat: ["🔴", "Terlewati", "bad"],
  berjalan: ["⏳", "Berjalan", "todo"], terbayar: ["✅", "Terbayar", "good"], terkumpul: ["🟢", "Terkumpul", "good"],
  kurang: ["⏳", "Mengumpulkan", "todo"], terlambat: ["🔴", "Terlambat", "bad"], nonaktif: ["💤", "Tidak aktif", "muted"],
  kosong: ["⚪", "Belum dipakai", "muted"],
};
const KIND_CHIP = { bulanan: "🔁 Tagihan", batas: "📏 Batas", lunas: "🏁 Pelunasan", tabungan: "🏦 Tabungan" };
const badge = (st) => { const [i, l, c] = STATE_BADGE[st] ?? ["", st, ""]; return `<span class="badge ${c}">${i} ${l}</span>`; };
const activeIn = (t, ym) => (t.kind !== "bulanan" && t.kind !== "batas") || ((!t.startMonth || ym >= t.startMonth) && (!t.endMonth || ym <= t.endMonth));
// Sama dengan aturan server: target dipilih langsung, atau target bulanan/batas yang ditautkan ke kategorinya.
function targetsOfTx(t) {
  if (t.type !== "expense") return [];
  if (t.targetId) return state.meta.targets.filter((x) => x.id === t.targetId);
  const ym = t.date.slice(0, 7);
  return state.meta.targets.filter((x) => (x.kind === "bulanan" || x.kind === "batas") && x.categories?.includes(t.category) && activeIn(x, ym));
}
function updateAutoTargetHint() {
  const el = $("#target-auto-hint");
  const linked = txForm.targetId.value ? [] : targetsOfTx({ type: "expense", category: txForm.category.value, date: txForm.date.value || state.meta.today });
  el.hidden = !linked.length;
  const chosen = state.meta.targets.filter((x) => x.id === txForm.targetId.value);
  const isiOf = (x) => state.targetData?.targets.find((s) => s.id === x.id);
  const isiText = [...chosen, ...linked].map(isiOf).filter((s) => s?.funded || s?.isi).map((s) => `isi ${s.name} tersisa ${rp(s.isi)}`).join(" · ");
  el.hidden = !linked.length && !isiText;
  el.textContent = [linked.length ? `Otomatis dihitung ke 🎯 ${linked.map((x) => x.name).join(", ")} (dari kategori)` : "", isiText ? `💰 ${isiText}` : ""].filter(Boolean).join(" — ");
}

function fillTargetSelect(selected, date) {
  const ym = (date || state.meta.today).slice(0, 7);
  const list = state.meta.targets.filter((t) => activeIn(t, ym) || t.id === selected);
  const groups = state.meta.wallets.map((w) => {
    const ts = list.filter((t) => t.walletId === w.id);
    return ts.length ? `<optgroup label="${esc(w.icon)} ${esc(w.name)}">${ts.map((t) => `<option value="${t.id}">${esc(t.icon)} ${esc(t.name)}</option>`).join("")}</optgroup>` : "";
  }).join("");
  txForm.targetId.innerHTML = `<option value="">— tidak ada —</option>` + groups;
  txForm.targetId.value = selected || "";
  txForm.targetId.closest("label").hidden = !list.length;
  updateAutoTargetHint();
}
txForm.category.addEventListener("change", updateAutoTargetHint);
txForm.targetId.addEventListener("change", () => {
  const t = state.meta.targets.find((x) => x.id === txForm.targetId.value);
  if (!t) return;
  txForm.walletId.value = t.walletId;
  const cur = catOf(txForm.category.value);
  if (cur?.walletId !== t.walletId) {
    const match = cats("expense").find((c) => c.walletId === t.walletId);
    if (match) { txForm.category.value = match.id; txForm.priority.value = match.priority; }
  }
  if (!digits(txForm.amount.value) && t.kind === "bulanan") txForm.amount.value = fmtInput(t.amount);
  if (!txForm.note.value) txForm.note.value = t.name;
  updateHints();
  updateAutoTargetHint();
});
txForm.targetId.addEventListener("change", () => { if (!txForm.targetId.value) updateAutoTargetHint(); });

// ---------------- Isi target (sub-dompet) ----------------
const fundDlg = $("#fund-dialog"), fundForm = $("#fund-form");
async function openFund(walletIds, incoming = null) {
  state.targetData = await api("/api/targets");
  const d = state.targetData;
  $("#fund-error").textContent = "";
  $("#fund-intro").innerHTML = incoming
    ? "Pemasukan sudah dibagi ke dompet. Sisihkan sekarang ke target di dalam setiap dompet: angka sudah diisi sesuai kebutuhan target (tagihan dulu, lalu batas belanja, tabungan, dan pelunasan). Ubah bila perlu, atau tekan <b>Lewati</b>."
    : "Tentukan isi setiap target. Menurunkan isi mengembalikan dana ke saldo bebas dompet, jadi isi juga bisa dipindah antar target.";
  $("#fund-skip").textContent = incoming ? "Lewati" : "Batal";
  $("#fund-body").innerHTML = walletIds.map((wid) => {
    const w = state.meta.wallets.find((x) => x.id === wid);
    const fs = d.wallets[wid];
    const ts = d.targets.filter((t) => t.walletId === wid && t.state !== "nonaktif")
      .sort((a, b) => ({ bulanan: 0, batas: 1, tabungan: 2, lunas: 3 })[a.kind] - ({ bulanan: 0, batas: 1, tabungan: 2, lunas: 3 })[b.kind]);
    if (!w || !fs || !ts.length) return "";
    return `<section class="fund-wallet" data-wallet="${wid}" data-balance="${fs.balance}" data-others="${fs.reserved - ts.reduce((a, t) => a + t.isi, 0)}">
      <h3>${esc(w.icon)} ${esc(w.name)} <small class="muted">${incoming?.get(wid) ? `masuk ${rp(incoming.get(wid))} · ` : ""}saldo ${rp(fs.balance)}</small></h3>
      ${ts.map((t) => {
        const val = t.isi + (fs.suggest[t.id] ?? 0);
        return `<label class="fund-row">
          <span class="fund-name">${esc(t.icon)} ${esc(t.name)}<small class="muted">${KIND_CHIP[t.kind]} · isi sekarang ${rp(t.isi)}${t.need ? ` · perlu ${rp(t.need)}` : " · cukup"}</small></span>
          <input inputmode="numeric" data-target="${t.id}" data-current="${t.isi}" value="${fmtInput(val)}" aria-label="Isi ${esc(t.name)}">
        </label>`;
      }).join("")}
      <p class="fund-free">Sisa bebas di ${esc(w.name)}: <b data-free></b></p>
    </section>`;
  }).join("") || `<p class="muted">Belum ada target aktif di dompet ini. Tambahkan dengan <b>+ Target</b>.</p>`;
  updateFundTotals();
  fundDlg.showModal();
}
function updateFundTotals() {
  for (const sec of $$("#fund-body .fund-wallet")) {
    const used = $$("input[data-target]", sec).reduce((a, i) => a + digits(i.value), 0);
    const free = Number(sec.dataset.balance) - Number(sec.dataset.others) - used;
    const el = $("[data-free]", sec);
    el.textContent = rp(free);
    el.classList.toggle("neg", free < 0);
  }
}
$("#fund-body").addEventListener("input", (e) => {
  if (!e.target.matches("input[data-target]")) return;
  e.target.value = fmtInput(digits(e.target.value));
  updateFundTotals();
});
fundForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const items = $$("#fund-body input[data-target]")
    .filter((i) => digits(i.value) !== Number(i.dataset.current))
    .map((i) => ({ targetId: i.dataset.target, isi: digits(i.value) }));
  try {
    const r = items.length ? await api("/api/targets/fund", { method: "POST", body: JSON.stringify({ items }) }) : { changed: 0 };
    fundDlg.close();
    toast(r.changed ? `💰 Isi ${r.changed} target diperbarui` : "Tidak ada perubahan isi target");
    await refreshAll();
  } catch (err) { $("#fund-error").textContent = err.message; }
});
txForm.walletId.addEventListener("change", () => {
  const t = state.meta.targets.find((x) => x.id === txForm.targetId.value);
  if (t && t.walletId !== txForm.walletId.value) txForm.targetId.value = "";
});
txForm.date.addEventListener("change", () => fillTargetSelect(txForm.targetId.value, txForm.date.value));

function celebrate(list) {
  const msg = list.map((a) => `${a.icon} ${a.name} ${a.kind === "bulanan" ? "lunas bulan ini" : a.state === "terkumpul" ? "sudah terkumpul" : a.state === "terbayar" ? "sudah dibayar" : "LUNAS"}`).join(" · ");
  const t = $("#toast");
  t.classList.add("celebrate");
  toast(`🎉 Target tercapai! ${msg}`);
  setTimeout(() => t.classList.remove("celebrate"), 4000);
}

const targetRow = (t) => `
  <div class="target-row state-${t.state}" data-edit-target="${t.id}" role="button" tabindex="0">
    <span class="tx-icon">${esc(t.icon)}</span>
    <span class="tx-main">
      <span class="target-line"><b>${esc(t.name)}</b>${badge(t.state)}</span>
      <span class="target-kind">${KIND_CHIP[t.kind]}${t.categories?.length ? ` · 🔗 ${esc(t.categories.map((id) => catOf(id)?.name).filter(Boolean).join(", "))}` : ""}</span>
      ${t.state !== "nonaktif" ? `<span class="bar ${t.state}"><i style="width:${Math.min(100, t.percent)}%"></i></span>` : ""}
      <small>${t.kind === "batas" ? "Terpakai" : t.kind === "bulanan" ? "Dibayar" : "Tercapai"} ${rp(t.progress)} / ${rp(t.amount)} · ${esc(t.detail)}</small>
      ${t.funded || t.isi ? `<small class="isi-line">💰 Isi tersisa <b>${rp(t.isi)}</b>${t.overIsi ? ` · <span class="warn-text">⚠️ melebihi isi ${rp(t.overIsi)}, diambil dari saldo bebas</span>` : ""}</small>` : ""}
    </span>
    ${t.kind === "bulanan" && t.state !== "nonaktif" && (!t.achieved || t.manual) ? `<button class="row-action" data-mark-done="${t.id}" data-done="${t.manual ? "0" : "1"}">${t.manual ? "Batal" : "✓ Lunas"}</button>` : ""}
  </div>`;

let targetFilter = "all";
$$("#target-filter button").forEach((b) => b.addEventListener("click", () => {
  targetFilter = b.dataset.f;
  $$("#target-filter button").forEach((x) => x.classList.toggle("active", x === b));
  renderTargetLists();
}));

async function loadTargets() {
  state.targetData = await api("/api/targets");
  renderTargetLists();
}
function renderTargetLists() {
  const d = state.targetData;
  if (!d) return;
  const sm = d.summary;
  $("#target-filter").hidden = !d.targets.length;
  $("#targets-summary").innerHTML = d.targets.length ? `
    <div class="target-stats">
      <div><b>${sm.bills.done}/${sm.bills.total}</b><span>tagihan bulan ini lunas</span></div>
      <div class="${sm.limits.over ? "bad" : ""}"><b>${sm.limits.total - sm.limits.over}/${sm.limits.total}</b><span>batas belanja aman</span></div>
      <div><b>${sm.savings.done}/${sm.savings.total}</b><span>tabungan tujuan tercapai</span></div>
      ${sm.payoffs.map((p) => `<div><b>${Math.floor(p.percent)}%</b><span>${esc(p.icon)} ${esc(p.name)}</span></div>`).join("")}
    </div>` : `<p class="muted">Belum ada target. Tambahkan dengan tombol <b>+ Target</b>, atau lewat ⚙️ Tempel Rencana bagian [TARGET].</p>`;
  $("#auto-plan").innerHTML = planHtml(d.plan);
  if (d.plan?.allocMode === "target" && d.plan.income > 0) for (const w of state.meta.wallets) {
    const el = $(`[data-wallet-rule="${w.id}"]`), v = d.plan.byWallet[w.id] ?? 0;
    if (el && v) el.textContent = `${ruleText(w)} · bulan ini ${Math.round((v / d.plan.income) * 1000) / 10}% (${rpShort(v)})`;
  }
  const order = { bulanan: 0, batas: 1, lunas: 2, tabungan: 3 };
  for (const w of state.meta.wallets) {
    const el = $(`[data-wallet-targets="${w.id}"]`);
    if (!el) continue;
    const all = d.targets.filter((t) => t.walletId === w.id);
    if (!all.length) { el.innerHTML = ""; continue; }
    const fs = d.wallets?.[w.id];
    const needTotal = all.reduce((a, t) => a + t.need, 0);
    const fundBar = fs ? `<div class="fund-bar">
      <span>Disisihkan ke target <b>${rp(fs.reserved)}</b> · Bebas <b class="${fs.free < 0 ? "neg" : ""}">${rp(fs.free)}</b>${needTotal ? ` · masih perlu ${rp(needTotal)}` : ""}</span>
      <button type="button" data-fund-wallet="${w.id}">🎯 Isi target</button></div>` : "";
    const shown = all.filter((t) => targetFilter === "all" || (targetFilter === "done" ? t.achieved : !t.achieved && t.state !== "nonaktif"))
      .sort((a, b) => (a.state === "nonaktif") - (b.state === "nonaktif") || a.achieved - b.achieved || order[a.kind] - order[b.kind]);
    const done = all.filter((t) => t.achieved).length, active = all.filter((t) => t.state !== "nonaktif").length;
    const warn = all.some((t) => ["lewat", "terlambat"].includes(t.state));
    const wasOpen = el.querySelector("details")?.open;
    const groups = state.meta.targetKinds.map((k) => {
      const rows = shown.filter((t) => t.kind === k.id);
      return rows.length ? `<h4 class="target-group">${k.icon} ${k.label}</h4>${rows.map(targetRow).join("")}` : "";
    }).join("");
    el.innerHTML = fundBar + `<details ${wasOpen || targetFilter !== "all" ? "open" : ""}>
      <summary>🎯 ${active} target · ${done} ✅${warn ? " · 🔴 perlu perhatian" : ""}</summary>
      ${groups || `<p class="muted small">Tidak ada target pada filter ini.</p>`}
    </details>`;
  }
}
document.addEventListener("click", async (e) => {
  const mark = e.target.closest("[data-mark-done]");
  if (mark) {
    e.preventDefault(); e.stopPropagation();
    await api(`/api/targets/${mark.dataset.markDone}/done`, { method: "POST", body: JSON.stringify({ done: mark.dataset.done === "1" }) });
    toast(mark.dataset.done === "1" ? "✅ Ditandai lunas bulan ini" : "Tanda lunas dibatalkan");
    await loadTargets();
    return;
  }
  const fb = e.target.closest("[data-fund-wallet]");
  if (fb) { e.preventDefault(); openFund([fb.dataset.fundWallet]); return; }
  const ed = e.target.closest("[data-edit-target]");
  if (ed) openTarget(state.meta.targets.find((t) => t.id === ed.dataset.editTarget));
});

// Kebutuhan target bulan ini vs yang sudah terpenuhi, dan perkiraan pemasukan (mode otomatis).
function planHtml(p) {
  if (!p || p.allocMode !== "target" || !p.needs) return "";
  const pct = Math.min(100, Math.round((p.covered / p.needs) * 100));
  const src = p.expectedSource === "manual" ? "isian Anda" : p.expectedSource === "rata-rata" ? "rata-rata 3 bulan" : "";
  return `<div class="auto-plan">
    <div class="target-line"><b>Kebutuhan target bulan ini ${rp(p.needs)}</b><span class="muted">${pct}%</span></div>
    <span class="bar ${p.short ? "hampir" : "aman"}"><i style="width:${pct}%"></i></span>
    <small class="muted">Terpenuhi ${rp(p.covered)} · pemasukan dibagi bulan ini ${rp(p.income)}${p.expected ? ` · perkiraan sebulan ${rp(p.expected)} (${src})` : ""}</small>
    ${p.short ? `<p class="hint warn">⚠️ Sisa perkiraan pemasukan bulan ini (${rp(Math.max(0, p.expected - p.received))}) kurang dari sisa kebutuhan (${rp(p.remainingNeeds)}). Tagihan didahulukan; sebaiknya berhemat di batas belanja.</p>`
      : p.remainingNeeds === 0 ? `<p class="hint">✅ Semua kebutuhan target bulan ini sudah terisi. Pemasukan berikutnya masuk ke pelunasan/dompet sisa.</p>` : ""}
  </div>`;
}
function renderDashTargets(sm, plan) {
  $("#dash-targets-card").hidden = !sm;
  if (!sm) return;
  $("#dash-plan").innerHTML = planHtml(plan);
  $("#dash-targets").innerHTML = `
    <div class="target-stats">
      <div><b>${sm.bills.done}/${sm.bills.total}</b><span>tagihan lunas</span></div>
      <div class="${sm.limits.over ? "bad" : ""}"><b>${sm.limits.over}</b><span>batas terlewati</span></div>
      <div><b>${sm.savings.done}/${sm.savings.total}</b><span>tabungan tercapai</span></div>
    </div>
    ${sm.payoffs.map((p) => `<div class="payoff"><span class="target-line"><b>${esc(p.icon)} ${esc(p.name)}</b>${badge(p.state)}</span><span class="bar ${p.state}"><i style="width:${Math.min(100, p.percent)}%"></i></span><small class="muted">${rp(p.progress)} / ${rp(p.amount)} · ${esc(p.detail)}</small></div>`).join("")}
    ${sm.attention.length ? `<h3>Perlu perhatian</h3><ul class="plain attention">${sm.attention.map((a) => `<li><span>${esc(a.icon)} ${esc(a.name)}<small class="muted"> · ${esc(a.detail)}</small></span><span>${badge(a.state)}</span></li>`).join("")}</ul>` : `<p class="hint">✅ Semua target bulan ini aman.</p>`}`;
}

const tgDlg = $("#target-dialog"), tgForm = $("#target-form");
let editingTarget = null;
function syncTargetKind() {
  const k = tgForm.kind.value;
  $$(".when-month", tgForm).forEach((el) => (el.hidden = !(k === "bulanan" || k === "batas")));
  $(".when-date", tgForm).hidden = !(k === "lunas" || k === "tabungan");
  $(".when-paid", tgForm).hidden = k !== "lunas";
  $(".when-cats", tgForm).hidden = !(k === "bulanan" || k === "batas");
  const w = state.meta.wallets.find((x) => x.id === tgForm.walletId.value);
  $("#target-move-text").textContent = `Pindahkan juga pengeluaran di kategori yang dicentang ke dompet ${w ? `${w.icon} ${w.name}` : "target"}, dan jadikan dompet bawaan kategori itu (saldo dompet ikut menyesuaikan)`;
  $(".amount-label", tgForm).textContent = { bulanan: "Tagihan per bulan (Rp)", batas: "Batas per bulan (Rp)", lunas: "Total yang dilunasi (Rp)", tabungan: "Dana yang dikumpulkan (Rp)" }[k];
  $("#target-kind-hint").textContent = {
    bulanan: "✅ muncul saat pembayaran bulan ini mencapai jumlahnya (atau ditandai lunas), lalu kosong lagi bulan berikutnya.",
    batas: "Pemakaian bulan ini dibandingkan batasnya: 🟢 aman, ⚠️ di atas 80%, 🔴 terlewati.",
    lunas: "Semua pembayaran yang dicatat untuk target ini dijumlahkan sampai 🎉 LUNAS.",
    tabungan: "Terisi dari saldo dompetnya (tenggat terdekat didahulukan): 🟢 terkumpul, lalu ✅ terbayar setelah dibayar.",
  }[k];
}
tgForm.kind.addEventListener("change", syncTargetKind);
tgForm.walletId.addEventListener("change", syncTargetKind);
["amount", "paidBefore"].forEach((n) => tgForm[n].addEventListener("input", (e) => (e.target.value = fmtInput(digits(e.target.value)))));
function openTarget(t = null, walletId = null) {
  editingTarget = t;
  tgForm.reset();
  $("#target-error").textContent = "";
  $("#target-title").textContent = t ? "Ubah Target" : "Target Baru";
  $("#target-delete").hidden = !t;
  tgForm.kind.innerHTML = state.meta.targetKinds.map((k) => `<option value="${k.id}">${k.icon} ${k.label}</option>`).join("");
  tgForm.walletId.innerHTML = opts(state.meta.wallets, t?.walletId ?? walletId ?? state.meta.wallets[0]?.id);
  tgForm.name.value = t?.name ?? "";
  tgForm.kind.value = t?.kind ?? "bulanan";
  tgForm.amount.value = fmtInput(t?.amount);
  tgForm.startMonth.value = t?.startMonth ?? "";
  tgForm.endMonth.value = t?.endMonth ?? "";
  tgForm.deadline.value = t?.deadline ?? "";
  tgForm.paidBefore.value = fmtInput(t?.paidBefore);
  iconField($("[data-icon-field]", tgForm), t?.icon ?? "🎯");
  const linkedElsewhere = (id) => state.meta.targets.filter((x) => x.id !== t?.id && x.categories?.includes(id)).map((x) => x.name);
  $("#target-cats").innerHTML = cats("expense").map((c) => {
    const other = linkedElsewhere(c.id);
    return `<label class="check"><input type="checkbox" value="${c.id}" ${t?.categories?.includes(c.id) ? "checked" : ""}> ${esc(c.icon)} ${esc(c.name)}${other.length ? ` <small class="muted">(juga di ${esc(other.join(", "))})</small>` : ""}</label>`;
  }).join("");
  syncTargetKind();
  tgDlg.showModal();
}
$("#btn-new-target").addEventListener("click", () => openTarget());
tgForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const body = {
    name: tgForm.name.value, icon: tgForm.icon.value, kind: tgForm.kind.value, walletId: tgForm.walletId.value,
    amount: digits(tgForm.amount.value), startMonth: tgForm.startMonth.value || null, endMonth: tgForm.endMonth.value || null,
    deadline: tgForm.deadline.value || null, paidBefore: digits(tgForm.paidBefore.value),
    categories: $$("#target-cats input:checked").map((x) => x.value), moveWallet: tgForm.moveWallet.checked,
  };
  try {
    const saved = editingTarget
      ? await api(`/api/targets/${editingTarget.id}`, { method: "PUT", body: JSON.stringify(body) })
      : await api("/api/targets", { method: "POST", body: JSON.stringify(body) });
    tgDlg.close();
    toast(saved.moved ? `Target disimpan · ${saved.moved} pengeluaran dipindah ke dompetnya` : "Target disimpan");
    await refreshAll();
  } catch (err) { $("#target-error").textContent = err.message; }
});
$("#target-delete").addEventListener("click", async () => {
  if (!editingTarget || !confirm(`Hapus target "${editingTarget.name}"? Transaksi yang sudah dicatat tidak ikut terhapus.`)) return;
  await api(`/api/targets/${editingTarget.id}`, { method: "DELETE" });
  tgDlg.close();
  toast("Target dihapus");
  await refreshAll();
});

// ---------------- Pengaturan: kategori ----------------
function renderSettings() {
  const groupLabel = (id) => state.meta.groups.find((g) => g.id === id)?.label ?? id;
  const prioLabel = (id) => state.meta.priorities.find((p) => p.id === id)?.label.split(" (")[0] ?? id;
  $("#cat-expense").innerHTML = cats("expense").map((c) => `
    <button class="cat-item" data-edit-cat="${c.id}"><span class="tx-icon">${esc(c.icon)}</span>
      <span class="tx-main"><b>${esc(c.name)}</b><small>${groupLabel(c.group)} · ${prioLabel(c.priority)}${c.walletId ? ` · ${walletIcon(c.walletId)} ${esc(walletLabel(c.walletId))}` : ""}</small></span></button>`).join("");
  $("#cat-income").innerHTML = cats("income").map((c) => `
    <button class="cat-item" data-edit-cat="${c.id}"><span class="tx-icon">${esc(c.icon)}</span>
      <span class="tx-main"><b>${esc(c.name)}</b><small>${c.directWalletId ? `Langsung ke ${walletIcon(c.directWalletId)} ${esc(walletLabel(c.directWalletId))}` : "Dibagi sesuai aturan dompet"}</small></span></button>`).join("");
  const bf = $("#bulk-form");
  bf.group.innerHTML = opts(state.meta.groups, bf.group.value || "kebutuhan", (g) => g.label);
  bf.priority.innerHTML = opts(state.meta.priorities, bf.priority.value || "penting", (p) => p.label);
  bf.walletId.innerHTML = `<option value="">— tidak ada —</option>` + walletOpts(bf.walletId.value, { withUnassigned: false, withBalance: false });
  bf.dataset.kind = bf.type.value;
}
document.addEventListener("click", (e) => {
  const ed = e.target.closest("[data-edit-cat]");
  if (ed) openCategory(catOf(ed.dataset.editCat));
  const nw = e.target.closest("[data-new-category]");
  if (nw) openCategory(null, nw.dataset.newCategory);
});

const cDlg = $("#cat-dialog"), cForm = $("#cat-form");
let editingCat = null;
function openCategory(c, type = c?.type) {
  editingCat = c;
  cForm.reset();
  cForm.dataset.kind = type;
  cForm.dataset.type = type;
  $("#cat-error").textContent = "";
  $("#cat-title").textContent = `${c ? "Ubah" : "Tambah"} Kategori ${type === "income" ? "Pemasukan" : "Pengeluaran"}`;
  $("#cat-delete").hidden = !c;
  $("#cat-merge").hidden = !c;
  $("#cat-merge").open = false;
  if (c) $("#cat-merge-into").innerHTML = cats(c.type).filter((x) => x.id !== c.id).map((x) => `<option value="${x.id}">${esc(x.icon)} ${esc(x.name)}</option>`).join("");
  cForm.name.value = c?.name ?? "";
  iconField($("[data-icon-field]", cForm), c?.icon ?? (type === "income" ? "💵" : "🏷️"));
  cForm.group.innerHTML = opts(state.meta.groups, c?.group ?? "kebutuhan", (g) => `${g.label} (patokan ${g.target}%)`);
  cForm.priority.innerHTML = opts(state.meta.priorities, c?.priority ?? "penting", (p) => p.label);
  cForm.walletId.innerHTML = `<option value="">— pilih saat mencatat —</option>` + walletOpts(c?.walletId, { withUnassigned: false, withBalance: false });
  cForm.directWalletId.innerHTML = `<option value="">Dibagi sesuai aturan dompet</option>` +
    opts(state.meta.wallets, c?.directWalletId, (w) => `Langsung semuanya ke ${w.icon} ${w.name}`);
  cDlg.showModal();
}
cForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const type = cForm.dataset.type;
  const body = { type, name: cForm.name.value, icon: cForm.icon.value };
  if (type === "expense") Object.assign(body, { group: cForm.group.value, priority: cForm.priority.value, walletId: cForm.walletId.value || null });
  else body.directWalletId = cForm.directWalletId.value || null;
  try {
    if (editingCat) await api(`/api/categories/${editingCat.id}`, { method: "PUT", body: JSON.stringify(body) });
    else await api("/api/categories", { method: "POST", body: JSON.stringify(body) });
    cDlg.close();
    toast("Kategori disimpan");
    await refreshAll();
  } catch (err) { $("#cat-error").textContent = err.message; }
});
$("#cat-delete").addEventListener("click", async () => {
  if (!editingCat || !confirm(`Hapus kategori "${editingCat.name}"?`)) return;
  try {
    await api(`/api/categories/${editingCat.id}`, { method: "DELETE" });
    cDlg.close();
    toast("Kategori dihapus");
    await refreshAll();
  } catch (err) { $("#cat-error").textContent = err.message; }
});

$("#bulk-form").type.addEventListener("change", (e) => ($("#bulk-form").dataset.kind = e.target.value));
$("#bulk-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const body = { type: f.type.value, text: f.text.value, group: f.group.value, priority: f.priority.value, walletId: f.walletId.value || null };
  try {
    const { created } = await api("/api/categories/bulk", { method: "POST", body: JSON.stringify(body) });
    $("#bulk-msg").className = "hint";
    $("#bulk-msg").textContent = created.length ? `✓ ${created.length} kategori dibuat: ${created.map((c) => `${c.icon} ${c.name}`).join(", ")}` : "Tidak ada kategori baru (kosong atau sudah ada semua).";
    if (created.length) f.text.value = "";
    await refreshMeta();
    renderSettings();
  } catch (err) { $("#bulk-msg").className = "error"; $("#bulk-msg").textContent = err.message; }
});

// ---------------- Tempel Rencana ----------------
async function postPlan(commit) {
  const r = await fetch(`/api/plan${commit ? "?commit=1" : ""}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: $("#plan-text").value }),
  });
  if (r.status === 401) location.replace("/login.html");
  return { ok: r.ok, body: await r.json() };
}
const planList = (items, cls = "") => `<ul class="plan-list ${cls}">${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
$("#plan-preview").addEventListener("click", async () => {
  const box = $("#plan-result");
  if (!$("#plan-text").value.trim()) { box.innerHTML = `<p class="error">Tempel rencananya dulu.</p>`; return; }
  const { ok, body } = await postPlan(false);
  if (!ok) {
    box.innerHTML = `<div class="import-box"><p class="error">${esc(body.error)}</p>${planList((body.errors ?? []).map((e) => (e.line ? `Baris ${e.line}: ` : "") + e.msg), "errors")}</div>`;
    return;
  }
  box.innerHTML = `<div class="import-box">
    <p><b>${body.changes.length} perubahan</b> akan diterapkan:</p>${planList(body.changes)}
    ${body.warnings.length ? `<p class="hint warn">Perhatian:</p>${planList(body.warnings)}` : ""}
    <button class="primary" id="plan-apply">Terapkan rencana</button></div>`;
  $("#plan-apply").addEventListener("click", async () => {
    $("#plan-apply").disabled = true;
    const res = await postPlan(true);
    if (!res.ok) { box.innerHTML = `<p class="error">${esc(res.body.error)}</p>`; return; }
    box.innerHTML = `<p class="hint">✓ Rencana diterapkan (${res.body.changes.length} perubahan). Cek hasilnya di tab Dompet.</p>`;
    toast("Rencana diterapkan");
    await refreshMeta();
    renderSettings();
  });
});
$("#plan-export").addEventListener("click", async () => {
  const { text } = await api("/api/plan?usage=1");
  $("#plan-text").value = text;
  $("#plan-result").innerHTML = `<p class="hint">Ini pengaturan Anda saat ini, lengkap dengan saldo dan jumlah transaksi (setelah tanda #). Ubah langsung di sini, atau salin dan kirim ke konsultan untuk didiskusikan. Untuk menghapus yang dobel, tulis <code>Nama | gabung ke Nama lain</code>.</p>`;
});
$("#plan-copy").addEventListener("click", async () => {
  const t = $("#plan-text");
  if (!t.value.trim()) { const { text } = await api("/api/plan?usage=1"); t.value = text; }
  try { await navigator.clipboard.writeText(t.value); toast("Rencana disalin"); }
  catch { t.select(); document.execCommand("copy"); toast("Rencana disalin"); }
});

// ---------------- Impor CSV ----------------
let importText = "";
$("#import-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  importText = await file.text();
  const box = $("#import-preview");
  box.innerHTML = `<p class="muted">Membaca file…</p>`;
  try {
    const p = await fetch("/api/import", { method: "POST", headers: { "Content-Type": "text/csv" }, body: importText }).then((r) => r.json());
    if (p.error) throw new Error(p.error);
    box.innerHTML = `
      <div class="import-box">
        <p><b>${p.count} transaksi</b> siap diimpor${p.from ? ` (${fmtDate(p.from)} – ${fmtDate(p.to)})` : ""}.</p>
        <p>Pemasukan ${rp(p.income)} · Pengeluaran ${rp(p.expense)}</p>
        ${p.newCategories.length ? `<p>Kategori baru (${p.newCategories.length}): ${esc(p.newCategories.join(", "))}</p>` : ""}
        ${p.newWallets.length ? `<p>Dompet baru: ${esc(p.newWallets.join(", "))}</p>` : ""}
        ${p.skipped.length ? `<details><summary>${p.skipped.length} baris dilewati</summary><ul class="small">${p.skipped.slice(0, 50).map((s) => `<li>Baris ${s.line}: ${esc(s.reason)}</li>`).join("")}</ul></details>` : ""}
        ${p.count ? `<button class="primary" id="import-go">Impor ${p.count} transaksi</button>` : ""}
      </div>`;
    $("#import-go")?.addEventListener("click", async () => {
      $("#import-go").disabled = true;
      try {
        const r = await fetch("/api/import?commit=1", { method: "POST", headers: { "Content-Type": "text/csv" }, body: importText }).then((r) => r.json());
        if (r.error) throw new Error(r.error);
        box.innerHTML = `<p class="hint">✓ ${r.count} transaksi berhasil diimpor. Pemasukan hasil impor masuk ke dompet sesuai kolom Dompet/Wallet di file.</p>`;
        $("#import-file").value = "";
        await refreshMeta();
        renderSettings();
      } catch (err) { box.insertAdjacentHTML("beforeend", `<p class="error">${esc(err.message)}</p>`); }
    });
  } catch (err) {
    box.innerHTML = `<p class="error">${esc(err.message)}</p>`;
  }
});

// ---------------- Grafik & daftar batang ----------------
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
  await refreshMeta();
  state.date = state.meta.today;
  state.txMonth = state.meta.today.slice(0, 7);
  if (state.meta.authEnabled) {
    $("#logout").hidden = false;
    $("#logout").addEventListener("click", async () => {
      await api("/api/logout", { method: "POST" });
      location.replace("/login.html");
    });
  }
  renderChat();
  loadSummary();
})();

// ---------------- Anggaran (tabel seperti spreadsheet) ----------------
const bg = { month: null, data: null };
const MONTHLY_KINDS = ["bulanan", "batas"];
const monthTitle = (ym) => new Date(ym + "-01T00:00:00").toLocaleDateString("id-ID", { month: "long", year: "numeric" });
const lastDay = (ym) => { const [y, m] = ym.split("-").map(Number); return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`; };
async function loadBudget() {
  bg.month ??= state.meta.today.slice(0, 7);
  $("#bg-month-label").textContent = monthTitle(bg.month);
  const cur = state.meta.today.slice(0, 7);
  const date = bg.month === cur ? state.meta.today : lastDay(bg.month);
  bg.data = await api(`/api/targets?date=${date}`);
  renderBudget();
}
$("#bg-prev").addEventListener("click", () => { bg.month = shiftMonth(bg.month, -1); loadBudget(); });
$("#bg-next").addEventListener("click", () => { bg.month = shiftMonth(bg.month, 1); loadBudget(); });
$("#bg-this-month").addEventListener("click", () => { bg.month = state.meta.today.slice(0, 7); loadBudget(); });
$("#bg-view").addEventListener("change", renderBudget);

// Angka per baris: target, per bulan, terpakai/terkumpul, sisa.
function budgetRow(s) {
  const monthly = MONTHLY_KINDS.includes(s.kind);
  const perMonth = s.state === "nonaktif" ? 0 : monthly ? s.amount : s.kind === "tabungan" ? s.monthReq : 0;
  const used = s.progress ?? 0;
  const left = s.amount - used;
  return { perMonth, used, left, monthly };
}
function budgetRows() {
  const view = $("#bg-view").value;
  return bg.data.targets.filter((s) => view === "all" || (view === "monthly" ? MONTHLY_KINDS.includes(s.kind) : !MONTHLY_KINDS.includes(s.kind)));
}
function renderBudget() {
  const d = bg.data;
  if (!d) return;
  const keep = document.activeElement?.dataset?.cell;
  const order = { bulanan: 0, batas: 1, tabungan: 2, lunas: 3 };
  const rows = budgetRows();
  const kindOpts = (k) => state.meta.targetKinds.map((x) => `<option value="${x.id}" ${x.id === k ? "selected" : ""}>${x.icon} ${x.label}</option>`).join("");
  const usedLabel = (k) => (k === "batas" ? "terpakai" : k === "bulanan" ? "dibayar" : k === "lunas" ? "terbayar" : "terkumpul");
  let html = `<thead><tr><th class="sticky">Pos / target</th><th>Jenis</th><th class="num">Target</th><th class="num">Per bulan</th><th class="num">Terpakai / terkumpul</th><th class="num">Sisa</th><th class="num">Isi</th><th>Status</th><th></th></tr></thead>`;
  const tot = { amount: 0, perMonth: 0, used: 0, left: 0, isi: 0 };
  for (const w of state.meta.wallets) {
    const list = rows.filter((s) => s.walletId === w.id).sort((a, b) => order[a.kind] - order[b.kind] || b.amount - a.amount);
    const fs = d.wallets?.[w.id];
    if (!list.length && !state.meta.targets.some((t) => t.walletId === w.id)) continue;
    const sub = { amount: 0, perMonth: 0, used: 0, left: 0, isi: 0 };
    html += `<tbody><tr class="bg-group"><th class="sticky" colspan="9">${esc(w.icon)} ${esc(w.name)}
      <small class="muted">· saldo ${rp(fs?.balance ?? w.balance ?? 0)}${fs ? ` · disisihkan ${rp(fs.reserved)} · bebas ${rp(fs.free)}` : ""}</small></th></tr>`;
    for (const s of list) {
      const r = budgetRow(s);
      if (s.state !== "nonaktif") {
        if (r.monthly) { sub.amount += s.amount; sub.used += r.used; sub.left += r.left; }
        sub.perMonth += r.perMonth; sub.isi += s.isi;
      }
      const leftCls = r.left < 0 ? "neg" : "";
      html += `<tr class="${s.state === "nonaktif" ? "off" : ""}" data-row="${s.id}">
        <td class="sticky"><span class="bg-name"><span>${esc(s.icon)}</span><input class="cell" data-cell="${s.id}:name" data-field="name" value="${esc(s.name)}" aria-label="Nama"></span>
          <small class="muted">${esc(s.detail ?? "")}</small></td>
        <td><select class="cell" data-cell="${s.id}:kind" data-field="kind" aria-label="Jenis">${kindOpts(s.kind)}</select></td>
        <td class="num"><input class="cell num" data-cell="${s.id}:amount" data-field="amount" inputmode="numeric" value="${fmtInput(s.amount)}" aria-label="Target"></td>
        <td class="num">${r.perMonth ? rp(r.perMonth) : "—"}</td>
        <td class="num">${rp(r.used)}<span class="bar ${s.state}"><i style="width:${Math.min(100, s.percent ?? 0)}%"></i></span><small class="muted">${usedLabel(s.kind)} · ${Math.round(s.percent ?? 0)}%</small></td>
        <td class="num ${leftCls}">${r.left < 0 ? "lebih " + rp(-r.left) : rp(r.left)}</td>
        <td class="num">${s.isi ? rp(s.isi) : "—"}</td>
        <td>${badge(s.state)}</td>
        <td><button type="button" class="icon-btn" data-bg-edit="${s.id}" aria-label="Pengaturan lengkap">⋯</button></td>
      </tr>`;
    }
    html += `<tr class="bg-new"><td class="sticky"><input class="cell" data-new-name="${w.id}" placeholder="+ Tambah pos di ${esc(w.name)}" aria-label="Nama pos baru"></td>
      <td><select class="cell" data-new-kind="${w.id}">${kindOpts("batas")}</select></td>
      <td class="num"><input class="cell num" data-new-amount="${w.id}" inputmode="numeric" placeholder="Rp" aria-label="Target pos baru"></td>
      <td colspan="6"><button type="button" class="link small" data-new-add="${w.id}">Tambah</button></td></tr>`;
    html += `<tr class="bg-sub"><td class="sticky">Subtotal ${esc(w.name)}</td><td></td><td class="num">${rp(sub.amount)}</td><td class="num">${rp(sub.perMonth)}</td><td class="num">${rp(sub.used)}</td><td class="num ${sub.left < 0 ? "neg" : ""}">${rp(sub.left)}</td><td class="num">${rp(sub.isi)}</td><td colspan="2"></td></tr></tbody>`;
    for (const k of Object.keys(tot)) tot[k] += sub[k];
  }
  html += `<tfoot><tr><td class="sticky">TOTAL</td><td></td><td class="num">${rp(tot.amount)}</td><td class="num">${rp(tot.perMonth)}</td><td class="num">${rp(tot.used)}</td><td class="num ${tot.left < 0 ? "neg" : ""}">${rp(tot.left)}</td><td class="num">${rp(tot.isi)}</td><td colspan="2"></td></tr></tfoot>`;
  $("#bg-table").innerHTML = html;
  bg.totals = tot;

  const p = d.plan, sm = d.summary;
  const exp = p?.expected || 0;
  const untrackedSum = (d.untracked ?? []).reduce((a, u) => a + u.amount, 0);
  $("#bg-summary").innerHTML = `<div class="target-stats">
      <div><b>${rp(tot.perMonth)}</b><span>kebutuhan per bulan${exp ? ` · ${Math.round((tot.perMonth / exp) * 100)}% dari perkiraan pemasukan ${rpShort(exp)}` : ""}</span></div>
      <div><b>${rp(tot.used)}</b><span>terpakai dari tagihan & batas (${rp(tot.amount)})</span></div>
      <div class="${tot.perMonth > exp && exp ? "bad" : ""}"><b>${exp ? rp(exp - tot.perMonth) : "—"}</b><span>${exp ? (exp >= tot.perMonth ? "sisa perkiraan untuk pelunasan & lainnya" : "kekurangan dibanding perkiraan pemasukan") : "isi perkiraan pemasukan di tab Dompet"}</span></div>
      <div><b>${sm.bills.done}/${sm.bills.total}</b><span>tagihan lunas · ${sm.limits.over} batas terlewati</span></div>
      ${untrackedSum ? `<div><b>${rp(untrackedSum)}</b><span>pengeluaran di luar target</span></div>` : ""}
    </div>`;

  const ut = d.untracked ?? [];
  $("#bg-untracked-card").hidden = !ut.length;
  const cat = (id) => state.meta.categories.find((c) => c.id === id);
  $("#bg-untracked").innerHTML = `<thead><tr><th class="sticky">Kategori</th><th class="num">Bulan ini</th><th class="num">Transaksi</th><th>Dompet bawaan</th><th></th></tr></thead><tbody>` +
    ut.map((u) => { const c = cat(u.category); return `<tr><td class="sticky">${esc(c?.icon ?? "🏷️")} ${esc(c?.name ?? u.category)}</td><td class="num">${rp(u.amount)}</td><td class="num">${u.count}</td>
      <td>${c?.walletId ? `${walletIcon(c.walletId)} ${esc(walletLabel(c.walletId))}` : "—"}</td>
      <td><button type="button" class="link small" data-make-limit="${esc(u.category)}">+ Jadikan batas</button></td></tr>`; }).join("") + `</tbody>`;
  if (keep) $(`[data-cell="${keep}"]`)?.focus();
}

async function afterBudgetChange(msg) {
  toast(msg);
  await refreshMeta();
  await loadBudget();
}
$("#bg-table").addEventListener("input", (e) => {
  if (e.target.matches("input.num")) e.target.value = e.target.value ? fmtInput(digits(e.target.value)) : "";
});
$("#bg-table").addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("input.cell")) { e.preventDefault(); e.target.blur(); } });
$("#bg-table").addEventListener("change", async (e) => {
  const el = e.target, field = el.dataset.field;
  if (!field) return;
  const id = el.closest("[data-row]").dataset.row;
  const t = state.meta.targets.find((x) => x.id === id);
  if (!t) return;
  const value = field === "amount" ? digits(el.value) : el.value;
  if (String(t[field]) === String(value)) return;
  try {
    await api(`/api/targets/${id}`, { method: "PUT", body: JSON.stringify({ ...t, [field]: value }) });
    await afterBudgetChange(`${t.icon} ${field === "amount" ? `Target ${t.name} → ${rp(value)}` : `${t.name} diperbarui`}`);
  } catch (err) {
    toast(err.message);
    renderBudget();
  }
});
document.addEventListener("click", async (e) => {
  const ed = e.target.closest("[data-bg-edit]");
  if (ed) return openTarget(state.meta.targets.find((x) => x.id === ed.dataset.bgEdit));
  const add = e.target.closest("[data-new-add]");
  if (add) {
    const w = add.dataset.newAdd;
    const name = $(`[data-new-name="${w}"]`).value.trim(), amount = digits($(`[data-new-amount="${w}"]`).value);
    if (!name || !amount) return toast("Isi nama dan jumlah target dulu.");
    try {
      await api("/api/targets", { method: "POST", body: JSON.stringify({ name, walletId: w, kind: $(`[data-new-kind="${w}"]`).value, amount }) });
      await afterBudgetChange(`Pos "${name}" ditambahkan`);
    } catch (err) { toast(err.message); }
  }
  const mk = e.target.closest("[data-make-limit]");
  if (mk) {
    const c = state.meta.categories.find((x) => x.id === mk.dataset.makeLimit);
    const u = bg.data.untracked.find((x) => x.category === mk.dataset.makeLimit);
    const walletId = c?.walletId && state.meta.wallets.some((w) => w.id === c.walletId) ? c.walletId : state.meta.wallets[0]?.id;
    const amount = Math.ceil((u?.amount || 100000) / 50000) * 50000;
    const name = c ? c.name : "Batas baru";
    const taken = state.meta.targets.some((t) => t.name.toLowerCase() === name.toLowerCase());
    try {
      await api("/api/targets", { method: "POST", body: JSON.stringify({ name: taken ? `Batas ${name}` : name, icon: c?.icon, walletId, kind: "batas", amount, categories: c ? [c.id] : [] }) });
      await afterBudgetChange(`📏 Batas ${name} ${rp(amount)} dibuat — ubah angkanya di tabel`);
    } catch (err) { toast(err.message); }
  }
});
// Simpan dari dialog target juga memperbarui tabel bila tab Anggaran terbuka (lewat refreshAll → showTab).

$("#bg-csv").addEventListener("click", () => {
  const d = bg.data;
  if (!d) return;
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const kindLabel = (k) => state.meta.targetKinds.find((x) => x.id === k)?.label ?? k;
  const lines = [["Dompet", "Pos", "Jenis", "Target", "Per bulan", "Terpakai/terkumpul", "Sisa", "Isi", "Status", "Keterangan"].map(q).join(";")];
  for (const s of budgetRows()) {
    const r = budgetRow(s);
    lines.push([walletLabel(s.walletId), s.name, kindLabel(s.kind), s.amount, r.perMonth, r.used, r.left, s.isi, (STATE_BADGE[s.state] ?? ["", s.state])[1], s.detail].map(q).join(";"));
  }
  for (const u of d.untracked ?? []) {
    const c = state.meta.categories.find((x) => x.id === u.category);
    lines.push(["(di luar target)", c?.name ?? u.category, "", "", "", u.amount, "", "", "", `${u.count} transaksi`].map(q).join(";"));
  }
  const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `anggaran-${bg.month}.csv` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

// ---------------- Bagikan dana "Belum dibagi" ke beberapa dompet sekaligus ----------------
const distDlg = $("#dist-dialog");
const distAvail = () => state.meta.unassigned;
function renderDistRows(splits = []) {
  const val = (id) => splits.find((s) => s.walletId === id)?.amount ?? 0;
  $("#dist-rows").innerHTML = state.meta.wallets.map((w) => `
    <label class="split-row"><span>${esc(w.icon)} ${esc(w.name)} <small class="muted">saldo ${rpShort(w.balance)}</small></span>
      <span class="split-input"><button type="button" class="link small" data-dist-rest="${w.id}">Sisa</button><input data-dist="${w.id}" value="${fmtInput(val(w.id))}" placeholder="0" inputmode="text"></span></label>`).join("");
  updateDistLeft();
}
const readDist = () => $$("#dist-rows input").map((i) => ({ walletId: i.dataset.dist, amount: digits(i.value) })).filter((s) => s.amount > 0);
function updateDistLeft() {
  const left = distAvail() - readDist().reduce((a, s) => a + s.amount, 0);
  const el = $("#dist-left");
  el.className = "hint" + (left < 0 ? " warn" : "");
  el.textContent = left > 0 ? `Tetap di "Belum dibagi": ${rp(left)}` : left < 0 ? `Melebihi dana yang tersedia sebesar ${rp(-left)}.` : "✓ Seluruh dana dibagi.";
}
async function suggestDist() {
  const res = await api("/api/allocate", { method: "POST", body: JSON.stringify({ amount: distAvail() }) });
  renderDistRows(res.splits);
}
async function openDistribute() {
  $("#dist-error").textContent = "";
  $("#dist-intro").innerHTML = `Tersedia <b>${rp(distAvail())}</b> di 📥 Belum dibagi. Isi jumlah untuk setiap dompet tujuan — boleh beberapa dompet sekaligus. Angka awal diusulkan sesuai aturan pembagian.`;
  $("#dist-suggest").textContent = autoMode() ? "↻ Usulkan sesuai target" : "↻ Usulkan sesuai aturan";
  renderDistRows([]);
  distDlg.showModal();
  await suggestDist();
}
$("#dist-suggest").addEventListener("click", suggestDist);
$("#dist-clear").addEventListener("click", () => { $$("#dist-rows input").forEach((i) => { i.value = ""; }); updateDistLeft(); });
$("#dist-rows").addEventListener("input", (e) => {
  if (!e.target.dataset.dist) return;
  if (!/%/.test(e.target.value)) e.target.value = fmtInput(digits(e.target.value));
  updateDistLeft();
});
$("#dist-rows").addEventListener("change", (e) => {
  const i = e.target;
  if (!i.dataset.dist || !/%\s*$/.test(i.value)) return;
  const pct = Number(i.value.replace("%", "").replace(",", ".").replace(/[^\d.]/g, ""));
  i.value = fmtInput(Math.round((distAvail() * (pct || 0)) / 100));
  updateDistLeft();
});
$("#dist-rows").addEventListener("click", (e) => {
  const b = e.target.closest("[data-dist-rest]");
  if (!b) return;
  e.preventDefault();
  const others = readDist().filter((s) => s.walletId !== b.dataset.distRest).reduce((a, s) => a + s.amount, 0);
  $(`#dist-rows input[data-dist="${b.dataset.distRest}"]`).value = fmtInput(Math.max(0, distAvail() - others));
  updateDistLeft();
});
$("#dist-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const parts = readDist();
  const total = parts.reduce((a, s) => a + s.amount, 0);
  if (!parts.length) return ($("#dist-error").textContent = "Isi jumlah untuk minimal satu dompet.");
  if (total > distAvail()) return ($("#dist-error").textContent = `Pembagian melebihi dana yang tersedia (${rp(distAvail())}).`);
  try {
    for (const s of parts) {
      await api("/api/transactions", { method: "POST", body: JSON.stringify({
        type: "transfer", fromWalletId: state.meta.unassignedId, toWalletId: s.walletId, amount: s.amount,
        date: state.meta.today, note: "Bagikan dana belum dibagi" }) });
    }
    distDlg.close();
    toast(`📥 ${rp(total)} dibagikan ke ${parts.length} dompet`);
    await refreshAll();
    const incoming = new Map(parts.map((s) => [s.walletId, s.amount]));
    const withTargets = parts.map((s) => s.walletId).filter((id) => state.meta.targets.some((t) => t.walletId === id));
    if (withTargets.length) openFund(withTargets, incoming);
  } catch (err) {
    $("#dist-error").textContent = err.message;
    await refreshMeta();
  }
});
