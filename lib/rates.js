/**
 * Obtención de tasas de cambio:
 *  - BCV: scraping de la página oficial www.bcv.org.ve (con respaldo en pydolarve.org)
 *  - Binance P2P: API pública de Binance (promedio de las medianas de compra y venta de USDT/VES)
 *
 * Mantiene una caché en memoria y un historial en disco (data/history.json).
 */

const https = require('https');
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const HISTORY_FILE = path.join(DATA_DIR, 'history.json');
const MAX_HISTORY = 24 * 90; // ~90 días de registros horarios

// El sitio del BCV usa un certificado que Windows no valida; se omite la verificación solo para ese host.
const insecureAgent = new https.Agent({ rejectUnauthorized: false });

function httpRequest(url, { method = 'GET', headers = {}, body = null, insecure = false, timeout = 25000 } = {}) {
  return new Promise((resolve, reject) => {
    const options = {
      method,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) TasaVzla/1.0', ...headers },
      agent: insecure ? insecureAgent : undefined,
      timeout,
    };
    const req = https.request(url, options, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return resolve(httpRequest(new URL(res.headers.location, url).href, { method, headers, body, insecure, timeout }));
      }
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(data);
        else reject(new Error(`HTTP ${res.statusCode} en ${url}`));
      });
    });
    req.on('timeout', () => req.destroy(new Error(`Timeout en ${url}`)));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

/** Convierte "667,05000000" (formato venezolano) a número. */
function parseVeNumber(text) {
  const n = parseFloat(String(text).trim().replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
}

async function fetchBCVOficial() {
  const html = await httpRequest('https://www.bcv.org.ve/', { insecure: true });
  const dolarBlock = html.match(/id="dolar"[\s\S]{0,600}?<strong[^>]*>\s*([\d.,]+)\s*<\/strong>/i);
  const rate = dolarBlock ? parseVeNumber(dolarBlock[1]) : null;
  if (!rate) throw new Error('No se encontró la tasa en la página del BCV');
  const dateMatch = html.match(/date-display-single[^>]*content="([^"]+)"/i);
  return { rate, effectiveDate: dateMatch ? dateMatch[1] : null, source: 'bcv.org.ve' };
}

async function fetchBCVFallback() {
  const json = await httpRequest('https://pydolarve.org/api/v2/dollar?page=bcv');
  const data = JSON.parse(json);
  const usd = data && data.monitors && data.monitors.usd;
  const rate = usd ? Number(usd.price) : null;
  if (!rate) throw new Error('Respuesta inesperada de pydolarve');
  return { rate, effectiveDate: usd.last_update || null, source: 'pydolarve.org' };
}

async function fetchBCV() {
  try {
    return await fetchBCVOficial();
  } catch (err) {
    console.warn('BCV oficial falló, usando respaldo:', err.message);
    return await fetchBCVFallback();
  }
}

async function fetchBinanceSide(tradeType) {
  const body = JSON.stringify({
    asset: 'USDT',
    fiat: 'VES',
    tradeType,
    page: 1,
    rows: 10,
    payTypes: [],
    publisherType: null,
  });
  const json = await httpRequest('https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
  const data = JSON.parse(json);
  const prices = (data.data || [])
    .map((item) => Number(item.adv && item.adv.price))
    .filter((p) => Number.isFinite(p) && p > 0);
  if (!prices.length) throw new Error(`Sin anuncios P2P (${tradeType})`);
  prices.sort((a, b) => a - b);
  const mid = Math.floor(prices.length / 2);
  return prices.length % 2 ? prices[mid] : (prices[mid - 1] + prices[mid]) / 2;
}

/** Tasa Binance = promedio entre la mediana de venta y la de compra (como Exchange Monitor). */
async function fetchBinance() {
  const [buy, sell] = await Promise.all([fetchBinanceSide('BUY'), fetchBinanceSide('SELL')]);
  return { rate: (buy + sell) / 2, buy, sell, source: 'p2p.binance.com' };
}

// ---------------- Caché y historial ----------------

let cache = {
  bcv: null,
  binance: null,
  promedio: null,
  brechaPct: null, // % de diferencia de Binance sobre BCV
  updatedAt: null,
  errors: [],
};

function loadHistory() {
  try {
    return JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
  } catch {
    return [];
  }
}

function saveHistoryPoint(point) {
  const history = loadHistory();
  history.push(point);
  if (history.length > MAX_HISTORY) history.splice(0, history.length - MAX_HISTORY);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(HISTORY_FILE, JSON.stringify(history));
}

async function refreshRates() {
  const errors = [];
  const [bcvRes, binRes] = await Promise.allSettled([fetchBCV(), fetchBinance()]);

  const bcv = bcvRes.status === 'fulfilled' ? bcvRes.value : (errors.push('BCV: ' + bcvRes.reason.message), cache.bcv);
  const binance = binRes.status === 'fulfilled' ? binRes.value : (errors.push('Binance: ' + binRes.reason.message), cache.binance);

  if (bcv && binance) {
    const promedio = (bcv.rate + binance.rate) / 2;
    const brechaPct = ((binance.rate - bcv.rate) / bcv.rate) * 100;
    cache = { bcv, binance, promedio, brechaPct, updatedAt: new Date().toISOString(), errors };
    if (bcvRes.status === 'fulfilled' && binRes.status === 'fulfilled') {
      saveHistoryPoint({ t: cache.updatedAt, bcv: bcv.rate, binance: binance.rate, promedio });
    }
  } else {
    cache.errors = errors;
  }
  if (errors.length) console.warn('Errores al actualizar tasas:', errors.join(' | '));
  return cache;
}

function getRates() {
  return cache;
}

function getHistory() {
  return loadHistory();
}

module.exports = { refreshRates, getRates, getHistory };
