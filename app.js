(function () {
  const $ = (id) => document.getElementById(id);
  const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const CLAVES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  // arranque: cuántas veces su potencia pide un motor al arrancar.
  const PRESETS = [
    { nombre: 'Lámpara LED', potencia: 10, cantidad: 6, horas: 5 },
    { nombre: 'Heladera', potencia: 120, cantidad: 1, horas: 10, arranque: 3 },
    { nombre: 'Freezer', potencia: 150, cantidad: 1, horas: 10, arranque: 3 },
    { nombre: 'Televisor LED', potencia: 80, cantidad: 1, horas: 4 },
    { nombre: 'Notebook', potencia: 60, cantidad: 1, horas: 5 },
    { nombre: 'Cargador de celular', potencia: 10, cantidad: 2, horas: 3 },
    { nombre: 'Router / Starlink', potencia: 50, cantidad: 1, horas: 24 },
    { nombre: 'Bomba de agua', potencia: 750, cantidad: 1, horas: 0.5, arranque: 3 },
    { nombre: 'Lavarropas', potencia: 500, cantidad: 1, horas: 1, arranque: 2 },
    { nombre: 'Microondas', potencia: 1000, cantidad: 1, horas: 0.25 },
    { nombre: 'Pava eléctrica', potencia: 2000, cantidad: 1, horas: 0.2 },
    { nombre: 'Ventilador', potencia: 50, cantidad: 1, horas: 4 },
    { nombre: 'Bomba de calefacción / caldera', potencia: 100, cantidad: 1, horas: 8, arranque: 2 },
    { nombre: 'Herramienta eléctrica', potencia: 800, cantidad: 1, horas: 0.5, arranque: 2 },
    { nombre: 'Otro', potencia: 100, cantidad: 1, horas: 1 },
  ];

  // Desde dónde llega el visitante: ?origen=... o el sitio que lo trajo (en un iframe, la página que lo contiene).
  const PARAMS = new URLSearchParams(location.search);
  const ORIGEN = (function () {
    if (PARAMS.get('origen')) return PARAMS.get('origen').slice(0, 60);
    try { if (document.referrer) return new URL(document.referrer).hostname.replace(/^www\./, ''); } catch (e) { /* sin referrer */ }
    return 'directo';
  })();

  // Modo insertado en otro sitio (?embed=1): oculta la portada y avisa su altura a la página contenedora.
  if (PARAMS.has('embed')) {
    document.documentElement.classList.add('embed');
    if (window.parent !== window && 'ResizeObserver' in window) {
      new ResizeObserver(() => {
        window.parent.postMessage({ calculadoraSolarAltura: document.documentElement.scrollHeight }, '*');
      }).observe(document.body);
    }
  }

  const estado = {
    lugar: null,        // { nombre, lat, lon }
    mensualH: null,     // irradiación horizontal por mes
    inclinacion: null,  // { beta, minimo, mensual }
    cargas: [],
  };

  // ---------- Ubicación ----------
  async function buscarCiudad() {
    const q = $('ciudad').value.trim();
    if (!q) return;
    $('estado-ubicacion').textContent = 'Buscando...';
    try {
      const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?count=6&language=es&name=' + encodeURIComponent(q));
      const datos = await r.json();
      const lista = $('resultados');
      lista.innerHTML = '';
      if (!datos.results || !datos.results.length) {
        $('estado-ubicacion').textContent = 'No encontramos esa localidad. Probá con otro nombre o usá tu ubicación.';
        lista.hidden = true;
        return;
      }
      $('estado-ubicacion').textContent = 'Elegí tu localidad:';
      for (const c of datos.results) {
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = [c.name, c.admin1, c.country].filter(Boolean).join(', ');
        b.addEventListener('click', () => {
          lista.hidden = true;
          elegirLugar({ nombre: b.textContent, lat: c.latitude, lon: c.longitude });
        });
        li.appendChild(b);
        lista.appendChild(li);
      }
      lista.hidden = false;
    } catch (e) {
      $('estado-ubicacion').textContent = 'No pudimos buscar la localidad. Revisá tu conexión o ingresá las horas de sol a mano.';
    }
  }

  function usarGps() {
    if (!navigator.geolocation) {
      $('estado-ubicacion').textContent = 'Tu navegador no permite obtener la ubicación.';
      return;
    }
    $('estado-ubicacion').textContent = 'Obteniendo tu ubicación...';
    navigator.geolocation.getCurrentPosition(
      (p) => elegirLugar({ nombre: 'Tu ubicación', lat: p.coords.latitude, lon: p.coords.longitude }),
      () => { $('estado-ubicacion').textContent = 'No pudimos obtener tu ubicación. Buscala por nombre.'; },
      { timeout: 10000 }
    );
  }

  // Radiación horizontal media por mes (kWh/m²/día) de los últimos 10 años, desde Open-Meteo.
  async function radiacionOpenMeteo(lat, lon) {
    const url = 'https://archive-api.open-meteo.com/v1/archive?daily=shortwave_radiation_sum&timezone=UTC'
      + '&start_date=2015-01-01&end_date=2024-12-31'
      + '&latitude=' + lat.toFixed(3) + '&longitude=' + lon.toFixed(3);
    const r = await fetch(url);
    if (!r.ok) throw new Error('Open-Meteo HTTP ' + r.status);
    const d = (await r.json()).daily;
    const suma = new Array(12).fill(0), n = new Array(12).fill(0);
    d.time.forEach((t, i) => {
      const v = d.shortwave_radiation_sum[i];
      if (v == null) return;
      const m = parseInt(t.slice(5, 7), 10) - 1;
      suma[m] += v / 3.6; // MJ/m² a kWh/m²
      n[m]++;
    });
    return suma.map((s, m) => (n[m] ? s / n[m] : 0));
  }

  // Alternativa: climatología de NASA POWER.
  async function radiacionNasa(lat, lon) {
    const url = 'https://power.larc.nasa.gov/api/temporal/climatology/point?parameters=ALLSKY_SFC_SW_DWN&community=RE&format=JSON'
      + '&latitude=' + lat.toFixed(3) + '&longitude=' + lon.toFixed(3);
    const r = await fetch(url);
    if (!r.ok) throw new Error('NASA HTTP ' + r.status);
    const p = (await r.json()).properties.parameter.ALLSKY_SFC_SW_DWN;
    return CLAVES.map((k) => p[k]);
  }

  async function elegirLugar(lugar) {
    estado.lugar = lugar;
    $('estado-ubicacion').textContent = 'Descargando datos de radiación para ' + lugar.nombre + '...';
    try {
      let mensual = null;
      for (const fuente of [radiacionOpenMeteo, radiacionNasa]) {
        try {
          mensual = await fuente(lugar.lat, lugar.lon);
          if (mensual.every((v) => v > 0)) break;
          mensual = null;
        } catch (e) {
          console.warn('Fuente de radiación falló:', e);
        }
      }
      if (!mensual) throw new Error('sin datos de radiación');
      estado.mensualH = mensual;
      estado.inclinacion = Solar.mejorInclinacion(mensual, lugar.lat);
      $('estado-ubicacion').textContent = lugar.nombre + ' (' + lugar.lat.toFixed(2) + ', ' + lugar.lon.toFixed(2) + ')';
      $('estado-ubicacion').className = 'estado ok';
      dibujarRadiacion();
    } catch (e) {
      estado.inclinacion = null;
      $('radiacion').hidden = true;
      $('estado-ubicacion').textContent = 'No pudimos descargar los datos de radiación. Ingresá las horas de sol a mano más abajo.';
      $('estado-ubicacion').className = 'estado';
      document.querySelector('details.manual').open = true;
    }
    guardar();
    calcular();
  }

  function dibujarRadiacion() {
    const inc = estado.inclinacion;
    $('radiacion').hidden = false;
    $('inclinacion').textContent = inc.beta + '°';
    $('orientacion').textContent = estado.lugar.lat < 0 ? 'norte' : 'sur';
    const max = Math.max.apply(null, inc.mensual);
    const peor = inc.mensual.indexOf(inc.minimo);
    $('grafico').innerHTML = inc.mensual.map((v, i) =>
      '<div class="barra' + (i === peor ? ' peor' : '') + '" title="' + MESES[i] + ': ' + v.toFixed(1) + ' kWh/m²/día">'
      + '<span class="valor">' + v.toFixed(1) + '</span>'
      + '<span class="col" style="height:' + Math.round(v / max * 100) + '%"></span>'
      + '<span class="mes">' + MESES[i] + '</span></div>'
    ).join('');
  }

  // ---------- Cargas ----------
  function agregarCarga(c) {
    estado.cargas.push(Object.assign({ arranque: 1 }, c));
    dibujarCargas();
    calcular();
  }

  function dibujarCargas() {
    const tb = $('cargas');
    tb.innerHTML = '';
    estado.cargas.forEach((c, i) => {
      const tr = document.createElement('tr');
      tr.innerHTML =
        '<td><input data-k="nombre" type="text" aria-label="Artefacto"></td>' +
        '<td><input data-k="potencia" type="number" min="0" step="1" aria-label="Potencia en W"></td>' +
        '<td><input data-k="cantidad" type="number" min="0" step="1" aria-label="Cantidad"></td>' +
        '<td><input data-k="horas" type="number" min="0" max="24" step="0.25" aria-label="Horas por día"></td>' +
        '<td class="wh"></td>' +
        '<td><button type="button" class="quitar" aria-label="Quitar">✕</button></td>';
      tr.querySelectorAll('input').forEach((inp) => {
        inp.value = c[inp.dataset.k];
        inp.addEventListener('input', () => {
          c[inp.dataset.k] = inp.type === 'number' ? parseFloat(inp.value) || 0 : inp.value;
          actualizarTotales();
          calcular();
        });
      });
      tr.querySelector('.quitar').addEventListener('click', () => {
        estado.cargas.splice(i, 1);
        dibujarCargas();
        calcular();
      });
      tb.appendChild(tr);
    });
    actualizarTotales();
  }

  function actualizarTotales() {
    let total = 0;
    document.querySelectorAll('#cargas tr').forEach((tr, i) => {
      const c = estado.cargas[i];
      const wh = c.potencia * c.cantidad * c.horas;
      total += wh;
      tr.querySelector('.wh').textContent = fmt(wh);
    });
    $('total-wh').textContent = fmt(total) + ' Wh';
  }

  // ---------- Resultado ----------
  function hspActual() {
    const manual = parseFloat($('hsp-manual').value);
    if (manual > 0) return manual;
    return estado.inclinacion ? estado.inclinacion.minimo : null;
  }

  function calcular() {
    guardar();
    const hsp = hspActual();
    const r = hsp ? Solar.dimensionar(estado.cargas, {
      hsp,
      autonomia: parseInt($('autonomia').value, 10) || 2,
      bateria: $('bateria').value,
      panelW: parseInt($('panel').value, 10),
    }) : null;
    if (!r) {
      $('falta').hidden = false;
      $('salida').hidden = true;
      return;
    }
    $('falta').hidden = true;
    $('salida').hidden = false;

    $('r-paneles').textContent = r.paneles + ' × ' + $('panel').value + ' W';
    $('r-paneles-l').textContent = 'Paneles (' + fmt(r.potenciaInstalada) + ' W en total)';
    $('r-bateria').textContent = fmt(r.bateriaAh) + ' Ah a ' + r.tension + ' V';
    $('r-bateria-l').textContent = 'Banco de baterías (' + fmt(r.bateriaWh / 1000, 1) + ' kWh, ' + r.bateria.nombre.split(' ')[0].toLowerCase() + ')';
    $('r-inversor').textContent = r.inversorW ? fmt(r.inversorW) + ' W' : 'Más de ' + fmt(r.inversorMax) + ' W';
    $('r-inversor-l').textContent = 'Inversor de onda senoidal pura, ' + r.tension + ' V';
    $('r-regulador').textContent = r.reguladorComercial ? r.reguladorComercial + ' A' : fmt(r.reguladorA) + ' A';
    $('r-regulador-l').textContent = r.reguladorComercial
      ? 'Regulador de carga MPPT, ' + r.tension + ' V'
      : 'En reguladores MPPT en paralelo, ' + r.tension + ' V';

    const items = [
      'Consumo diario: ' + fmt(r.energiaAC) + ' Wh de los artefactos, ' + fmt(r.energiaDC) + ' Wh desde la batería contando las pérdidas del inversor.',
      'Horas de sol pico del peor mes: ' + hsp.toFixed(1) + '. En ese mes los paneles generan unos ' + fmt(r.generacionDiseño) + ' Wh por día.',
      'Potencia máxima si todo está encendido: ' + fmt(r.picoW) + ' W. Al arrancar un motor el pico puede llegar a ' + fmt(r.arranqueW) + ' W: elegí un inversor que soporte ese pico.',
      'La batería alcanza para ' + $('autonomia').value + ' días sin sol, usando como máximo el ' + Math.round(r.bateria.dod * 100) + '% de su capacidad para cuidar su vida útil.',
    ];
    $('detalle').innerHTML = items.map((t) => '<li>' + t + '</li>').join('');

    estado.ultimo = {
      consumo: Math.round(r.energiaAC), pico: Math.round(r.picoW), hsp: +hsp.toFixed(2),
      paneles: r.paneles, panelW: parseInt($('panel').value, 10), potenciaFV: r.potenciaInstalada,
      bateriaAh: Math.round(r.bateriaAh), tension: r.tension, tipoBateria: r.bateria.nombre,
      inversor: r.inversorW, regulador: r.reguladorComercial || Math.round(r.reguladorA),
    };
    // Registra el cálculo cuando el usuario deja de modificar datos por unos segundos.
    clearTimeout(estado.temporizador);
    estado.temporizador = setTimeout(registrarCalculo, 5000);
  }

  function registrarCalculo() {
    const firma = JSON.stringify([estado.lugar && estado.lugar.nombre, estado.ultimo, $('autonomia').value]);
    if (!estado.ultimo || firma === estado.ultimaFirma) return;
    estado.ultimaFirma = firma;
    enviar({
      tipo: 'calculo',
      lugar: estado.lugar ? estado.lugar.nombre : 'manual',
      lat: estado.lugar ? estado.lugar.lat : '', lon: estado.lugar ? estado.lugar.lon : '',
      autonomia: $('autonomia').value,
      resultado: estado.ultimo,
      visitante: visitante(),
      origen: ORIGEN,
    });
  }

  // Envía datos al script de Google. "no-cors" con text/plain evita el bloqueo entre dominios.
  function enviar(datos) {
    const destino = window.CONFIG && window.CONFIG.registro;
    if (!destino) {
      console.info('Registro sin configurar:', datos);
      return Promise.resolve();
    }
    return fetch(destino, {
      method: 'POST', mode: 'no-cors', keepalive: true,
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(datos),
    }).catch(() => {});
  }

  function visitante() {
    let id = null;
    try { id = localStorage.getItem('calc-solar-visitante'); } catch (e) { /* sin almacenamiento */ }
    if (!id) {
      id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      try { localStorage.setItem('calc-solar-visitante', id); } catch (e) { /* sin almacenamiento */ }
    }
    return id;
  }

  // ---------- Informe ----------
  async function pedirInforme(ev) {
    ev.preventDefault();
    registrarCalculo();
    await enviar({
      tipo: 'lista',
      email: $('email').value,
      lugar: estado.lugar ? estado.lugar.nombre : 'manual',
      autonomia: $('autonomia').value,
      resultado: estado.ultimo,
      origen: ORIGEN,
    });
    if (!(window.CONFIG && window.CONFIG.registro)) {
      $('gracias').textContent = '¡Listo, quedaste anotado! Te avisamos cuando el informe completo esté disponible.';
    }
    $('form-informe').hidden = true;
    $('gracias').hidden = false;
  }

  // ---------- Utilidades ----------
  function fmt(n, dec) {
    return Number(n).toLocaleString('es-AR', { maximumFractionDigits: dec || 0, minimumFractionDigits: dec || 0 });
  }

  function guardar() {
    try {
      localStorage.setItem('calc-solar', JSON.stringify({
        lugar: estado.lugar, cargas: estado.cargas,
        autonomia: $('autonomia').value, bateria: $('bateria').value, panel: $('panel').value,
        hspManual: $('hsp-manual').value,
      }));
    } catch (e) { /* sin almacenamiento */ }
  }

  function restaurar() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem('calc-solar')); } catch (e) { s = null; }
    if (s) {
      if (s.autonomia) $('autonomia').value = s.autonomia;
      if (s.bateria) $('bateria').value = s.bateria;
      if (s.panel) $('panel').value = s.panel;
      if (s.hspManual) $('hsp-manual').value = s.hspManual;
      if (Array.isArray(s.cargas)) estado.cargas = s.cargas;
      if (s.lugar) { $('ciudad').value = s.lugar.nombre; elegirLugar(s.lugar); }
    } else {
      estado.cargas = [PRESETS[0], PRESETS[1], PRESETS[3], PRESETS[5]].map((c) => Object.assign({ arranque: 1 }, c));
    }
    dibujarCargas();
    calcular();
  }

  // ---------- Inicio ----------
  $('preset').innerHTML = PRESETS.map((p, i) => '<option value="' + i + '">' + p.nombre + ' (' + p.potencia + ' W)</option>').join('');
  $('agregar').addEventListener('click', () => agregarCarga(Object.assign({}, PRESETS[$('preset').value])));
  $('buscar').addEventListener('click', buscarCiudad);
  $('ciudad').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); buscarCiudad(); } });
  $('gps').addEventListener('click', usarGps);
  ['autonomia', 'bateria', 'panel', 'hsp-manual'].forEach((id) => $(id).addEventListener('input', calcular));
  $('form-informe').addEventListener('submit', pedirInforme);
  restaurar();
})();
