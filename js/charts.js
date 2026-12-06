// Line charts for progress (Chart.js, bundled in /vendor so nothing loads from a CDN).
const SERIES = ["#257de0", "#f47230", "#00b894"]; // fixed order: student 1 blue, student 2 orange
const charts = new WeakMap();

export function lineChart(canvas, { labels, datasets, yMin, yMax, yTitle, percent, legend }) {
  if (!window.Chart || !canvas) return;
  charts.get(canvas)?.destroy();
  const multi = legend || datasets.length > 1;
  const chart = new window.Chart(canvas, {
    type: "line",
    data: {
      labels,
      datasets: datasets.map((d, i) => ({
        label: d.label, data: d.data, borderColor: SERIES[i], backgroundColor: SERIES[i],
        borderWidth: 2, pointRadius: 4, pointHoverRadius: 6, pointBorderColor: "#fff", pointBorderWidth: 2,
        tension: 0.25, spanGaps: true,
      })),
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: multi, position: "top", align: "start", labels: { boxWidth: 12, boxHeight: 12, color: "#444" } },
        tooltip: {
          callbacks: {
            label: (c) => `${c.dataset.label}: ${c.parsed.y == null ? "–" : percent ? Math.round(c.parsed.y) + "%" : c.parsed.y.toFixed(1)}`,
          },
        },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: "#666", maxRotation: 0, autoSkip: true, maxTicksLimit: 10 } },
        y: {
          min: yMin, max: yMax, grid: { color: "#eee" }, border: { display: false },
          ticks: { color: "#666", stepSize: percent ? 20 : 10, callback: (v) => percent ? v + "%" : v },
          afterBuildTicks: (ax) => { ax.ticks = ax.ticks.filter((t) => t.value % (percent ? 20 : 10) === 0); },
          title: yTitle ? { display: true, text: yTitle, color: "#666" } : undefined,
        },
      },
    },
  });
  charts.set(canvas, chart);
}

// Bars (one per question) with a reference line, same unit (seconds).
export function barWithLine(canvas, { labels, bars, barLabel, line, lineLabel, yTitle, tooltipExtra }) {
  if (!window.Chart || !canvas) return;
  charts.get(canvas)?.destroy();
  const chart = new window.Chart(canvas, {
    data: {
      labels,
      datasets: [
        { type: "bar", label: barLabel, data: bars, backgroundColor: SERIES[0], borderRadius: 4, borderSkipped: "start", maxBarThickness: 18, order: 2 },
        { type: "line", label: lineLabel, data: line, borderColor: "#666", borderDash: [6, 4], borderWidth: 2, pointRadius: 0, stepped: "middle", order: 1 },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: true, position: "top", align: "start", labels: { boxWidth: 12, boxHeight: 12, color: "#444" } },
        tooltip: { callbacks: { afterBody: (items) => (tooltipExtra ? tooltipExtra(items[0].dataIndex) : "") } },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: "#666", autoSkip: true, maxTicksLimit: 30, maxRotation: 0 } },
        y: { beginAtZero: true, grid: { color: "#eee" }, border: { display: false }, ticks: { color: "#666" }, title: yTitle ? { display: true, text: yTitle, color: "#666" } : undefined },
      },
    },
  });
  charts.set(canvas, chart);
}
