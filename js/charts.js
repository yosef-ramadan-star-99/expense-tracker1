/* =====================================================================
   مراقب المصاريف — Charts & Month-over-Month Analytics Module
   ===================================================================== */

(function (window) {
  'use strict';

  let chartInstance = null;

  function isDarkMode() {
    return document.documentElement.classList.contains('dark');
  }

  function formatMoney(value, currency) {
    const num = Number(value) || 0;
    return `${num.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${currency}`;
  }

  function sumByCategory(expenses) {
    const totals = {};
    window.ExpenseStore.CATEGORIES.forEach((cat) => {
      totals[cat.name] = 0;
    });
    expenses.forEach((tx) => {
      const key = tx.category || 'أخرى';
      totals[key] = (totals[key] || 0) + Number(tx.amount || 0);
    });
    return totals;
  }

  function computeMoM(currentExpenses, prevExpenses) {
    const curTotals = sumByCategory(currentExpenses);
    const prevTotals = sumByCategory(prevExpenses);
    const curSum = Object.values(curTotals).reduce((a, b) => a + b, 0);
    const prevSum = Object.values(prevTotals).reduce((a, b) => a + b, 0);

    const overallDeltaPct =
      prevSum > 0 ? Math.round(((curSum - prevSum) / prevSum) * 100) : null;

    const categories = window.ExpenseStore.CATEGORIES.map((cat) => {
      const current = curTotals[cat.name] || 0;
      const previous = prevTotals[cat.name] || 0;
      let deltaPct = null;
      if (previous > 0) {
        deltaPct = Math.round(((current - previous) / previous) * 100);
      } else if (current > 0) {
        deltaPct = 100; // new spending compared to 0
      }
      return {
        ...cat,
        current,
        previous,
        delta: current - previous,
        deltaPct,
      };
    }).sort((a, b) => b.current - a.current || b.previous - a.previous);

    return {
      curTotals,
      prevTotals,
      curSum,
      prevSum,
      overallDeltaPct,
      categories,
    };
  }

  function renderCategoryChart({ canvasId, emptyId, type = 'doughnut', categoryTotals, currency }) {
    const canvas = document.getElementById(canvasId);
    const emptyEl = document.getElementById(emptyId);
    if (!canvas || typeof Chart === 'undefined') return;

    const categories = window.ExpenseStore.CATEGORIES;
    const activeEntries = categories
      .map((cat) => ({
        label: cat.name,
        value: Number(categoryTotals[cat.name] || 0),
        color: cat.color,
      }))
      .filter((item) => item.value > 0)
      .sort((a, b) => b.value - a.value);

    const total = activeEntries.reduce((sum, item) => sum + item.value, 0);

    if (chartInstance) {
      chartInstance.destroy();
      chartInstance = null;
    }

    if (activeEntries.length === 0 || total <= 0) {
      canvas.classList.add('hidden');
      if (emptyEl) emptyEl.classList.remove('hidden');
      return;
    }

    canvas.classList.remove('hidden');
    if (emptyEl) emptyEl.classList.add('hidden');

    const dark = isDarkMode();
    const textColor = dark ? '#e2e8f0' : '#334155';
    const gridColor = dark ? 'rgba(51, 65, 85, 0.45)' : 'rgba(226, 232, 240, 0.8)';
    const borderColor = dark ? '#0f172a' : '#ffffff';

    const ctx = canvas.getContext('2d');

    if (type === 'bar') {
      chartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
          labels: activeEntries.map((e) => e.label),
          datasets: [
            {
              label: 'المبلغ المصروف',
              data: activeEntries.map((e) => e.value),
              backgroundColor: activeEntries.map((e) => e.color),
              borderRadius: 10,
              borderSkipped: false,
              maxBarThickness: 48,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          indexAxis: 'x',
          plugins: {
            legend: { display: false },
            tooltip: {
              rtl: true,
              textDirection: 'rtl',
              backgroundColor: dark ? '#1e293b' : '#0f172a',
              titleFont: { family: 'Cairo', size: 13, weight: 'bold' },
              bodyFont: { family: 'Cairo', size: 12 },
              padding: 12,
              cornerRadius: 10,
              callbacks: {
                label: (item) => {
                  const val = item.parsed.y || 0;
                  const pct = ((val / total) * 100).toFixed(1);
                  return ` ${formatMoney(val, currency)} (${pct}%)`;
                },
              },
            },
          },
          scales: {
            x: {
              ticks: {
                color: textColor,
                font: { family: 'Cairo', size: 11, weight: 'bold' },
              },
              grid: { display: false },
            },
            y: {
              beginAtZero: true,
              ticks: {
                color: dark ? '#94a3b8' : '#64748b',
                font: { family: 'Cairo', size: 11 },
                callback: (val) => Number(val).toLocaleString('en-US'),
              },
              grid: { color: gridColor },
            },
          },
        },
      });
    } else {
      chartInstance = new Chart(ctx, {
        type: 'doughnut',
        data: {
          labels: activeEntries.map((e) => e.label),
          datasets: [
            {
              data: activeEntries.map((e) => e.value),
              backgroundColor: activeEntries.map((e) => e.color),
              borderColor,
              borderWidth: 3,
              hoverOffset: 8,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '62%',
          plugins: {
            legend: {
              position: 'bottom',
              rtl: true,
              textDirection: 'rtl',
              labels: {
                color: textColor,
                padding: 14,
                usePointStyle: true,
                pointStyle: 'circle',
                font: { family: 'Cairo', size: 12, weight: 'bold' },
              },
            },
            tooltip: {
              rtl: true,
              textDirection: 'rtl',
              backgroundColor: dark ? '#1e293b' : '#0f172a',
              titleFont: { family: 'Cairo', size: 13, weight: 'bold' },
              bodyFont: { family: 'Cairo', size: 12 },
              padding: 12,
              cornerRadius: 10,
              callbacks: {
                label: (item) => {
                  const val = item.parsed || 0;
                  const pct = ((val / total) * 100).toFixed(1);
                  return ` ${formatMoney(val, currency)} (${pct}%)`;
                },
              },
            },
          },
        },
        plugins: [
          {
            id: 'centerTotalPlugin',
            afterDraw(chart) {
              const { ctx: c, chartArea } = chart;
              if (!chartArea) return;
              const cx = (chartArea.left + chartArea.right) / 2;
              const cy = (chartArea.top + chartArea.bottom) / 2;
              c.save();
              c.textAlign = 'center';
              c.textBaseline = 'middle';
              c.fillStyle = dark ? '#94a3b8' : '#64748b';
              c.font = '700 12px Cairo, sans-serif';
              c.fillText('إجمالي الشهر', cx, cy - 12);
              c.fillStyle = dark ? '#f8fafc' : '#0f172a';
              c.font = '900 18px Cairo, sans-serif';
              c.fillText(
                `${total.toLocaleString('en-US', { maximumFractionDigits: 0 })} ${currency}`,
                cx,
                cy + 12
              );
              c.restore();
            },
          },
        ],
      });
    }
  }

  window.ExpenseCharts = {
    sumByCategory,
    computeMoM,
    renderCategoryChart,
  };
})(window);
