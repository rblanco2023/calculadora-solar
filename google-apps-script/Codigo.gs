/**
 * Recibe los datos de la calculadora solar y los guarda en la planilla
 * "Calculadora solar - registros". A quien se suma a la lista de espera
 * le envía un email con el resumen de su cálculo.
 *
 * Implementación: Implementar > Nueva implementación > Aplicación web,
 * "Ejecutar como: yo", "Quién tiene acceso: cualquier persona".
 */

const PLANILLA_ID = '1rAYHyRd9Z0eiZzt4ygpbTjHCD_ZkKWDliE8m1c2Xfxk';
const URL_CALCULADORA = 'https://rblanco2023.github.io/calculadora-solar/';
const MAX_EMAILS_POR_DIA = 80; // la cuota gratuita de Gmail es de 100 por día

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.tryLock(10000);
  try {
    const d = JSON.parse(e.postData.contents);
    const ss = SpreadsheetApp.openById(PLANILLA_ID);
    if (d.tipo === 'calculo') guardarCalculo(ss, d);
    else if (d.tipo === 'lista') guardarEmail(ss, d);
  } catch (err) {
    console.error(err);
  } finally {
    lock.releaseLock();
  }
  return ContentService.createTextOutput('ok');
}

// Para comprobar en el navegador que la implementación responde.
function doGet() {
  return ContentService.createTextOutput('La calculadora solar está conectada.');
}

function guardarCalculo(ss, d) {
  const r = d.resultado || {};
  ss.getSheetByName('Cálculos').appendRow([
    new Date(), texto(d.lugar), num(d.lat), num(d.lon),
    num(r.consumo), num(r.pico), num(r.hsp), num(r.paneles), num(r.potenciaFV),
    num(r.bateriaAh), num(r.tension), texto(r.tipoBateria), num(r.inversor), num(r.regulador),
    num(d.autonomia), texto(d.visitante), texto(d.origen || 'directo'),
  ]);
}

function guardarEmail(ss, d) {
  const email = String(d.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return;
  const hoja = ss.getSheetByName('Lista de espera');
  const r = d.resultado || {};

  // Un solo registro y un solo email por dirección.
  const existentes = hoja.getLastRow() > 1
    ? hoja.getRange(2, 2, hoja.getLastRow() - 1, 1).getValues().map((f) => String(f[0]).toLowerCase())
    : [];
  if (existentes.indexOf(email) !== -1) return;

  let enviado = 'No';
  if (MailApp.getRemainingDailyQuota() > 100 - MAX_EMAILS_POR_DIA && r.paneles) {
    try {
      enviarResumen(email, d.lugar, r, d.autonomia);
      enviado = 'Sí';
    } catch (err) {
      console.error(err);
    }
  }
  hoja.appendRow([
    new Date(), texto(email), texto(d.lugar), num(r.consumo), num(r.paneles),
    num(r.bateriaAh), num(r.tension), num(r.inversor), enviado, texto(d.origen || 'directo'),
  ]);
}

function enviarResumen(email, lugar, r, autonomia) {
  const f = (n) => Number(n).toLocaleString('es-AR', { maximumFractionDigits: 0 });
  const filas = [
    ['Ubicación', texto(lugar) || 'sin indicar'],
    ['Consumo diario', f(r.consumo) + ' Wh'],
    ['Horas de sol del peor mes', Number(r.hsp).toFixed(1)],
    ['Paneles', r.paneles + ' de ' + f(r.panelW) + ' W (' + f(r.potenciaFV) + ' W en total)'],
    ['Banco de baterías', f(r.bateriaAh) + ' Ah a ' + r.tension + ' V, ' + texto(r.tipoBateria)],
    ['Autonomía', (autonomia || '-') + ' días sin sol'],
    ['Inversor', r.inversor ? f(r.inversor) + ' W, onda senoidal pura' : 'a definir'],
    ['Regulador MPPT', f(r.regulador) + ' A'],
  ];
  const html =
    '<div style="font-family:Arial,sans-serif;color:#1d2321;max-width:560px">' +
    '<h2 style="color:#17463a">Tu sistema solar aislado</h2>' +
    '<p>Gracias por usar la calculadora. Este es el resumen de tu cálculo:</p>' +
    '<table style="border-collapse:collapse;width:100%">' +
    filas.map((x) => '<tr><td style="padding:6px;border-bottom:1px solid #e2ded3;color:#5b6662">' + escapar(x[0]) +
      '</td><td style="padding:6px;border-bottom:1px solid #e2ded3"><strong>' + escapar(x[1]) + '</strong></td></tr>').join('') +
    '</table>' +
    '<p>Quedaste anotado en la lista de espera del <strong>informe completo</strong>: lista de materiales, esquema unifilar, ' +
    'sección de cables y costos. Te escribimos cuando esté disponible.</p>' +
    '<p><a href="' + URL_CALCULADORA + '">Volver a la calculadora</a></p>' +
    '<p style="font-size:12px;color:#5b6662">Resultado orientativo. La instalación debe hacerla o revisarla un electricista matriculado.</p>' +
    '</div>';
  const plano = filas.map((x) => x[0] + ': ' + x[1]).join('\n') +
    '\n\nQuedaste anotado en la lista de espera del informe completo.\n' + URL_CALCULADORA;
  MailApp.sendEmail({ to: email, subject: 'Tu cálculo solar', body: plano, htmlBody: html, name: 'Calculadora solar' });
}

// Evita que un texto se interprete como fórmula y limita su largo.
function texto(v) {
  const s = String(v == null ? '' : v).slice(0, 200);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function num(v) {
  const n = Number(v);
  return isFinite(n) ? Math.round(n * 100) / 100 : '';
}

function escapar(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// Ejecutá esta función una vez desde el editor para autorizar el acceso a la planilla y al envío de emails.
function autorizar() {
  SpreadsheetApp.openById(PLANILLA_ID).getName();
  console.log('Emails disponibles hoy: ' + MailApp.getRemainingDailyQuota());
}
