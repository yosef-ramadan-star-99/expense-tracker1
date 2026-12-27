/* =====================================================================
   مراقب المصاريف — Main UI Controller
   ===================================================================== */

(function () {
  'use strict';

  const Store = window.ExpenseStore;
  const Charts = window.ExpenseCharts;

  // ---- Application State ----
  let state = Store.load();
  let activeTab = 'dashboard';
  let activeMonth = Store.getMonthKey(Store.getTodayISO());
  let chartType = 'doughnut';
  let selectedCategory = Store.CATEGORIES[2].name; // Default to 'أكل ودليفري' for 2-tap speed
  let selectedPayment = Store.PAYMENT_METHODS[0].name; // Default to 'كاش'
  let editingTxId = null;
  let confirmCallback = null;
  let lastQuickAddAt = 0;

  // ---- Safe HTML Escaping ----
  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getCurrency() {
    return state.settings.currency || 'ج.م';
  }

  function fmt(amount, withCurrency = true) {
    const num = Number(amount) || 0;
    const formatted = num.toLocaleString('en-US', {
      minimumFractionDigits: num % 1 !== 0 ? 2 : 0,
      maximumFractionDigits: 2,
    });
    return withCurrency ? `${formatted} ${getCurrency()}` : formatted;
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  function saveState() {
    Store.save(state);
  }

  function getMonthExpenses(monthKey) {
    return state.expenses.filter((tx) => Store.getMonthKey(tx.date) === monthKey);
  }

  function getActiveIncome() {
    if (Object.prototype.hasOwnProperty.call(state.incomes, activeMonth)) {
      return Number(state.incomes[activeMonth]) || 0;
    }
    return Number(state.defaultIncome) || 0;
  }

  // ---- Toast Notifications ----
  function showToast(message, type = 'success') {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const palette = {
      success: 'bg-emerald-600 text-white',
      info: 'bg-slate-800 text-white dark:bg-slate-100 dark:text-slate-900',
      warning: 'bg-amber-500 text-white',
      error: 'bg-rose-600 text-white',
    };
    const icons = {
      success: 'check-circle-2',
      info: 'info',
      warning: 'hourglass',
      error: 'alert-triangle',
    };

    const el = document.createElement('div');
    el.className = `toast ${palette[type] || palette.success}`;
    el.innerHTML = `<i data-lucide="${icons[type] || 'check'}" class="w-4 h-4 shrink-0"></i><span>${esc(message)}</span>`;
    container.appendChild(el);
    refreshIcons();

    setTimeout(() => {
      el.classList.add('leaving');
      setTimeout(() => el.remove(), 220);
    }, 3200);
  }

  // ---- Confirm Modal ----
  function openConfirm({ title, message, confirmText = 'تأكيد', danger = true, onConfirm }) {
    const modal = document.getElementById('confirmModal');
    document.getElementById('confirmTitle').textContent = title;
    document.getElementById('confirmMessage').textContent = message;
    const acceptBtn = document.getElementById('confirmAcceptBtn');
    acceptBtn.textContent = confirmText;
    acceptBtn.className = danger ? 'btn-danger py-2 px-4 text-sm' : 'btn-primary py-2 px-4 text-sm';

    const iconWrap = document.getElementById('confirmIconWrap');
    iconWrap.className = danger
      ? 'w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0'
      : 'w-10 h-10 rounded-xl bg-brand-100 dark:bg-brand-950 text-brand-600 dark:text-brand-400 flex items-center justify-center shrink-0';

    confirmCallback = onConfirm;
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    refreshIcons();
  }

  function closeConfirm() {
    const modal = document.getElementById('confirmModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    confirmCallback = null;
  }

  // ---- Theme ----
  function applyTheme() {
    const pref = state.settings.theme;
    const useDark =
      pref === 'dark' ||
      (pref === null && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);

    document.documentElement.classList.toggle('dark', useDark);
    document.documentElement.classList.toggle('light', !useDark);
  }

  function toggleTheme() {
    const currentlyDark = document.documentElement.classList.contains('dark');
    state.settings.theme = currentlyDark ? 'light' : 'dark';
    saveState();
    applyTheme();
    renderDashboard(); // re-render chart colors for theme
  }

  // ---- Webhook Helper ----
  async function fireWebhookIfEnabled(expense) {
    if (!state.settings.webhookEnabled || !state.settings.webhookUrl) return;
    try {
      await Store.postWebhook(state.settings.webhookUrl, expense);
      showToast('تم إرسال المصروف إلى Webhook بنجاح', 'info');
    } catch (err) {
      console.warn('Webhook POST failed:', err);
      showToast('تم الحفظ محلياً، لكن تعذر الإرسال للـ Webhook', 'warning');
    }
  }

  // ---- Quick-Add Bar Rendering ----
  function renderQuickAddPills() {
    const catWrap = document.getElementById('qaCategoryPills');
    catWrap.innerHTML = Store.CATEGORIES.map((cat) => {
      const active = cat.name === selectedCategory;
      return `<button type="button" role="radio" aria-checked="${active}"
        data-select-category="${esc(cat.name)}"
        style="--pill-color:${cat.color};--pill-bg:${cat.bgLight};--pill-bg-dark:${cat.bgDark};--pill-color-dark:${cat.colorDark}"
        class="pill-btn ${active ? 'active' : ''}">
        <i data-lucide="${cat.icon}" class="w-3.5 h-3.5 shrink-0"></i>
        <span>${esc(cat.name)}</span>
      </button>`;
    }).join('');

    const payWrap = document.getElementById('qaPaymentPills');
    payWrap.innerHTML = Store.PAYMENT_METHODS.map((pm) => {
      const active = pm.name === selectedPayment;
      return `<button type="button" role="radio" aria-checked="${active}"
        data-select-payment="${esc(pm.name)}"
        class="pill-btn ${active ? 'active' : ''}">
        <i data-lucide="${pm.icon}" class="w-3.5 h-3.5 shrink-0"></i>
        <span>${esc(pm.name)}</span>
      </button>`;
    }).join('');

    refreshIcons();
  }

  function updateCooldownButtonStyle() {
    const toggle = document.getElementById('qaCooldownToggle');
    const btn = document.getElementById('qaSubmitBtn');
    const label = document.getElementById('qaSubmitLabel');
    if (toggle.checked) {
      label.textContent = 'تأجيل 24 ساعة (انتظار)';
      btn.className =
        'w-full h-12 sm:h-[52px] rounded-xl bg-gradient-to-l from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 active:scale-[0.98] text-white font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 shadow-lg transition cursor-pointer';
    } else {
      label.textContent = 'تسجيل المصروف';
      btn.className =
        'w-full h-12 sm:h-[52px] rounded-xl bg-gradient-to-l from-brand-600 to-teal-600 hover:from-brand-700 hover:to-teal-700 active:scale-[0.98] text-white font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 shadow-glow transition cursor-pointer';
    }
  }

  function handleQuickAddSubmit(e) {
    e.preventDefault();
    const amountEl = document.getElementById('qaAmount');
    const dateEl = document.getElementById('qaDate');
    const noteEl = document.getElementById('qaNote');
    const cooldownEl = document.getElementById('qaCooldownToggle');

    const rawVal = amountEl.value.trim();
    const now = Date.now();
    // Guard against accidental double-Enter / duplicate submit firing on a just-cleared field
    if (!rawVal && now - lastQuickAddAt < 400) {
      return;
    }

    const amount = parseFloat(rawVal);
    if (!Number.isFinite(amount) || amount <= 0) {
      amountEl.focus();
      showToast('من فضلك أدخل مبلغاً صحيحاً أكبر من صفر', 'error');
      return;
    }
    lastQuickAddAt = now;

    const entry = {
      id: Store.uid(cooldownEl.checked ? 'wish' : 'tx'),
      amount: Math.round(amount * 100) / 100,
      category: selectedCategory,
      paymentMethod: selectedPayment,
      note: noteEl.value.trim(),
      date: dateEl.value || Store.getTodayISO(),
      createdAt: Date.now(),
    };

    if (cooldownEl.checked) {
      entry.parkedAt = Date.now();
      state.wishlist.unshift(entry);
      saveState();
      showToast(`تم تأجيل "${entry.note || entry.category}" (${fmt(entry.amount)}) لمدة 24 ساعة`, 'warning');
      cooldownEl.checked = false;
      updateCooldownButtonStyle();
    } else {
      state.expenses.unshift(entry);
      // If user logged an expense in a different month, sync active month if helpful? Keep current unless they look at it.
      saveState();
      showToast(`تم تسجيل ${fmt(entry.amount)} في ${entry.category} بنجاح`);
      fireWebhookIfEnabled(entry);
    }

    amountEl.value = '';
    noteEl.value = '';
    amountEl.focus();
    renderAll();
  }

  function shiftMonth(monthKey, delta) {
    const [y, m] = monthKey.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  // ---- Tab Navigation ----
  function switchTab(tabName) {
    activeTab = tabName;
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `tab-${tabName}`);
    });
    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });

    updateHeaderAndBadges();

    if (tabName === 'dashboard') {
      renderDashboard();
    } else if (tabName === 'budgets') {
      renderBudgets();
    } else if (tabName === 'recurring') {
      renderRecurring();
    } else if (tabName === 'transactions') {
      renderTransactions();
    } else if (tabName === 'wishlist') {
      renderWishlist();
    }
    refreshIcons();
  }

  // ---- Global Badges & Banners ----
  function updateHeaderAndBadges() {
    const cur = getCurrency();
    document.getElementById('currencySelect').value = cur;
    document.getElementById('qaCurrencyBadge').textContent = cur;
    document.querySelectorAll('.currency-unit').forEach((el) => {
      el.textContent = cur;
    });
    const monthLabel = Store.formatMonthLabel(activeMonth);
    document.querySelectorAll('.active-month-label').forEach((el) => {
      el.textContent = monthLabel;
    });
    document.getElementById('incomeMonthLabel').textContent = monthLabel;

    // Webhook active dot
    const dot = document.getElementById('webhookActiveDot');
    dot.classList.toggle('hidden', !(state.settings.webhookEnabled && state.settings.webhookUrl));

    // Onboarding banner when completely empty
    const isEmpty = state.expenses.length === 0 && state.wishlist.length === 0 && state.recurring.length === 0;
    document.getElementById('onboardingBanner').classList.toggle('hidden', !isEmpty);

    // Leak count badge
    const curExpenses = getMonthExpenses(activeMonth);
    const catTotals = Charts.sumByCategory(curExpenses);
    const leakedCats = Store.CATEGORIES.filter((cat) => {
      const cap = Number(state.budgets[cat.name]) || 0;
      return cap > 0 && (catTotals[cat.name] || 0) >= cap;
    });

    const leakBadge = document.getElementById('navLeakCount');
    const mobileLeakDot = document.getElementById('mobileLeakDot');
    if (leakedCats.length > 0) {
      leakBadge.textContent = leakedCats.length;
      leakBadge.classList.remove('hidden');
      leakBadge.classList.add('inline-flex');
      mobileLeakDot.classList.remove('hidden');
    } else {
      leakBadge.classList.add('hidden');
      leakBadge.classList.remove('inline-flex');
      mobileLeakDot.classList.add('hidden');
    }

    // Global Leak Alert Banner (hidden when already viewing the Budgets tab)
    const leakBanner = document.getElementById('globalLeakBanner');
    if (leakedCats.length > 0 && activeTab !== 'budgets') {
      const names = leakedCats.map((c) => c.name).join('، ');
      document.getElementById('globalLeakText').textContent =
        `تنبيه تسريب ميزانية: تجاوزت الحد الشهري في (${names}) خلال ${Store.formatMonthLabel(activeMonth)}.`;
      leakBanner.classList.remove('hidden');
    } else {
      leakBanner.classList.add('hidden');
    }

    // Wishlist count badge
    const wishBadge = document.getElementById('navWishlistCount');
    const mobileWishDot = document.getElementById('mobileWishlistDot');
    if (state.wishlist.length > 0) {
      wishBadge.textContent = state.wishlist.length;
      wishBadge.classList.remove('hidden');
      wishBadge.classList.add('inline-flex');
      mobileWishDot.classList.remove('hidden');
    } else {
      wishBadge.classList.add('hidden');
      wishBadge.classList.remove('inline-flex');
      mobileWishDot.classList.add('hidden');
    }

    // Saved by waiting pill
    const savedPill = document.getElementById('savedSummaryPill');
    if (state.savedTotal > 0) {
      document.getElementById('savedPillAmount').textContent = fmt(state.savedTotal);
      savedPill.classList.remove('hidden');
      savedPill.classList.add('inline-flex');
    } else {
      savedPill.classList.add('hidden');
      savedPill.classList.remove('inline-flex');
    }
  }

  // ---- Render: Dashboard ----
  function renderDashboard() {
    const curExpenses = getMonthExpenses(activeMonth);
    const prevKey = Store.getPreviousMonthKey(activeMonth);
    const prevExpenses = getMonthExpenses(prevKey);
    const income = getActiveIncome();
    const mom = Charts.computeMoM(curExpenses, prevExpenses);

    // Income input (avoid overwriting while user is actively typing in it)
    const incInput = document.getElementById('monthlyIncomeInput');
    if (document.activeElement !== incInput) {
      incInput.value = income > 0 ? income : '';
    }

    const totalSpent = mom.curSum;
    const balance = income - totalSpent;
    const burnRate = income > 0 ? Math.round((totalSpent / income) * 100) : 0;

    // KPI Cards
    document.getElementById('kpiIncome').textContent = fmt(income);
    document.getElementById('kpiSpent').textContent = fmt(totalSpent);

    // Overall MoM indicator on Spent card
    const momEl = document.getElementById('kpiSpentMom');
    if (mom.overallDeltaPct !== null) {
      const up = mom.overallDeltaPct > 0;
      const flat = mom.overallDeltaPct === 0;
      momEl.className = `text-[11px] font-bold mt-1.5 flex items-center gap-1 ${
        flat ? 'text-slate-400' : up ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
      }`;
      const sign = up ? '+' : '';
      momEl.innerHTML = flat
        ? 'نفس مستوى الشهر الماضي'
        : `<bdi dir="ltr">${sign}${mom.overallDeltaPct}%</bdi> عن الشهر الماضي`;
    } else {
      momEl.className = 'text-[11px] font-semibold text-slate-400 mt-1.5';
      momEl.textContent = `${curExpenses.length} عملية مسجلة`;
    }

    // Balance card
    const balEl = document.getElementById('kpiBalance');
    const balHint = document.getElementById('kpiBalanceHint');
    balEl.textContent = fmt(balance);
    if (income > 0 && balance < 0) {
      balEl.className = 'text-xl sm:text-2xl font-black tabular-nums text-rose-600 dark:text-rose-400 leading-none';
      balHint.textContent = 'تجاوزت دخلك الشهري!';
      balHint.className = 'text-[11px] font-bold text-rose-500 mt-1.5';
    } else {
      balEl.className = 'text-xl sm:text-2xl font-black tabular-nums text-slate-900 dark:text-white leading-none';
      balHint.textContent = income > 0 ? 'المتاح لباقي الشهر' : 'أدخل دخلك لحساب المتبقي';
      balHint.className = 'text-[11px] font-semibold text-slate-400 mt-1.5';
    }

    // Burn Rate card
    document.getElementById('kpiBurnRate').textContent = income > 0 ? `${burnRate}%` : '—';
    const burnBar = document.getElementById('kpiBurnBar');
    const burnBadge = document.getElementById('kpiBurnBadge');
    burnBar.style.width = `${Math.min(100, Math.max(0, burnRate))}%`;
    if (income <= 0) {
      burnBar.className = 'h-full rounded-full bg-slate-300 dark:bg-slate-600 transition-all duration-500';
      burnBadge.textContent = 'بدون دخل';
      burnBadge.className = 'text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400';
    } else if (burnRate >= 100) {
      burnBar.className = 'h-full rounded-full bg-rose-500 transition-all duration-500';
      burnBadge.textContent = 'خطر';
      burnBadge.className = 'text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-900/60 dark:text-rose-300';
    } else if (burnRate >= 75) {
      burnBar.className = 'h-full rounded-full bg-amber-500 transition-all duration-500';
      burnBadge.textContent = 'انتبه';
      burnBadge.className = 'text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300';
    } else {
      burnBar.className = 'h-full rounded-full bg-emerald-500 transition-all duration-500';
      burnBadge.textContent = 'آمن';
      burnBadge.className = 'text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300';
    }

    // Category Breakdown Chart
    Charts.renderCategoryChart({
      canvasId: 'categoryChart',
      emptyId: 'chartEmptyState',
      type: chartType,
      categoryTotals: mom.curTotals,
      currency: getCurrency(),
    });

    // Month-over-Month Category Insights
    document.getElementById('momSubtitle').textContent = `مقارنة ${Store.formatMonthLabel(activeMonth)} بـ ${Store.formatMonthLabel(prevKey)}`;
    const momList = document.getElementById('momCategoryList');
    const activeMoM = mom.categories.filter((c) => c.current > 0 || c.previous > 0);
    if (activeMoM.length === 0) {
      momList.innerHTML = `<div class="py-10 text-center text-xs font-bold text-slate-400">ستظهر مقارنة التصنيفات بالشهر الماضي بمجرد تسجيل مصاريف.</div>`;
    } else {
      momList.innerHTML = activeMoM
        .map((c) => {
          let badge = `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500">لا يوجد سجل سابق</span>`;
          if (c.previous > 0 && c.deltaPct !== null) {
            if (c.deltaPct > 0) {
              badge = `<span class="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 tabular-nums"><bdi dir="ltr">+${c.deltaPct}%</bdi> عن الشهر الماضي</span>`;
            } else if (c.deltaPct < 0) {
              badge = `<span class="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 tabular-nums"><bdi dir="ltr">${c.deltaPct}%</bdi> عن الشهر الماضي</span>`;
            } else {
              badge = `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">مطابق للشهر الماضي</span>`;
            }
          } else if (c.previous === 0 && c.current > 0) {
            badge = `<span class="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">مصروف جديد</span>`;
          }

          return `<div class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/55 border border-slate-100 dark:border-slate-800">
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style="background:${c.bgLight};color:${c.color}">
                <i data-lucide="${c.icon}" class="w-4 h-4"></i>
              </span>
              <div class="min-w-0">
                <p class="text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-100 truncate">${esc(c.name)}</p>
                <p class="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">السابق: ${fmt(c.previous)}</p>
              </div>
            </div>
            <div class="text-end shrink-0 space-y-1">
              <p class="text-xs sm:text-sm font-black tabular-nums text-slate-900 dark:text-white">${fmt(c.current)}</p>
              ${badge}
            </div>
          </div>`;
        })
        .join('');
    }

    // Recent Transactions Preview (top 5)
    const recentEl = document.getElementById('recentTransactionsList');
    const recent = [...curExpenses]
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0))
      .slice(0, 5);

    if (recent.length === 0) {
      recentEl.innerHTML = `<p class="py-8 text-center text-xs font-bold text-slate-400">لا توجد عمليات مسجلة في ${Store.formatMonthLabel(activeMonth)}</p>`;
    } else {
      recentEl.innerHTML = recent
        .map((tx) => {
          const cat = Store.getCategoryMeta(tx.category);
          return `<div class="py-3 flex items-center justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <span class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style="background:${cat.bgLight};color:${cat.color}">
                <i data-lucide="${cat.icon}" class="w-4 h-4"></i>
              </span>
              <div class="min-w-0">
                <p class="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">${esc(tx.note || tx.category)}</p>
                <p class="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                  <span>${esc(tx.category)}</span>
                  <span>•</span>
                  <span>${esc(tx.paymentMethod)}</span>
                  <span>•</span>
                  <span class="tabular-nums">${esc(tx.date)}</span>
                </p>
              </div>
            </div>
            <p class="text-sm font-black tabular-nums text-slate-900 dark:text-white shrink-0">${fmt(tx.amount)}</p>
          </div>`;
        })
        .join('');
    }

    refreshIcons();
  }

  // ---- Render: Budgets & Leak Alerts ----
  function renderBudgets() {
    const curExpenses = getMonthExpenses(activeMonth);
    const catTotals = Charts.sumByCategory(curExpenses);
    let totalCap = 0;

    const grid = document.getElementById('budgetsGrid');
    grid.innerHTML = Store.CATEGORIES.map((cat) => {
      const cap = Number(state.budgets[cat.name]) || 0;
      totalCap += cap;
      const spent = catTotals[cat.name] || 0;
      const pct = cap > 0 ? Math.round((spent / cap) * 100) : 0;
      const diff = cap - spent;

      let barColor = 'bg-emerald-500';
      let statusBadge = `<span class="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300">آمن (${pct}%)</span>`;
      let borderClass = '';

      if (cap <= 0) {
        barColor = 'bg-slate-300 dark:bg-slate-600';
        statusBadge = `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">غير محدد</span>`;
      } else if (pct >= 100) {
        barColor = 'bg-rose-500';
        borderClass = 'ring-2 ring-rose-500/40 border-rose-300 dark:border-rose-800';
        statusBadge = `<span class="inline-flex items-center gap-1 text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-rose-600 text-white animate-pulse">
          <i data-lucide="alert-triangle" class="w-3 h-3"></i>
          <span>تسريب ميزانية (${pct}%)</span>
        </span>`;
      } else if (pct >= 75) {
        barColor = 'bg-amber-500';
        borderClass = 'border-amber-300 dark:border-amber-800/80';
        statusBadge = `<span class="inline-flex items-center gap-1 text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300">
          <i data-lucide="alert-circle" class="w-3 h-3"></i>
          <span>اقترب من الحد (${pct}%)</span>
        </span>`;
      }

      return `<div class="card p-4 sm:p-5 space-y-3.5 ${borderClass}">
        <div class="flex items-start justify-between gap-2">
          <div class="flex items-center gap-2.5">
            <span class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style="background:${cat.bgLight};color:${cat.color}">
              <i data-lucide="${cat.icon}" class="w-5 h-5"></i>
            </span>
            <div>
              <h3 class="text-sm font-extrabold text-slate-900 dark:text-white">${esc(cat.name)}</h3>
              <p class="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">المصروف: ${fmt(spent)}</p>
            </div>
          </div>
          ${statusBadge}
        </div>

        <div class="space-y-1.5">
          <div class="w-full h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div class="h-full rounded-full ${barColor} transition-all duration-500" style="width:${Math.min(100, Math.max(0, cap > 0 ? pct : 0))}%"></div>
          </div>
          <div class="flex items-center justify-between text-xs font-bold">
            <span class="${diff < 0 && cap > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'} tabular-nums">
              ${cap > 0 ? (diff >= 0 ? `متبقي ${fmt(diff)}` : `تجاوز بمقدار ${fmt(Math.abs(diff))}`) : 'حدد سقفاً شهرياً للتنبيه'}
            </span>
            <span class="text-slate-400 tabular-nums">${cap > 0 ? `${pct}%` : '—'}</span>
          </div>
        </div>

        <div class="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <label class="text-xs font-bold text-slate-500 dark:text-slate-400">الحد الشهري:</label>
          <div class="flex items-center gap-1.5">
            <input type="number" min="0" step="50" value="${cap}" data-budget-input="${esc(cat.name)}"
              class="w-28 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-sm font-black tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-brand-500 text-center" />
            <span class="text-xs font-bold text-slate-400">${esc(getCurrency())}</span>
          </div>
        </div>
      </div>`;
    }).join('');

    document.getElementById('totalBudgetCap').textContent = fmt(totalCap);
    refreshIcons();
  }

  // ---- Render: Recurring & Subscriptions ----
  function isRecurringPaidThisMonth(rec) {
    return state.expenses.some(
      (tx) =>
        Store.getMonthKey(tx.date) === activeMonth &&
        (tx.recurringId === rec.id || (tx.note && tx.note === rec.name && Math.abs(Number(tx.amount) - Number(rec.amount)) < 0.01))
    );
  }

  function logRecurringItem(rec) {
    const [y, m] = activeMonth.split('-').map(Number);
    const maxDay = new Date(y, m, 0).getDate();
    const day = Math.min(Math.max(1, Number(rec.billingDay) || 1), maxDay);
    const dateStr = `${activeMonth}-${String(day).padStart(2, '0')}`;

    const tx = {
      id: Store.uid('tx'),
      amount: Number(rec.amount),
      category: rec.category,
      paymentMethod: rec.paymentMethod || 'كارت بنكي',
      note: rec.name,
      date: dateStr,
      recurringId: rec.id,
      createdAt: Date.now(),
    };
    state.expenses.unshift(tx);
    saveState();
    fireWebhookIfEnabled(tx);
    return tx;
  }

  function renderRecurring() {
    const select = document.getElementById('recCategory');
    if (select.options.length === 0) {
      select.innerHTML = Store.CATEGORIES.map(
        (c) => `<option value="${esc(c.name)}" ${c.name === 'اشتراكات' ? 'selected' : ''}>${esc(c.name)}</option>`
      ).join('');
    }

    const monthlyTotal = state.recurring.reduce((s, r) => s + Number(r.amount || 0), 0);
    const paidCount = state.recurring.filter(isRecurringPaidThisMonth).length;

    document.getElementById('recurringMonthlyTotal').textContent = fmt(monthlyTotal);
    document.getElementById('recurringAnnualTotal').textContent = fmt(monthlyTotal * 12);
    document.getElementById('recurringPaidStatus').textContent = `${paidCount} / ${state.recurring.length} مسجل`;

    const dueBtn = document.getElementById('logAllDueRecurringBtn');
    dueBtn.disabled = paidCount >= state.recurring.length || state.recurring.length === 0;
    dueBtn.classList.toggle('opacity-50', dueBtn.disabled);

    const list = document.getElementById('recurringList');
    if (state.recurring.length === 0) {
      list.innerHTML = `<div class="card md:col-span-2 py-12 px-4 text-center">
        <div class="w-12 h-12 rounded-2xl bg-violet-100 dark:bg-violet-950 text-violet-500 flex items-center justify-center mx-auto mb-3">
          <i data-lucide="repeat" class="w-6 h-6"></i>
        </div>
        <p class="text-sm font-bold text-slate-600 dark:text-slate-300">لا توجد اشتراكات أو فواتير ثابتة بعد</p>
        <p class="text-xs text-slate-400 mt-1">أضف اشتراكاتك الشهرية لحساب التكلفة السنوية وتسجيلها بضغطة واحدة</p>
      </div>`;
    } else {
      list.innerHTML = [...state.recurring]
        .sort((a, b) => (Number(a.billingDay) || 1) - (Number(b.billingDay) || 1))
        .map((rec) => {
          const cat = Store.getCategoryMeta(rec.category);
          const paid = isRecurringPaidThisMonth(rec);
          return `<div class="card p-4 flex flex-col justify-between gap-3.5">
            <div class="flex items-start justify-between gap-2">
              <div class="flex items-center gap-3 min-w-0">
                <span class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style="background:${cat.bgLight};color:${cat.color}">
                  <i data-lucide="${cat.icon}" class="w-5 h-5"></i>
                </span>
                <div class="min-w-0">
                  <h3 class="text-sm font-extrabold text-slate-900 dark:text-white truncate">${esc(rec.name)}</h3>
                  <p class="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    ${esc(rec.category)} • يوم ${esc(rec.billingDay)} من كل شهر
                  </p>
                </div>
              </div>
              <div class="text-end shrink-0">
                <p class="text-base font-black tabular-nums text-slate-900 dark:text-white">${fmt(rec.amount)}</p>
                <p class="text-[10px] font-bold text-slate-400 tabular-nums">${fmt(rec.amount * 12)} / سنة</p>
              </div>
            </div>

            <div class="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              ${
                paid
                  ? `<span class="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-3 py-1.5 rounded-xl">
                      <i data-lucide="check-circle-2" class="w-4 h-4"></i>
                      <span>مسجل في ${Store.formatMonthLabel(activeMonth)}</span>
                    </span>`
                  : `<button type="button" data-log-recurring="${esc(rec.id)}" class="btn-primary text-xs py-1.5 px-3">
                      <i data-lucide="zap" class="w-3.5 h-3.5"></i>
                      <span>تسجيل كدفعة هذا الشهر</span>
                    </button>`
              }
              <button type="button" data-delete-recurring="${esc(rec.id)}" title="حذف الاشتراك"
                class="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition cursor-pointer">
                <i data-lucide="trash-2" class="w-4 h-4"></i>
              </button>
            </div>
          </div>`;
        })
        .join('');
    }
    refreshIcons();
  }

  // ---- Render: Searchable Transaction Log ----
  function populateTransactionFilters() {
    const monthSelect = document.getElementById('txFilterMonth');
    const prevMonthVal = monthSelect.value;
    const months = new Set([activeMonth]);
    state.expenses.forEach((tx) => {
      if (tx.date) months.add(Store.getMonthKey(tx.date));
    });
    const sortedMonths = [...months].sort().reverse();
    monthSelect.innerHTML =
      `<option value="all">كل الشهور</option>` +
      sortedMonths.map((m) => `<option value="${m}">${Store.formatMonthLabel(m)}</option>`).join('');
    monthSelect.value = [...monthSelect.options].some((o) => o.value === prevMonthVal) ? prevMonthVal : 'all';

    const catSelect = document.getElementById('txFilterCategory');
    if (catSelect.options.length <= 1) {
      catSelect.innerHTML =
        `<option value="all">كل التصنيفات</option>` +
        Store.CATEGORIES.map((c) => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('');
    }

    const paySelect = document.getElementById('txFilterPayment');
    if (paySelect.options.length <= 1) {
      paySelect.innerHTML =
        `<option value="all">كل طرق الدفع</option>` +
        Store.PAYMENT_METHODS.map((p) => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join('');
    }
  }

  function renderTransactions() {
    populateTransactionFilters();

    const search = document.getElementById('txSearch').value.trim().toLowerCase();
    const filterMonth = document.getElementById('txFilterMonth').value;
    const filterCat = document.getElementById('txFilterCategory').value;
    const filterPay = document.getElementById('txFilterPayment').value;
    const sortBy = document.getElementById('txSort').value;

    let rows = state.expenses.filter((tx) => {
      if (filterMonth !== 'all' && Store.getMonthKey(tx.date) !== filterMonth) return false;
      if (filterCat !== 'all' && tx.category !== filterCat) return false;
      if (filterPay !== 'all' && tx.paymentMethod !== filterPay) return false;
      if (search) {
        const hay = `${tx.note || ''} ${tx.category || ''} ${tx.paymentMethod || ''} ${tx.date || ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    rows.sort((a, b) => {
      if (sortBy === 'highest') return Number(b.amount) - Number(a.amount);
      if (sortBy === 'lowest') return Number(a.amount) - Number(b.amount);
      if (sortBy === 'oldest') return (a.date || '').localeCompare(b.date || '') || (a.createdAt || 0) - (b.createdAt || 0);
      return (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0);
    });

    const total = rows.reduce((s, tx) => s + Number(tx.amount || 0), 0);
    document.getElementById('txFilteredCount').textContent = rows.length;
    document.getElementById('txFilteredTotal').textContent = fmt(total);

    const tbody = document.getElementById('transactionsTableBody');
    const emptyEl = document.getElementById('txEmptyState');

    if (rows.length === 0) {
      tbody.innerHTML = '';
      emptyEl.classList.remove('hidden');
    } else {
      emptyEl.classList.add('hidden');
      tbody.innerHTML = rows
        .map((tx) => {
          if (editingTxId === tx.id) {
            return `<tr class="bg-brand-50/60 dark:bg-brand-950/30">
              <td class="py-2.5 px-3"><input data-edit="date" type="date" value="${esc(tx.date)}" class="input-field h-9 text-xs tabular-nums min-w-[125px]" /></td>
              <td class="py-2.5 px-3">
                <select data-edit="category" class="input-field h-9 text-xs min-w-[130px]">
                  ${Store.CATEGORIES.map((c) => `<option value="${esc(c.name)}" ${c.name === tx.category ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
                </select>
              </td>
              <td class="py-2.5 px-3"><input data-edit="note" type="text" value="${esc(tx.note || '')}" placeholder="ملاحظة" class="input-field h-9 text-xs min-w-[140px]" /></td>
              <td class="py-2.5 px-3">
                <select data-edit="paymentMethod" class="input-field h-9 text-xs min-w-[120px]">
                  ${Store.PAYMENT_METHODS.map((p) => `<option value="${esc(p.name)}" ${p.name === tx.paymentMethod ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
                </select>
              </td>
              <td class="py-2.5 px-3"><input data-edit="amount" type="number" step="0.01" min="0.01" value="${Number(tx.amount)}" class="input-field h-9 text-xs font-black tabular-nums min-w-[90px]" /></td>
              <td class="py-2.5 px-3 text-end whitespace-nowrap">
                <button type="button" data-save-edit="${esc(tx.id)}" class="p-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer" title="حفظ">
                  <i data-lucide="check" class="w-4 h-4"></i>
                </button>
                <button type="button" data-cancel-edit class="p-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-300 ms-1 cursor-pointer" title="إلغاء">
                  <i data-lucide="x" class="w-4 h-4"></i>
                </button>
              </td>
            </tr>`;
          }

          const cat = Store.getCategoryMeta(tx.category);
          return `<tr class="hover:bg-slate-50/90 dark:hover:bg-slate-800/45 transition">
            <td class="py-3 px-4 text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">${esc(tx.date)}</td>
            <td class="py-3 px-4 whitespace-nowrap">
              <span class="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full" style="background:${cat.bgLight};color:${cat.color}">
                <i data-lucide="${cat.icon}" class="w-3.5 h-3.5"></i>
                <span>${esc(tx.category)}</span>
              </span>
            </td>
            <td class="py-3 px-4 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 max-w-[240px] truncate">${esc(tx.note || '—')}</td>
            <td class="py-3 px-4 text-xs font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap">${esc(tx.paymentMethod)}</td>
            <td class="py-3 px-4 text-sm font-black tabular-nums text-slate-900 dark:text-white whitespace-nowrap">${fmt(tx.amount)}</td>
            <td class="py-3 px-4 text-end whitespace-nowrap">
              <button type="button" data-edit-tx="${esc(tx.id)}" title="تعديل" class="p-1.5 rounded-lg text-slate-400 hover:text-brand-600 hover:bg-brand-50 dark:hover:bg-brand-950/50 transition cursor-pointer">
                <i data-lucide="pencil" class="w-4 h-4"></i>
              </button>
              <button type="button" data-delete-tx="${esc(tx.id)}" title="حذف" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition ms-0.5 cursor-pointer">
                <i data-lucide="trash-2" class="w-4 h-4"></i>
              </button>
            </td>
          </tr>`;
        })
        .join('');
    }
    refreshIcons();
  }

  // ---- Render: 24h Cooling-Off Wishlist ----
  function renderWishlist() {
    document.getElementById('wishlistSavedTotal').textContent = fmt(state.savedTotal);
    const grid = document.getElementById('wishlistGrid');

    if (state.wishlist.length === 0) {
      grid.innerHTML = `<div class="card md:col-span-2 py-12 px-4 text-center">
        <div class="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-950 text-amber-500 flex items-center justify-center mx-auto mb-3">
          <i data-lucide="hourglass" class="w-6 h-6"></i>
        </div>
        <p class="text-sm font-bold text-slate-600 dark:text-slate-300">لا توجد مشتريات مؤجلة حالياً</p>
        <p class="text-xs text-slate-400 mt-1">فعّل خيار "مؤجل 24 ساعة" في شريط الإضافة السريعة قبل أي شراء عفوي</p>
      </div>`;
    } else {
      const DAY_MS = 24 * 3600 * 1000;
      const now = Date.now();
      grid.innerHTML = state.wishlist
        .map((item) => {
          const cat = Store.getCategoryMeta(item.category);
          const elapsed = Math.max(0, now - (item.parkedAt || item.createdAt || now));
          const progress = Math.min(100, Math.round((elapsed / DAY_MS) * 100));
          const remainingMs = DAY_MS - elapsed;
          const ready = remainingMs <= 0;

          let timeText = 'انتهت الـ 24 ساعة — قرر الآن!';
          if (!ready) {
            const hrs = Math.floor(remainingMs / 3600000);
            const mins = Math.floor((remainingMs % 3600000) / 60000);
            timeText = `متبقي ${hrs} ساعة و ${mins} دقيقة`;
          }

          return `<div class="card p-4 space-y-3.5 ${ready ? 'border-emerald-300 dark:border-emerald-800' : 'border-amber-200 dark:border-amber-900/60'}">
            <div class="flex items-start justify-between gap-2">
              <div class="flex items-center gap-3 min-w-0">
                <span class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style="background:${cat.bgLight};color:${cat.color}">
                  <i data-lucide="${cat.icon}" class="w-5 h-5"></i>
                </span>
                <div class="min-w-0">
                  <h3 class="text-sm font-extrabold text-slate-900 dark:text-white truncate">${esc(item.note || item.category)}</h3>
                  <p class="text-[11px] font-semibold text-slate-500 dark:text-slate-400">${esc(item.category)} • ${esc(item.paymentMethod)}</p>
                </div>
              </div>
              <p class="text-base font-black tabular-nums text-slate-900 dark:text-white shrink-0">${fmt(item.amount)}</p>
            </div>

            <div class="space-y-1.5">
              <div class="flex items-center justify-between text-[11px] font-bold">
                <span class="${ready ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'} flex items-center gap-1">
                  <i data-lucide="${ready ? 'check-circle' : 'clock'}" class="w-3.5 h-3.5"></i>
                  <span>${timeText}</span>
                </span>
                <span class="text-slate-400 tabular-nums">${progress}%</span>
              </div>
              <div class="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div class="h-full rounded-full ${ready ? 'bg-emerald-500' : 'bg-amber-500'} transition-all" style="width:${progress}%"></div>
              </div>
            </div>

            <div class="grid grid-cols-2 gap-2 pt-1">
              <button type="button" data-save-wish="${esc(item.id)}"
                class="btn-primary text-xs py-2 px-2.5">
                <i data-lucide="piggy-bank" class="w-4 h-4"></i>
                <span>إلغاء وتوفير المبلغ</span>
              </button>
              <button type="button" data-convert-wish="${esc(item.id)}"
                class="btn-secondary text-xs py-2 px-2.5">
                <i data-lucide="shopping-cart" class="w-4 h-4"></i>
                <span>تحويل لمصروف فعلي</span>
              </button>
            </div>
          </div>`;
        })
        .join('');
    }
    refreshIcons();
  }

  function renderAll() {
    updateHeaderAndBadges();
    renderQuickAddPills();
    renderDashboard();
    if (activeTab === 'budgets') renderBudgets();
    if (activeTab === 'recurring') renderRecurring();
    if (activeTab === 'transactions') renderTransactions();
    if (activeTab === 'wishlist') renderWishlist();
  }

  // ---- Settings Drawer ----
  function openSettings() {
    const modal = document.getElementById('settingsModal');
    document.getElementById('webhookUrlInput').value = state.settings.webhookUrl || '';
    document.getElementById('webhookEnabledToggle').checked = Boolean(state.settings.webhookEnabled);
    document.getElementById('webhookStatusMsg').classList.add('hidden');
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(() => modal.classList.add('open'));
    refreshIcons();
  }

  function closeSettings() {
    const modal = document.getElementById('settingsModal');
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    setTimeout(() => modal.classList.add('hidden'), 220);
  }

  function setWebhookStatus(message, ok) {
    const el = document.getElementById('webhookStatusMsg');
    el.textContent = message;
    el.className = ok
      ? 'text-xs font-bold rounded-xl px-3 py-2.5 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
      : 'text-xs font-bold rounded-xl px-3 py-2.5 bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800';
  }

  // ---- Demo / Reset / Export / Import Actions ----
  function handleGlobalAction(action) {
    if (action === 'load-demo') {
      const doLoad = () => {
        state = Store.loadDemo(state.settings);
        activeMonth = Store.getMonthKey(Store.getTodayISO());
        editingTxId = null;
        renderAll();
        showToast('تم تحميل البيانات التجريبية بنجاح!');
      };
      if (state.expenses.length > 0) {
        openConfirm({
          title: 'تحميل بيانات تجريبية؟',
          message: 'سيتم استبدال البيانات الحالية ببيانات تجريبية لشهرين لاختبار الرسوم البيانية وتنبيهات التسريب.',
          confirmText: 'تحميل البيانات',
          danger: false,
          onConfirm: doLoad,
        });
      } else {
        doLoad();
      }
    } else if (action === 'reset-all') {
      openConfirm({
        title: 'مسح كل البيانات نهائياً؟',
        message: 'سيتم حذف جميع المصاريف والميزانيات والاشتراكات وقائمة الانتظار من هذا الجهاز ولا يمكن التراجع.',
        confirmText: 'نعم، امسح الكل',
        danger: true,
        onConfirm: () => {
          const keepTheme = state.settings.theme;
          const keepCurrency = state.settings.currency;
          state = Store.reset();
          state.settings.theme = keepTheme;
          state.settings.currency = keepCurrency;
          saveState();
          editingTxId = null;
          renderAll();
          showToast('تم مسح جميع البيانات بنجاح', 'info');
        },
      });
    } else if (action === 'export-csv') {
      if (state.expenses.length === 0) {
        showToast('لا توجد مصاريف لتصديرها', 'warning');
        return;
      }
      Store.exportCSV(state.expenses, getCurrency());
      showToast('تم تصدير ملف CSV متوافق مع Excel بالعربية');
    } else if (action === 'export-json') {
      Store.exportJSON(state);
      showToast('تم تحميل النسخة الاحتياطية (JSON)');
    }
  }

  // ---- Wire Events ----
  function bindEvents() {
    // Quick-Add submit
    document.getElementById('quickAddForm').addEventListener('submit', handleQuickAddSubmit);
    document.getElementById('qaCooldownToggle').addEventListener('change', updateCooldownButtonStyle);

    // Quick-Add category & payment pills (delegated)
    document.getElementById('qaCategoryPills').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-select-category]');
      if (!btn) return;
      selectedCategory = btn.dataset.selectCategory;
      renderQuickAddPills();
    });

    document.getElementById('qaPaymentPills').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-select-payment]');
      if (!btn) return;
      selectedPayment = btn.dataset.selectPayment;
      renderQuickAddPills();
    });

    // Month prev/next arrows & Currency & Theme
    document.querySelectorAll('[data-month-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const delta = parseInt(btn.dataset.monthStep, 10) || 0;
        activeMonth = shiftMonth(activeMonth, delta);
        renderAll();
      });
    });

    document.getElementById('currencySelect').addEventListener('change', (e) => {
      state.settings.currency = e.target.value;
      saveState();
      renderAll();
    });

    document.getElementById('themeToggleBtn').addEventListener('click', toggleTheme);

    // Editable Monthly Income (live update!)
    document.getElementById('monthlyIncomeInput').addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      const clean = Number.isFinite(val) && val >= 0 ? val : 0;
      state.incomes[activeMonth] = clean;
      state.defaultIncome = clean;
      saveState();
      renderDashboard();
    });

    // Chart Type Toggle
    document.querySelectorAll('[data-chart-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        chartType = btn.dataset.chartType;
        document.querySelectorAll('[data-chart-type]').forEach((b) =>
          b.classList.toggle('active', b.dataset.chartType === chartType)
        );
        renderDashboard();
      });
    });

    // Tab switching
    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });
    document.addEventListener('click', (e) => {
      const goto = e.target.closest('[data-goto-tab]');
      if (goto) {
        switchTab(goto.dataset.gotoTab);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      const act = e.target.closest('[data-action]');
      if (act) {
        handleGlobalAction(act.dataset.action);
      }
      const closeModalBtn = e.target.closest('[data-close-modal]');
      if (closeModalBtn && closeModalBtn.dataset.closeModal === 'settingsModal') {
        closeSettings();
      }
    });

    // Mobile Quick-Add FAB
    document.getElementById('mobileQuickAddFab').addEventListener('click', () => {
      const section = document.getElementById('quickAddSection');
      section.scrollIntoView({ behavior: 'smooth', block: 'center' });
      section.classList.remove('pulse-focus');
      void section.offsetWidth;
      section.classList.add('pulse-focus');
      setTimeout(() => document.getElementById('qaAmount').focus(), 260);
    });

    // Budgets inline edit (delegated)
    document.getElementById('budgetsGrid').addEventListener('change', (e) => {
      const input = e.target.closest('[data-budget-input]');
      if (!input) return;
      const catName = input.dataset.budgetInput;
      const val = parseFloat(input.value);
      state.budgets[catName] = Number.isFinite(val) && val >= 0 ? val : 0;
      saveState();
      updateHeaderAndBadges();
      renderBudgets();
      showToast(`تم تحديث حد "${catName}" إلى ${fmt(state.budgets[catName])}`, 'info');
    });

    // Recurring Form
    document.getElementById('recurringForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('recName').value.trim();
      const amount = parseFloat(document.getElementById('recAmount').value);
      const billingDay = Math.min(31, Math.max(1, parseInt(document.getElementById('recDay').value, 10) || 1));
      const category = document.getElementById('recCategory').value;
      if (!name || !Number.isFinite(amount) || amount <= 0) return;

      state.recurring.push({
        id: Store.uid('rec'),
        name,
        amount: Math.round(amount * 100) / 100,
        billingDay,
        category,
        paymentMethod: 'كارت بنكي',
      });
      saveState();
      e.target.reset();
      document.getElementById('recDay').value = '1';
      renderAll();
      showToast(`تمت إضافة "${name}" للاشتراكات الثابتة`);
    });

    // Recurring Actions (log / delete)
    document.getElementById('recurringList').addEventListener('click', (e) => {
      const logBtn = e.target.closest('[data-log-recurring]');
      if (logBtn) {
        const rec = state.recurring.find((r) => r.id === logBtn.dataset.logRecurring);
        if (!rec) return;
        logRecurringItem(rec);
        renderAll();
        showToast(`تم تسجيل "${rec.name}" (${fmt(rec.amount)}) في مصاريف ${Store.formatMonthLabel(activeMonth)}`);
        return;
      }

      const delBtn = e.target.closest('[data-delete-recurring]');
      if (delBtn) {
        const rec = state.recurring.find((r) => r.id === delBtn.dataset.deleteRecurring);
        if (!rec) return;
        openConfirm({
          title: 'حذف الاشتراك؟',
          message: `هل تريد حذف "${rec.name}" من قائمة المصاريف الثابتة؟ (لن تُحذف الدفعات المسجلة سابقاً)`,
          confirmText: 'حذف',
          danger: true,
          onConfirm: () => {
            state.recurring = state.recurring.filter((r) => r.id !== rec.id);
            saveState();
            renderAll();
            showToast('تم حذف الاشتراك', 'info');
          },
        });
      }
    });

    document.getElementById('logAllDueRecurringBtn').addEventListener('click', () => {
      const due = state.recurring.filter((r) => !isRecurringPaidThisMonth(r));
      if (due.length === 0) return;
      due.forEach(logRecurringItem);
      renderAll();
      showToast(`تم تسجيل ${due.length} اشتراكات في مصاريف ${Store.formatMonthLabel(activeMonth)}`);
    });

    // Transaction Log filters
    ['txSearch', 'txFilterMonth', 'txFilterCategory', 'txFilterPayment', 'txSort'].forEach((id) => {
      const el = document.getElementById(id);
      el.addEventListener(id === 'txSearch' ? 'input' : 'change', renderTransactions);
    });

    // Transaction Log inline edit & delete
    document.getElementById('transactionsTableBody').addEventListener('click', (e) => {
      const editBtn = e.target.closest('[data-edit-tx]');
      if (editBtn) {
        editingTxId = editBtn.dataset.editTx;
        renderTransactions();
        return;
      }
      const cancelBtn = e.target.closest('[data-cancel-edit]');
      if (cancelBtn) {
        editingTxId = null;
        renderTransactions();
        return;
      }
      const saveBtn = e.target.closest('[data-save-edit]');
      if (saveBtn) {
        const id = saveBtn.dataset.saveEdit;
        const row = saveBtn.closest('tr');
        const amount = parseFloat(row.querySelector('[data-edit="amount"]').value);
        if (!Number.isFinite(amount) || amount <= 0) {
          showToast('المبلغ غير صحيح', 'error');
          return;
        }
        const tx = state.expenses.find((item) => item.id === id);
        if (tx) {
          tx.date = row.querySelector('[data-edit="date"]').value || tx.date;
          tx.category = row.querySelector('[data-edit="category"]').value;
          tx.note = row.querySelector('[data-edit="note"]').value.trim();
          tx.paymentMethod = row.querySelector('[data-edit="paymentMethod"]').value;
          tx.amount = Math.round(amount * 100) / 100;
          saveState();
        }
        editingTxId = null;
        renderAll();
        showToast('تم حفظ التعديلات بنجاح');
        return;
      }
      const delBtn = e.target.closest('[data-delete-tx]');
      if (delBtn) {
        const tx = state.expenses.find((item) => item.id === delBtn.dataset.deleteTx);
        if (!tx) return;
        openConfirm({
          title: 'حذف المصروف؟',
          message: `هل أنت متأكد من حذف "${tx.note || tx.category}" بقيمة ${fmt(tx.amount)}؟`,
          confirmText: 'حذف',
          danger: true,
          onConfirm: () => {
            state.expenses = state.expenses.filter((item) => item.id !== tx.id);
            saveState();
            renderAll();
            showToast('تم حذف العملية', 'info');
          },
        });
      }
    });

    // Wishlist actions
    document.getElementById('wishlistGrid').addEventListener('click', (e) => {
      const saveWishBtn = e.target.closest('[data-save-wish]');
      if (saveWishBtn) {
        const item = state.wishlist.find((w) => w.id === saveWishBtn.dataset.saveWish);
        if (!item) return;
        state.savedTotal = Math.round((state.savedTotal + Number(item.amount || 0)) * 100) / 100;
        state.wishlist = state.wishlist.filter((w) => w.id !== item.id);
        saveState();
        renderAll();
        showToast(`رائع! وفّرت ${fmt(item.amount)} بفضل قاعدة الـ 24 ساعة`);
        return;
      }

      const convertBtn = e.target.closest('[data-convert-wish]');
      if (convertBtn) {
        const item = state.wishlist.find((w) => w.id === convertBtn.dataset.convertWish);
        if (!item) return;
        const tx = {
          id: Store.uid('tx'),
          amount: Number(item.amount),
          category: item.category,
          paymentMethod: item.paymentMethod,
          note: item.note,
          date: Store.getTodayISO(),
          createdAt: Date.now(),
        };
        state.expenses.unshift(tx);
        state.wishlist = state.wishlist.filter((w) => w.id !== item.id);
        saveState();
        renderAll();
        showToast(`تم تسجيل "${tx.note || tx.category}" كمصروف فعلي`, 'info');
        fireWebhookIfEnabled(tx);
      }
    });

    // Settings Drawer
    document.getElementById('openSettingsBtn').addEventListener('click', openSettings);
    document.getElementById('saveWebhookBtn').addEventListener('click', () => {
      const url = document.getElementById('webhookUrlInput').value.trim();
      const enabled = document.getElementById('webhookEnabledToggle').checked;
      if (enabled && (!url || !/^https?:\/\//i.test(url))) {
        setWebhookStatus('يرجى إدخال رابط صحيح يبدأ بـ http:// أو https:// قبل التفعيل.', false);
        return;
      }
      state.settings.webhookUrl = url;
      state.settings.webhookEnabled = enabled;
      saveState();
      updateHeaderAndBadges();
      setWebhookStatus('تم حفظ إعدادات الـ Webhook بنجاح.', true);
    });

    document.getElementById('testWebhookBtn').addEventListener('click', async () => {
      const url = document.getElementById('webhookUrlInput').value.trim();
      if (!url) {
        setWebhookStatus('أدخل رابط الـ Webhook أولاً ثم اضغط اختبار.', false);
        return;
      }
      setWebhookStatus('جاري إرسال طلب اختباري...', true);
      try {
        await Store.postWebhook(url, {
          amount: 100,
          category: 'أكل ودليفري',
          paymentMethod: 'كاش',
          note: 'اختبار اتصال من مراقب المصاريف',
          date: Store.getTodayISO(),
        });
        setWebhookStatus('نجح الاتصال! تم استلام الطلب الاختباري بنجاح.', true);
      } catch (err) {
        setWebhookStatus(
          `تعذر الاتصال بالرابط (${err.message}). تأكد من الرابط ومن تفعيل CORS على الخادم أو n8n.`,
          false
        );
      }
    });

    // JSON Import
    document.getElementById('importJsonInput').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const imported = Store.parseImportedJSON(String(reader.result));
          openConfirm({
            title: 'استعادة النسخة الاحتياطية؟',
            message: `تم العثور على ${imported.expenses.length} مصروف و ${imported.recurring.length} اشتراك. هل تريد استبدال البيانات الحالية؟`,
            confirmText: 'استعادة الآن',
            danger: false,
            onConfirm: () => {
              state = imported;
              saveState();
              applyTheme();
              renderAll();
              closeSettings();
              showToast('تمت استعادة النسخة الاحتياطية بنجاح!');
            },
          });
        } catch (err) {
          showToast(err.message || 'تعذر قراءة ملف JSON', 'error');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    // Confirm Modal buttons
    document.getElementById('confirmCancelBtn').addEventListener('click', closeConfirm);
    document.querySelector('[data-close-confirm]').addEventListener('click', closeConfirm);
    document.getElementById('confirmAcceptBtn').addEventListener('click', () => {
      const cb = confirmCallback;
      closeConfirm();
      if (typeof cb === 'function') cb();
    });

    // Escape closes modals
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeConfirm();
        closeSettings();
        if (editingTxId) {
          editingTxId = null;
          renderTransactions();
        }
      }
    });
  }

  // ---- Init ----
  function init() {
    applyTheme();
    document.getElementById('qaDate').value = Store.getTodayISO();
    bindEvents();
    renderAll();

    // Show floating mobile Quick-Add FAB only when scrolled past Quick-Add section
    const fab = document.getElementById('mobileQuickAddFab');
    const qaSection = document.getElementById('quickAddSection');
    if (fab && qaSection && 'IntersectionObserver' in window) {
      const obs = new IntersectionObserver(
        (entries) => {
          const isVisible = entries[0].isIntersecting;
          fab.classList.toggle('opacity-0', isVisible);
          fab.classList.toggle('pointer-events-none', isVisible);
          fab.classList.toggle('translate-y-3', isVisible);
        },
        { threshold: 0.15 }
      );
      obs.observe(qaSection);
    }

    // Auto-focus amount input for instant < 5 second logging
    const amountInput = document.getElementById('qaAmount');
    if (amountInput) {
      setTimeout(() => amountInput.focus(), 120);
    }

    // Refresh wishlist timers once per minute
    setInterval(() => {
      if (activeTab === 'wishlist' && state.wishlist.length > 0) {
        renderWishlist();
      }
    }, 60000);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
