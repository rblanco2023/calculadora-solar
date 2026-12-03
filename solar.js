// Cálculos de dimensionamiento solar aislado (off-grid).
// Funciones puras, sin dependencias del navegador, para poder probarlas con Node.

(function (root) {
  const DEG = Math.PI / 180;

  // Día representativo de cada mes (Klein, 1977).
  const DIA_MES = [17, 47, 75, 105, 135, 162, 198, 228, 258, 288, 318, 344];

  function declinacion(n) {
    return 23.45 * Math.sin(DEG * (360 * (284 + n) / 365)); // grados
  }

  // Irradiación extraterrestre diaria sobre plano horizontal, kWh/m²/día.
  function extraterrestre(latDeg, n) {
    const phi = latDeg * DEG;
    const d = declinacion(n) * DEG;
    const ws = Math.acos(Math.max(-1, Math.min(1, -Math.tan(phi) * Math.tan(d))));
    const gsc = 1.367; // kW/m²
    const e = 1 + 0.033 * Math.cos(DEG * 360 * n / 365);
    return (24 / Math.PI) * gsc * e *
      (Math.cos(phi) * Math.cos(d) * Math.sin(ws) + ws * Math.sin(phi) * Math.sin(d));
  }

  // Irradiación media mensual sobre plano inclinado orientado al ecuador
  // (modelo isotrópico de Liu y Jordan, fracción difusa de Erbs).
  // H: irradiación horizontal (kWh/m²/día); betaDeg: inclinación; rho: albedo.
  function inclinada(H, latDeg, mes, betaDeg, rho) {
    if (rho === undefined) rho = 0.2;
    const n = DIA_MES[mes];
    // Simetría: el hemisferio sur se trata como el norte con declinación invertida.
    const sur = latDeg < 0;
    const phi = Math.abs(latDeg) * DEG;
    const d = (sur ? -1 : 1) * declinacion(n) * DEG;
    const beta = betaDeg * DEG;

    const H0 = extraterrestre(Math.abs(latDeg), sur ? diaEspejo(n) : n);
    if (H0 <= 0 || H <= 0) return 0;
    const Kt = Math.min(0.8, Math.max(0.1, H / H0));

    const ws = Math.acos(Math.max(-1, Math.min(1, -Math.tan(phi) * Math.tan(d))));
    const fd = ws <= 81.4 * DEG
      ? 1.391 - 3.560 * Kt + 4.189 * Kt * Kt - 2.137 * Kt * Kt * Kt
      : 1.311 - 3.022 * Kt + 3.427 * Kt * Kt - 1.821 * Kt * Kt * Kt;
    const Hd = H * Math.max(0, Math.min(1, fd));

    const wsp = Math.min(ws, Math.acos(Math.max(-1, Math.min(1, -Math.tan(phi - beta) * Math.tan(d)))));
    const num = Math.cos(phi - beta) * Math.cos(d) * Math.sin(wsp) + wsp * Math.sin(phi - beta) * Math.sin(d);
    const den = Math.cos(phi) * Math.cos(d) * Math.sin(ws) + ws * Math.sin(phi) * Math.sin(d);
    const Rb = den > 0 ? Math.max(0, num / den) : 0;

    return (H - Hd) * Rb + Hd * (1 + Math.cos(beta)) / 2 + H * rho * (1 - Math.cos(beta)) / 2;
  }

  // Día del año con la misma declinación pero de signo opuesto (para el hemisferio sur).
  function diaEspejo(n) {
    return ((n + 182) % 365) || 365;
  }

  // Busca la inclinación que maximiza el peor mes (criterio para sistemas aislados).
  function mejorInclinacion(Hmensual, latDeg) {
    let mejor = { beta: 0, minimo: -1, mensual: [] };
    for (let beta = 0; beta <= 80; beta += 5) {
      const mensual = Hmensual.map((H, m) => inclinada(H, latDeg, m, beta));
      const minimo = Math.min.apply(null, mensual);
      if (minimo > mejor.minimo) mejor = { beta, minimo, mensual };
    }
    return mejor;
  }

  const BATERIAS = {
    litio: { nombre: 'Litio (LiFePO4)', dod: 0.8, eficiencia: 0.95 },
    plomo: { nombre: 'Plomo-ácido / AGM / Gel', dod: 0.5, eficiencia: 0.85 },
  };

  const INVERSORES = [300, 600, 1000, 1500, 2000, 3000, 4000, 5000, 6000, 8000, 10000, 12000];
  const REGULADORES = [10, 20, 30, 40, 50, 60, 80, 100];

  function siguiente(lista, valor) {
    for (const v of lista) if (v >= valor) return v;
    return null; // mayor que el máximo: se arma con varias unidades
  }

  // cargas: [{ nombre, potencia (W), cantidad, horas, arranque (multiplicador, 1 si no tiene motor) }]
  // opciones: { hsp, autonomia, bateria, panelW, eficienciaInversor, rendimiento }
  function dimensionar(cargas, opciones) {
    const o = Object.assign({
      autonomia: 2, bateria: 'litio', panelW: 450, eficienciaInversor: 0.92, rendimiento: 0.8,
    }, opciones);
    const bat = BATERIAS[o.bateria];

    let energiaAC = 0, picoW = 0, arranqueW = 0, maxExtraArranque = 0;
    for (const c of cargas) {
      const p = (+c.potencia || 0) * (+c.cantidad || 0);
      energiaAC += p * (+c.horas || 0);
      picoW += p;
      const extra = (+c.potencia || 0) * (((+c.arranque) || 1) - 1);
      if (extra > maxExtraArranque) maxExtraArranque = extra;
    }
    // Se supone que arranca un motor a la vez mientras todo lo demás está encendido.
    arranqueW = picoW + maxExtraArranque;

    if (energiaAC <= 0 || !(o.hsp > 0)) return null;

    const energiaDC = energiaAC / o.eficienciaInversor; // Wh/día que sale de la batería

    let tension = 12;
    if (energiaDC > 1500 || picoW > 1200) tension = 24;
    if (energiaDC > 4000 || picoW > 2500) tension = 48;

    const potenciaFV = energiaDC / (bat.eficiencia * o.hsp * o.rendimiento);
    const paneles = Math.max(1, Math.ceil(potenciaFV / o.panelW));
    const potenciaInstalada = paneles * o.panelW;

    const bateriaWh = energiaDC * o.autonomia / bat.dod;
    const bateriaAh = bateriaWh / tension;

    const inversorW = siguiente(INVERSORES, picoW * 1.25);
    // Un MPPT se elige por su corriente de salida hacia la batería.
    const reguladorA = potenciaInstalada / tension;

    return {
      energiaAC, energiaDC, picoW, arranqueW, tension,
      potenciaFV, paneles, potenciaInstalada,
      bateriaWh, bateriaAh, bateria: bat,
      inversorW, inversorMax: INVERSORES[INVERSORES.length - 1],
      reguladorA, reguladorComercial: siguiente(REGULADORES, reguladorA),
      generacionDiseño: potenciaInstalada * o.hsp * o.rendimiento,
    };
  }

  const api = { inclinada, mejorInclinacion, dimensionar, extraterrestre, BATERIAS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Solar = api;
})(this);
