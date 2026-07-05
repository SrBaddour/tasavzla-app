/* TasaVzla — lógica del frontend */

let rates = null;
let empleados = [];
let productos = [];

const $ = (sel) => document.querySelector(sel);

const fmtBs = (n) =>
  n == null ? '—' : n.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' Bs';
const fmtUsd = (n) =>
  n == null ? '—' : '$' + n.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ---------------- Pestañas ----------------
document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    $('#tab-' + btn.dataset.tab).classList.add('active');
    if (btn.dataset.tab === 'historial') loadHistory();
  });
});

// ---------------- Tasas ----------------
async function loadRates() {
  const res = await fetch('/api/rates');
  rates = await res.json();
  renderRates();
}

function renderRates() {
  if (!rates || !rates.bcv || !rates.binance) {
    $('#updatedAt').textContent = 'Obteniendo tasas…';
    return;
  }
  $('#rateBcv').textContent = fmtBs(rates.bcv.rate);
  $('#rateBinance').textContent = fmtBs(rates.binance.rate);
  $('#ratePromedio').textContent = fmtBs(rates.promedio);
  $('#brechaPct').textContent = '+' + rates.brechaPct.toFixed(2) + '%';
  $('#bcvDate').textContent = rates.bcv.effectiveDate
    ? 'Fecha valor: ' + String(rates.bcv.effectiveDate).slice(0, 10)
    : '';
  $('#binDetail').textContent = `Compra ${fmtBs(rates.binance.buy)} · Venta ${fmtBs(rates.binance.sell)}`;
  const d = new Date(rates.updatedAt);
  $('#updatedAt').textContent =
    'Actualizado: ' + d.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' });
  renderCalc();
  renderNomina();
  renderPrecios();
}

$('#btnRefresh').addEventListener('click', async () => {
  $('#updatedAt').textContent = 'Actualizando…';
  const res = await fetch('/api/rates/refresh', { method: 'POST' });
  rates = await res.json();
  renderRates();
});

// ---------------- Calculadora ----------------
function renderCalc() {
  if (!rates || !rates.bcv) return;
  const monto = parseFloat($('#calcMonto').value) || 0;
  const dir = $('#calcDir').value;
  const items = [
    ['BCV', rates.bcv.rate],
    ['Promedio', rates.promedio],
    ['Binance', rates.binance.rate],
  ];
  $('#calcResults').innerHTML = items
    .map(([label, rate]) => {
      const value = dir === 'usd2bs' ? fmtBs(monto * rate) : fmtUsd(monto / rate);
      return `<div class="calc-result"><div class="label">Según ${label}</div><div class="value">${value}</div></div>`;
    })
    .join('');
}
$('#calcMonto').addEventListener('input', renderCalc);
$('#calcDir').addEventListener('change', renderCalc);

// ---------------- Nómina ----------------
async function loadEmpleados() {
  empleados = await (await fetch('/api/empleados')).json();
  renderNomina();
}

async function saveEmpleados() {
  await fetch('/api/empleados', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(empleados),
  });
}

function nominaRate() {
  if (!rates || !rates.bcv) return null;
  const cual = $('#nominaTasa').value;
  return cual === 'bcv' ? rates.bcv.rate : cual === 'binance' ? rates.binance.rate : rates.promedio;
}

function renderNomina() {
  const rate = nominaRate();
  const tbody = $('#tablaNomina tbody');
  tbody.innerHTML = empleados
    .map(
      (e, i) => `<tr>
        <td>${e.nombre}</td>
        <td class="num">${fmtUsd(e.sueldoUsd)}</td>
        <td class="num col-prom">${rate ? fmtBs(e.sueldoUsd * rate) : '—'}</td>
        <td><button class="btn-danger" data-del="${i}" title="Eliminar">✕</button></td>
      </tr>`
    )
    .join('');
  const totalUsd = empleados.reduce((s, e) => s + e.sueldoUsd, 0);
  $('#nominaTotalUsd').textContent = fmtUsd(totalUsd);
  $('#nominaTotalBs').textContent = rate ? fmtBs(totalUsd * rate) : '—';
  tbody.querySelectorAll('[data-del]').forEach((b) =>
    b.addEventListener('click', () => {
      empleados.splice(Number(b.dataset.del), 1);
      saveEmpleados();
      renderNomina();
    })
  );
}

$('#btnAddEmp').addEventListener('click', () => {
  const nombre = $('#empNombre').value.trim();
  const sueldo = parseFloat($('#empSueldo').value);
  if (!nombre || !Number.isFinite(sueldo) || sueldo <= 0) return;
  empleados.push({ nombre, sueldoUsd: sueldo });
  $('#empNombre').value = '';
  $('#empSueldo').value = '';
  saveEmpleados();
  renderNomina();
});
$('#nominaTasa').addEventListener('change', renderNomina);

// ---------------- Lista de precios ----------------
async function loadProductos() {
  productos = await (await fetch('/api/productos')).json();
  renderPrecios();
}

function renderPrecios() {
  const q = $('#buscarProd').value.trim().toLowerCase();
  const visibles = q
    ? productos.filter(
        (p) => p.codigo.toLowerCase().includes(q) || p.nombre.toLowerCase().includes(q)
      )
    : productos;
  const tbody = $('#tablaPrecios tbody');
  const r = rates && rates.bcv ? rates : null;
  tbody.innerHTML = visibles
    .slice(0, 500)
    .map(
      (p) => `<tr>
        <td>${p.codigo}</td>
        <td>${p.nombre}</td>
        <td class="num">${fmtUsd(p.precioUsd)}</td>
        <td class="num col-bcv">${r ? fmtBs(p.precioUsd * r.bcv.rate) : '—'}</td>
        <td class="num col-prom">${r ? fmtBs(p.precioUsd * r.promedio) : '—'}</td>
        <td class="num col-bin">${r ? fmtBs(p.precioUsd * r.binance.rate) : '—'}</td>
      </tr>`
    )
    .join('');
  $('#prodCount').textContent = productos.length
    ? `${visibles.length} de ${productos.length} productos` +
      (visibles.length > 500 ? ' (mostrando los primeros 500)' : '') +
      (r ? ` · Diferencia Binance vs BCV: +${r.brechaPct.toFixed(2)}%` : '')
    : 'No hay productos cargados todavía.';
}
$('#buscarProd').addEventListener('input', renderPrecios);

$('#btnUpload').addEventListener('click', async () => {
  const file = $('#fileExcel').files[0];
  const msg = $('#uploadMsg');
  if (!file) {
    msg.className = 'msg error';
    msg.textContent = 'Seleccione un archivo primero.';
    return;
  }
  const fd = new FormData();
  fd.append('archivo', file);
  msg.className = 'msg';
  msg.textContent = 'Subiendo…';
  const res = await fetch('/api/productos/upload', { method: 'POST', body: fd });
  const out = await res.json();
  if (res.ok) {
    msg.className = 'msg ok';
    msg.textContent =
      `✔ ${out.cargados} productos cargados.` +
      (out.descartadas.length ? ` Filas sin precio válido: ${out.descartadas.join(', ')}` : '');
    loadProductos();
  } else {
    msg.className = 'msg error';
    msg.textContent = '✖ ' + out.error;
  }
});

$('#btnExport').addEventListener('click', () => {
  window.location.href = '/api/productos/export';
});

// ---------------- Historial (gráfico SVG propio) ----------------
async function loadHistory() {
  const history = await (await fetch('/api/history')).json();
  const el = $('#chart');
  if (history.length < 2) {
    el.innerHTML = '<p class="muted">Aún no hay suficiente historial. Los puntos se registran cada hora.</p>';
    return;
  }
  const W = 900, H = 320, PL = 70, PR = 15, PT = 15, PB = 30;
  const series = ['bcv', 'promedio', 'binance'];
  const colors = { bcv: '#4da3ff', promedio: '#ffd166', binance: '#2ecc8f' };
  const all = history.flatMap((h) => series.map((s) => h[s]));
  const min = Math.min(...all) * 0.995;
  const max = Math.max(...all) * 1.005;
  const x = (i) => PL + (i / (history.length - 1)) * (W - PL - PR);
  const y = (v) => PT + (1 - (v - min) / (max - min)) * (H - PT - PB);

  let grid = '';
  for (let g = 0; g <= 4; g++) {
    const v = min + ((max - min) * g) / 4;
    const yy = y(v);
    grid += `<line x1="${PL}" y1="${yy}" x2="${W - PR}" y2="${yy}" stroke="#2a3a52" stroke-dasharray="3,4"/>
      <text x="${PL - 8}" y="${yy + 4}" fill="#8ba0bd" font-size="11" text-anchor="end">${v.toFixed(1)}</text>`;
  }
  const paths = series
    .map((s) => {
      const d = history.map((h, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(h[s]).toFixed(1)}`).join('');
      return `<path d="${d}" fill="none" stroke="${colors[s]}" stroke-width="2.2"/>`;
    })
    .join('');
  const labels = [0, Math.floor(history.length / 2), history.length - 1]
    .map((i) => {
      const d = new Date(history[i].t);
      const txt = d.toLocaleDateString('es-VE', { day: '2-digit', month: 'short' }) +
        ' ' + d.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' });
      return `<text x="${x(i)}" y="${H - 8}" fill="#8ba0bd" font-size="11" text-anchor="middle">${txt}</text>`;
    })
    .join('');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">${grid}${paths}${labels}</svg>`;
}

// ---------------- Inicio ----------------
loadRates();
loadEmpleados();
loadProductos();
setInterval(loadRates, 5 * 60 * 1000); // refresca la vista; el servidor actualiza fuentes cada hora
