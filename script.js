// ─── DATA 2027 ────────────────────────────────────────────────────────────────
const GASTOS_DATA = {
  sueldo: 750000,
  gastos: [
    { n: 1, detalle: "ARRIENDO",         base: 350000 },
    { n: 2, detalle: "LUZ Y AGUA",       base: 35000  },
    { n: 3, detalle: "PLAN MÓVIL",       base: 25000  },
    { n: 4, detalle: "BENCINA",          base: 50000  },
    { n: 5, detalle: "SUPERMERCADO",     base: 130000 },
    { n: 6, detalle: "ALIM. CAPITÁN",    base: 60000  },
    { n: 7, detalle: "VESP. SUR",        base: 6000   },
    { n: 8, detalle: "MUNDO TV",         base: 19990  },
  ],
};
const MESES = [
  "ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO",
  "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE"
];
const COLORS = [
  "#f0c93a", "#e05c5c", "#40d898", "#5c9de0", "#c05ce0",
  "#e08a5c", "#5ce0c0", "#e05ca8"
];
const GAS_URL     = "https://script.google.com/macros/s/AKfycbxpX7FVmOV2jETyBmrDIcd8ca5nFuNfnM-ABrxoj_IbEoKNygKvRUJLNIl0YxqlRUuD/exec";
const STORAGE_KEY = "gastos2027_v1";
const MONTOS_KEY  = "gastos2027_montos_v1";

// ─── STATE ────────────────────────────────────────────────────────────────────
let currentMonth = (new Date().getFullYear() === 2027)
  ? MESES[new Date().getMonth()]
  : MESES[0];
const paidState = {};
MESES.forEach(m => { paidState[m] = new Set(); });
let monthMontos = {};

// ─── HELPERS ──────────────────────────────────────────────────────────────────
const fmt = n => "$" + n.toLocaleString("es-CL");

function getMonthGastos(month) {
  const ov = monthMontos[month] || {};
  return GASTOS_DATA.gastos.map((g, i) => ({
    ...g, monto: (ov[i] !== undefined) ? ov[i] : g.base
  }));
}
const getTotal = items => items.reduce((s, g) => s + g.monto, 0);
const getPaidTotal = month => {
  const items = getMonthGastos(month);
  let t = 0;
  paidState[month].forEach(i => { if (items[i]) t += items[i].monto; });
  return t;
};
function getSortedItems(month) {
  const items = getMonthGastos(month);
  const set = paidState[month];
  const pending = [], paid = [];
  items.forEach((g, i) => {
    const item = { ...g, origIndex: i };
    set.has(i) ? paid.push(item) : pending.push(item);
  });
  return [...pending, ...paid];
}

// ─── TOAST ────────────────────────────────────────────────────────────────────
let toastTimer;
function toast(msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2200);
}

// ─── LOCALSTORAGE ─────────────────────────────────────────────────────────────
function saveLocal() {
  try {
    const obj = {};
    MESES.forEach(m => { obj[m] = Array.from(paidState[m]); });
    localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
  } catch (e) { console.warn("saveLocal error:", e); }
}
function loadLocal() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const obj = JSON.parse(raw);
    MESES.forEach(m => {
      if (Array.isArray(obj[m])) paidState[m] = new Set(obj[m].map(Number));
    });
    return true;
  } catch (e) { return false; }
}
function saveMontos() {
  try { localStorage.setItem(MONTOS_KEY, JSON.stringify(monthMontos)); } catch (e) {}
}
function loadMontos() {
  try {
    const r = localStorage.getItem(MONTOS_KEY);
    if (r) monthMontos = JSON.parse(r) || {};
  } catch (e) {}
}

// ─── SYNC STATUS ──────────────────────────────────────────────────────────────
function setStatus(msg, type) {
  const el = document.getElementById("sync-status");
  if (!el) return;
  el.textContent = msg;
  el.className = "sync-status " + type;
  if (type === "ok") setTimeout(() => { el.textContent = ""; el.className = "sync-status"; }, 3000);
}

// ─── SYNC TO SHEETS ───────────────────────────────────────────────────────────
// ⚠️ Content-Type text/plain evita el preflight OPTIONS de CORS
//    y permite leer la respuesta real (antes con no-cors el 401 era invisible)
async function syncToSheets() {
  const items = getMonthGastos(currentMonth);
  const set = paidState[currentMonth];
  const payload = {
    action: "updatePagos",
    mes: currentMonth,
    gastos: items.map((g, i) => ({
      n: g.n, detalle: g.detalle, monto: g.monto,
      pagado: set.has(i), index: i
    })),
    totalPagado: getPaidTotal(currentMonth),
    timestamp: new Date().toISOString(),
  };
  console.log("📤 POST a Sheets:", GAS_URL);
  console.log("📦 Payload:", JSON.stringify(payload));
  try {
    const resp = await fetch(GAS_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
    });
    console.log("📡 Status HTTP:", resp.status);
    if (resp.status === 401 || resp.status === 403) {
      setStatus("🔒 Acceso restringido — pon 'Anyone' en la implementación", "warn");
      toast("🔒 Apps Script rechazó el POST (401): revisa Implementar → Acceso → Anyone");
      return;
    }
    if (!resp.ok) throw new Error("HTTP " + resp.status);
    const data = await resp.json().catch(() => ({}));
    if (data && data.ok === false) {
      setStatus("⚠️ Error en Sheets: " + (data.error || "revisa codigo.gs"), "warn");
      toast("⚠️ " + (data.error || "Error en Apps Script"));
    } else {
      setStatus("☁️ Sincronizado", "ok");
      console.log("✅ Sheets confirmó escritura:", data);
    }
  } catch (e) {
    console.error("❌ syncToSheets:", e);
    setStatus("⚠️ Sin conexión — guardado local", "warn");
  }
}

// ─── LOAD FROM SHEETS ─────────────────────────────────────────────────────────
function aplicarPagos(data) {
  if (!data || !data.pagos) return false;
  MESES.forEach(m => {
    paidState[m] = new Set();
    if (Array.isArray(data.pagos[m])) {
      data.pagos[m].forEach(i => paidState[m].add(Number(i)));
    }
  });
  saveLocal();
  return true;
}
async function loadFromSheets() {
  setStatus("⏳ Cargando...", "loading");
  // Intento 1: fetch directo (funciona si la implementación es "Anyone")
  try {
    const resp = await fetch(GAS_URL + "?action=getPagos");
    if (resp.ok) {
      const data = await resp.json();
      if (aplicarPagos(data)) {
        setStatus("☁️ Datos cargados", "ok");
        return true;
      }
    }
  } catch (e) { /* CORS/401 → intento 2 */ }
  // Intento 2: JSONP (no lo bloquea CORS)
  return new Promise(resolve => {
    const cbName = "gsCb_" + Date.now();
    const timer = setTimeout(() => {
      cleanup();
      setStatus("📱 Datos locales", "warn");
      resolve(false);
    }, 6000);
    function cleanup() {
      clearTimeout(timer);
      delete window[cbName];
      const s = document.getElementById("_jsonp");
      if (s) s.remove();
    }
    window[cbName] = function (data) {
      cleanup();
      if (aplicarPagos(data)) {
        setStatus("☁️ Datos cargados", "ok");
        resolve(true);
      } else resolve(false);
    };
    const s = document.createElement("script");
    s.id = "_jsonp";
    s.src = GAS_URL + "?action=getPagos&callback=" + cbName;
    s.onerror = () => {
      cleanup();
      setStatus("📱 Sin conexión — datos locales", "warn");
      resolve(false);
    };
    document.head.appendChild(s);
  });
}

// ─── ACCIONES ─────────────────────────────────────────────────────────────────
function togglePaid(origIndex) {
  const set = paidState[currentMonth];
  if (set.has(origIndex)) set.delete(origIndex);
  else set.add(origIndex);
  saveLocal();
  renderAll();
  syncToSheets();
}
function marcarTodo() {
  getMonthGastos(currentMonth).forEach((_, i) => paidState[currentMonth].add(i));
  saveLocal(); renderAll(); syncToSheets();
  toast("✅ " + currentMonth + ": todos marcados como pagados");
}
function reiniciarMes() {
  if (!confirm("¿Desmarcar todos los pagos de " + currentMonth + "?")) return;
  paidState[currentMonth] = new Set();
  saveLocal(); renderAll(); syncToSheets();
  toast("↺ " + currentMonth + " reiniciado");
}
function editarMonto(origIndex) {
  const g = getMonthGastos(currentMonth)[origIndex];
  const val = prompt("Nuevo monto para " + g.detalle + " (" + currentMonth + "):", g.monto);
  if (val === null) return;
  const num = parseInt(String(val).replace(/[^0-9]/g, ""), 10);
  if (isNaN(num) || num < 0) { toast("⚠️ Monto inválido"); return; }
  if (!monthMontos[currentMonth]) monthMontos[currentMonth] = {};
  monthMontos[currentMonth][origIndex] = num;
  saveMontos(); renderAll();
  toast("✏️ " + g.detalle + " → " + fmt(num));
}
function resetMontos() {
  if (!monthMontos[currentMonth]) { toast("Ya están los montos base"); return; }
  if (!confirm("¿Restaurar los montos base de " + currentMonth + "?")) return;
  delete monthMontos[currentMonth];
  saveMontos(); renderAll();
  toast("💲 Montos base restaurados");
}

// ─── RENDER ───────────────────────────────────────────────────────────────────
function renderAll() {
  renderMonths(); renderTable(); renderMobileCards(); renderSummary(); renderAnual(); renderChart();
}
function renderMonths() {
  const grid = document.getElementById("months-grid");
  grid.innerHTML = "";
  MESES.forEach(m => {
    const count = paidState[m].size;
    const btn = document.createElement("button");
    btn.className = "month-btn" + (m === currentMonth ? " active" : "");
    btn.title = m;
    btn.innerHTML = m.slice(0, 3) + (count > 0 ? `<span class="month-dot">${count}</span>` : "");
    btn.onclick = () => selectMonth(m);
    grid.appendChild(btn);
  });
}
function selectMonth(month) {
  currentMonth = month;
  document.getElementById("month-badge").textContent = month;
  renderAll();
}
function renderTable() {
  const sorted = getSortedItems(currentMonth);
  const total = getTotal(getMonthGastos(currentMonth));
  const tbody = document.getElementById("table-body");
  tbody.innerHTML = "";
  sorted.forEach(g => {
    const isPaid = paidState[currentMonth].has(g.origIndex);
    const pct = total > 0 ? ((g.monto / total) * 100).toFixed(1) : "0.0";
    const tr = document.createElement("tr");
    tr.className = isPaid ? "row-paid" : "";
    tr.innerHTML = `<td class="td-num">${g.n}</td>
      <td class="td-detalle ${isPaid ? "detalle-paid" : ""}">${g.detalle}</td>
      <td class="amount-cell amount-editable ${isPaid ? "amount-paid" : ""}" onclick="editarMonto(${g.origIndex})">${fmt(g.monto)}</td>
      <td class="pct-cell">${pct}%</td>
      <td class="td-check"><button class="check-btn ${isPaid ? "check-active" : ""}" onclick="togglePaid(${g.origIndex})">
        <span class="check-icon">${isPaid ? "✓" : "○"}</span>
        <span class="check-label">${isPaid ? "Pagado" : "Pendiente"}</span></button></td>`;
    tbody.appendChild(tr);
  });
  document.getElementById("foot-total").textContent = fmt(total);
}
function renderMobileCards() {
  const sorted = getSortedItems(currentMonth);
  const total = getTotal(getMonthGastos(currentMonth));
  const container = document.getElementById("expense-cards");
  container.innerHTML = "";
  sorted.forEach(g => {
    const isPaid = paidState[currentMonth].has(g.origIndex);
    const pct = total > 0 ? ((g.monto / total) * 100).toFixed(1) : "0.0";
    const card = document.createElement("div");
    card.className = "expense-card" + (isPaid ? " card-paid" : "");
    card.innerHTML = `<span class="exp-num">${g.n}</span>
      <div class="exp-info">
        <div class="exp-name ${isPaid ? "paid-name" : ""}">${g.detalle}</div>
        <div class="exp-amount ${isPaid ? "paid-amount" : ""}" onclick="editarMonto(${g.origIndex})">${fmt(g.monto)}</div>
      </div>
      <span class="exp-pct">${pct}%</span>
      <button class="exp-check-btn ${isPaid ? "active" : ""}" onclick="togglePaid(${g.origIndex})">${isPaid ? "✓" : "○"}</button>`;
    container.appendChild(card);
  });
}
function renderSummary() {
  const items = getMonthGastos(currentMonth);
  const total = getTotal(items);
  const sueldo = GASTOS_DATA.sueldo;
  const disp = sueldo - total;
  const pagado = getPaidTotal(currentMonth);
  const paidCount = paidState[currentMonth].size;
  const totalCount = items.length;
  document.getElementById("stat-total").textContent = fmt(total);
  const dispEl = document.getElementById("stat-disponible");
  dispEl.textContent = fmt(disp);
  dispEl.classList.toggle("neg", disp < 0);
  document.getElementById("stat-pagado").textContent = fmt(pagado);
  document.getElementById("val-gastos").textContent = fmt(total);
  const vDisp = document.getElementById("val-disponible");
  vDisp.textContent = fmt(disp);
  vDisp.classList.toggle("neg", disp < 0);
  document.getElementById("val-pagado").textContent = fmt(pagado);
  document.getElementById("paid-count-badge").textContent = `${paidCount}/${totalCount}`;
  document.getElementById("sub-pagado").textContent =
    paidCount === 0 ? "Ningún gasto cancelado aún" :
    paidCount === totalCount ? "✅ ¡Todos los gastos cancelados!" :
    `${paidCount} de ${totalCount} gastos cancelados`;
  document.getElementById("bar-gastos").style.width = Math.min((total / sueldo) * 100, 100) + "%";
  document.getElementById("bar-disponible").style.width = Math.max((disp / sueldo) * 100, 0) + "%";
  document.getElementById("bar-pagado").style.width = (total > 0 ? Math.min((pagado / total) * 100, 100) : 0) + "%";
}
function renderAnual() {
  const cont = document.getElementById("anual-grid");
  if (!cont) return; // si tu HTML no tiene esta sección, no rompe nada
  cont.innerHTML = "";
  let acum = 0;
  MESES.forEach(m => {
    const items = getMonthGastos(m);
    const total = getTotal(items);
    const pagado = getPaidTotal(m);
    acum += pagado;
    const pct = total ? Math.round((pagado / total) * 100) : 0;
    const div = document.createElement("div");
    div.className = "anual-item";
    div.innerHTML = `<span class="anual-mes">${m.slice(0, 3)}</span>
      <div class="anual-bar"><div class="anual-bar-fill" style="width:${pct}%"></div></div>
      <span class="anual-pct">${pct}% · ${fmt(pagado)}</span>`;
    div.onclick = () => selectMonth(m);
    cont.appendChild(div);
  });
  const acEl = document.getElementById("anual-acumulado");
  if (acEl) acEl.textContent = fmt(acum);
}
function renderChart() {
  const items = getMonthGastos(currentMonth);
  const total = getTotal(items);
  const canvas = document.getElementById("pie-chart");
  const size = window.innerWidth <= 600 ? 200 : 240;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  const cx = size / 2, cy = size / 2;
  ctx.clearRect(0, 0, size, size);
  let start = -Math.PI / 2;
  items.forEach((g, i) => {
    const isPaid = paidState[currentMonth].has(i);
    const slice = (g.monto / total) * 2 * Math.PI;
    ctx.beginPath(); ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, size * 0.46, start, start + slice);
    ctx.closePath();
    ctx.fillStyle = isPaid ? "#40d898" : COLORS[i % COLORS.length];
    ctx.globalAlpha = isPaid ? 1 : 0.85;
    ctx.fill(); ctx.globalAlpha = 1;
    ctx.strokeStyle = "#0d0f14"; ctx.lineWidth = 2; ctx.stroke();
    start += slice;
  });
  ctx.beginPath(); ctx.arc(cx, cy, size * 0.21, 0, 2 * Math.PI);
  ctx.fillStyle = "#0d0f14"; ctx.fill();
  const paidTotal = getPaidTotal(currentMonth);
  const fs = size < 220 ? 11 : 13;
  ctx.fillStyle = paidTotal > 0 ? "#40d898" : "#e8eaf2";
  ctx.font = `bold ${fs}px 'Space Mono', monospace`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(paidTotal > 0 ? fmt(paidTotal) : fmt(total), cx, cy - 7);
  ctx.fillStyle = "#6b7494"; ctx.font = `${fs - 2}px 'Space Mono', monospace`;
  ctx.fillText(paidTotal > 0 ? "cancelado" : "total", cx, cy + 10);
  const legend = document.getElementById("chart-legend");
  legend.innerHTML = "";
  items.forEach((g, i) => {
    const pct = total > 0 ? ((g.monto / total) * 100).toFixed(1) : "0";
    const isPaid = paidState[currentMonth].has(i);
    const div = document.createElement("div");
    div.className = "legend-item" + (isPaid ? " legend-paid" : "");
    div.innerHTML = `<span class="legend-dot" style="background:${isPaid ? "#40d898" : COLORS[i % COLORS.length]}"></span>
      <span class="legend-name ${isPaid ? "legend-name-paid" : ""}">${g.detalle}</span>
      <span class="legend-val">${pct}%</span>
      ${isPaid ? '<span class="legend-check">✓</span>' : ""}`;
    legend.appendChild(div);
  });
}

// ─── MISC ─────────────────────────────────────────────────────────────────────
function showGSInfo() {
  const el = document.getElementById("gs-instructions");
  el.style.display = el.style.display === "none" ? "block" : "none";
}

// ─── PWA ──────────────────────────────────────────────────────────────────────
let deferredPrompt = null;
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js")
      .then(reg => {
        const st = document.getElementById("pwa-status");
        if (st) st.textContent = "✓ App disponible offline";
        reg.addEventListener("updatefound", () => {
          const newSW = reg.installing;
          newSW.addEventListener("statechange", () => {
            if (newSW.state === "installed" && navigator.serviceWorker.controller) {
              window.location.reload();
            }
          });
        });
      })
      .catch(e => console.warn("SW error:", e));
  });
}
window.addEventListener("beforeinstallprompt", e => {
  e.preventDefault();
  deferredPrompt = e;
  document.getElementById("pwa-banner").style.display = "flex";
});
window.addEventListener("appinstalled", () => {
  document.getElementById("pwa-status").textContent = "✓ App instalada";
  document.getElementById("pwa-banner").style.display = "none";
});
window.addEventListener("resize", renderChart);

// ─── INIT ─────────────────────────────────────────────────────────────────────
document.addEventListener("DOMContentLoaded", async () => {
  const ib = document.getElementById("pwa-install-btn");
  if (ib) ib.addEventListener("click", async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    document.getElementById("pwa-banner").style.display = "none";
  });
  const cb = document.getElementById("pwa-close-btn");
  if (cb) cb.addEventListener("click", () => {
    document.getElementById("pwa-banner").style.display = "none";
  });
  loadLocal();
  loadMontos();
  selectMonth(currentMonth);
  const ok = await loadFromSheets();
  if (ok) selectMonth(currentMonth);
});
// ─── AUTO-RESYNC: Sheets → App ────────────────────────────────────────────────
// Al volver a la pestaña (o cada 60s si está visible), trae los checkboxes frescos
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    loadFromSheets().then(ok => {
      if (ok) { selectMonth(currentMonth); toast("🔄 Sincronizado con Sheets"); }
    });
  }
});
setInterval(() => {
  if (document.visibilityState === "visible") {
    loadFromSheets().then(ok => { if (ok) selectMonth(currentMonth); });
  }
}, 60000);
