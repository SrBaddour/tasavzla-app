/**
 * TasaVzla — Servidor principal.
 * Dashboard de tasas BCV / Binance P2P / Promedio con actualización horaria,
 * calculadora, nómina de empleados y panel de lista de precios vía Excel.
 */

const express = require('express');
const multer = require('multer');
const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');
const { refreshRates, getRates, getHistory } = require('./lib/rates');

const PORT = process.env.PORT || 3000;
const REFRESH_MS = 60 * 60 * 1000; // 1 hora
const DATA_DIR = path.join(__dirname, 'data');
const PRODUCTS_FILE = path.join(DATA_DIR, 'productos.json');
const EMPLOYEES_FILE = path.join(DATA_DIR, 'empleados.json');

const app = express();

// Protección con contraseña (para uso en línea). Se activa definiendo la
// variable de entorno ACCESS_PASSWORD; en local sin definirla no pide nada.
const PASSWORD = process.env.ACCESS_PASSWORD;
if (PASSWORD) {
  app.use((req, res, next) => {
    const auth = req.headers.authorization || '';
    const b64 = auth.startsWith('Basic ') ? auth.slice(6) : '';
    const pass = b64 ? Buffer.from(b64, 'base64').toString().split(':').slice(1).join(':') : '';
    if (pass === PASSWORD) return next();
    res.set('WWW-Authenticate', 'Basic realm="TasaVzla"');
    res.status(401).send('Autenticación requerida');
  });
}

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}

// ---------------- API de tasas ----------------

app.get('/api/rates', (req, res) => res.json(getRates()));

app.post('/api/rates/refresh', async (req, res) => {
  res.json(await refreshRates());
});

app.get('/api/history', (req, res) => res.json(getHistory()));

// ---------------- Empleados / nómina ----------------

app.get('/api/empleados', (req, res) => res.json(readJson(EMPLOYEES_FILE, [])));

app.post('/api/empleados', (req, res) => {
  const empleados = Array.isArray(req.body) ? req.body : [];
  for (const e of empleados) {
    if (typeof e.nombre !== 'string' || !Number.isFinite(Number(e.sueldoUsd))) {
      return res.status(400).json({ error: 'Cada empleado debe tener nombre y sueldoUsd numérico' });
    }
  }
  writeJson(EMPLOYEES_FILE, empleados);
  res.json({ ok: true });
});

// ---------------- Lista de precios (Excel) ----------------

app.get('/api/productos', (req, res) => res.json(readJson(PRODUCTS_FILE, [])));

app.post('/api/productos/upload', upload.single('archivo'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No se recibió ningún archivo' });
  let rows;
  try {
    const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
  } catch (err) {
    return res.status(400).json({ error: 'No se pudo leer el archivo Excel: ' + err.message });
  }

  // Acepta encabezados con variantes: Codigo/Código/CODIGO, Nombre/Descripcion, Precio/Precio USD...
  const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const findKey = (row, candidates) =>
    Object.keys(row).find((k) => candidates.some((c) => norm(k).startsWith(c)));

  const productos = [];
  const descartadas = [];
  rows.forEach((row, i) => {
    const kCodigo = findKey(row, ['codigo', 'cod', 'sku']);
    const kNombre = findKey(row, ['nombre', 'descripcion', 'producto', 'articulo']);
    const kPrecio = findKey(row, ['precio', 'price', 'usd', 'costo']);
    const precio = Number(String(kPrecio ? row[kPrecio] : '').replace(',', '.'));
    if (!kPrecio || !Number.isFinite(precio) || precio <= 0) {
      descartadas.push(i + 2); // +2: fila de Excel (encabezado + índice base 1)
      return;
    }
    productos.push({
      codigo: kCodigo ? String(row[kCodigo]).trim() : '',
      nombre: kNombre ? String(row[kNombre]).trim() : '',
      precioUsd: precio,
    });
  });

  if (!productos.length) {
    return res.status(400).json({ error: 'No se encontraron filas válidas. Verifique las columnas Codigo, Nombre, Precio.' });
  }
  writeJson(PRODUCTS_FILE, productos);
  res.json({ ok: true, cargados: productos.length, descartadas });
});

app.get('/api/productos/export', (req, res) => {
  const productos = readJson(PRODUCTS_FILE, []);
  const rates = getRates();
  if (!rates.bcv || !rates.binance) return res.status(503).json({ error: 'Tasas no disponibles todavía' });

  const filas = productos.map((p) => ({
    'Código': p.codigo,
    'Nombre': p.nombre,
    'Precio USD': p.precioUsd,
    'Bs BCV': +(p.precioUsd * rates.bcv.rate).toFixed(2),
    'Bs Binance': +(p.precioUsd * rates.binance.rate).toFixed(2),
    'Bs Promedio': +(p.precioUsd * rates.promedio).toFixed(2),
    '% Binance vs BCV': +rates.brechaPct.toFixed(2),
  }));
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(filas);
  ws['!cols'] = [{ wch: 12 }, { wch: 35 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, ws, 'Precios');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  const fecha = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Disposition', `attachment; filename="precios_bolivares_${fecha}.xlsx"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

// ---------------- Arranque ----------------

refreshRates().then(() => {
  console.log('Tasas iniciales cargadas.');
});
setInterval(refreshRates, REFRESH_MS);

app.listen(PORT, () => {
  console.log(`\n  TasaVzla corriendo en  http://localhost:${PORT}\n`);
});
