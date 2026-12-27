/* =====================================================================
   مراقب المصاريف — Data Layer & Persistence (localStorage Repository)
   ---------------------------------------------------------------------
   All storage reads/writes go through `ExpenseStore` so you can easily
   swap `localStorage` later for a REST API, Supabase, Firebase, or DB.
   ===================================================================== */

(function (window) {
  'use strict';

  const STORAGE_KEY = 'expense_tracker_ar_v1';

  const CATEGORIES = [
    {
      id: 'essentials',
      name: 'أساسيات وفواتير',
      icon: 'home',
      color: '#059669',
      bgLight: '#ecfdf5',
      bgDark: 'rgba(16, 185, 129, 0.2)',
      colorDark: '#6ee7b7',
      defaultBudget: 3500,
    },
    {
      id: 'transport',
      name: 'مواصلات',
      icon: 'car',
      color: '#2563eb',
      bgLight: '#eff6ff',
      bgDark: 'rgba(59, 130, 246, 0.2)',
      colorDark: '#93c5fd',
      defaultBudget: 1200,
    },
    {
      id: 'food',
      name: 'أكل ودليفري',
      icon: 'utensils',
      color: '#ea580c',
      bgLight: '#fff7ed',
      bgDark: 'rgba(249, 115, 22, 0.2)',
      colorDark: '#fdba74',
      defaultBudget: 2000,
    },
    {
      id: 'subscriptions',
      name: 'اشتراكات',
      icon: 'repeat',
      color: '#7c3aed',
      bgLight: '#f5f3ff',
      bgDark: 'rgba(139, 92, 246, 0.2)',
      colorDark: '#c4b5fd',
      defaultBudget: 800,
    },
    {
      id: 'shopping',
      name: 'كماليات ومشتريات',
      icon: 'shopping-bag',
      color: '#db2777',
      bgLight: '#fdf2f8',
      bgDark: 'rgba(236, 72, 153, 0.2)',
      colorDark: '#f9a8d4',
      defaultBudget: 1500,
    },
    {
      id: 'other',
      name: 'أخرى',
      icon: 'tag',
      color: '#475569',
      bgLight: '#f1f5f9',
      bgDark: 'rgba(148, 163, 184, 0.2)',
      colorDark: '#cbd5e1',
      defaultBudget: 700,
    },
  ];

  const PAYMENT_METHODS = [
    { id: 'cash', name: 'كاش', icon: 'banknote' },
    { id: 'wallet', name: 'محفظة إلكترونية', icon: 'smartphone' },
    { id: 'card', name: 'كارت بنكي', icon: 'credit-card' },
  ];

  const CURRENCIES = ['ج.م', 'ر.س', 'د.إ', '$'];

  const ARABIC_MONTHS = [
    'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
  ];

  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function getTodayISO() {
    const now = new Date();
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  }

  function getMonthKey(dateISO) {
    return (dateISO || getTodayISO()).slice(0, 7);
  }

  function getPreviousMonthKey(monthKey) {
    const [y, m] = monthKey.split('-').map(Number);
    const d = new Date(y, m - 2, 1);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  }

  function formatMonthLabel(monthKey) {
    if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return '';
    const [y, m] = monthKey.split('-').map(Number);
    return `${ARABIC_MONTHS[m - 1]} ${y}`;
  }

  function getCategoryMeta(categoryNameOrId) {
    return (
      CATEGORIES.find((c) => c.name === categoryNameOrId || c.id === categoryNameOrId) ||
      CATEGORIES[CATEGORIES.length - 1]
    );
  }

  function getPaymentMeta(methodName) {
    return PAYMENT_METHODS.find((p) => p.name === methodName) || PAYMENT_METHODS[0];
  }

  function defaultBudgets() {
    const map = {};
    CATEGORIES.forEach((c) => {
      map[c.name] = c.defaultBudget;
    });
    return map;
  }

  function createEmptyState() {
    return {
      version: 1,
      expenses: [],
      wishlist: [], // 24-hour cooling-off items
      recurring: [], // fixed monthly bills & subscriptions
      savedTotal: 0, // cumulative money saved by cancelling wishlist items
      incomes: {}, // { 'YYYY-MM': number }
      defaultIncome: 0,
      budgets: defaultBudgets(), // { categoryName: monthlyCap }
      settings: {
        currency: 'ج.م',
        theme: null, // 'light' | 'dark' | null (system)
        webhookUrl: '',
        webhookEnabled: false,
      },
    };
  }

  function buildDemoState() {
    const now = new Date();
    const curY = now.getFullYear();
    const curM = now.getMonth() + 1;
    const prevDate = new Date(curY, curM - 2, 1);
    const prevY = prevDate.getFullYear();
    const prevM = prevDate.getMonth() + 1;

    const maxDayCur = Math.max(1, now.getDate());
    const dCur = (day) => `${curY}-${pad2(curM)}-${pad2(Math.min(day, maxDayCur))}`;
    const dPrev = (day) => `${prevY}-${pad2(prevM)}-${pad2(Math.min(day, 28))}`;
    const curKey = `${curY}-${pad2(curM)}`;
    const prevKey = `${prevY}-${pad2(prevM)}`;

    const expenses = [
      // Current month — intentionally triggers:
      //  * أكل ودليفري ≥ 100% (تسريب ميزانية!) & higher than last month (+26% MoM)
      //  * كماليات ومشتريات 75%-99% (تحذير كهرماني)
      //  * أساسيات وفواتير < 75% (أخضر)
      { id: uid('tx'), amount: 2200, category: 'أساسيات وفواتير', paymentMethod: 'كارت بنكي', note: 'مقاضي البيت الشهرية', date: dCur(2), createdAt: Date.now() - 1000000 },
      { id: uid('tx'), amount: 420, category: 'أساسيات وفواتير', paymentMethod: 'محفظة إلكترونية', note: 'فاتورة الكهرباء والمياه', date: dCur(4), createdAt: Date.now() - 950000 },
      { id: uid('tx'), amount: 380, category: 'اشتراكات', paymentMethod: 'كارت بنكي', note: 'إنترنت منزلي (WE)', date: dCur(5), recurringId: 'rec_net', createdAt: Date.now() - 900000 },
      { id: uid('tx'), amount: 290, category: 'أكل ودليفري', paymentMethod: 'كارت بنكي', note: 'طلبات برجر مع الأصدقاء', date: dCur(6), createdAt: Date.now() - 850000 },
      { id: uid('tx'), amount: 145, category: 'مواصلات', paymentMethod: 'محفظة إلكترونية', note: 'أوبر للشغل ذهاب وعودة', date: dCur(7), createdAt: Date.now() - 800000 },
      { id: uid('tx'), amount: 185, category: 'أكل ودليفري', paymentMethod: 'كاش', note: 'غداء سريع + قهوة', date: dCur(9), createdAt: Date.now() - 750000 },
      { id: uid('tx'), amount: 650, category: 'كماليات ومشتريات', paymentMethod: 'كارت بنكي', note: 'تيشيرت رياضي', date: dCur(10), createdAt: Date.now() - 700000 },
      { id: uid('tx'), amount: 340, category: 'أكل ودليفري', paymentMethod: 'كارت بنكي', note: 'بيتزا دليفري بالليل', date: dCur(11), createdAt: Date.now() - 650000 },
      { id: uid('tx'), amount: 220, category: 'مواصلات', paymentMethod: 'كاش', note: 'تفويل بنزين / مواصلات أسبوعية', date: dCur(12), createdAt: Date.now() - 600000 },
      { id: uid('tx'), amount: 190, category: 'أكل ودليفري', paymentMethod: 'محفظة إلكترونية', note: 'فطور وكوفي شوب', date: dCur(14), createdAt: Date.now() - 550000 },
      { id: uid('tx'), amount: 580, category: 'كماليات ومشتريات', paymentMethod: 'كارت بنكي', note: 'سماعة بلوتوث وإكسسوارات موبايل', date: dCur(16), createdAt: Date.now() - 500000 },
      { id: uid('tx'), amount: 460, category: 'أكل ودليفري', paymentMethod: 'كارت بنكي', note: 'عشاء مشويات دليفري', date: dCur(18), createdAt: Date.now() - 450000 },
      { id: uid('tx'), amount: 160, category: 'مواصلات', paymentMethod: 'محفظة إلكترونية', note: 'مشاوير أوبر متفرقة', date: dCur(20), createdAt: Date.now() - 400000 },
      { id: uid('tx'), amount: 240, category: 'أخرى', paymentMethod: 'كاش', note: 'صيدلية ومستلزمات شخصية', date: dCur(21), createdAt: Date.now() - 350000 },
      { id: uid('tx'), amount: 360, category: 'أكل ودليفري', paymentMethod: 'كاش', note: 'سندوتشات وحلويات', date: dCur(23), createdAt: Date.now() - 300000 },
      { id: uid('tx'), amount: 310, category: 'أكل ودليفري', paymentMethod: 'كارت بنكي', note: 'طلب سوشي', date: dCur(25), createdAt: Date.now() - 250000 },
      { id: uid('tx'), amount: 180, category: 'مواصلات', paymentMethod: 'كاش', note: 'مترو وميكروباص', date: dCur(26), createdAt: Date.now() - 200000 },

      // Previous month (for rich Month-over-Month comparison)
      { id: uid('tx'), amount: 2450, category: 'أساسيات وفواتير', paymentMethod: 'كارت بنكي', note: 'مقاضي الشهر الماضي', date: dPrev(3), createdAt: Date.now() - 3000000 },
      { id: uid('tx'), amount: 480, category: 'أساسيات وفواتير', paymentMethod: 'محفظة إلكترونية', note: 'فواتير كهرباء وغاز', date: dPrev(6), createdAt: Date.now() - 2900000 },
      { id: uid('tx'), amount: 380, category: 'اشتراكات', paymentMethod: 'كارت بنكي', note: 'إنترنت منزلي (WE)', date: dPrev(5), createdAt: Date.now() - 2850000 },
      { id: uid('tx'), amount: 210, category: 'اشتراكات', paymentMethod: 'كارت بنكي', note: 'Netflix', date: dPrev(10), createdAt: Date.now() - 2800000 },
      { id: uid('tx'), amount: 450, category: 'اشتراكات', paymentMethod: 'كاش', note: 'اشتراك الجيم', date: dPrev(1), createdAt: Date.now() - 2750000 },
      { id: uid('tx'), amount: 980, category: 'أكل ودليفري', paymentMethod: 'كارت بنكي', note: 'طلبات أكل متفرقة', date: dPrev(12), createdAt: Date.now() - 2700000 },
      { id: uid('tx'), amount: 720, category: 'أكل ودليفري', paymentMethod: 'كاش', note: 'مطاعم وكافيهات', date: dPrev(19), createdAt: Date.now() - 2650000 },
      { id: uid('tx'), amount: 890, category: 'مواصلات', paymentMethod: 'محفظة إلكترونية', note: 'مواصلات وأوبر الشهر الماضي', date: dPrev(15), createdAt: Date.now() - 2600000 },
      { id: uid('tx'), amount: 950, category: 'كماليات ومشتريات', paymentMethod: 'كارت بنكي', note: 'ملابس ومشتريات', date: dPrev(17), createdAt: Date.now() - 2550000 },
      { id: uid('tx'), amount: 310, category: 'أخرى', paymentMethod: 'كاش', note: 'مصاريف متفرقة', date: dPrev(22), createdAt: Date.now() - 2500000 },
    ];

    const recurring = [
      { id: 'rec_net', name: 'إنترنت منزلي (WE)', amount: 380, billingDay: 5, category: 'اشتراكات', paymentMethod: 'كارت بنكي' },
      { id: 'rec_gym', name: 'اشتراك الجيم', amount: 450, billingDay: 1, category: 'اشتراكات', paymentMethod: 'كاش' },
      { id: 'rec_netflix', name: 'Netflix', amount: 210, billingDay: 10, category: 'اشتراكات', paymentMethod: 'كارت بنكي' },
      { id: 'rec_mobile', name: 'باقة الموبايل الشهرية', amount: 180, billingDay: 15, category: 'أساسيات وفواتير', paymentMethod: 'محفظة إلكترونية' },
    ];

    const wishlist = [
      {
        id: uid('wish'),
        amount: 1450,
        category: 'كماليات ومشتريات',
        paymentMethod: 'كارت بنكي',
        note: 'ساعة ذكية (عرض خاص)',
        date: getTodayISO(),
        parkedAt: Date.now() - 6 * 3600 * 1000, // 6 hours ago (18h left)
      },
      {
        id: uid('wish'),
        amount: 380,
        category: 'أكل ودليفري',
        paymentMethod: 'كارت بنكي',
        note: 'بوكس حلويات مستوردة',
        date: getTodayISO(),
        parkedAt: Date.now() - 26 * 3600 * 1000, // 26 hours ago (ready to decide!)
      },
    ];

    return {
      version: 1,
      expenses,
      wishlist,
      recurring,
      savedTotal: 890,
      incomes: {
        [curKey]: 12000,
        [prevKey]: 11500,
      },
      defaultIncome: 12000,
      budgets: {
        'أساسيات وفواتير': 3800,
        'مواصلات': 1200,
        'أكل ودليفري': 1800,
        'اشتراكات': 1300,
        'كماليات ومشتريات': 1500,
        'أخرى': 700,
      },
      settings: {
        currency: 'ج.م',
        theme: null,
        webhookUrl: '',
        webhookEnabled: false,
      },
    };
  }

  // ---- Repository Interface ----
  const ExpenseStore = {
    STORAGE_KEY,
    CATEGORIES,
    PAYMENT_METHODS,
    CURRENCIES,
    uid,
    getTodayISO,
    getMonthKey,
    getPreviousMonthKey,
    formatMonthLabel,
    getCategoryMeta,
    getPaymentMeta,

    load() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return createEmptyState();
        const parsed = JSON.parse(raw);
        return this.normalize(parsed);
      } catch (err) {
        console.warn('Failed to parse localStorage data, starting clean:', err);
        return createEmptyState();
      }
    },

    normalize(data) {
      const base = createEmptyState();
      if (!data || typeof data !== 'object') return base;
      return {
        version: 1,
        expenses: Array.isArray(data.expenses) ? data.expenses : [],
        wishlist: Array.isArray(data.wishlist) ? data.wishlist : [],
        recurring: Array.isArray(data.recurring) ? data.recurring : [],
        savedTotal: Number(data.savedTotal) || 0,
        incomes: data.incomes && typeof data.incomes === 'object' ? data.incomes : {},
        defaultIncome: Number(data.defaultIncome) || 0,
        budgets: { ...defaultBudgets(), ...(data.budgets && typeof data.budgets === 'object' ? data.budgets : {}) },
        settings: { ...base.settings, ...(data.settings && typeof data.settings === 'object' ? data.settings : {}) },
      };
    },

    save(state) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        return true;
      } catch (err) {
        console.error('Failed to save data to localStorage:', err);
        return false;
      }
    },

    reset() {
      const fresh = createEmptyState();
      this.save(fresh);
      return fresh;
    },

    loadDemo(preserveSettings = null) {
      const demo = buildDemoState();
      if (preserveSettings) {
        demo.settings = { ...demo.settings, ...preserveSettings };
      }
      this.save(demo);
      return demo;
    },

    // CSV Export (UTF-8 with BOM so Microsoft Excel displays Arabic perfectly)
    exportCSV(expenses, currency) {
      const headers = ['التاريخ', 'التصنيف', 'المبلغ', 'العملة', 'طريقة الدفع', 'الملاحظة'];
      const escapeCell = (val) => {
        const s = String(val ?? '');
        if (s.includes(',') || s.includes('"') || s.includes('\n')) {
          return `"${s.replace(/"/g, '""')}"`;
        }
        return s;
      };

      const rows = [...expenses]
        .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
        .map((tx) => [
          tx.date || '',
          tx.category || '',
          Number(tx.amount || 0).toFixed(2),
          currency,
          tx.paymentMethod || '',
          tx.note || '',
        ]);

      const csvLines = [
        headers.map(escapeCell).join(','),
        ...rows.map((r) => r.map(escapeCell).join(',')),
      ];

      // \uFEFF = UTF-8 Byte Order Mark for Excel Arabic support
      const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], {
        type: 'text/csv;charset=utf-8;',
      });
      triggerDownload(blob, `مراقب-المصاريف-${getTodayISO()}.csv`);
    },

    exportJSON(state) {
      const payload = JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          app: 'مراقب المصاريف',
          data: state,
        },
        null,
        2
      );
      const blob = new Blob([payload], { type: 'application/json;charset=utf-8;' });
      triggerDownload(blob, `نسخة-احتياطية-مراقب-المصاريف-${getTodayISO()}.json`);
    },

    parseImportedJSON(text) {
      const parsed = JSON.parse(text);
      const candidate = parsed && parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
      if (!candidate || !Array.isArray(candidate.expenses)) {
        throw new Error('ملف النسخة الاحتياطية غير صالح أو لا يحتوي على مصاريف.');
      }
      return this.normalize(candidate);
    },

    // Webhook / n8n Integration
    async postWebhook(url, expensePayload) {
      if (!url || !/^https?:\/\//i.test(url.trim())) {
        throw new Error('يرجى إدخال رابط Webhook صحيح يبدأ بـ http:// أو https://');
      }
      const body = {
        amount: Number(expensePayload.amount),
        category: expensePayload.category,
        paymentMethod: expensePayload.paymentMethod,
        note: expensePayload.note || '',
        date: expensePayload.date || getTodayISO(),
      };

      const res = await fetch(url.trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        throw new Error(`الخادم أعاد خطأ HTTP ${res.status}`);
      }
      return { ok: true, status: res.status };
    },
  };

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  window.ExpenseStore = ExpenseStore;
})(window);
