/* Smart AI Personal Finance Tracker (Vanilla JS)
   - LocalStorage persistence
   - Animated counters
   - Canvas charts (no libraries)
   - Rule-based AI insights
   - Responsive sidebar + theme toggle
*/

(() => {
  "use strict";

  // -----------------------------
  // Constants / Storage Keys
  // -----------------------------
  const STORAGE = {
    TX: "sapt_transactions_v1",
    THEME: "sapt_theme_v1",
    SIDEBAR: "sapt_sidebarCollapsed_v1",
    GOAL: "sapt_monthlyGoal_v1",
  };

  const CATEGORIES = ["Food", "Travel", "Shopping", "Bills", "Salary", "Others"];

  // -----------------------------
  // DOM Helpers
  // -----------------------------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

  const formatINR = (n) => {
    const value = Number.isFinite(n) ? n : 0;
    return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Math.round(value));
  };

  const formatDate = (iso) => {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "2-digit" });
  };

  const todayISO = () => new Date().toISOString().slice(0, 10);
  const monthKey = (date) => {
    const d = new Date(date);
    if (Number.isNaN(d.getTime())) return "";
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    return `${y}-${m}`;
  };

  const isSameMonth = (isoA, isoB) => monthKey(isoA) === monthKey(isoB);

  // -----------------------------
  // State
  // -----------------------------
  const state = {
    tx: [],
    txType: "income",
    goal: 0,
    filterType: "all",
    search: "",
    sidebarCollapsed: false,
    theme: "dark",
    charts: {
      compare: null,
      monthly: null,
      raf: { compare: 0, monthly: 0 },
    },
  };

  // -----------------------------
  // Storage
  // -----------------------------
  const readJSON = (key, fallback) => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  };

  const writeJSON = (key, value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // ignore quota errors
    }
  };

  // -----------------------------
  // Animations / UX
  // -----------------------------
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

  const animateNumber = (el, to, opts = {}) => {
    const duration = opts.duration ?? 650;
    const from = Number(el.dataset.counter ?? 0) || 0;
    const start = performance.now();
    const end = Number.isFinite(to) ? to : 0;

    const step = (now) => {
      const t = clamp((now - start) / duration, 0, 1);
      const v = from + (end - from) * easeOutCubic(t);
      el.textContent = opts.format ? opts.format(v) : String(Math.round(v));
      if (t < 1) requestAnimationFrame(step);
      else el.dataset.counter = String(end);
    };

    requestAnimationFrame(step);
  };

  const showToast = (el, msg, kind = "ok") => {
    if (!el) return;
    el.textContent = msg;
    el.classList.remove("is-ok", "is-err");
    el.classList.add("is-visible", kind === "ok" ? "is-ok" : "is-err");
    window.clearTimeout(showToast._t);
    showToast._t = window.setTimeout(() => {
      el.classList.remove("is-visible");
    }, 2200);
  };
  showToast._t = 0;

  const setError = (el, msg) => {
    if (!el) return;
    if (!msg) {
      el.textContent = "";
      el.classList.remove("is-visible");
      return;
    }
    el.textContent = msg;
    el.classList.add("is-visible");
  };

  const revealOnScroll = () => {
    const items = $$(".reveal");
    if (!("IntersectionObserver" in window)) {
      items.forEach((n) => n.classList.add("is-in"));
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add("is-in");
            obs.unobserve(e.target);
          }
        }
      },
      { threshold: 0.12 }
    );
    items.forEach((n) => obs.observe(n));
  };

  // -----------------------------
  // Theme + Sidebar
  // -----------------------------
  const applyTheme = (theme) => {
    state.theme = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", state.theme);
    writeJSON(STORAGE.THEME, state.theme);

    const btn = $("#themeToggle");
    if (btn) {
      const icon = btn.querySelector("i");
      if (icon) icon.className = state.theme === "light" ? "fa-solid fa-sun" : "fa-solid fa-moon";
    }
  };

  const setSidebarCollapsed = (collapsed) => {
    state.sidebarCollapsed = !!collapsed;
    const sidebar = $("#sidebar");
    const btn = $("#sidebarCollapseBtn");
    if (sidebar) sidebar.classList.toggle("is-collapsed", state.sidebarCollapsed);
    if (btn) btn.setAttribute("aria-pressed", String(state.sidebarCollapsed));
    writeJSON(STORAGE.SIDEBAR, state.sidebarCollapsed);
  };

  const openMobileSidebar = (open) => {
    const sidebar = $("#sidebar");
    const overlay = $("#overlay");
    if (!sidebar || !overlay) return;
    sidebar.classList.toggle("is-open", !!open);
    overlay.hidden = !open;
  };

  // -----------------------------
  // Transactions
  // -----------------------------
  const uid = () => `tx_${Date.now()}_${Math.random().toString(16).slice(2)}`;

  const loadTransactions = () => {
    const tx = readJSON(STORAGE.TX, []);
    state.tx = Array.isArray(tx) ? tx : [];
  };

  const saveTransactions = () => writeJSON(STORAGE.TX, state.tx);

  const addTransaction = (t) => {
    state.tx.unshift(t);
    saveTransactions();
    refreshAll();
  };

  const deleteTransaction = (id) => {
    state.tx = state.tx.filter((t) => t.id !== id);
    saveTransactions();
    refreshAll();
  };

  const clearAllTransactions = () => {
    state.tx = [];
    saveTransactions();
    refreshAll();
  };

  const getMonthTx = (iso = todayISO()) => state.tx.filter((t) => isSameMonth(t.date, iso));

  // -----------------------------
  // Computations
  // -----------------------------
  const sumsForMonth = (iso = todayISO()) => {
    const monthTx = getMonthTx(iso);
    let income = 0;
    let expense = 0;
    for (const t of monthTx) {
      const amt = Number(t.amount) || 0;
      if (t.type === "income") income += amt;
      else expense += amt;
    }
    return { income, expense, balance: income - expense };
  };

  const categorySumsForMonth = (iso = todayISO()) => {
    const monthTx = getMonthTx(iso).filter((t) => t.type === "expense");
    const map = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
    for (const t of monthTx) {
      const cat = CATEGORIES.includes(t.category) ? t.category : "Others";
      map[cat] += Number(t.amount) || 0;
    }
    return map;
  };

  const lastNMonths = (n = 6) => {
    const d = new Date();
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
      const key = monthKey(x.toISOString());
      const label = x.toLocaleDateString(undefined, { month: "short" });
      out.push({ key, label });
    }
    return out;
  };

  const monthlyExpensesLastN = (n = 6) => {
    const months = lastNMonths(n);
    const totals = months.map(() => 0);
    for (const t of state.tx) {
      if (t.type !== "expense") continue;
      const mk = monthKey(t.date);
      const idx = months.findIndex((m) => m.key === mk);
      if (idx >= 0) totals[idx] += Number(t.amount) || 0;
    }
    return { months, totals };
  };

  // -----------------------------
  // Rendering: Summary Cards + Goal
  // -----------------------------
  const renderSummary = () => {
    const { income, expense, balance } = sumsForMonth();

    animateNumber($("#totalIncomeCounter"), income, { format: (v) => formatINR(v) });
    animateNumber($("#totalExpenseCounter"), expense, { format: (v) => formatINR(v) });
    animateNumber($("#balanceCounter"), balance, { format: (v) => formatINR(v) });

    // Goal progress summary in top cards
    const pct = computeGoalPct(income, expense, state.goal);
    animateNumber($("#goalPctCounter"), pct, { format: (v) => String(Math.round(v)) });
  };

  const computeGoalPct = (income, expense, goal) => {
    const saved = income - expense;
    if (!goal || goal <= 0) return 0;
    if (saved <= 0) return 0;
    return clamp((saved / goal) * 100, 0, 100);
  };

  const renderGoal = () => {
    const { income, expense } = sumsForMonth();
    const saved = income - expense;
    const goal = Number(state.goal) || 0;
    const pct = computeGoalPct(income, expense, goal);

    $("#savedValue").textContent = formatINR(saved);
    $("#goalValue").textContent = formatINR(goal);
    $("#goalPct").textContent = `${Math.round(pct)}%`;
    $("#goalFill").style.width = `${pct}%`;

    const msgEl = $("#goalMessage");
    const pill = $("#goalStatusPill");
    const spendingHigh = saved < 0 || expense > income;

    let msg = "Set a goal to start tracking.";
    if (!goal) msg = "Set a goal to start tracking.";
    else if (spendingHigh) msg = "Warning! Spending too high. Try cutting non-essentials.";
    else if (pct >= 70) msg = "Great! You're saving well. Keep the momentum.";
    else if (pct >= 35) msg = "Good progress — stay consistent this month.";
    else msg = "You can do it — aim to reduce discretionary spending.";

    msgEl.textContent = msg;
    if (pill) {
      pill.innerHTML = `<i class="fa-solid fa-gauge-high"></i> Live`;
    }
  };

  // -----------------------------
  // Rendering: Transactions Table
  // -----------------------------
  const filteredTx = () => {
    const q = (state.search || "").trim().toLowerCase();
    return state.tx.filter((t) => {
      if (state.filterType !== "all" && t.type !== state.filterType) return false;
      if (!q) return true;
      const blob = `${t.title} ${t.category} ${t.type} ${t.date}`.toLowerCase();
      return blob.includes(q);
    });
  };

  const renderTable = () => {
    const tbody = $("#txTbody");
    const empty = $("#emptyState");
    const noResults = $("#noResults");
    if (!tbody || !empty) return;

    const rows = filteredTx();
    tbody.innerHTML = "";

    if (rows.length === 0) {
      const hasAny = state.tx.length > 0;
      empty.hidden = hasAny; // show illustration only if there's no data at all
      if (noResults) noResults.hidden = !hasAny;
      return;
    }
    empty.hidden = true;
    if (noResults) noResults.hidden = true;

    rows.forEach((t, i) => {
      const tr = document.createElement("tr");
      tr.className = "row";
      tr.style.animationDelay = `${Math.min(i * 22, 160)}ms`;
      const amountClass = t.type === "income" ? "amount amount--income" : "amount amount--expense";
      const badgeClass = t.type === "income" ? "badge badge--income" : "badge badge--expense";
      const sign = t.type === "income" ? "+" : "−";

      tr.innerHTML = `
        <td><strong>${escapeHtml(t.title)}</strong></td>
        <td>${escapeHtml(t.category || "Others")}</td>
        <td class="mono">${escapeHtml(formatDate(t.date))}</td>
        <td class="right mono ${amountClass}">${sign}₹${escapeHtml(formatINR(Number(t.amount) || 0))}</td>
        <td><span class="${badgeClass}"><i class="fa-solid ${t.type === "income" ? "fa-arrow-trend-up" : "fa-arrow-trend-down"}"></i> ${t.type}</span></td>
        <td class="right">
          <button class="trash" type="button" data-del="${escapeHtml(t.id)}" data-tooltip="Delete">
            <i class="fa-solid fa-trash-can"></i>
          </button>
        </td>
      `;
      tbody.appendChild(tr);
    });
  };

  const escapeHtml = (s) => {
    const str = String(s ?? "");
    return str
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  };

  // -----------------------------
  // Charts (Canvas) + Category Bars (CSS)
  // -----------------------------
  const getCanvasScale = (canvas) => {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    return { dpr, w, h };
  };

  const withCanvas = (id) => {
    const canvas = $(id);
    if (!canvas) return null;
    const ctx = canvas.getContext("2d");
    return { canvas, ctx };
  };

  const drawAxes = (ctx, w, h, pad) => {
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.10)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = pad + ((h - pad * 2) * i) / 4;
      ctx.beginPath();
      ctx.moveTo(pad, y);
      ctx.lineTo(w - pad, y);
      ctx.stroke();
    }
    ctx.restore();
  };

  const colorFor = (kind) => {
    const isLight = document.documentElement.getAttribute("data-theme") === "light";
    if (kind === "income") return isLight ? "rgba(34,197,94,0.80)" : "rgba(46,229,157,0.90)";
    if (kind === "expense") return isLight ? "rgba(239,68,68,0.78)" : "rgba(255,92,122,0.90)";
    return isLight ? "rgba(124,92,255,0.75)" : "rgba(124,92,255,0.85)";
  };

  const chartText = () => {
    const isLight = document.documentElement.getAttribute("data-theme") === "light";
    return {
      muted: isLight ? "rgba(10,12,18,0.55)" : "rgba(255,255,255,0.55)",
      faint: isLight ? "rgba(10,12,18,0.10)" : "rgba(255,255,255,0.10)",
    };
  };

  const animateCompareChart = () => {
    const bundle = withCanvas("#compareChart");
    if (!bundle) return;
    const { canvas, ctx } = bundle;
    const { income, expense } = sumsForMonth();
    const values = [income, expense];

    cancelAnimationFrame(state.charts.raf.compare);

    const pad = 22;
    const start = performance.now();
    const duration = 850;

    const render = (now) => {
      const { dpr, w, h } = getCanvasScale(canvas);
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;

      const t = clamp((now - start) / duration, 0, 1);
      const k = easeOutCubic(t);

      ctx.clearRect(0, 0, w, h);
      drawAxes(ctx, w, h, pad);

      const max = Math.max(1, ...values);
      const barW = (w - pad * 2) / 5;
      const gap = barW * 0.7;
      const x0 = pad + barW;
      const baseY = h - pad;
      const usableH = h - pad * 2;

      const labels = ["Income", "Expense"];
      const colors = [colorFor("income"), colorFor("expense")];

      const txt = chartText();
      ctx.font = `${Math.round(12 * dpr)}px Inter, sans-serif`;
      ctx.textAlign = "center";

      for (let i = 0; i < 2; i++) {
        const val = values[i] * k;
        const bh = (val / max) * usableH;
        const x = x0 + i * (barW + gap);
        const y = baseY - bh;

        // glow
        ctx.save();
        ctx.shadowColor = colors[i];
        ctx.shadowBlur = 18 * dpr;
        ctx.fillStyle = colors[i];
        roundRect(ctx, x, y, barW, bh, 14 * dpr);
        ctx.fill();
        ctx.restore();

        // label
        ctx.fillStyle = txt.muted;
        ctx.fillText(labels[i], x + barW / 2, baseY + 18 * dpr);

        // value
        ctx.fillStyle = txt.muted;
        ctx.fillText(`₹${formatINR(values[i])}`, x + barW / 2, y - 10 * dpr);
      }

      if (t < 1) state.charts.raf.compare = requestAnimationFrame(render);
    };

    state.charts.raf.compare = requestAnimationFrame(render);
  };

  const animateMonthlyChart = () => {
    const bundle = withCanvas("#monthlyChart");
    if (!bundle) return;
    const { canvas, ctx } = bundle;
    const { months, totals } = monthlyExpensesLastN(6);

    cancelAnimationFrame(state.charts.raf.monthly);

    const pad = 22;
    const start = performance.now();
    const duration = 950;

    const render = (now) => {
      const { dpr, w, h } = getCanvasScale(canvas);
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;

      const t = clamp((now - start) / duration, 0, 1);
      const k = easeOutCubic(t);

      ctx.clearRect(0, 0, w, h);
      drawAxes(ctx, w, h, pad);

      const max = Math.max(1, ...totals);
      const usableH = h - pad * 2;
      const baseY = h - pad;

      const barCount = months.length;
      const space = w - pad * 2;
      const barW = Math.max(10 * dpr, Math.round(space / (barCount * 2.1)));
      const gap = Math.round((space - barW * barCount) / Math.max(1, barCount - 1));

      const txt = chartText();
      ctx.font = `${Math.round(12 * dpr)}px Inter, sans-serif`;
      ctx.textAlign = "center";

      for (let i = 0; i < barCount; i++) {
        const val = totals[i];
        const bh = ((val / max) * usableH) * k;
        const x = pad + i * (barW + gap);
        const y = baseY - bh;

        const grad = ctx.createLinearGradient(x, y, x, baseY);
        grad.addColorStop(0, colorFor("expense"));
        grad.addColorStop(1, "rgba(124,92,255,0.55)");

        ctx.save();
        ctx.shadowColor = "rgba(124,92,255,0.35)";
        ctx.shadowBlur = 14 * dpr;
        ctx.fillStyle = grad;
        roundRect(ctx, x, y, barW, bh, 14 * dpr);
        ctx.fill();
        ctx.restore();

        ctx.fillStyle = txt.muted;
        ctx.fillText(months[i].label, x + barW / 2, baseY + 18 * dpr);
      }

      if (t < 1) state.charts.raf.monthly = requestAnimationFrame(render);
    };

    state.charts.raf.monthly = requestAnimationFrame(render);
  };

  const roundRect = (ctx, x, y, w, h, r) => {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  };

  const renderCategoryBars = () => {
    const root = $("#categoryBars");
    if (!root) return;

    const cats = categorySumsForMonth();
    const entries = Object.entries(cats).filter(([, v]) => v > 0);
    const total = entries.reduce((a, [, v]) => a + v, 0) || 0;

    root.innerHTML = "";

    if (entries.length === 0) {
      const empty = document.createElement("div");
      empty.className = "muted";
      empty.style.fontSize = "13px";
      empty.textContent = "No expenses this month yet — category chart will appear here.";
      root.appendChild(empty);
      return;
    }

    // Sort descending
    entries.sort((a, b) => b[1] - a[1]);

    for (const [cat, val] of entries) {
      const pct = total ? clamp((val / total) * 100, 0, 100) : 0;
      const row = document.createElement("div");
      row.className = "bar";
      row.innerHTML = `
        <div class="bar__name">${escapeHtml(cat)}</div>
        <div class="bar__track"><div class="bar__fill" style="width:${pct.toFixed(1)}%"></div></div>
        <div class="bar__value">₹${escapeHtml(formatINR(val))}</div>
      `;
      root.appendChild(row);
    }
  };

  // -----------------------------
  // AI Insights (Rule-based)
  // -----------------------------
  const renderInsights = () => {
    const root = $("#insightList");
    if (!root) return;
    const { income, expense } = sumsForMonth();
    const balance = income - expense;

    const insights = [];

    // Rule 1: expenses > income
    if (expense > income && (income > 0 || expense > 0)) {
      insights.push({
        kind: "warn",
        icon: "fa-triangle-exclamation",
        title: "Overspending Alert",
        msg: "Your expenses are higher than your income this month. Reduce discretionary categories or add a savings limit.",
      });
    }

    // Rule 2: food > 40% of expenses
    const catMap = categorySumsForMonth();
    const expTotal = Object.values(catMap).reduce((a, v) => a + v, 0) || 0;
    const food = catMap.Food || 0;
    if (expTotal > 0 && food / expTotal > 0.4) {
      insights.push({
        kind: "info",
        icon: "fa-bowl-food",
        title: "Food Spending Spike",
        msg: "Food is over 40% of your expenses. Consider meal planning or setting a weekly cap to keep it controlled.",
      });
    }

    // Rule 3: savings > 30% of income
    if (income > 0 && balance / income > 0.3) {
      insights.push({
        kind: "good",
        icon: "fa-face-smile",
        title: "Strong Savings Rate",
        msg: "Nice work — you're saving more than 30% of your income this month. Keep this habit going!",
      });
    }

    // Extra: bills warning
    const bills = catMap.Bills || 0;
    if (expTotal > 0 && bills / expTotal > 0.35) {
      insights.push({
        kind: "info",
        icon: "fa-file-invoice-dollar",
        title: "Bills Dominating Spend",
        msg: "Bills form a large portion of expenses. Review subscriptions and negotiate recurring costs where possible.",
      });
    }

    // Default state
    if (insights.length === 0) {
      insights.push({
        kind: "good",
        icon: "fa-sparkles",
        title: "All Clear",
        msg: "No unusual patterns detected. Add more transactions to unlock deeper insights.",
      });
    }

    root.innerHTML = "";
    for (const it of insights) {
      const div = document.createElement("div");
      div.className = `insight insight--${it.kind}`;
      div.innerHTML = `
        <div class="insight__icon"><i class="fa-solid ${escapeHtml(it.icon)}"></i></div>
        <div>
          <div class="insight__title">${escapeHtml(it.title)}</div>
          <div class="insight__msg">${escapeHtml(it.msg)}</div>
        </div>
      `;
      root.appendChild(div);
    }
  };

  // -----------------------------
  // Nav: smooth scroll + active state
  // -----------------------------
  const bindNav = () => {
    const links = $$(".nav__item");
    const setActive = (hash) => {
      links.forEach((a) => a.classList.toggle("is-active", a.getAttribute("href") === hash));
    };

    links.forEach((a) => {
      a.addEventListener("click", (e) => {
        const href = a.getAttribute("href") || "";
        if (!href.startsWith("#")) return;
        e.preventDefault();
        const target = $(href);
        if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
        setActive(href);
        openMobileSidebar(false);
      });
    });

    // Update active on scroll (lightweight)
    const sections = links
      .map((a) => a.getAttribute("href"))
      .filter((h) => h && h.startsWith("#"))
      .map((h) => ({ h, el: $(h) }))
      .filter((x) => x.el);

    if (!("IntersectionObserver" in window)) return;
    const obs = new IntersectionObserver(
      (entries) => {
        const vis = entries.filter((x) => x.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (!vis) return;
        const found = sections.find((s) => s.el === vis.target);
        if (found) setActive(found.h);
      },
      { rootMargin: "-40% 0px -55% 0px", threshold: [0.12, 0.2, 0.35] }
    );
    sections.forEach((s) => obs.observe(s.el));
  };

  // -----------------------------
  // Form
  // -----------------------------
  const bindForm = () => {
    const form = $("#txForm");
    if (!form) return;

    const title = $("#titleInput");
    const amount = $("#amountInput");
    const category = $("#categoryInput");
    const date = $("#dateInput");
    const toast = $("#formToast");

    const errTitle = $("#titleError");
    const errAmount = $("#amountError");
    const errCategory = $("#categoryError");
    const errDate = $("#dateError");

    // Defaults
    if (date) date.value = todayISO();

    // Type segmented
    const segBtns = $$(".segmented__btn", form);
    segBtns.forEach((b) => {
      b.addEventListener("click", () => {
        segBtns.forEach((x) => x.classList.remove("is-active"));
        b.classList.add("is-active");
        state.txType = b.dataset.type === "expense" ? "expense" : "income";
      });
    });

    const validate = () => {
      let ok = true;
      const t = (title?.value || "").trim();
      const a = Number(amount?.value);
      const c = category?.value;
      const d = date?.value;

      if (!t || t.length < 2) {
        setError(errTitle, "Please enter a short title (min 2 characters).");
        ok = false;
      } else setError(errTitle, "");

      if (!Number.isFinite(a) || a <= 0) {
        setError(errAmount, "Amount must be greater than 0.");
        ok = false;
      } else setError(errAmount, "");

      if (!c) {
        setError(errCategory, "Please select a category.");
        ok = false;
      } else setError(errCategory, "");

      if (!d) {
        setError(errDate, "Please choose a date.");
        ok = false;
      } else setError(errDate, "");

      return ok;
    };

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!validate()) {
        showToast(toast, "Fix the highlighted fields and try again.", "err");
        return;
      }

      const t = title.value.trim();
      const a = Number(amount.value);
      const c = category.value;
      const d = date.value;

      addTransaction({
        id: uid(),
        title: t,
        amount: Math.round(a),
        category: c,
        type: state.txType,
        date: d,
        createdAt: new Date().toISOString(),
      });

      // Reset
      title.value = "";
      amount.value = "";
      category.selectedIndex = 0;
      date.value = todayISO();
      showToast(toast, "Transaction added and saved locally.", "ok");
    });

    $("#resetBtn")?.addEventListener("click", () => {
      title.value = "";
      amount.value = "";
      category.selectedIndex = 0;
      date.value = todayISO();
      setError(errTitle, "");
      setError(errAmount, "");
      setError(errCategory, "");
      setError(errDate, "");
      showToast(toast, "Form reset.", "ok");
    });
  };

  // -----------------------------
  // Table interactions: delete, search, filter, global search
  // -----------------------------
  const bindTable = () => {
    const tbody = $("#txTbody");
    if (tbody) {
      tbody.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-del]");
        if (!btn) return;
        const id = btn.getAttribute("data-del");
        if (!id) return;

        // animate row out
        const tr = btn.closest("tr");
        if (tr) {
          tr.style.transition = "opacity .18s ease, transform .18s ease";
          tr.style.opacity = "0";
          tr.style.transform = "translateY(6px)";
          window.setTimeout(() => deleteTransaction(id), 160);
        } else {
          deleteTransaction(id);
        }
      });
    }

    $("#typeFilter")?.addEventListener("change", (e) => {
      state.filterType = e.target.value || "all";
      renderTable();
    });

    const onSearch = (val) => {
      state.search = val || "";
      renderTable();
    };

    $("#tableSearch")?.addEventListener("input", (e) => onSearch(e.target.value));
    $("#globalSearch")?.addEventListener("input", (e) => {
      const val = e.target.value;
      const t = $("#tableSearch");
      if (t && t.value !== val) t.value = val;
      onSearch(val);
    });

    $("#clearAllBtn")?.addEventListener("click", () => {
      if (state.tx.length === 0) return;
      const ok = window.confirm("Clear all transactions? This cannot be undone.");
      if (!ok) return;
      clearAllTransactions();
    });
  };

  // -----------------------------
  // Goal interactions
  // -----------------------------
  const loadGoal = () => {
    const g = readJSON(STORAGE.GOAL, 0);
    state.goal = Number(g) || 0;
  };

  const saveGoal = (g) => {
    state.goal = Math.max(0, Number(g) || 0);
    writeJSON(STORAGE.GOAL, state.goal);
    refreshAll();
  };

  const bindGoal = () => {
    const input = $("#goalInput");
    if (input) input.value = String(state.goal || "");

    $("#saveGoalBtn")?.addEventListener("click", () => {
      const g = Number(input?.value);
      saveGoal(g);
    });

    $("#resetGoalBtn")?.addEventListener("click", () => {
      if (input) input.value = "";
      saveGoal(0);
    });
  };

  // -----------------------------
  // Extra interactions: theme, sidebar, hotkeys, seed, export, refresh charts, tilt
  // -----------------------------
  const bindShell = () => {
    $("#themeToggle")?.addEventListener("click", () => {
      applyTheme(state.theme === "light" ? "dark" : "light");
      // re-animate charts in new theme
      animateCompareChart();
      animateMonthlyChart();
    });

    $("#sidebarCollapseBtn")?.addEventListener("click", () => {
      setSidebarCollapsed(!state.sidebarCollapsed);
    });

    $("#mobileMenuBtn")?.addEventListener("click", () => openMobileSidebar(true));
    $("#overlay")?.addEventListener("click", () => openMobileSidebar(false));

    // Ctrl+K focus search
    window.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        $("#globalSearch")?.focus();
      }
      if (e.key === "Escape") openMobileSidebar(false);
    });

    // Seed demo data
    $("#seedDemoBtn")?.addEventListener("click", () => {
      const base = [
        { title: "Salary", amount: 65000, category: "Salary", type: "income" },
        { title: "Rent", amount: 18000, category: "Bills", type: "expense" },
        { title: "Groceries", amount: 5200, category: "Food", type: "expense" },
        { title: "Fuel", amount: 2200, category: "Travel", type: "expense" },
        { title: "Shopping", amount: 3400, category: "Shopping", type: "expense" },
        { title: "Internet", amount: 1200, category: "Bills", type: "expense" },
      ];
      const d = todayISO();
      for (const x of base) {
        addTransaction({
          id: uid(),
          title: x.title,
          amount: x.amount,
          category: x.category,
          type: x.type,
          date: d,
          createdAt: new Date().toISOString(),
        });
      }
      if (!state.goal) saveGoal(25000);
    });

    // Export as JSON file
    $("#exportBtn")?.addEventListener("click", () => {
      const payload = {
        exportedAt: new Date().toISOString(),
        goal: state.goal,
        transactions: state.tx,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `smart-ai-finance-export-${todayISO()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    });

    $("#refreshChartsBtn")?.addEventListener("click", () => {
      animateCompareChart();
      animateMonthlyChart();
      renderCategoryBars();
    });

    // Simple "tilt" hover for metric cards (mouse only)
    const tiltCards = $$("[data-tilt]");
    tiltCards.forEach((card) => {
      card.addEventListener("mousemove", (e) => {
        const r = card.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        card.style.transform = `translateY(-2px) rotateX(${(-y * 4).toFixed(2)}deg) rotateY(${(x * 5).toFixed(2)}deg)`;
      });
      card.addEventListener("mouseleave", () => {
        card.style.transform = "";
      });
    });
  };

  // -----------------------------
  // Refresh pipeline
  // -----------------------------
  const refreshAll = () => {
    renderSummary();
    renderGoal();
    renderTable();
    renderInsights();
    renderCategoryBars();
    animateCompareChart();
    animateMonthlyChart();
  };

  // -----------------------------
  // Boot
  // -----------------------------
  const boot = () => {
    // Load persisted state
    loadTransactions();
    loadGoal();

    const theme = readJSON(STORAGE.THEME, "dark");
    applyTheme(theme);

    const collapsed = readJSON(STORAGE.SIDEBAR, false);
    setSidebarCollapsed(collapsed);

    bindNav();
    bindShell();
    bindForm();
    bindTable();
    bindGoal();
    revealOnScroll();

    refreshAll();

    // Loader (small delay for premium feel)
    window.setTimeout(() => {
      const loader = $("#appLoader");
      if (loader) loader.setAttribute("aria-hidden", "true");
    }, 650);

    // Resize charts on window resize
    window.addEventListener("resize", () => {
      animateCompareChart();
      animateMonthlyChart();
    });
  };

  document.addEventListener("DOMContentLoaded", boot);
})();

