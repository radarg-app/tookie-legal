// Calculadoras de las subpáginas de la web de Tookie (spec 07, sección F). Sin dependencias, sin red.
//
// - Mismas cuentas que la app. De dónde sale cada una:
//     valor hora ........ calcularValorHora (src/utils/finanzas.ts): sueldo / (5 días × 8 h × 52/12)
//     horas ............. calcularHoras (src/screens/herramientas/calculos.ts): precio / valor hora
//     invertido ......... calcularValorFuturo (finanzas.ts): precio × (1 + tasa/100)^años
//     aportes por mes ... proyectarInversion (src/screens/herramientas/contrato.ts): tasa mensual equivalente
//     deudas ............ ordenDelPlan, simularDeudas, compararPlan, sugerenciasExtra (src/utils/planDeudas.ts)
//     duración .......... formatDuracionTrabajo (finanzas.ts)
//   Si una fórmula cambia en la app, cambia acá y en web/paginas/prueba-herramientas.cjs en el mismo commit.
// - Privado: nada de lo que se escribe se manda, se guarda ni va a la dirección de la página.
// - Mejora progresiva: plantillas/herramientas.cjs imprime el formulario con el ejemplo y su resultado YA
//   calculado (con las funciones de este mismo archivo, cargado con require). En el navegador, iniciar() vuelve
//   a calcular en cada cambio.
// - En Node: require('./herramientas.js') da las funciones puras (prueba-herramientas.cjs las prueba).
//
// Escrito con `var` y funciones comunes a propósito: el armado copia este archivo tal cual (sin transpilar).
(function (raiz, fabrica) {
  var api = fabrica();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    raiz.TookieHerramientas = api;
    if (raiz.document) api.iniciar(raiz.document);
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ───────────────────────────── Constantes de la app ─────────────────────────────
  var SEMANAS_POR_MES = 52 / 12;
  var HORAS_DIA = 8; // HORAS_JORNADA_DEFAULT (contrato.ts)
  var DIAS_SEMANA = 5; // DIAS_SEMANA_DEFAULT
  var HORAS_MES = DIAS_SEMANA * HORAS_DIA * SEMANAS_POR_MES; // 173,33
  var HORAS_SEMANA = DIAS_SEMANA * HORAS_DIA; // 40
  var TASA_INICIAL = 10; // % anual
  var ANIOS_INICIAL = 20;
  var MAX_ANIOS = 100;
  var TOPE_MESES = 600; // planDeudas.ts
  var CERO = 0.005;
  var MAX_ENTRADA = 1e12; // más que esto en un campo se toma como un error de tipeo

  function esNumero(x) {
    return typeof x === 'number' && isFinite(x);
  }
  function positivo(x) {
    return esNumero(x) && x > 0;
  }
  /** Como saturarNumeroFinito de la app: nunca NaN ni Infinity en un resultado. */
  function saturar(x) {
    if (typeof x !== 'number' || x !== x) return NaN;
    if (x === Infinity) return Number.MAX_VALUE;
    if (x === -Infinity) return -Number.MAX_VALUE;
    return x;
  }

  // ───────────────────────────── Cuentas puras ─────────────────────────────

  /** Valor de la hora. modo 'hora': es lo que se escribió; 'mes': sueldo / 173,33. NaN si no hay dato. */
  function valorHora(pago, modo) {
    if (!positivo(pago)) return NaN;
    return modo === 'mes' ? pago / HORAS_MES : pago;
  }

  /** precio × (1 + tasa/100)^años. */
  function valorFuturo(precio, tasaPct, anios) {
    if (!positivo(precio) || !esNumero(tasaPct) || tasaPct < 0 || !esNumero(anios) || anios < 0) return NaN;
    return saturar(precio * Math.pow(1 + tasaPct / 100, anios));
  }

  /** Aportes iguales a fin de cada mes, sin capital inicial (proyectarInversion). */
  function aportesFuturos(porMes, tasaPct, anios) {
    if (!positivo(porMes) || !esNumero(tasaPct) || tasaPct < 0 || !positivo(anios)) return NaN;
    var r = tasaPct / 100;
    if (r === 0) return saturar(porMes * 12 * anios);
    var tasaMensual = Math.pow(1 + r, 1 / 12) - 1;
    return saturar((porMes * (Math.pow(1 + r, anios) - 1)) / tasaMensual);
  }

  /** F.1 · ¿Cuántas horas de trabajo cuesta? */
  function horas(e) {
    var vh = valorHora(e.pago, e.modo);
    if (!positivo(e.precio) || !positivo(vh)) return null;
    var h = saturar(e.precio / vh);
    return {
      valorHora: vh,
      horas: h,
      dias: h >= HORAS_DIA ? h / HORAS_DIA : null,
      invertido: valorFuturo(e.precio, TASA_INICIAL, ANIOS_INICIAL),
      anios: ANIOS_INICIAL,
      tasa: TASA_INICIAL,
    };
  }

  // F.2 · Deudas (port de src/utils/planDeudas.ts, sin `yaResueltasEsteMes`).
  function sirveParaPlan(d) {
    return !!d && esNumero(d.saldo) && d.saldo > CERO && esNumero(d.tasaAnual) && d.tasaAnual >= 0 && positivo(d.pagoMinimo);
  }

  function ordenDelPlan(deudas, estrategia) {
    var indices = [];
    for (var i = 0; i < deudas.length; i += 1) indices.push(i);
    return indices.sort(function (a, b) {
      var da = deudas[a];
      var db = deudas[b];
      if (estrategia === 'avalancha') {
        if (db.tasaAnual !== da.tasaAnual) return db.tasaAnual - da.tasaAnual;
        if (da.saldo !== db.saldo) return da.saldo - db.saldo;
      } else {
        if (da.saldo !== db.saldo) return da.saldo - db.saldo;
        if (db.tasaAnual !== da.tasaAnual) return db.tasaAnual - da.tasaAnual;
      }
      return a - b;
    });
  }

  function simularDeudas(deudas, extraMensual, estrategia, conPlan) {
    if (conPlan === undefined) conPlan = true;
    var extra = conPlan && positivo(extraMensual) ? extraMensual : 0;
    var saldos = [];
    var interes = [];
    var mesFin = [];
    var totalMinimos = 0;
    var i;
    for (i = 0; i < deudas.length; i += 1) {
      saldos.push(deudas[i].saldo);
      interes.push(0);
      mesFin.push(null);
      totalMinimos += deudas[i].pagoMinimo;
    }
    var orden = ordenDelPlan(deudas, estrategia);
    var pagoMensual = totalMinimos + extra;
    var abiertas = function () {
      for (var k = 0; k < saldos.length; k += 1) if (saldos[k] > CERO) return true;
      return false;
    };
    var mes = 0;
    while (mes < TOPE_MESES && abiertas()) {
      mes += 1;
      // 1) Interés del mes.
      for (i = 0; i < saldos.length; i += 1) {
        if (saldos[i] <= CERO) continue;
        var int = (saldos[i] * deudas[i].tasaAnual) / 100 / 12;
        saldos[i] += int;
        interes[i] += int;
      }
      // 2) Cuotas mínimas.
      var sobra = pagoMensual;
      for (i = 0; i < saldos.length; i += 1) {
        if (saldos[i] <= CERO) continue;
        var pago = Math.min(saldos[i], deudas[i].pagoMinimo);
        saldos[i] -= pago;
        sobra -= pago;
      }
      // 3) Con plan, lo que sobra va a la primera deuda abierta del orden (y sigue si la termina).
      if (conPlan) {
        for (var o = 0; o < orden.length; o += 1) {
          var j = orden[o];
          if (sobra <= CERO) break;
          if (saldos[j] <= CERO) continue;
          var mas = Math.min(saldos[j], sobra);
          saldos[j] -= mas;
          sobra -= mas;
        }
      }
      for (i = 0; i < saldos.length; i += 1) {
        if (mesFin[i] === null && saldos[i] <= CERO) {
          saldos[i] = 0;
          mesFin[i] = mes;
        }
      }
    }
    var termina = true;
    var meses = 0;
    var interesTotal = 0;
    for (i = 0; i < mesFin.length; i += 1) {
      if (mesFin[i] === null) termina = false;
      else if (mesFin[i] > meses) meses = mesFin[i];
      interesTotal += interes[i];
    }
    var lista = [];
    for (i = 0; i < orden.length; i += 1) {
      var d = deudas[orden[i]];
      lista.push({ id: d.id, nombre: d.nombre, orden: i + 1, mesFin: mesFin[orden[i]], interes: saturar(interes[orden[i]]) });
    }
    return {
      estado: termina ? 'ok' : 'noTermina',
      meses: termina ? meses : TOPE_MESES,
      interesTotal: saturar(interesTotal),
      deudas: lista,
      pagoMensual: pagoMensual,
    };
  }

  function compararPlan(deudas, extraMensual, estrategia) {
    var plan = simularDeudas(deudas, extraMensual, estrategia, true);
    var soloMinimos = simularDeudas(deudas, 0, estrategia, false);
    var comparable = soloMinimos.estado === 'ok' && plan.estado === 'ok';
    return {
      plan: plan,
      soloMinimos: soloMinimos,
      interesAhorrado: comparable ? Math.max(0, soloMinimos.interesTotal - plan.interesTotal) : null,
      mesesAntes: comparable ? Math.max(0, soloMinimos.meses - plan.meses) : null,
    };
  }

  /** Un número "lindo" cerca de x: 1, 2, 2,5 o 5 por una potencia de 10. */
  function redondearLindo(x) {
    if (!positivo(x)) return 0;
    var potencia = Math.pow(10, Math.floor(Math.log(x) / Math.LN10 + 1e-12));
    var factores = [1, 2, 2.5, 5, 10];
    var mejor = factores[0] * potencia;
    for (var i = 1; i < factores.length; i += 1) {
      var c = factores[i] * potencia;
      if (Math.abs(c - x) < Math.abs(mejor - x)) mejor = c;
    }
    return mejor;
  }

  function sugerenciasExtra(totalMinimos) {
    if (!positivo(totalMinimos)) return [];
    var salida = [];
    var fracciones = [0.1, 0.25, 0.5];
    for (var i = 0; i < fracciones.length; i += 1) {
      var v = redondearLindo(totalMinimos * fracciones[i]);
      if (v > 0 && salida.indexOf(v) < 0) salida.push(v);
    }
    return salida;
  }

  /** F.2 completo: e = { deudas: [{nombre, saldo, tasaAnual, pagoMinimo}], extra, orden: 'avalancha'|'bolaDeNieve' }. */
  function deudas(e) {
    var validas = [];
    var ignoradas = 0;
    var lista = (e && e.deudas) || [];
    for (var i = 0; i < lista.length && validas.length < 8; i += 1) {
      var d = lista[i];
      if (sirveParaPlan(d)) validas.push({ id: String(i + 1), nombre: d.nombre || '', saldo: d.saldo, tasaAnual: d.tasaAnual, pagoMinimo: d.pagoMinimo });
      else ignoradas += 1;
    }
    if (!validas.length) return { validas: 0, ignoradas: ignoradas };
    var orden = e.orden === 'bolaDeNieve' ? 'bolaDeNieve' : 'avalancha';
    var otro = orden === 'avalancha' ? 'bolaDeNieve' : 'avalancha';
    var extra = positivo(e.extra) ? e.extra : 0;
    var c = compararPlan(validas, extra, orden);
    var totalMinimos = 0;
    for (var k = 0; k < validas.length; k += 1) totalMinimos += validas[k].pagoMinimo;
    return {
      validas: validas.length,
      ignoradas: ignoradas,
      orden: orden,
      otroOrden: otro,
      extra: extra,
      plan: c.plan,
      soloMinimos: c.soloMinimos,
      interesAhorrado: c.interesAhorrado,
      mesesAntes: c.mesesAntes,
      otro: simularDeudas(validas, extra, otro, true),
      sugerencias: sugerenciasExtra(totalMinimos),
    };
  }

  /** F.3 · Gastos hormiga. e = { monto, veces (1 a 14), pago?, modo?, anios (10|20|30), tasa (0 a 30) }. */
  function hormiga(e) {
    // Menos de una vez por semana no es un gasto que se repite: sin resultado (antes el 0 se subía a 1).
    if (!positivo(e.monto) || !esNumero(e.veces) || Math.round(e.veces) < 1) return null;
    var veces = Math.min(14, Math.round(e.veces));
    var anios = e.anios === 20 || e.anios === 30 ? e.anios : 10;
    var tasa = esNumero(e.tasa) ? Math.min(30, Math.max(0, e.tasa)) : TASA_INICIAL;
    var porMes = saturar(e.monto * veces * SEMANAS_POR_MES);
    var porAnio = saturar(e.monto * veces * 52);
    var vh = valorHora(e.pago, e.modo);
    return {
      veces: veces,
      porMes: porMes,
      porAnio: porAnio,
      horas: positivo(vh) ? saturar(porAnio / vh) : null,
      anios: anios,
      tasa: tasa,
      invertido: aportesFuturos(porMes, tasa, anios),
    };
  }

  /** F.4 · ¿Y si lo invertía? e = { precio, anios (1 a 100), tasa }. */
  function oportunidad(e) {
    if (!positivo(e.precio)) return null;
    var anios = esNumero(e.anios) ? Math.min(MAX_ANIOS, Math.max(1, Math.round(e.anios))) : ANIOS_INICIAL;
    var tasa = esNumero(e.tasa) && e.tasa >= 0 ? Math.min(100, e.tasa) : TASA_INICIAL;
    var plazos = [10, 20, 30, 40];
    var tabla = [];
    for (var i = 0; i < plazos.length; i += 1) tabla.push({ anios: plazos[i], valor: valorFuturo(e.precio, tasa, plazos[i]) });
    return { anios: anios, tasa: tasa, valor: valorFuturo(e.precio, tasa, anios), tabla: tabla };
  }

  /** F.5 · Suscripciones. e = { filas: [{nombre, precio, cada: 'semana'|'mes'|'anio'}], pago?, modo? }. */
  function suscripciones(e) {
    var filas = [];
    var lista = (e && e.filas) || [];
    for (var i = 0; i < lista.length && filas.length < 12; i += 1) {
      var f = lista[i];
      if (!f || !positivo(f.precio)) continue;
      var porMes = f.cada === 'semana' ? f.precio * SEMANAS_POR_MES : f.cada === 'anio' ? f.precio / 12 : f.precio;
      filas.push({ n: i + 1, nombre: f.nombre || '', porMes: saturar(porMes) });
    }
    if (!filas.length) return null;
    var total = 0;
    for (var k = 0; k < filas.length; k += 1) total += filas[k].porMes;
    total = saturar(total);
    var caras = filas.slice().sort(function (a, b) {
      return b.porMes - a.porMes || a.n - b.n;
    });
    var vh = valorHora(e.pago, e.modo);
    var porAnio = saturar(total * 12);
    return { cantidad: filas.length, porMes: total, porAnio: porAnio, horas: positivo(vh) ? saturar(porAnio / vh) : null, caras: caras.slice(0, 3) };
  }

  /** F.6 · Meta de ahorro, sin interés. e = { meta, ahorrado, modo: 'fecha'|'ritmo', meses, porMes, saltear? }. */
  function metaAhorro(e) {
    if (!positivo(e.meta)) return null;
    var ahorrado = positivo(e.ahorrado) ? e.ahorrado : 0;
    var falta = Math.max(0, e.meta - ahorrado);
    var r = { falta: falta, modo: e.modo === 'ritmo' ? 'ritmo' : 'fecha', listo: falta <= 0 };
    if (r.listo) return r;
    if (r.modo === 'fecha') {
      if (!positivo(e.meses)) return null;
      var meses = Math.max(1, Math.round(e.meses));
      r.meses = meses;
      r.porMes = falta / meses;
    } else {
      if (!positivo(e.porMes)) return null;
      r.porMes = e.porMes;
      r.meses = Math.ceil(falta / e.porMes - 1e-9);
    }
    r.porSemana = r.porMes / SEMANAS_POR_MES;
    r.vecesPorSemana = positivo(e.saltear) ? r.porSemana / e.saltear : null;
    return r;
  }

  /** F.7 · Costo por uso. e = { a: {precio, usos}, b?: {precio, usos} }. */
  function costoUso(e) {
    var a = e && e.a;
    if (!a || !positivo(a.precio) || !positivo(a.usos)) return null;
    var r = { a: saturar(a.precio / a.usos), b: null, menor: null, usosParaIgualar: null };
    var b = e.b;
    if (b && positivo(b.precio) && positivo(b.usos)) {
      r.b = saturar(b.precio / b.usos);
      r.menor = Math.abs(r.a - r.b) < 1e-9 ? 'igual' : r.a < r.b ? 'a' : 'b';
      r.usosParaIgualar = Math.ceil(b.precio / r.a - 1e-9);
    }
    return r;
  }

  /** F.8 · ¿Cuánto espero? La regla es de Tookie (no sale de un estudio): 24 h, 72 h, 7 días o 30 días. */
  function espera(e) {
    var vh = valorHora(e.pago, e.modo);
    if (!positivo(e.precio) || !positivo(vh)) return null;
    var h = saturar(e.precio / vh);
    var clave = h < 1 ? 'e24' : h < HORAS_DIA ? 'e72' : h < HORAS_SEMANA ? 'e7' : 'e30';
    var dias = { e24: 1, e72: 3, e7: 7, e30: 30 }[clave];
    return { horas: h, clave: clave, dias: dias };
  }

  // ───────────────────────────── Fechas ─────────────────────────────

  /** El primer día del mes que está `meses` meses después de `fecha` (mes 1 = el mes que viene). */
  function sumarMeses(fecha, meses) {
    return new Date(fecha.getFullYear(), fecha.getMonth() + meses, 1);
  }
  function sumarDias(fecha, dias) {
    return new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate() + dias);
  }
  /** 'AAAA-MM-DD' → Date local (o null). */
  function fechaDeISO(texto) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(texto || ''));
    if (!m) return null;
    var f = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return isNaN(f.getTime()) ? null : f;
  }

  // ───────────────────────────── Números y textos ─────────────────────────────

  function esc(valor) {
    return String(valor === undefined || valor === null ? '' : valor)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /**
   * Leer y escribir números como la calculadora del inicio (js/sitio.js §3).
   * o = { locale: 'en-US' | 'es-AR' | 'pt-BR' | 'de-DE' | 'ja-JP', simbolo: '$', separador: '' | ' ',
   *       sufijo: '' | ' €' | '円' (si hay, el monto va con el sufijo detrás y sin símbolo adelante),
   *       enteros: true (montos siempre sin decimales: yenes, wones),
   *       junto: '1' o true (unidades pegadas: 4時間16分) | '2' (pegadas al número, con espacio entre las dos: 4시간 16분) }
   */
  function crearFormato(o) {
    o = o || {};
    var locale = o.locale || 'en-US';
    var simbolo = o.simbolo === undefined ? '$' : o.simbolo;
    var separador = o.separador === undefined ? '' : o.separador;
    var sufijo = o.sufijo || '';
    var enteros = !!o.enteros;
    var esp = o.junto ? '' : ' ';
    var entre = o.junto && o.junto !== '2' ? '' : ' ';
    // Cada formato se arma una sola vez: crear un Intl.NumberFormat es lento y se usan siempre los mismos.
    var formatos = {};
    var nf = function (opciones) {
      var clave = JSON.stringify(opciones);
      if (formatos[clave]) return formatos[clave];
      try {
        formatos[clave] = new Intl.NumberFormat(locale, opciones);
      } catch (error) {
        formatos[clave] = new Intl.NumberFormat(undefined, opciones);
      }
      return formatos[clave];
    };
    var df = function (opciones) {
      try {
        return new Intl.DateTimeFormat(locale, opciones);
      } catch (error) {
        return new Intl.DateTimeFormat(undefined, opciones);
      }
    };
    var partes = nf({}).formatToParts(11111.1);
    var simboloDe = function (tipo, defecto) {
      for (var i = 0; i < partes.length; i += 1) if (partes[i].type === tipo) return partes[i].value;
      return defecto;
    };
    var miles = simboloDe('group', ',');
    var decimal = simboloDe('decimal', '.');
    var entero = nf({ maximumFractionDigits: 0 });

    var F = { locale: locale, simbolo: simbolo };

    /** "120.000" o "1.234,56" en español; "120,000" o "12.5" en inglés. NaN si está vacío, es negativo o enorme. */
    F.leer = function (texto) {
      var crudo = String(texto === undefined || texto === null ? '' : texto);
      if (/^\s*[-−]/.test(crudo)) return NaN;
      var s = crudo.replace(/\s/g, '').replace(/[^0-9.,]/g, '');
      if (!s) return NaN;
      if (s.indexOf(decimal) < 0) {
        var trozos = s.split(miles);
        if (trozos.length === 2 && trozos[1].length !== 3) s = trozos[0] + '.' + trozos[1];
        else s = trozos.join('');
      } else {
        s = s.split(miles).join('').replace(decimal, '.');
      }
      var n = parseFloat(s);
      return isFinite(n) && n <= MAX_ENTRADA ? n : NaN;
    };
    /** Sin decimales desde 100; por debajo, siempre dos. Con el símbolo adelante. */
    F.monto = function (valor) {
      if (!esNumero(valor)) return '-';
      var opciones = enteros || Math.abs(valor) >= 100 ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 };
      var texto = nf(opciones).format(valor);
      if (sufijo) return texto + sufijo;
      return simbolo ? simbolo + separador + texto : texto;
    };
    /** Un número sin símbolo, con hasta `decimales` decimales. */
    F.numero = function (valor, decimales) {
      if (!esNumero(valor)) return '-';
      return nf({ maximumFractionDigits: decimales === undefined ? 0 : decimales }).format(valor);
    };
    /** El valor con que se llena un campo ("4,800", "24.99"). */
    F.campo = function (valor) {
      if (!esNumero(valor)) return '';
      return nf({ maximumFractionDigits: 2 }).format(valor);
    };
    /** formatDuracionTrabajo de la app, sin los días: "13 h 20 min". u = { hora, minuto, menosDeUnMinuto }. */
    F.duracion = function (horasTrabajo, u) {
      u = u || {};
      var h = u.hora || 'h';
      var min = u.minuto || 'min';
      if (!esNumero(horasTrabajo) || horasTrabajo < 0) return '-';
      if (horasTrabajo < 1 / 60) return u.menosDeUnMinuto || '< 1 ' + min;
      var minutosTotales = Math.round(horasTrabajo * 60);
      if (minutosTotales < 60) return minutosTotales + esp + min;
      var horasEnt = Math.floor(horasTrabajo);
      var minutos = Math.round((horasTrabajo - horasEnt) * 60);
      if (minutos === 60) {
        horasEnt += 1;
        minutos = 0;
      }
      var horasTexto = entero.format(horasEnt);
      return minutos > 0 ? horasTexto + esp + h + entre + minutos + esp + min : horasTexto + esp + h;
    };
    /** "33 months" / "1 mes". u = { mes, meses }. */
    F.meses = function (n, u) {
      u = u || {};
      return entero.format(n) + esp + (n === 1 ? u.mes || 'month' : u.meses || 'months');
    };
    // Una fecha imposible (millones de meses mientras se escribe) no rompe: sale '-', igual que los números.
    var fechaValida = function (fecha) {
      return fecha instanceof Date && !isNaN(fecha.getTime());
    };
    F.fechaMes = function (fecha) {
      if (!fechaValida(fecha)) return '-';
      return df({ month: 'long', year: 'numeric' }).format(fecha);
    };
    F.fechaDia = function (fecha) {
      if (!fechaValida(fecha)) return '-';
      return df({ day: 'numeric', month: 'long', year: 'numeric' }).format(fecha);
    };
    return F;
  }

  /** Una frase con marcadores: el texto va escapado y cada valor, en negrita. */
  function frase(plantilla, valores) {
    return esc(plantilla).replace(/\{([a-zA-Z0-9]+)\}/g, function (todo, clave) {
      return valores && Object.prototype.hasOwnProperty.call(valores, clave) ? '<strong>' + esc(valores[clave]) + '</strong>' : todo;
    });
  }
  /** Lo mismo, como texto plano (para copiar). */
  function fraseTexto(plantilla, valores) {
    return String(plantilla || '').replace(/\{([a-zA-Z0-9]+)\}/g, function (todo, clave) {
      return valores && Object.prototype.hasOwnProperty.call(valores, clave) ? String(valores[clave]) : todo;
    });
  }
  function linea(clase, html) {
    return '<span class="h-linea' + (clase ? ' h-linea--' + clase : '') + '">' + html + '</span>';
  }
  function vacio(T) {
    return '<span class="h-vacio">' + esc(T.vacio) + '</span>';
  }

  // ───────────────────────────── Cada herramienta: estado (de los campos) y vista (HTML) ─────────────────────────────
  // estado(v, F, T): v = { nombreDelCampo: texto } → la entrada numérica de la cuenta.
  // vista(e, T, F, hoy): el HTML del resultado (solo contenido de frase: va dentro de <output>).

  function pagoDe(v, F) {
    return { pago: F.leer(v.pago), modo: v.modo === 'mes' ? 'mes' : 'hora' };
  }

  var DEF = {};

  DEF.horas = {
    estado: function (v, F) {
      var p = pagoDe(v, F);
      return { precio: F.leer(v.precio), pago: p.pago, modo: p.modo };
    },
    calcular: horas,
    vista: function (e, T, F) {
      var r = horas(e);
      if (!r) return vacio(T);
      var html = linea('principal', frase(T.resultadoHoras, { horas: F.duracion(r.horas, T) }));
      if (r.dias !== null) html += linea('', frase(T.resultadoDias, { dias: F.numero(r.dias, 1) }));
      html += linea('', frase(T.resultadoInvertido, { anios: F.numero(r.anios), monto: F.monto(r.invertido) }));
      html += linea('nota', frase(T.supuesto, { tasa: F.numero(r.tasa, 2) }));
      return html;
    },
  };

  DEF.deudas = {
    filas: 8,
    estado: function (v, F) {
      var lista = [];
      for (var i = 1; i <= 8; i += 1) {
        var saldo = v['d' + i + '-saldo'];
        var tasa = v['d' + i + '-tasa'];
        var minimo = v['d' + i + '-minimo'];
        if (!String(saldo || '').trim() && !String(tasa || '').trim() && !String(minimo || '').trim()) continue;
        lista.push({ n: i, nombre: String(v['d' + i + '-nombre'] || '').trim(), saldo: F.leer(saldo), tasaAnual: F.leer(tasa), pagoMinimo: F.leer(minimo) });
      }
      var extra = F.leer(v.extra);
      return { deudas: lista, extra: positivo(extra) ? extra : 0, orden: v.orden === 'bolaDeNieve' ? 'bolaDeNieve' : 'avalancha' };
    },
    calcular: deudas,
    vista: function (e, T, F, hoy) {
      var r = deudas(e);
      var aviso = r.ignoradas ? linea('nota', frase(T.ignoradas, { n: F.numero(r.ignoradas) })) : '';
      if (!r.validas) return vacio(T) + aviso;
      if (r.plan.estado !== 'ok') return linea('principal', esc(T.noTermina)) + aviso;
      // Los nombres de las deudas válidas, en el orden en que se cargaron (id = posición entre las válidas).
      var nombres = {};
      var cuenta = 0;
      for (var i = 0; i < e.deudas.length; i += 1) {
        if (!sirveParaPlan(e.deudas[i])) continue;
        cuenta += 1;
        nombres[String(i + 1)] = e.deudas[i].nombre || fraseTexto(T.sinNombre, { n: e.deudas[i].n || cuenta });
      }
      var nombreOrden = function (o) {
        return o === 'avalancha' ? T.nombreAvalancha : T.nombreBola;
      };
      var html = linea('principal', frase(T.libre, { meses: F.meses(r.plan.meses, T), fecha: F.fechaMes(sumarMeses(hoy || new Date(), r.plan.meses)) }));
      html += linea('', frase(T.interes, { monto: F.monto(r.plan.interesTotal) }));
      if (r.soloMinimos.estado === 'ok') {
        html += linea('', frase(T.soloMinimos, { meses: F.meses(r.soloMinimos.meses, T), monto: F.monto(r.soloMinimos.interesTotal) }));
        if (r.interesAhorrado > CERO || r.mesesAntes > 0) {
          html += linea('bien', frase(T.ahorro, { monto: F.monto(r.interesAhorrado), meses: F.meses(r.mesesAntes, T) }));
        }
      } else html += linea('', esc(T.soloMinimosNoTermina));
      html += linea('titulo', esc(T.ordenTitulo));
      for (var k = 0; k < r.plan.deudas.length; k += 1) {
        var d = r.plan.deudas[k];
        html += linea('item', frase(T.termina, { nombre: nombres[d.id] || d.nombre, n: F.numero(d.mesFin) }));
      }
      if (r.validas > 1 && r.otro.estado === 'ok') {
        var diferencia = r.otro.interesTotal - r.plan.interesTotal;
        var datos = { orden: nombreOrden(r.otroOrden), meses: F.meses(r.otro.meses, T), monto: F.monto(Math.abs(diferencia)) };
        if (diferencia > CERO) html += linea('', frase(T.otraMas, datos));
        else if (diferencia < -CERO) html += linea('', frase(T.otraMenos, datos));
        else html += linea('', frase(T.otraIgual, datos));
      }
      return html + aviso;
    },
    /** Los botones con lo que se podría sumar por mes (cerca del 10, 25 y 50 % de las cuotas mínimas). */
    sugerencias: function (e, T, F) {
      var r = deudas(e);
      var html = '';
      var lista = (r && r.sugerencias) || [];
      for (var i = 0; i < lista.length; i += 1) {
        html += '<button class="chip" type="button" data-poner="extra" data-valor="' + esc(F.campo(lista[i])) + '">' + esc(F.monto(lista[i])) + '</button>';
      }
      return html;
    },
  };

  DEF.hormiga = {
    estado: function (v, F) {
      var p = pagoDe(v, F);
      var tasa = F.leer(v.tasa);
      return { monto: F.leer(v.monto), veces: F.leer(v.veces), pago: p.pago, modo: p.modo, anios: Number(v.anios) || 10, tasa: esNumero(tasa) ? tasa : String(v.tasa || '').trim() === '0' ? 0 : TASA_INICIAL };
    },
    calcular: hormiga,
    vista: function (e, T, F) {
      var r = hormiga(e);
      if (!r) return vacio(T);
      var html = linea('principal', frase(T.rPorAnio, { monto: F.monto(r.porAnio) }));
      html += linea('', frase(T.rPorMes, { monto: F.monto(r.porMes) }));
      if (r.horas !== null) html += linea('', frase(T.rHoras, { horas: F.duracion(r.horas, T) }));
      html += linea('', frase(T.rInvertido, { anios: F.numero(r.anios), monto: F.monto(r.invertido) }));
      html += linea('nota', frase(T.supuesto, { tasa: F.numero(r.tasa, 2) }));
      return html;
    },
  };

  DEF.oportunidad = {
    estado: function (v, F) {
      var tasa = F.leer(v.tasa);
      return { precio: F.leer(v.precio), anios: F.leer(v.anios), tasa: esNumero(tasa) ? tasa : TASA_INICIAL };
    },
    calcular: oportunidad,
    vista: function (e, T, F) {
      var r = oportunidad(e);
      if (!r) return vacio(T);
      var html = linea('principal', frase(r.anios === 1 && T.valorUno ? T.valorUno : T.valor, { anios: F.numero(r.anios), monto: F.monto(r.valor) }));
      html += linea('titulo', esc(T.tablaTitulo));
      for (var i = 0; i < r.tabla.length; i += 1) {
        html += linea('item', frase(T.fila, { anios: F.numero(r.tabla[i].anios), monto: F.monto(r.tabla[i].valor) }));
      }
      html += linea('nota', frase(T.supuesto, { tasa: F.numero(r.tasa, 2) }));
      return html;
    },
  };

  DEF.suscripciones = {
    filas: 12,
    estado: function (v, F) {
      var filas = [];
      for (var i = 1; i <= 12; i += 1) {
        filas.push({ nombre: String(v['s' + i + '-nombre'] || '').trim(), precio: F.leer(v['s' + i + '-precio']), cada: v['s' + i + '-cada'] || 'mes' });
      }
      var p = pagoDe(v, F);
      return { filas: filas, pago: p.pago, modo: p.modo };
    },
    calcular: suscripciones,
    vista: function (e, T, F) {
      var r = suscripciones(e);
      if (!r) return vacio(T);
      var html = linea('principal', frase(T.totalAnio, { monto: F.monto(r.porAnio) }));
      html += linea('', frase(T.totalMes, { monto: F.monto(r.porMes) }));
      if (r.horas !== null) html += linea('', frase(T.rHoras, { horas: F.duracion(r.horas, T) }));
      if (r.cantidad > 1) {
        html += linea('titulo', esc(T.carasTitulo));
        for (var i = 0; i < r.caras.length; i += 1) {
          var c = r.caras[i];
          html += linea('item', frase(T.cara, { nombre: c.nombre || fraseTexto(T.sinNombre, { n: c.n }), monto: F.monto(c.porMes) }));
        }
      }
      return html;
    },
  };

  DEF.metaAhorro = {
    estado: function (v, F) {
      return { meta: F.leer(v.meta), ahorrado: F.leer(v.ahorrado), modo: v.modoMeta === 'ritmo' ? 'ritmo' : 'fecha', meses: F.leer(v.meses), porMes: F.leer(v.aporte), saltear: F.leer(v.saltear) };
    },
    calcular: metaAhorro,
    vista: function (e, T, F, hoy) {
      var r = metaAhorro(e);
      if (!r) return vacio(T);
      if (r.listo) return linea('principal', esc(T.listo));
      var html = '';
      if (r.modo === 'fecha') {
        html += linea('principal', frase(T.rPorMes, { monto: F.monto(r.porMes) }));
        html += linea('', frase(T.rPorSemana, { monto: F.monto(r.porSemana) }));
      } else {
        // A más de 100 años no se nombra una fecha (ni existe: el calendario no llega).
        if (r.meses > MAX_ANIOS * 12) html += linea('principal', frase(T.rMesesLejos || '{meses}', { meses: F.meses(r.meses, T) }));
        else html += linea('principal', frase(T.rMeses, { meses: F.meses(r.meses, T), fecha: F.fechaMes(sumarMeses(hoy || new Date(), r.meses)) }));
        html += linea('', frase(T.rPorSemana, { monto: F.monto(r.porSemana) }));
      }
      if (r.vecesPorSemana !== null) html += linea('', frase(T.rSaltear, { veces: F.numero(r.vecesPorSemana, 1) }));
      html += linea('nota', esc(T.sinInteres));
      return html;
    },
  };

  DEF.costoUso = {
    estado: function (v, F) {
      return { a: { precio: F.leer(v.aPrecio), usos: F.leer(v.aUsos) }, b: { precio: F.leer(v.bPrecio), usos: F.leer(v.bUsos) } };
    },
    calcular: costoUso,
    vista: function (e, T, F) {
      var r = costoUso(e);
      if (!r) return vacio(T);
      var html = linea('principal', frase(T.porUso, { nombre: T.nombreA, monto: F.monto(r.a) }));
      if (r.b !== null) {
        html += linea('principal', frase(T.porUso, { nombre: T.nombreB, monto: F.monto(r.b) }));
        if (r.menor === 'igual') html += linea('', esc(T.igual));
        else html += linea('bien', frase(T.menor, { nombre: r.menor === 'a' ? T.nombreA : T.nombreB }));
        html += linea('', frase(T.equilibrio, { usos: F.numero(r.usosParaIgualar) }));
      }
      html += linea('nota', esc(T.consejo));
      return html;
    },
  };

  DEF.espera = {
    estado: function (v, F) {
      var p = pagoDe(v, F);
      return { precio: F.leer(v.precio), pago: p.pago, modo: p.modo };
    },
    calcular: espera,
    vista: function (e, T, F, hoy) {
      var r = espera(e);
      if (!r) return vacio(T);
      var html = linea('', frase(T.resultadoHoras, { horas: F.duracion(r.horas, T) }));
      html += linea('principal', frase(T.sugerencia, { espera: T[r.clave] }));
      html += linea('', frase(T.mirar, { fecha: F.fechaDia(sumarDias(hoy || new Date(), r.dias)) }));
      html += linea('nota', esc(T.regla));
      return html;
    },
  };

  /** F.10 · Regla 50/30/20 (15/12/2026). e = { ingreso, reparto: '50-30-20' | '60-20-20' | '70-20-10' }. */
  var REPARTOS = { '50-30-20': [50, 30, 20], '60-20-20': [60, 20, 20], '70-20-10': [70, 20, 10] };
  function regla503020(e) {
    if (!positivo(e.ingreso)) return null;
    var pct = REPARTOS[e.reparto] || REPARTOS['50-30-20'];
    var necesidades = saturar((e.ingreso * pct[0]) / 100);
    var gustos = saturar((e.ingreso * pct[1]) / 100);
    var ahorro = saturar((e.ingreso * pct[2]) / 100);
    return { pct: pct, necesidades: necesidades, gustos: gustos, ahorro: ahorro, ahorroAnio: saturar(ahorro * 12) };
  }

  /** F.11 · Fondo de emergencia (15/12/2026). e = { gastos, meses, ahorrado?, porMes? }. Sin intereses. */
  function fondoEmergencia(e) {
    if (!positivo(e.gastos) || !positivo(e.meses)) return null;
    var meses = Math.max(1, Math.round(e.meses));
    var meta = saturar(e.gastos * meses);
    var ahorrado = positivo(e.ahorrado) ? e.ahorrado : 0;
    var falta = Math.max(0, meta - ahorrado);
    var r = { meta: meta, mesesCubre: meses, ahorrado: ahorrado, falta: falta, listo: falta <= 0, mesesHasta: null, cubreHoy: saturar(ahorrado / e.gastos) };
    if (!r.listo && positivo(e.porMes)) r.mesesHasta = Math.ceil(falta / e.porMes - 1e-9);
    return r;
  }

  // ── Lote 14 (15/12/2026): seis calculadoras más (herramientas-c.cjs) ──

  /**
   * El modelo único de interés compuesto de la app (proyectarInversion de contrato.ts): capitalización mensual con
   * la tasa mensual equivalente i = (1 + tasa)^(1/12) − 1 y aportes iguales a fin de cada mes. Sin aportes da lo
   * mismo que capitalizar una vez por año. Devuelve { total, aportado, interes }.
   */
  function proyectar(capital, aporte, tasaPct, anios) {
    var c = positivo(capital) ? capital : 0;
    var a = positivo(aporte) ? aporte : 0;
    var r = esNumero(tasaPct) && tasaPct > 0 ? tasaPct / 100 : 0;
    var meses = Math.max(0, Math.min(MAX_ANIOS * 12, Math.round((esNumero(anios) ? anios : 0) * 12)));
    var i = Math.pow(1 + r, 1 / 12) - 1;
    var crecimiento = Math.pow(1 + r, meses / 12);
    var parteCapital = c > 0 ? c * crecimiento : 0;
    var parteAportes = a > 0 && meses > 0 ? (i > 0 ? (a * (crecimiento - 1)) / i : a * meses) : 0;
    var total = saturar(parteCapital + parteAportes);
    var aportado = saturar(c + a * meses);
    return { total: total, aportado: aportado, interes: Math.max(0, saturar(total - aportado)) };
  }

  /** F.12 · Interés compuesto. e = { capital, aporte (por mes), tasa (% anual, 0 a 100), anios (1 a 100) }. */
  function interesCompuesto(e) {
    var capital = positivo(e.capital) ? e.capital : 0;
    var aporte = positivo(e.aporte) ? e.aporte : 0;
    if (!capital && !aporte) return null;
    var anios = esNumero(e.anios) ? Math.min(MAX_ANIOS, Math.max(1, Math.round(e.anios))) : ANIOS_INICIAL;
    var tasa = esNumero(e.tasa) && e.tasa >= 0 ? Math.min(100, e.tasa) : TASA_INICIAL;
    var p = proyectar(capital, aporte, tasa, anios);
    var plazos = [10, 20, 30, 40];
    var tabla = [];
    for (var k = 0; k < plazos.length; k += 1) tabla.push({ anios: plazos[k], valor: proyectar(capital, aporte, tasa, plazos[k]).total });
    return {
      capital: capital,
      aporte: aporte,
      anios: anios,
      tasa: tasa,
      total: p.total,
      aportado: p.aportado,
      interes: p.interes,
      parteInteres: p.total > 0 ? saturar((p.interes / p.total) * 100) : 0,
      tabla: tabla,
    };
  }

  /**
   * F.13 · De sueldo a valor hora. e = { sueldo, cada: 'anio'|'mes', horas (por semana), viaje? (horas por semana) }.
   * Año de 52 semanas: con 40 horas son 2.080 horas, y por mes da lo mismo que la app (sueldo / 173,33).
   */
  function sueldoHora(e) {
    if (!positivo(e.sueldo) || !positivo(e.horas)) return null;
    var horas = Math.min(168, e.horas);
    var viaje = positivo(e.viaje) ? Math.min(168, e.viaje) : 0;
    var cada = e.cada === 'mes' ? 'mes' : 'anio';
    var anual = saturar(cada === 'mes' ? e.sueldo * 12 : e.sueldo);
    var porHora = saturar(anual / (horas * 52));
    var real = viaje > 0 ? saturar(anual / ((horas + viaje) * 52)) : null;
    return {
      cada: cada,
      horas: horas,
      viaje: viaje,
      porHora: porHora,
      porSemana: saturar(anual / 52),
      porMes: saturar(anual / 12),
      porAnio: anual,
      horasAnio: horas * 52,
      real: real,
      menos: real === null ? null : saturar(porHora - real),
    };
  }

  /**
   * F.29 · Un cobro, visto por hora, día, semana, cada dos semanas, mes y año (páginas de números, 27/12/2026).
   * e = { monto, cada: 'hora'|'dia'|'semana'|'quincena'|'mes', horas (por semana), dias (por semana, 5 si falta),
   *       recargo? (% de la hora extra), extra? (horas extra por semana) }.
   * Año de 52 semanas: cobrar cada dos semanas son 26 cobros, no 24.
   */
  var CADA_COBRO = ['hora', 'dia', 'semana', 'quincena', 'mes'];
  function cobro(e) {
    if (!positivo(e.monto) || !positivo(e.horas)) return null;
    var cada = CADA_COBRO.indexOf(e.cada) >= 0 ? e.cada : 'mes';
    var horas = Math.min(168, e.horas);
    var dias = positivo(e.dias) ? Math.min(7, e.dias) : 5;
    var veces = { hora: horas * 52, dia: dias * 52, semana: 52, quincena: 26, mes: 12 }[cada];
    var anual = saturar(e.monto * veces);
    var porHora = saturar(anual / (horas * 52));
    var recargo = positivo(e.recargo) ? Math.min(1000, e.recargo) : 0;
    var extra = positivo(e.extra) ? Math.min(168, e.extra) : 0;
    var horaExtra = recargo > 0 || extra > 0 ? saturar(porHora * (1 + recargo / 100)) : null;
    return {
      cada: cada,
      horas: horas,
      dias: dias,
      porHora: porHora,
      porDia: saturar(anual / (dias * 52)),
      porSemana: saturar(anual / 52),
      porQuincena: saturar(anual / 26),
      porMes: saturar(anual / 12),
      porAnio: anual,
      recargo: recargo,
      extra: extra,
      horaExtra: horaExtra,
      semanaExtra: extra > 0 ? saturar(horaExtra * extra) : null,
      semanaTotal: extra > 0 ? saturar(anual / 52 + horaExtra * extra) : null,
    };
  }

  /**
   * F.14 · ¿Cuánto alquiler? La regla del 30 % (la medida federal de EE. UU.: pagar más del 30 % del ingreso es
   * «cost burdened» y más del 50 %, «severely»). e = { ingreso (por mes), alquiler?, deposito (meses, 0 a 3), otros? }.
   */
  function alquiler(e) {
    if (!positivo(e.ingreso)) return null;
    var ingreso = e.ingreso;
    var renta = positivo(e.alquiler) ? e.alquiler : null;
    var deposito = esNumero(e.deposito) ? Math.min(3, Math.max(0, Math.round(e.deposito))) : 1;
    var otros = positivo(e.otros) ? e.otros : 0;
    var base = renta === null ? saturar(ingreso * 0.3) : renta;
    var pct = renta === null ? null : saturar((renta / ingreso) * 100);
    return {
      tope: saturar(ingreso * 0.3),
      desde: saturar(ingreso * 0.25),
      hasta: saturar(ingreso * 0.35),
      alquiler: renta,
      pct: pct,
      nivel: pct === null ? null : pct <= 30 + 1e-9 ? 'dentro' : pct <= 50 + 1e-9 ? 'carga' : 'severa',
      deposito: deposito,
      otros: otros,
      mudanza: saturar(base + base * deposito + otros),
    };
  }

  /** Las filas fijas de la calculadora de patrimonio neto (son también las claves de sus etiquetas). */
  var ACTIVOS = ['aEfectivo', 'aAhorro', 'aInversiones', 'aCasa', 'aAuto', 'aOtros'];
  var PASIVOS = ['dHipoteca', 'dAuto', 'dPrestamos', 'dTarjetas', 'dOtras'];

  function sumaPositivos(lista) {
    var total = 0;
    var alguno = false;
    for (var i = 0; i < (lista || []).length; i += 1) {
      if (positivo(lista[i])) {
        total += lista[i];
        alguno = true;
      }
    }
    return { total: saturar(total), alguno: alguno };
  }

  /** F.15 · Patrimonio neto: lo que tenés menos lo que debés. e = { activos: [números], deudas: [números] }. */
  function patrimonioNeto(e) {
    var a = sumaPositivos(e && e.activos);
    var d = sumaPositivos(e && e.deudas);
    if (!a.alguno && !d.alguno) return null;
    var neto = saturar(a.total - d.total);
    return {
      activos: a.total,
      deudas: d.total,
      neto: neto,
      negativo: neto < -CERO,
      deudaSobreActivos: a.total > 0 && d.total > 0 ? saturar((d.total / a.total) * 100) : null,
    };
  }

  /** F.16 · Tasa de ahorro. e = { ingreso (por mes, después de impuestos), ahorro (lo que separás por mes), objetivo (%) }. */
  function tasaAhorro(e) {
    if (!positivo(e.ingreso) || !esNumero(e.ahorro) || e.ahorro < 0) return null;
    var objetivo = esNumero(e.objetivo) && e.objetivo > 0 ? Math.min(100, e.objetivo) : 20;
    var necesario = saturar((e.ingreso * objetivo) / 100);
    return {
      tasa: saturar((e.ahorro / e.ingreso) * 100),
      objetivo: objetivo,
      necesario: necesario,
      falta: Math.max(0, saturar(necesario - e.ahorro)),
      sobra: Math.max(0, saturar(e.ahorro - necesario)),
      porAnio: saturar(e.ahorro * 12),
    };
  }

  /** Las categorías fijas del presupuesto mensual, con su parte de la regla 50/30/20 (las claves son también las etiquetas). */
  var CATEGORIAS_PRESUPUESTO = {
    necesidades: ['cVivienda', 'cServicios', 'cSuper', 'cTransporte', 'cSeguros', 'cDeudas'],
    gustos: ['cSalidas', 'cSuscripciones', 'cCompras', 'cOtros'],
    ahorro: ['cAhorro'],
  };
  var PARTES_PRESUPUESTO = ['necesidades', 'gustos', 'ahorro'];
  var REFERENCIA_503020 = { necesidades: 50, gustos: 30, ahorro: 20 };

  /** F.17 · Presupuesto mensual. e = { ingreso, gastos: { cVivienda: n, … } }. */
  function presupuestoMensual(e) {
    if (!positivo(e.ingreso)) return null;
    var gastos = (e && e.gastos) || {};
    var partes = {};
    var total = 0;
    for (var p = 0; p < PARTES_PRESUPUESTO.length; p += 1) {
      var parte = PARTES_PRESUPUESTO[p];
      var claves = CATEGORIAS_PRESUPUESTO[parte];
      var suma = 0;
      for (var k = 0; k < claves.length; k += 1) if (positivo(gastos[claves[k]])) suma += gastos[claves[k]];
      suma = saturar(suma);
      total += suma;
      partes[parte] = { monto: suma, pct: saturar((suma / e.ingreso) * 100), referencia: saturar((e.ingreso * REFERENCIA_503020[parte]) / 100), pctReferencia: REFERENCIA_503020[parte] };
    }
    total = saturar(total);
    var resto = saturar(e.ingreso - total);
    return {
      ingreso: e.ingreso,
      total: total,
      pctTotal: saturar((total / e.ingreso) * 100),
      resto: resto,
      estado: Math.abs(resto) < CERO ? 'justo' : resto > 0 ? 'sobra' : 'falta',
      partes: partes,
    };
  }

  // ── Lote 12 (16/12/2026): ocho calculadoras más (herramientas-d.cjs) ──

  /** La cuota fija de un préstamo de `capital` a `n` meses con tasa mensual r (sistema francés). */
  function cuotaFija(capital, r, n) {
    if (!positivo(capital) || !(n > 0)) return 0;
    return saturar(r > 0 ? (capital * r) / (1 - Math.pow(1 + r, -n)) : capital / n);
  }
  /** Lo que vale hoy una serie de `n` pagos iguales, el primero dentro de un mes, con tasa mensual r. */
  function valorHoyCuotas(pago, r, n) {
    if (!positivo(pago) || !(n > 0)) return 0;
    return saturar(r > 0 ? (pago * (1 - Math.pow(1 + r, -n))) / r : pago * n);
  }
  /**
   * Meses hasta juntar `meta` con el modelo de proyectar(): tasa mensual equivalente y aportes a fin de mes.
   * Sale de capital·g^m + aporte·(g^m − 1)/i = meta, con g = 1 + i. null si no se llega nunca.
   */
  function mesesParaMeta(meta, capital, aporte, tasaPct) {
    var c = positivo(capital) ? capital : 0;
    var a = positivo(aporte) ? aporte : 0;
    if (c >= meta) return 0;
    var r = esNumero(tasaPct) && tasaPct > 0 ? tasaPct / 100 : 0;
    var i = Math.pow(1 + r, 1 / 12) - 1;
    if (!(i > 0)) return a > 0 ? Math.ceil((meta - c) / a - 1e-9) : null;
    var den = c * i + a;
    if (!(den > 0)) return null;
    var m = Math.log((meta * i + a) / den) / Math.log(1 + i);
    return isFinite(m) ? Math.max(1, Math.ceil(m - 1e-9)) : null;
  }

  /**
   * F.18 · ¿Cuánto puedo gastar por día? Lo que queda del mes ÷ los días que faltan.
   * e = { ingreso, fijos?, ahorro?, gastado?, dias (los que faltan, hoy incluido: 1 a 62) }.
   */
  function gastoDiario(e) {
    if (!positivo(e.ingreso) || !esNumero(e.dias) || e.dias < 0.5) return null;
    var dias = Math.min(62, Math.max(1, Math.round(e.dias)));
    var fijos = positivo(e.fijos) ? e.fijos : 0;
    var ahorro = positivo(e.ahorro) ? e.ahorro : 0;
    var gastado = positivo(e.gastado) ? e.gastado : 0;
    var disponible = saturar(e.ingreso - fijos - ahorro - gastado);
    var estado = disponible >= CERO ? 'sobra' : disponible > -CERO ? 'cero' : 'falta';
    var porDia = estado === 'sobra' ? saturar(disponible / dias) : 0;
    return {
      dias: dias,
      disponible: disponible,
      estado: estado,
      porDia: porDia,
      porSemana: saturar(porDia * 7),
      falta: estado === 'falta' ? saturar(-disponible) : 0,
    };
  }

  /**
   * F.19 · Dividir los gastos comunes según los ingresos (proporcional) contra mitad y mitad.
   * e = { nombreA?, ingresoA, nombreB?, ingresoB, gastos (comunes, por mes) }. Un ingreso puede ser 0.
   */
  function dividirGastos(e) {
    var a = positivo(e.ingresoA) ? e.ingresoA : 0;
    var b = positivo(e.ingresoB) ? e.ingresoB : 0;
    var total = saturar(a + b);
    if (!(total > 0) || !positivo(e.gastos)) return null;
    var g = e.gastos;
    var parteA = a / total;
    var pagaA = saturar(g * parteA);
    var pagaB = saturar(g - pagaA);
    var mitad = saturar(g / 2);
    return {
      a: a,
      b: b,
      gastos: g,
      pct: saturar((g / total) * 100),
      parteA: saturar(parteA * 100),
      parteB: saturar(100 - parteA * 100),
      pagaA: pagaA,
      pagaB: pagaB,
      mitad: mitad,
      pctMitadA: a > 0 ? saturar((mitad / a) * 100) : null,
      pctMitadB: b > 0 ? saturar((mitad / b) * 100) : null,
      quedaA: saturar(a - pagaA),
      quedaB: saturar(b - pagaB),
      menor: a < b ? 'a' : b < a ? 'b' : null,
      diferencia: saturar(Math.abs(pagaA - mitad)),
      alcanza: g <= total + CERO,
    };
  }

  /**
   * F.20 · Inflación: cuánto costará lo de hoy y cuánto compra tu dinero, con la tasa que pone la persona.
   * e = { monto, tasa (%), cada: 'anio'|'mes', anios (1 a 100) }. Sin datos oficiales escritos acá.
   */
  function inflacion(e) {
    if (!positivo(e.monto) || !esNumero(e.tasa) || e.tasa < 0 || !esNumero(e.anios) || e.anios < 0.5) return null;
    var cada = e.cada === 'mes' ? 'mes' : 'anio';
    var tasa = Math.min(cada === 'mes' ? 100 : 1000, e.tasa);
    var anios = Math.min(MAX_ANIOS, Math.max(1, Math.round(e.anios)));
    var anual = cada === 'mes' ? Math.pow(1 + tasa / 100, 12) - 1 : tasa / 100;
    var factor = saturar(Math.pow(1 + anual, anios));
    return {
      monto: e.monto,
      cada: cada,
      tasa: tasa,
      anios: anios,
      anual: saturar(anual * 100),
      costara: saturar(e.monto * factor),
      vale: saturar(e.monto / factor),
      suba: saturar((factor - 1) * 100),
      perdida: saturar((1 - 1 / factor) * 100),
      duplica: anual > 0 ? saturar(Math.log(2) / Math.log(1 + anual)) : null,
    };
  }

  /**
   * F.21 · FIRE: el número (gastos del año ÷ tasa de retiro) y cuánto se tarda con el modelo de proyectar().
   * e = { gastos (por año), retiro? (% por año, 4 si falta), ahorrado?, aporte? (por mes), tasa? (% real por año, 5 si falta) }.
   */
  function fire(e) {
    if (!positivo(e.gastos)) return null;
    var retiro = esNumero(e.retiro) && e.retiro > 0 ? Math.min(100, e.retiro) : 4;
    var tasa = esNumero(e.tasa) && e.tasa >= 0 ? Math.min(100, e.tasa) : 5;
    var ahorrado = positivo(e.ahorrado) ? e.ahorrado : 0;
    var aporte = positivo(e.aporte) ? e.aporte : 0;
    var numero = saturar(e.gastos / (retiro / 100));
    var falta = Math.max(0, saturar(numero - ahorrado));
    var listo = falta <= CERO;
    return {
      numero: numero,
      retiro: retiro,
      tasa: tasa,
      ahorrado: ahorrado,
      aporte: aporte,
      falta: falta,
      listo: listo,
      meses: listo ? 0 : mesesParaMeta(numero, ahorrado, aporte, tasa),
      veces: saturar(100 / retiro),
      avance: saturar(Math.min(100, (ahorrado / numero) * 100)),
    };
  }

  /**
   * F.22 · Deuda de tarjeta con un pago fijo por mes: cada mes suma el interés (tasa anual ÷ 12) y resta el pago.
   * e = { saldo, tasa (% anual), pago (por mes) }. Sin compras nuevas. Tope de 600 meses, como el plan de deudas.
   */
  function deudaTarjeta(e) {
    if (!positivo(e.saldo) || !esNumero(e.tasa) || e.tasa < 0 || !positivo(e.pago)) return null;
    var tasa = Math.min(1000, e.tasa);
    var r = tasa / 100 / 12;
    var primerInteres = saturar(e.saldo * r);
    var nunca = r > 0 && e.pago <= primerInteres + CERO;
    var lejos = false;
    var saldo = e.saldo;
    var meses = 0;
    var intereses = 0;
    if (!nunca) {
      while (saldo > CERO && meses < TOPE_MESES) {
        var interes = saldo * r;
        intereses += interes;
        saldo += interes - Math.min(e.pago, saldo + interes);
        meses += 1;
      }
      lejos = saldo > CERO;
    }
    var plazos = [];
    var opciones = [12, 24, 36];
    for (var k = 0; k < opciones.length; k += 1) {
      var p = cuotaFija(e.saldo, r, opciones[k]);
      plazos.push({ meses: opciones[k], pago: p, intereses: Math.max(0, saturar(p * opciones[k] - e.saldo)) });
    }
    return {
      saldo: e.saldo,
      tasa: tasa,
      pago: e.pago,
      primerInteres: primerInteres,
      nunca: nunca,
      lejos: lejos,
      meses: nunca || lejos ? null : meses,
      intereses: nunca || lejos ? null : saturar(intereses),
      total: nunca || lejos ? null : saturar(e.saldo + intereses),
      plazos: plazos,
    };
  }

  /** La inflación mensual (en %, de 0 a 100) con la que n cuotas valen hoy lo mismo que el contado. null si no hay. */
  function tasaDeEquilibrio(contado, cuota, n) {
    if (cuota * n <= contado + CERO) return 0;
    if (valorHoyCuotas(cuota, 1, n) > contado) return null;
    var bajo = 0;
    var alto = 1;
    for (var k = 0; k < 80; k += 1) {
      var medio = (bajo + alto) / 2;
      if (valorHoyCuotas(cuota, medio, n) > contado) bajo = medio;
      else alto = medio;
    }
    return saturar(((bajo + alto) / 2) * 100);
  }

  /**
   * F.23 · ¿Cuotas o contado? El valor de hoy de las cuotas (la primera dentro de un mes) con la inflación que pone
   * la persona, contra el precio de contado. e = { contado, cuotas (1 a 120), cuota, tasa (%), cada: 'mes'|'anio' }.
   */
  function cuotasContado(e) {
    if (!positivo(e.contado) || !positivo(e.cuota) || !esNumero(e.cuotas) || e.cuotas < 0.5) return null;
    var n = Math.min(120, Math.max(1, Math.round(e.cuotas)));
    var cada = e.cada === 'anio' ? 'anio' : 'mes';
    var tasa = esNumero(e.tasa) && e.tasa >= 0 ? Math.min(cada === 'mes' ? 100 : 1000, e.tasa) : 0;
    var mensual = cada === 'anio' ? Math.pow(1 + tasa / 100, 1 / 12) - 1 : tasa / 100;
    var total = saturar(e.cuota * n);
    var valorHoy = valorHoyCuotas(e.cuota, mensual, n);
    var diferencia = saturar(valorHoy - e.contado);
    var equilibrio = tasaDeEquilibrio(e.contado, e.cuota, n);
    return {
      contado: e.contado,
      cuota: e.cuota,
      cuotas: n,
      cada: cada,
      tasa: tasa,
      mensual: saturar(mensual * 100),
      total: total,
      recargo: saturar((total / e.contado - 1) * 100),
      valorHoy: valorHoy,
      diferencia: diferencia,
      gana: diferencia >= 0.5 ? 'contado' : diferencia <= -0.5 ? 'cuotas' : 'igual',
      sinRecargo: total <= e.contado + CERO,
      equilibrio: equilibrio,
      equilibrioAnual: equilibrio === null ? null : saturar((Math.pow(1 + equilibrio / 100, 12) - 1) * 100),
    };
  }

  /**
   * F.24 · ¿Cuánto auto puedo comprar? La regla 20/4/10 como referencia: 20 % de entrada, préstamo de hasta 4 años y
   * todo lo del auto (cuota, seguro, combustible, mantenimiento) en el 10 % del ingreso bruto por mes.
   * e = { ingreso (bruto, por mes), entrada?, tasa? (% anual), plazo (36|48|60|72 meses), otros? (seguro y demás, por mes) }.
   */
  var PLAZOS_AUTO = [36, 48, 60, 72];
  function autoAccesible(e) {
    if (!positivo(e.ingreso)) return null;
    var plazo = PLAZOS_AUTO.indexOf(e.plazo) >= 0 ? e.plazo : 48;
    var tasa = esNumero(e.tasa) && e.tasa >= 0 ? Math.min(100, e.tasa) : 0;
    var r = tasa / 100 / 12;
    var entrada = positivo(e.entrada) ? e.entrada : 0;
    var otros = positivo(e.otros) ? e.otros : 0;
    var tope = saturar(e.ingreso * 0.1);
    var cuotaMax = Math.max(0, saturar(tope - otros));
    var prestamoMax = valorHoyCuotas(cuotaMax, r, plazo);
    var porCuota = saturar(prestamoMax + entrada);
    var porEntrada = saturar(entrada / 0.2);
    var limita = porEntrada < porCuota - CERO ? 'entrada' : 'cuota';
    var precio = Math.min(porCuota, porEntrada);
    var prestamo = Math.max(0, saturar(precio - entrada));
    var cuota = cuotaFija(prestamo, r, plazo);
    var costoMes = saturar(cuota + otros);
    return {
      tope: tope,
      otros: otros,
      cuotaMax: cuotaMax,
      entrada: entrada,
      plazo: plazo,
      tasa: tasa,
      limita: limita,
      precio: precio,
      prestamo: prestamo,
      cuota: cuota,
      intereses: Math.max(0, saturar(cuota * plazo - prestamo)),
      costoMes: costoMes,
      pct: saturar((costoMes / e.ingreso) * 100),
      // Para usar toda la cuota posible hace falta una entrada de un cuarto del préstamo (20 % del precio).
      precioIdeal: saturar(prestamoMax * 1.25),
      entradaIdeal: saturar(prestamoMax * 0.25),
      sinMargen: cuotaMax <= CERO,
      largo: plazo > 48,
    };
  }

  /**
   * F.25 · Sinking funds: para cada gasto que se ve venir, lo que falta ÷ los meses que quedan.
   * e = { filas: [{ nombre, monto, meses (hasta que lo necesitás), ahorrado? }] } (hasta 8).
   */
  function sinkingFunds(e) {
    var filas = [];
    var lista = (e && e.filas) || [];
    for (var i = 0; i < lista.length && filas.length < 8; i += 1) {
      var f = lista[i];
      if (!f || !positivo(f.monto) || !esNumero(f.meses) || f.meses < 0.5) continue;
      var meses = Math.min(MAX_ANIOS * 12, Math.max(1, Math.round(f.meses)));
      var ahorrado = positivo(f.ahorrado) ? Math.min(f.ahorrado, f.monto) : 0;
      var falta = saturar(f.monto - ahorrado);
      filas.push({ n: i + 1, nombre: f.nombre || '', monto: f.monto, meses: meses, ahorrado: ahorrado, falta: falta, porMes: saturar(falta / meses), listo: falta <= CERO });
    }
    if (!filas.length) return null;
    var porMes = 0;
    var meta = 0;
    var faltaTotal = 0;
    var proximo = null;
    for (var k = 0; k < filas.length; k += 1) {
      porMes += filas[k].porMes;
      meta += filas[k].monto;
      faltaTotal += filas[k].falta;
      if (!filas[k].listo && (!proximo || filas[k].meses < proximo.meses)) proximo = filas[k];
    }
    porMes = saturar(porMes);
    return { filas: filas, porMes: porMes, porSemana: saturar((porMes * 12) / 52), meta: saturar(meta), falta: saturar(faltaTotal), proximo: proximo, listo: porMes < CERO };
  }


  // ── Lote 4 de la tanda del 20/12/2026 (herramientas-e.cjs) ──

  /**
   * F.26 · Presupuesto de viaje: pasajes + alojamiento + (gasto por día × días × personas) + colchón en %.
   * e = { pasajes?, alojamiento?, porDia? (por persona), dias (1 a 365), personas? (1 a 50), colchon? (% 0 a 100),
   *       ahorrado?, meses? (los que faltan para el viaje) }.
   */
  function presupuestoViaje(e) {
    if (!esNumero(e.dias) || e.dias < 0.5) return null;
    var dias = Math.min(365, Math.max(1, Math.round(e.dias)));
    var personas = esNumero(e.personas) && e.personas >= 0.5 ? Math.min(50, Math.max(1, Math.round(e.personas))) : 1;
    var pasajes = positivo(e.pasajes) ? e.pasajes : 0;
    var alojamiento = positivo(e.alojamiento) ? e.alojamiento : 0;
    var diario = positivo(e.porDia) ? saturar(e.porDia * dias * personas) : 0;
    var base = saturar(pasajes + alojamiento + diario);
    if (!(base > CERO)) return null;
    var pct = esNumero(e.colchon) && e.colchon > 0 ? Math.min(100, e.colchon) : 0;
    var colchon = saturar((base * pct) / 100);
    var total = saturar(base + colchon);
    var ahorrado = positivo(e.ahorrado) ? Math.min(e.ahorrado, total) : 0;
    var falta = saturar(total - ahorrado);
    var listo = falta <= CERO;
    var meses = esNumero(e.meses) && e.meses >= 0.5 ? Math.min(MAX_ANIOS * 12, Math.max(1, Math.round(e.meses))) : null;
    return {
      dias: dias,
      personas: personas,
      pasajes: pasajes,
      alojamiento: alojamiento,
      diario: diario,
      pct: pct,
      colchon: colchon,
      total: total,
      porDiaViaje: saturar(total / dias),
      porPersona: saturar(total / personas),
      ahorrado: ahorrado,
      falta: listo ? 0 : falta,
      listo: listo,
      meses: meses,
      porMes: !listo && meses ? saturar(falta / meses) : null,
    };
  }

  /**
   * F.27 · ¿Cuánto me duran mis ahorros? Ahorros ÷ (gastos del mes − ingresos que siguen entrando), sin intereses ni
   * inflación a propósito. Si los ingresos cubren los gastos no se divide: estado 'cubre'.
   * e = { ahorros, gastos (por mes), ingresos? (por mes), recorte? (cuánto podrías bajar los gastos por mes) }.
   */
  var DIAS_POR_MES = 365.25 / 12;
  function duracionAhorros(e) {
    if (!positivo(e.ahorros) || !positivo(e.gastos)) return null;
    var ingresos = positivo(e.ingresos) ? e.ingresos : 0;
    var recorte = positivo(e.recorte) ? Math.min(e.recorte, e.gastos) : 0;
    var neto = saturar(e.gastos - ingresos);
    var cubre = neto <= CERO;
    var r = {
      ahorros: e.ahorros,
      gastos: e.gastos,
      ingresos: ingresos,
      neto: cubre ? 0 : neto,
      cubre: cubre,
      sobra: cubre && neto < 0 ? saturar(-neto) : 0,
      meses: null,
      dias: null,
      recorte: recorte,
      cubreRecorte: false,
      mesesRecorte: null,
      extra: null,
    };
    if (cubre) return r;
    r.meses = saturar(e.ahorros / neto);
    r.dias = Math.floor(r.meses * DIAS_POR_MES + 1e-9);
    if (recorte > 0) {
      var neto2 = saturar(neto - recorte);
      if (neto2 <= CERO) r.cubreRecorte = true;
      else {
        r.mesesRecorte = saturar(e.ahorros / neto2);
        r.extra = saturar(r.mesesRecorte - r.meses);
      }
    }
    return r;
  }

  // ── Lote 3 de la tanda del 21/12/2026 (herramientas-f.cjs) ──

  /**
   * F.28 · Descuento: precio × (1 − %) y, si hay un segundo descuento encima, × (1 − %2): 20 % + 10 % = 28 %, no 30 %.
   * También las promos de dos unidades: 2x1 (pagás 1 de 2) y la segunda al 50 % (pagás 1,5 de 2). El impuesto que se
   * suma al pagar (sales tax de EE. UU.) va sobre el precio con descuento. Con lo que se gana, el precio en horas.
   * e = { precio (por unidad), tipo? ('porcentaje' | '2x1' | 'segunda50'), pct1?, pct2? (% de 0 a 100),
   *       impuesto? (% de 0 a 100), pago?, modo? ('hora' | 'mes') }.
   */
  var TIPOS_DESCUENTO = ['porcentaje', '2x1', 'segunda50'];
  function descuento(e) {
    if (!positivo(e.precio)) return null;
    var tipo = TIPOS_DESCUENTO.indexOf(e.tipo) >= 0 ? e.tipo : 'porcentaje';
    var unidades = tipo === 'porcentaje' ? 1 : 2;
    var original = saturar(e.precio * unidades);
    var pct1 = 0;
    var pct2 = 0;
    var final;
    if (tipo === 'porcentaje') {
      pct1 = esNumero(e.pct1) && e.pct1 > 0 ? Math.min(100, e.pct1) : 0;
      pct2 = esNumero(e.pct2) && e.pct2 > 0 ? Math.min(100, e.pct2) : 0;
      if (!pct1 && !pct2) return null;
      if (!pct1) {
        pct1 = pct2;
        pct2 = 0;
      }
      final = saturar(e.precio * (1 - pct1 / 100) * (1 - pct2 / 100));
    } else final = tipo === '2x1' ? e.precio : saturar(e.precio * 1.5);
    if (final < CERO) final = 0;
    var ahorro = saturar(original - final);
    var pctReal = saturar((ahorro / original) * 100);
    var impuesto = esNumero(e.impuesto) && e.impuesto > 0 ? Math.min(100, e.impuesto) : 0;
    var montoImpuesto = saturar((final * impuesto) / 100);
    var total = saturar(final + montoImpuesto);
    var vh = valorHora(e.pago, e.modo);
    var conHoras = positivo(vh);
    return {
      tipo: tipo,
      unidades: unidades,
      original: original,
      pct1: pct1,
      pct2: pct2,
      dosDescuentos: pct1 > 0 && pct2 > 0,
      suma: Math.min(100, pct1 + pct2),
      final: final,
      porUnidad: saturar(final / unidades),
      ahorro: ahorro,
      pctReal: pctReal,
      impuesto: impuesto,
      montoImpuesto: montoImpuesto,
      total: total,
      valorHora: conHoras ? vh : null,
      horas: conHoras ? saturar(total / vh) : null,
      horasAhorro: conHoras ? saturar(ahorro / vh) : null,
    };
  }

  /** F.9 · Las reglas del reto de no comprar, como renglones de texto. */
  function reglasLineas(e, T, F, hoy) {
    var L = [];
    var duracion = (T.duraciones || {})[e.duracion] || '';
    L.push(fraseTexto(T.lDuracion, { duracion: duracion, fecha: F.fechaDia(e.inicio || hoy || new Date()) }));
    if (e.puedo.length) L.push(fraseTexto(T.lPuedo, { lista: e.puedo.join(', ') }));
    if (e.pausa.length) L.push(fraseTexto(T.lPausa, { lista: e.pausa.join(', ') }));
    L.push(fraseTexto(T.lPases, { n: F.numero(e.pases) }));
    if (e.tentacion) L.push(fraseTexto(T.lTentacion, { texto: e.tentacion }));
    if (e.destino) L.push(fraseTexto(T.lDestino, { texto: e.destino }));
    return L;
  }

  DEF.reglasNoComprar = {
    estado: function (v, F, T) {
      var elegir = function (prefijo, opciones) {
        var lista = [];
        var i;
        for (i = 0; i < (opciones || []).length; i += 1) if (v[prefijo + '-' + i]) lista.push(opciones[i]);
        for (i = 1; i <= 3; i += 1) {
          var propio = String(v[prefijo + '-propio-' + i] || '').trim().slice(0, 40);
          if (propio) lista.push(propio);
        }
        return lista;
      };
      var pases = F.leer(v.pases);
      var tentaciones = T.tentaciones || [];
      var t = Number(v.tentacion);
      return {
        duracion: (T.duraciones || {})[v.duracion] ? v.duracion : 'mes',
        inicio: fechaDeISO(v.inicio),
        puedo: elegir('puedo', T.puedoOpciones),
        pausa: elegir('pausa', T.pausaOpciones),
        pases: esNumero(pases) ? Math.min(5, Math.max(0, Math.round(pases))) : 0,
        tentacion: tentaciones[t] || '',
        destino: String(v.destino || '').trim().slice(0, 40),
      };
    },
    calcular: function (e) {
      return e;
    },
    vista: function (e, T, F, hoy) {
      var L = reglasLineas(e, T, F, hoy);
      var html = '<span class="h-tarjeta" data-tarjeta><span class="h-tarjeta__titulo">' + esc(T.tarjetaTitulo) + '</span>';
      for (var i = 0; i < L.length; i += 1) html += '<span class="h-tarjeta__linea" data-linea>' + esc(L[i]) + '</span>';
      html += '<span class="h-tarjeta__marca" aria-hidden="true">Tookie</span></span>';
      return html;
    },
  };

  DEF.regla503020 = {
    estado: function (v, F) {
      return { ingreso: F.leer(v.ingreso), reparto: REPARTOS[v.reparto] ? v.reparto : '50-30-20' };
    },
    calcular: regla503020,
    vista: function (e, T, F) {
      var r = regla503020(e);
      if (!r) return vacio(T);
      var html = linea('principal', frase(T.rNecesidades, { n: F.numero(r.pct[0]), monto: F.monto(r.necesidades) }));
      html += linea('principal', frase(T.rGustos, { n: F.numero(r.pct[1]), monto: F.monto(r.gustos) }));
      html += linea('principal', frase(T.rAhorro, { n: F.numero(r.pct[2]), monto: F.monto(r.ahorro) }));
      html += linea('', frase(T.rAnio, { monto: F.monto(r.ahorroAnio) }));
      html += linea('nota', esc(T.guia));
      return html;
    },
  };

  DEF.fondoEmergencia = {
    estado: function (v, F) {
      var meses = Number(v.mesesCubrir);
      return { gastos: F.leer(v.gastos), meses: [3, 6, 9, 12].indexOf(meses) >= 0 ? meses : 6, ahorrado: F.leer(v.ahorrado), porMes: F.leer(v.aporte) };
    },
    calcular: fondoEmergencia,
    vista: function (e, T, F, hoy) {
      var r = fondoEmergencia(e);
      if (!r) return vacio(T);
      var html = linea('principal', frase(T.rMeta, { monto: F.monto(r.meta), meses: F.meses(r.mesesCubre, T) }));
      if (r.listo) {
        html += linea('bien', esc(T.listo));
      } else {
        if (r.ahorrado > 0) html += linea('', frase(T.rFalta, { monto: F.monto(r.falta) }));
        if (r.mesesHasta !== null) {
          if (r.mesesHasta > MAX_ANIOS * 12) html += linea('', frase(T.rLejos, { meses: F.meses(r.mesesHasta, T) }));
          else html += linea('', frase(T.rLlegas, { meses: F.meses(r.mesesHasta, T), fecha: F.fechaMes(sumarMeses(hoy || new Date(), r.mesesHasta)) }));
        }
      }
      html += linea('nota', esc(T.esenciales));
      return html;
    },
  };

  DEF.interesCompuesto = {
    estado: function (v, F) {
      var tasa = F.leer(v.tasa);
      return { capital: F.leer(v.capital), aporte: F.leer(v.aporte), tasa: esNumero(tasa) ? tasa : TASA_INICIAL, anios: F.leer(v.anios) };
    },
    calcular: interesCompuesto,
    vista: function (e, T, F) {
      var r = interesCompuesto(e);
      if (!r) return vacio(T);
      var html = linea('principal', frase(r.anios === 1 && T.rTotalUno ? T.rTotalUno : T.rTotal, { anios: F.numero(r.anios), monto: F.monto(r.total) }));
      html += linea('', frase(T.rAportado, { monto: F.monto(r.aportado) }));
      html += linea('', frase(T.rInteres, { monto: F.monto(r.interes), n: F.numero(r.parteInteres) }));
      html += linea('titulo', esc(T.tablaTitulo));
      for (var i = 0; i < r.tabla.length; i += 1) html += linea('item', frase(T.fila, { anios: F.numero(r.tabla[i].anios), monto: F.monto(r.tabla[i].valor) }));
      html += linea('nota', frase(T.supuesto, { tasa: F.numero(r.tasa, 2) }) + ' ' + esc(T.mensual));
      return html;
    },
  };

  DEF.sueldoHora = {
    estado: function (v, F) {
      return { sueldo: F.leer(v.sueldo), cada: v.cada === 'mes' ? 'mes' : 'anio', horas: F.leer(v.horasSemana), viaje: F.leer(v.viaje) };
    },
    calcular: sueldoHora,
    vista: function (e, T, F) {
      var r = sueldoHora(e);
      if (!r) return vacio(T);
      var html = linea('principal', frase(T.rHora, { monto: F.monto(r.porHora) }));
      html += linea('', frase(T.rSemana, { monto: F.monto(r.porSemana) }));
      html += linea('', frase(r.cada === 'mes' ? T.rAnio : T.rMes, { monto: F.monto(r.cada === 'mes' ? r.porAnio : r.porMes) }));
      if (r.real !== null) {
        html += linea('', frase(T.rReal, { horas: F.numero(r.viaje, 1), monto: F.monto(r.real) }));
        html += linea('', frase(T.rMenos, { monto: F.monto(r.menos) }));
      }
      html += linea('nota', frase(T.supuestoHoras, { horas: F.numero(r.horasAnio) }));
      return html;
    },
  };

  DEF.cobro = {
    estado: function (v, F) {
      return { monto: F.leer(v.monto), cada: CADA_COBRO.indexOf(v.cada) >= 0 ? v.cada : 'mes', horas: F.leer(v.horasSemana), dias: F.leer(v.diasSemana), recargo: F.leer(v.recargo), extra: F.leer(v.horasExtra) };
    },
    calcular: cobro,
    vista: function (e, T, F) {
      var r = cobro(e);
      if (!r) return vacio(T);
      // Con hora extra, eso es lo que se vino a buscar: va primero.
      var html = r.horaExtra === null ? '' : linea('principal', frase(T.rExtra, { monto: F.monto(r.horaExtra) }));
      if (r.semanaExtra !== null) html += linea('', frase(T.rSemanaExtra, { horas: F.numero(r.extra, 1), monto: F.monto(r.semanaExtra), total: F.monto(r.semanaTotal) }));
      html += linea(r.horaExtra === null ? 'principal' : '', frase(T.rAnio, { monto: F.monto(r.porAnio) }));
      var partes = [['mes', T.rMes, r.porMes], ['quincena', T.rQuincena, r.porQuincena], ['semana', T.rSemana, r.porSemana], ['dia', T.rDia, r.porDia], ['hora', T.rHora, r.porHora]];
      for (var i = 0; i < partes.length; i += 1) if (partes[i][0] !== r.cada) html += linea('', frase(partes[i][1], { monto: F.monto(partes[i][2]) }));
      html += linea('nota', frase(T.supuesto, { horas: F.numero(r.horas, 1), dias: F.numero(r.dias, 1) }));
      return html;
    },
  };

  DEF.alquiler = {
    estado: function (v, F) {
      var deposito = Number(v.deposito);
      return { ingreso: F.leer(v.ingreso), alquiler: F.leer(v.alquiler), deposito: [0, 1, 2, 3].indexOf(deposito) >= 0 ? deposito : 1, otros: F.leer(v.otros) };
    },
    calcular: alquiler,
    vista: function (e, T, F) {
      var r = alquiler(e);
      if (!r) return vacio(T);
      var html = linea('principal', frase(T.rTope, { monto: F.monto(r.tope) }));
      html += linea('', frase(T.rRango, { desde: F.monto(r.desde), hasta: F.monto(r.hasta) }));
      if (r.alquiler !== null) {
        var datos = { monto: F.monto(r.alquiler), n: F.numero(r.pct, 1) };
        if (r.nivel === 'dentro') html += linea('bien', frase(T.rDentro, datos));
        else html += linea('', frase(r.nivel === 'carga' ? T.rCarga : T.rSevera, datos));
      }
      html += linea('', frase(r.alquiler !== null ? T.rMudanza : T.rMudanzaTope, { monto: F.monto(r.mudanza) }));
      html += linea('nota', esc(T.bruto));
      return html;
    },
  };

  DEF.patrimonioNeto = {
    estado: function (v, F) {
      var activos = [];
      var deudas = [];
      for (var i = 0; i < ACTIVOS.length; i += 1) activos.push(F.leer(v[ACTIVOS[i]]));
      for (var k = 0; k < PASIVOS.length; k += 1) deudas.push(F.leer(v[PASIVOS[k]]));
      return { activos: activos, deudas: deudas };
    },
    calcular: patrimonioNeto,
    vista: function (e, T, F) {
      var r = patrimonioNeto(e);
      if (!r) return vacio(T);
      var html = r.negativo ? linea('principal', frase(T.rNegativo, { monto: F.monto(Math.abs(r.neto)) })) : linea('principal', frase(T.rNeto, { monto: F.monto(Math.max(0, r.neto)) }));
      html += linea('', frase(T.rTenes, { monto: F.monto(r.activos) }));
      html += linea('', frase(T.rDebes, { monto: F.monto(r.deudas) }));
      if (r.deudaSobreActivos !== null) html += linea('', frase(T.rRelacion, { n: F.numero(r.deudaSobreActivos) }));
      html += linea('nota', esc(T.valores));
      return html;
    },
  };

  DEF.tasaAhorro = {
    estado: function (v, F) {
      var objetivo = Number(v.objetivo);
      return { ingreso: F.leer(v.ingreso), ahorro: F.leer(v.ahorro), objetivo: [10, 15, 20, 25].indexOf(objetivo) >= 0 ? objetivo : 20 };
    },
    calcular: tasaAhorro,
    vista: function (e, T, F) {
      var r = tasaAhorro(e);
      if (!r) return vacio(T);
      var html = linea('principal', frase(T.rTasa, { n: F.numero(r.tasa, 1) }));
      html += linea('', frase(T.rObjetivo, { n: F.numero(r.objetivo), monto: F.monto(r.necesario) }));
      if (r.falta >= CERO) html += linea('', frase(T.rFalta, { monto: F.monto(r.falta) }));
      else if (r.sobra >= CERO) html += linea('bien', frase(T.rSobra, { monto: F.monto(r.sobra) }));
      else html += linea('bien', esc(T.rJusto));
      html += linea('', frase(T.rAnio, { monto: F.monto(r.porAnio) }));
      html += linea('nota', esc(T.queCuenta));
      return html;
    },
  };

  DEF.presupuestoMensual = {
    estado: function (v, F) {
      var gastos = {};
      for (var p = 0; p < PARTES_PRESUPUESTO.length; p += 1) {
        var claves = CATEGORIAS_PRESUPUESTO[PARTES_PRESUPUESTO[p]];
        for (var k = 0; k < claves.length; k += 1) gastos[claves[k]] = F.leer(v[claves[k]]);
      }
      return { ingreso: F.leer(v.ingreso), gastos: gastos };
    },
    calcular: presupuestoMensual,
    vista: function (e, T, F) {
      var r = presupuestoMensual(e);
      if (!r) return vacio(T);
      var html;
      if (r.estado === 'justo') html = linea('principal', esc(T.rJusto));
      else html = linea('principal', frase(r.estado === 'sobra' ? T.rSobra : T.rFalta, { monto: F.monto(Math.abs(r.resto)) }));
      html += linea('', frase(T.rTotal, { monto: F.monto(r.total), n: F.numero(r.pctTotal) }));
      html += linea('titulo', esc(T.tituloReparto));
      var nombres = { necesidades: T.gNecesidades, gustos: T.gGustos, ahorro: T.gAhorro };
      for (var p = 0; p < PARTES_PRESUPUESTO.length; p += 1) {
        var parte = r.partes[PARTES_PRESUPUESTO[p]];
        html += linea('item', frase(T.rParte, { nombre: nombres[PARTES_PRESUPUESTO[p]], monto: F.monto(parte.monto), n: F.numero(parte.pct), ref: F.monto(parte.referencia) }));
      }
      html += linea('nota', esc(r.estado === 'falta' ? T.guiaFalta : T.guiaSobra));
      return html;
    },
  };

  // ── Lote 12 (16/12/2026) ──

  DEF.gastoDiario = {
    estado: function (v, F) {
      return { ingreso: F.leer(v.ingreso), fijos: F.leer(v.fijos), ahorro: F.leer(v.ahorro), gastado: F.leer(v.gastado), dias: F.leer(v.dias) };
    },
    calcular: gastoDiario,
    vista: function (e, T, F) {
      var r = gastoDiario(e);
      if (!r) return vacio(T);
      var html;
      if (r.estado === 'sobra') {
        html = linea('principal', frase(r.dias === 1 ? T.rHoy : T.rPorDia, { monto: F.monto(r.porDia), dias: F.numero(r.dias) }));
        if (r.dias >= 7) html += linea('', frase(T.rSemana, { monto: F.monto(r.porSemana) }));
        html += linea('', frase(T.rQueda, { monto: F.monto(r.disponible) }));
      } else if (r.estado === 'cero') {
        html = linea('principal', esc(T.rCero));
      } else {
        html = linea('principal', frase(T.rFalta, { monto: F.monto(r.falta) }));
      }
      html += linea('nota', esc(r.estado === 'sobra' ? T.guia : T.guiaFalta));
      return html;
    },
  };

  DEF.dividirGastos = {
    estado: function (v, F) {
      return {
        nombreA: String(v.nombreA || '').trim(),
        ingresoA: F.leer(v.ingresoA),
        nombreB: String(v.nombreB || '').trim(),
        ingresoB: F.leer(v.ingresoB),
        gastos: F.leer(v.gastos),
      };
    },
    calcular: dividirGastos,
    vista: function (e, T, F) {
      var r = dividirGastos(e);
      if (!r) return vacio(T);
      var nA = e.nombreA || T.personaA;
      var nB = e.nombreB || T.personaB;
      var mitad = function (nombre, pct) {
        return pct === null ? frase(T.rMitadSinIngreso, { nombre: nombre, monto: F.monto(r.mitad) }) : frase(T.rMitad, { nombre: nombre, monto: F.monto(r.mitad), n: F.numero(pct, 1) });
      };
      var html = linea('principal', frase(T.rCadaUno, { n: F.numero(r.pct, 1) }));
      html += linea('item', frase(T.rPaga, { nombre: nA, monto: F.monto(r.pagaA), n: F.numero(r.parteA, 1) }));
      html += linea('item', frase(T.rPaga, { nombre: nB, monto: F.monto(r.pagaB), n: F.numero(r.parteB, 1) }));
      html += linea('titulo', esc(T.tituloMitad));
      html += linea('item', mitad(nA, r.pctMitadA));
      html += linea('item', mitad(nB, r.pctMitadB));
      if (r.menor) html += linea('', frase(T.rDiferencia, { nombre: r.menor === 'a' ? nA : nB, monto: F.monto(r.diferencia) }));
      else html += linea('', esc(T.rIgual));
      if (!r.alcanza) html += linea('', esc(T.rNoAlcanza));
      html += linea('nota', esc(T.guia));
      return html;
    },
  };

  DEF.inflacion = {
    estado: function (v, F) {
      return { monto: F.leer(v.monto), tasa: F.leer(v.tasa), cada: v.cada === 'mes' ? 'mes' : 'anio', anios: F.leer(v.anios) };
    },
    calcular: inflacion,
    vista: function (e, T, F) {
      var r = inflacion(e);
      if (!r) return vacio(T);
      var html = linea('principal', frase(r.anios === 1 ? T.rCostaraUno : T.rCostara, { desde: F.monto(r.monto), monto: F.monto(r.costara), anios: F.numero(r.anios) }));
      html += linea('', frase(T.rVale, { desde: F.monto(r.monto), monto: F.monto(r.vale) }));
      html += linea('', frase(T.rSuba, { n: F.numero(r.suba, 1) }));
      html += linea('', frase(T.rPerdida, { n: F.numero(r.perdida, 1) }));
      if (r.cada === 'mes') html += linea('', frase(T.rAnual, { tasa: F.numero(r.tasa, 2), n: F.numero(r.anual, 1) }));
      if (r.duplica !== null && r.duplica <= MAX_ANIOS) html += linea('', frase(T.rDuplica, { anios: F.numero(r.duplica, 1) }));
      html += linea('nota', frase(T.supuestoInflacion, { tasa: F.numero(r.anual, 2) }));
      return html;
    },
  };

  DEF.fire = {
    estado: function (v, F) {
      return { gastos: F.leer(v.gastos), retiro: F.leer(v.retiro), ahorrado: F.leer(v.ahorrado), aporte: F.leer(v.aporte), tasa: F.leer(v.tasa) };
    },
    calcular: fire,
    vista: function (e, T, F, hoy) {
      var r = fire(e);
      if (!r) return vacio(T);
      var html = linea('principal', frase(T.rNumero, { monto: F.monto(r.numero) }));
      html += linea('', frase(T.rVeces, { n: F.numero(r.veces, 1), tasa: F.numero(r.retiro, 2) }));
      if (r.listo) {
        html += linea('bien', esc(T.listo));
      } else {
        if (r.ahorrado > 0) html += linea('', frase(T.rAvance, { n: F.numero(r.avance, 1), monto: F.monto(r.falta) }));
        if (r.meses === null) html += linea('', esc(T.rSinRitmo));
        else if (r.meses > MAX_ANIOS * 12) html += linea('', esc(T.rLejos));
        else html += linea('', frase(T.rAnios, { anios: F.numero(r.meses / 12, 1), fecha: F.fechaMes(sumarMeses(hoy || new Date(), r.meses)) }));
      }
      html += linea('nota', frase(T.supuestoFire, { tasa: F.numero(r.tasa, 2) }));
      return html;
    },
  };

  DEF.deudaTarjeta = {
    estado: function (v, F) {
      return { saldo: F.leer(v.saldo), tasa: F.leer(v.tasa), pago: F.leer(v.pago) };
    },
    calcular: deudaTarjeta,
    vista: function (e, T, F, hoy) {
      var r = deudaTarjeta(e);
      if (!r) return vacio(T);
      var html;
      if (r.nunca) {
        html = linea('principal', frase(T.rNunca, { monto: F.monto(r.pago), desde: F.monto(r.primerInteres) }));
      } else if (r.lejos) {
        html = linea('principal', esc(T.rLejos));
      } else {
        html = linea('principal', r.meses === 1 ? esc(T.rUnMes) : frase(T.rMeses, { meses: F.meses(r.meses, T), fecha: F.fechaMes(sumarMeses(hoy || new Date(), r.meses)) }));
        html += linea('', frase(T.rIntereses, { monto: F.monto(r.intereses) }));
        html += linea('', frase(T.rTotal, { monto: F.monto(r.total) }));
      }
      html += linea('titulo', esc(T.tituloPlazos));
      for (var i = 0; i < r.plazos.length; i += 1) {
        var p = r.plazos[i];
        html += linea('item', frase(T.rPlazo, { meses: F.meses(p.meses, T), monto: F.monto(p.pago), desde: F.monto(p.intereses) }));
      }
      html += linea('nota', esc(T.guia));
      return html;
    },
  };

  DEF.cuotasContado = {
    estado: function (v, F) {
      return { contado: F.leer(v.contado), cuotas: F.leer(v.cuotas), cuota: F.leer(v.cuota), tasa: F.leer(v.tasa), cada: v.cada === 'anio' ? 'anio' : 'mes' };
    },
    calcular: cuotasContado,
    vista: function (e, T, F) {
      var r = cuotasContado(e);
      if (!r) return vacio(T);
      var html = linea('principal', frase(T.rValorHoy, { n: F.numero(r.cuotas), monto: F.monto(r.valorHoy) }));
      if (r.gana === 'contado') html += linea('', frase(T.rGanaContado, { monto: F.monto(r.diferencia) }));
      else if (r.gana === 'cuotas') html += linea('bien', frase(T.rGanaCuotas, { monto: F.monto(-r.diferencia) }));
      else html += linea('', esc(T.rIgual));
      var recargo = Math.abs(r.recargo) < 0.05 ? T.rTotalIgual : r.recargo > 0 ? T.rTotalMas : T.rTotalMenos;
      html += linea('', frase(recargo, { monto: F.monto(r.total), n: F.numero(Math.abs(r.recargo), 1) }));
      if (r.sinRecargo) html += linea('', esc(T.rSiempre));
      else if (r.equilibrio !== null) html += linea('', frase(T.rEquilibrio, { n: F.numero(r.equilibrio, 1), tasa: F.numero(r.equilibrioAnual, 1) }));
      html += linea('nota', esc(T.guia));
      return html;
    },
  };

  DEF.autoAccesible = {
    estado: function (v, F) {
      return { ingreso: F.leer(v.ingreso), entrada: F.leer(v.entrada), tasa: F.leer(v.tasa), plazo: Number(v.plazo), otros: F.leer(v.otros) };
    },
    calcular: autoAccesible,
    vista: function (e, T, F) {
      var r = autoAccesible(e);
      if (!r) return vacio(T);
      if (r.sinMargen) return linea('principal', frase(T.rSinMargen, { monto: F.monto(r.tope) })) + linea('nota', esc(T.guia));
      var html = linea('principal', r.entrada > 0 ? frase(T.rPrecio, { monto: F.monto(r.precio) }) : esc(T.rSinEntrada));
      if (r.limita === 'entrada') html += linea('', frase(T.rLimitaEntrada, { monto: F.monto(r.precioIdeal), desde: F.monto(r.entradaIdeal) }));
      if (r.prestamo > 0) {
        html += linea('', frase(T.rPrestamo, { monto: F.monto(r.prestamo), meses: F.meses(r.plazo, T), desde: F.monto(r.cuota) }));
        html += linea('', frase(T.rIntereses, { monto: F.monto(r.intereses) }));
      }
      html += linea('', frase(T.rCostoMes, { monto: F.monto(r.costoMes), n: F.numero(r.pct, 1) }));
      if (r.largo) html += linea('', esc(T.rLargo));
      html += linea('nota', esc(T.guia));
      return html;
    },
  };

  DEF.sinkingFunds = {
    filas: 8,
    estado: function (v, F) {
      var filas = [];
      for (var i = 1; i <= 8; i += 1) {
        filas.push({ nombre: String(v['f' + i + '-nombre'] || '').trim(), monto: F.leer(v['f' + i + '-monto']), meses: F.leer(v['f' + i + '-meses']), ahorrado: F.leer(v['f' + i + '-ahorrado']) });
      }
      return { filas: filas };
    },
    calcular: sinkingFunds,
    vista: function (e, T, F, hoy) {
      var r = sinkingFunds(e);
      if (!r) return vacio(T);
      var nombre = function (f) {
        return f.nombre || fraseTexto(T.sinNombre, { n: f.n });
      };
      var html = r.listo ? linea('principal', esc(T.rListo)) : linea('principal', frase(T.rTotal, { monto: F.monto(r.porMes) }));
      if (!r.listo) html += linea('', frase(T.rSemana, { monto: F.monto(r.porSemana) }));
      html += linea('titulo', esc(T.tituloFilas));
      for (var i = 0; i < r.filas.length; i += 1) {
        var f = r.filas[i];
        html += linea('item', f.listo ? frase(T.rFilaLista, { nombre: nombre(f) }) : frase(T.rFila, { nombre: nombre(f), monto: F.monto(f.porMes), fecha: F.fechaMes(sumarMeses(hoy || new Date(), f.meses)) }));
      }
      if (r.proximo) html += linea('', frase(T.rProximo, { nombre: nombre(r.proximo), meses: F.meses(r.proximo.meses, T), monto: F.monto(r.proximo.falta) }));
      html += linea('nota', esc(T.guia));
      return html;
    },
  };


  // ── Lote 4 de la tanda del 20/12/2026 ──

  DEF.presupuestoViaje = {
    estado: function (v, F) {
      return {
        pasajes: F.leer(v.pasajes),
        alojamiento: F.leer(v.alojamiento),
        porDia: F.leer(v.porDia),
        dias: F.leer(v.dias),
        personas: F.leer(v.personas),
        colchon: F.leer(v.colchon),
        ahorrado: F.leer(v.ahorrado),
        meses: F.leer(v.meses),
      };
    },
    calcular: presupuestoViaje,
    vista: function (e, T, F, hoy) {
      var r = presupuestoViaje(e);
      if (!r) return vacio(T);
      var html = linea('principal', frase(T.rTotal, { monto: F.monto(r.total) }));
      html += linea('', frase(r.dias === 1 ? T.rPorDiaUno : T.rPorDia, { monto: F.monto(r.porDiaViaje), dias: F.numero(r.dias) }));
      if (r.personas > 1) html += linea('', frase(T.rPorPersona, { monto: F.monto(r.porPersona), n: F.numero(r.personas) }));
      html += linea('titulo', esc(T.tituloPartes));
      if (r.pasajes > 0) html += linea('item', frase(T.rPasajes, { monto: F.monto(r.pasajes) }));
      if (r.alojamiento > 0) html += linea('item', frase(T.rAlojamiento, { monto: F.monto(r.alojamiento) }));
      if (r.diario > 0) html += linea('item', frase(T.rDiario, { monto: F.monto(r.diario) }));
      if (r.colchon > 0) html += linea('item', frase(T.rColchon, { monto: F.monto(r.colchon), n: F.numero(r.pct, 1) }));
      if (r.listo) html += linea('bien', esc(T.rListo));
      else if (r.porMes !== null) {
        html += linea('', frase(r.meses === 1 ? T.rAhorrarUno : T.rAhorrar, { monto: F.monto(r.porMes), meses: F.meses(r.meses, T), fecha: F.fechaMes(sumarMeses(hoy || new Date(), r.meses)) }));
      } else if (r.ahorrado > 0) html += linea('', frase(T.rFalta, { monto: F.monto(r.falta) }));
      html += linea('nota', esc(T.guia));
      return html;
    },
  };

  DEF.duracionAhorros = {
    estado: function (v, F) {
      return { ahorros: F.leer(v.ahorros), gastos: F.leer(v.gastos), ingresos: F.leer(v.ingresos), recorte: F.leer(v.recorte) };
    },
    calcular: duracionAhorros,
    vista: function (e, T, F, hoy) {
      var r = duracionAhorros(e);
      if (!r) return vacio(T);
      var html;
      if (r.cubre) {
        html = linea('bien', esc(T.rCubre));
        if (r.sobra > CERO) html += linea('', frase(T.rSobra, { monto: F.monto(r.sobra) }));
        html += linea('nota', esc(T.guiaCubre));
        return html;
      }
      var cuando = F.fechaMes(sumarDias(hoy || new Date(), r.dias));
      if (r.meses > MAX_ANIOS * 12) html = linea('principal', esc(T.rLejos));
      else if (r.meses < 1) html = linea('principal', frase(T.rDias, { dias: F.numero(r.dias), fecha: cuando }));
      else html = linea('principal', frase(Math.abs(r.meses - 1) < 0.05 ? T.rUnMes : T.rMeses, { n: F.numero(r.meses, 1), fecha: cuando }));
      html += linea('', frase(T.rBaja, { monto: F.monto(r.neto) }));
      if (r.recorte > 0) {
        if (r.cubreRecorte) html += linea('bien', frase(T.rRecorteCubre, { monto: F.monto(r.recorte) }));
        else if (r.mesesRecorte !== null && r.mesesRecorte <= MAX_ANIOS * 12) html += linea('', frase(T.rRecorte, { monto: F.monto(r.recorte), n: F.numero(r.mesesRecorte, 1), hasta: F.numero(r.meses, 1) }));
      }
      html += linea('nota', esc(T.guia));
      return html;
    },
  };

  // ── Lote 3 de la tanda del 21/12/2026 ──

  DEF.descuento = {
    estado: function (v, F) {
      var p = pagoDe(v, F);
      return {
        precio: F.leer(v.precio),
        tipo: TIPOS_DESCUENTO.indexOf(v.tipo) >= 0 ? v.tipo : 'porcentaje',
        pct1: F.leer(v.pct1),
        pct2: F.leer(v.pct2),
        impuesto: F.leer(v.impuesto),
        pago: p.pago,
        modo: p.modo,
      };
    },
    calcular: descuento,
    vista: function (e, T, F) {
      var r = descuento(e);
      if (!r) return vacio(T);
      var html = linea('principal', frase(r.impuesto > 0 ? T.rTotalImpuesto : T.rFinal, { monto: F.monto(r.total) }));
      html += linea('', frase(T.rAhorro, { monto: F.monto(r.ahorro), n: F.numero(r.pctReal, 1) }));
      if (r.dosDescuentos) html += linea('', frase(T.rCombinado, { tasa: F.numero(r.pct1, 2), veces: F.numero(r.pct2, 2), n: F.numero(r.pctReal, 2), hasta: F.numero(r.suma, 2) }));
      if (r.unidades === 2) html += linea('', frase(T.rPorUnidad, { monto: F.monto(r.porUnidad) }));
      if (r.horas !== null) {
        html += linea('', frase(T.rHoras, { horas: F.duracion(r.horas, T) }));
        if (r.horasAhorro > CERO) html += linea('', frase(T.rHorasAhorro, { horas: F.duracion(r.horasAhorro, T) }));
      }
      html += linea('titulo', esc(T.tituloPartes));
      html += linea('item', frase(r.unidades === 2 ? T.rOriginalDos : T.rOriginal, { monto: F.monto(r.original) }));
      if (r.impuesto > 0) {
        html += linea('item', frase(T.rAntesImpuesto, { monto: F.monto(r.final) }));
        html += linea('item', frase(T.rImpuesto, { monto: F.monto(r.montoImpuesto), n: F.numero(r.impuesto, 2) }));
      }
      html += linea('nota', esc(T.guia));
      return html;
    },
  };

  // ───────────────────────────── Los ejemplos de la spec (los imprime el servidor y los revisa la prueba) ─────────────────────────────
  // Portugués, alemán y japonés (15/12/2026): los montos del inglés pasados a reales (× 5), euros (× 1) y yenes
  // (× 150, redondeado a yenes enteros). Los textos de las páginas traducidas usan estos mismos números.
  var PAGO = {
    en: { pago: 28.13, modo: 'hora' },
    es: { pago: 9000, modo: 'hora' },
    pt: { pago: 140.65, modo: 'hora' },
    de: { pago: 28.13, modo: 'hora' },
    ja: { pago: 4220, modo: 'hora' },
  };
  var EJEMPLOS = {
    horas: {
      en: { precio: 120, pago: 28.13, modo: 'hora' },
      es: { precio: 120000, pago: 9000, modo: 'hora' },
      pt: { precio: 600, pago: 140.65, modo: 'hora' },
      de: { precio: 120, pago: 28.13, modo: 'hora' },
      ja: { precio: 18000, pago: 4220, modo: 'hora' },
    },
    deudas: {
      en: {
        deudas: [
          { nombre: 'Credit card', saldo: 4800, tasaAnual: 24.99, pagoMinimo: 144 },
          { nombre: 'Store card', saldo: 900, tasaAnual: 19.99, pagoMinimo: 35 },
          { nombre: 'Car loan', saldo: 9500, tasaAnual: 7.9, pagoMinimo: 285 },
        ],
        extra: 100,
        orden: 'avalancha',
      },
      es: {
        deudas: [
          { nombre: 'Tarjeta', saldo: 1200000, tasaAnual: 95, pagoMinimo: 120000 },
          { nombre: 'Préstamo personal', saldo: 600000, tasaAnual: 60, pagoMinimo: 60000 },
        ],
        extra: 50000,
        orden: 'avalancha',
      },
      pt: {
        deudas: [
          { nombre: 'Cartão de crédito', saldo: 24000, tasaAnual: 24.99, pagoMinimo: 720 },
          { nombre: 'Cartão de loja', saldo: 4500, tasaAnual: 19.99, pagoMinimo: 175 },
          { nombre: 'Financiamento do carro', saldo: 47500, tasaAnual: 7.9, pagoMinimo: 1425 },
        ],
        extra: 500,
        orden: 'avalancha',
      },
      de: {
        deudas: [
          { nombre: 'Kreditkarte', saldo: 4800, tasaAnual: 24.99, pagoMinimo: 144 },
          { nombre: 'Kundenkarte', saldo: 900, tasaAnual: 19.99, pagoMinimo: 35 },
          { nombre: 'Autokredit', saldo: 9500, tasaAnual: 7.9, pagoMinimo: 285 },
        ],
        extra: 100,
        orden: 'avalancha',
      },
      ja: {
        deudas: [
          { nombre: 'クレジットカード', saldo: 720000, tasaAnual: 24.99, pagoMinimo: 21600 },
          { nombre: 'ストアカード', saldo: 135000, tasaAnual: 19.99, pagoMinimo: 5250 },
          { nombre: '自動車ローン', saldo: 1425000, tasaAnual: 7.9, pagoMinimo: 42750 },
        ],
        extra: 15000,
        orden: 'avalancha',
      },
    },
    hormiga: {
      en: { monto: 6.5, veces: 5, pago: PAGO.en.pago, modo: 'hora', anios: 10, tasa: 10 },
      es: { monto: 4500, veces: 5, pago: PAGO.es.pago, modo: 'hora', anios: 10, tasa: 10 },
      pt: { monto: 32.5, veces: 5, pago: PAGO.pt.pago, modo: 'hora', anios: 10, tasa: 10 },
      de: { monto: 6.5, veces: 5, pago: PAGO.de.pago, modo: 'hora', anios: 10, tasa: 10 },
      ja: { monto: 975, veces: 5, pago: PAGO.ja.pago, modo: 'hora', anios: 10, tasa: 10 },
    },
    oportunidad: {
      en: { precio: 120, anios: 20, tasa: 10 },
      es: { precio: 120000, anios: 20, tasa: 10 },
      pt: { precio: 600, anios: 20, tasa: 10 },
      de: { precio: 120, anios: 20, tasa: 10 },
      ja: { precio: 18000, anios: 20, tasa: 10 },
    },
    suscripciones: {
      en: {
        filas: [
          { nombre: 'Video', precio: 15.49, cada: 'mes' },
          { nombre: 'Music', precio: 11.99, cada: 'mes' },
          { nombre: 'Cloud storage', precio: 2.99, cada: 'mes' },
          { nombre: 'Gym', precio: 35, cada: 'mes' },
          { nombre: 'An app', precio: 59.99, cada: 'anio' },
        ],
        pago: PAGO.en.pago,
        modo: 'hora',
      },
      es: {
        filas: [
          { nombre: 'Video', precio: 9999, cada: 'mes' },
          { nombre: 'Música', precio: 3299, cada: 'mes' },
          { nombre: 'Nube', precio: 2199, cada: 'mes' },
          { nombre: 'Gimnasio', precio: 38000, cada: 'mes' },
          { nombre: 'Una app', precio: 60000, cada: 'anio' },
        ],
        pago: PAGO.es.pago,
        modo: 'hora',
      },
      pt: {
        filas: [
          { nombre: 'Vídeo', precio: 77.45, cada: 'mes' },
          { nombre: 'Música', precio: 59.95, cada: 'mes' },
          { nombre: 'Nuvem', precio: 14.95, cada: 'mes' },
          { nombre: 'Academia', precio: 175, cada: 'mes' },
          { nombre: 'Um app', precio: 299.95, cada: 'anio' },
        ],
        pago: PAGO.pt.pago,
        modo: 'hora',
      },
      de: {
        filas: [
          { nombre: 'Video', precio: 15.49, cada: 'mes' },
          { nombre: 'Musik', precio: 11.99, cada: 'mes' },
          { nombre: 'Cloud-Speicher', precio: 2.99, cada: 'mes' },
          { nombre: 'Fitnessstudio', precio: 35, cada: 'mes' },
          { nombre: 'Eine App', precio: 59.99, cada: 'anio' },
        ],
        pago: PAGO.de.pago,
        modo: 'hora',
      },
      ja: {
        filas: [
          { nombre: '動画', precio: 2300, cada: 'mes' },
          { nombre: '音楽', precio: 1800, cada: 'mes' },
          { nombre: 'クラウド', precio: 450, cada: 'mes' },
          { nombre: 'ジム', precio: 5250, cada: 'mes' },
          { nombre: 'アプリ', precio: 9000, cada: 'anio' },
        ],
        pago: PAGO.ja.pago,
        modo: 'hora',
      },
    },
    metaAhorro: {
      en: { meta: 2400, ahorrado: 300, modo: 'fecha', meses: 10, porMes: 210, saltear: 12 },
      es: { meta: 1800000, ahorrado: 200000, modo: 'fecha', meses: 8, porMes: 200000, saltear: NaN },
      pt: { meta: 12000, ahorrado: 1500, modo: 'fecha', meses: 10, porMes: 1050, saltear: 60 },
      de: { meta: 2400, ahorrado: 300, modo: 'fecha', meses: 10, porMes: 210, saltear: 12 },
      ja: { meta: 360000, ahorrado: 45000, modo: 'fecha', meses: 10, porMes: 31500, saltear: 1800 },
    },
    costoUso: {
      en: { a: { precio: 180, usos: 90 }, b: { precio: 60, usos: 12 } },
      es: { a: { precio: 180000, usos: 90 }, b: { precio: 60000, usos: 12 } },
      pt: { a: { precio: 900, usos: 90 }, b: { precio: 300, usos: 12 } },
      de: { a: { precio: 180, usos: 90 }, b: { precio: 60, usos: 12 } },
      ja: { a: { precio: 27000, usos: 90 }, b: { precio: 9000, usos: 12 } },
    },
    espera: {
      en: { precio: 120, pago: 28.13, modo: 'hora' },
      es: { precio: 120000, pago: 9000, modo: 'hora' },
      pt: { precio: 600, pago: 140.65, modo: 'hora' },
      de: { precio: 120, pago: 28.13, modo: 'hora' },
      ja: { precio: 18000, pago: 4220, modo: 'hora' },
    },
    reglasNoComprar: {
      en: { duracion: 'mes', puedo: [0, 1, 2, 3, 4], pausa: [0, 1, 3], pases: 1, tentacion: 0, destino: 'My trip fund' },
      es: { duracion: 'mes', puedo: [0, 1, 2, 3, 4], pausa: [0, 1, 3], pases: 1, tentacion: 0, destino: 'Mi fondo para el viaje' },
      pt: { duracion: 'mes', puedo: [0, 1, 2, 3, 4], pausa: [0, 1, 3], pases: 1, tentacion: 0, destino: 'Meu fundo para a viagem' },
      de: { duracion: 'mes', puedo: [0, 1, 2, 3, 4], pausa: [0, 1, 3], pases: 1, tentacion: 0, destino: 'Mein Reisefonds' },
      ja: { duracion: 'mes', puedo: [0, 1, 2, 3, 4], pausa: [0, 1, 3], pases: 1, tentacion: 0, destino: '旅行の積立' },
    },
    regla503020: {
      en: { ingreso: 4000, reparto: '50-30-20' },
      es: { ingreso: 1500000, reparto: '50-30-20' },
      pt: { ingreso: 5000, reparto: '50-30-20' },
      de: { ingreso: 3000, reparto: '50-30-20' },
      ja: { ingreso: 300000, reparto: '50-30-20' },
    },
    fondoEmergencia: {
      en: { gastos: 2500, meses: 6, ahorrado: 1000, porMes: 300 },
      es: { gastos: 900000, meses: 6, ahorrado: 400000, porMes: 250000 },
      pt: { gastos: 3000, meses: 6, ahorrado: 1000, porMes: 400 },
      de: { gastos: 2000, meses: 6, ahorrado: 1000, porMes: 300 },
      ja: { gastos: 200000, meses: 6, ahorrado: 100000, porMes: 30000 },
    },
    // Lote 14 (herramientas-c.cjs). Portugués, alemán y japonés: montos locales razonables; los porcentajes de
    // cada ejemplo son los del inglés salvo donde lo dice (el depósito del alquiler sigue la costumbre del país).
    interesCompuesto: {
      en: { capital: 1000, aporte: 100, tasa: 7, anios: 20 },
      es: { capital: 1000000, aporte: 100000, tasa: 7, anios: 20 },
      pt: { capital: 5000, aporte: 500, tasa: 7, anios: 20 },
      de: { capital: 1000, aporte: 100, tasa: 7, anios: 20 },
      ja: { capital: 150000, aporte: 15000, tasa: 7, anios: 20 },
    },
    sueldoHora: {
      en: { sueldo: 52000, cada: 'anio', horas: 40, viaje: 5 },
      es: { sueldo: 1560000, cada: 'mes', horas: 40, viaje: 10 },
      pt: { sueldo: 4160, cada: 'mes', horas: 40, viaje: 5 },
      de: { sueldo: 52000, cada: 'anio', horas: 40, viaje: 5 },
      ja: { sueldo: 7800000, cada: 'anio', horas: 40, viaje: 5 },
    },
    alquiler: {
      en: { ingreso: 5000, alquiler: 1400, deposito: 1, otros: 600 },
      es: { ingreso: 2000000, alquiler: 550000, deposito: 1, otros: 400000 },
      pt: { ingreso: 8000, alquiler: 2240, deposito: 3, otros: 1000 },
      de: { ingreso: 4000, alquiler: 1120, deposito: 3, otros: 500 },
      ja: { ingreso: 400000, alquiler: 112000, deposito: 1, otros: 224000 },
    },
    patrimonioNeto: {
      en: { aEfectivo: 2500, aAhorro: 8000, aInversiones: 15000, aAuto: 9000, dAuto: 6000, dPrestamos: 18000, dTarjetas: 1200 },
      es: { aEfectivo: 800000, aAhorro: 3500000, aAuto: 12000000, dPrestamos: 1800000, dTarjetas: 450000 },
      pt: { aEfectivo: 12500, aAhorro: 40000, aInversiones: 75000, aAuto: 45000, dAuto: 30000, dPrestamos: 90000, dTarjetas: 6000 },
      de: { aEfectivo: 2500, aAhorro: 8000, aInversiones: 15000, aAuto: 9000, dAuto: 6000, dPrestamos: 18000, dTarjetas: 1200 },
      ja: { aEfectivo: 375000, aAhorro: 1200000, aInversiones: 2250000, aAuto: 1350000, dAuto: 900000, dPrestamos: 2700000, dTarjetas: 180000 },
    },
    tasaAhorro: {
      en: { ingreso: 4000, ahorro: 400, objetivo: 20 },
      es: { ingreso: 1500000, ahorro: 150000, objetivo: 20 },
      pt: { ingreso: 5000, ahorro: 500, objetivo: 20 },
      de: { ingreso: 3000, ahorro: 300, objetivo: 20 },
      ja: { ingreso: 300000, ahorro: 30000, objetivo: 20 },
    },
    presupuestoMensual: {
      en: { ingreso: 4000, gastos: { cVivienda: 1200, cServicios: 150, cSuper: 450, cTransporte: 200, cSeguros: 100, cDeudas: 100, cSalidas: 300, cSuscripciones: 100, cCompras: 250, cOtros: 150, cAhorro: 600 } },
      es: { ingreso: 1500000, gastos: { cVivienda: 450000, cServicios: 55000, cSuper: 200000, cTransporte: 40000, cSeguros: 50000, cDeudas: 30000, cSalidas: 120000, cSuscripciones: 30000, cCompras: 100000, cOtros: 50000, cAhorro: 225000 } },
      pt: { ingreso: 5000, gastos: { cVivienda: 1500, cServicios: 200, cSuper: 550, cTransporte: 250, cSeguros: 120, cDeudas: 130, cSalidas: 375, cSuscripciones: 125, cCompras: 300, cOtros: 200, cAhorro: 750 } },
      de: { ingreso: 3000, gastos: { cVivienda: 900, cServicios: 120, cSuper: 330, cTransporte: 150, cSeguros: 75, cDeudas: 75, cSalidas: 225, cSuscripciones: 75, cCompras: 190, cOtros: 110, cAhorro: 450 } },
      ja: { ingreso: 300000, gastos: { cVivienda: 90000, cServicios: 12000, cSuper: 33000, cTransporte: 15000, cSeguros: 7500, cDeudas: 7500, cSalidas: 22500, cSuscripciones: 7500, cCompras: 19000, cOtros: 11000, cAhorro: 45000 } },
    },
    // Lote 12 (herramientas-d.cjs, 16/12/2026), en los ocho idiomas de la web: inglés en dólares, español en pesos,
    // portugués × 5 (reales), alemán, francés e italiano × 1 (euros), japonés × 150 (yenes) y coreano × 1.400 (wones).
    // Los porcentajes son los del inglés, salvo el español, que usa ejemplos en pesos con inflación por mes.
    gastoDiario: {
      en: { ingreso: 4000, fijos: 1900, ahorro: 400, gastado: 700, dias: 16 },
      es: { ingreso: 1500000, fijos: 700000, ahorro: 150000, gastado: 330000, dias: 16 },
      pt: { ingreso: 20000, fijos: 9500, ahorro: 2000, gastado: 3500, dias: 16 },
      de: { ingreso: 4000, fijos: 1900, ahorro: 400, gastado: 700, dias: 16 },
      ja: { ingreso: 600000, fijos: 285000, ahorro: 60000, gastado: 105000, dias: 16 },
      fr: { ingreso: 4000, fijos: 1900, ahorro: 400, gastado: 700, dias: 16 },
      it: { ingreso: 4000, fijos: 1900, ahorro: 400, gastado: 700, dias: 16 },
      ko: { ingreso: 5600000, fijos: 2660000, ahorro: 560000, gastado: 980000, dias: 16 },
    },
    dividirGastos: {
      en: { nombreA: 'Alex', ingresoA: 6000, nombreB: 'Jordan', ingresoB: 4000, gastos: 3000 },
      es: { nombreA: 'Sofi', ingresoA: 2100000, nombreB: 'Martín', ingresoB: 1400000, gastos: 1050000 },
      pt: { nombreA: 'Ana', ingresoA: 30000, nombreB: 'Pedro', ingresoB: 20000, gastos: 15000 },
      de: { nombreA: 'Lena', ingresoA: 6000, nombreB: 'Jonas', ingresoB: 4000, gastos: 3000 },
      ja: { nombreA: 'ユイ', ingresoA: 900000, nombreB: 'レン', ingresoB: 600000, gastos: 450000 },
      fr: { nombreA: 'Camille', ingresoA: 6000, nombreB: 'Lucas', ingresoB: 4000, gastos: 3000 },
      it: { nombreA: 'Giulia', ingresoA: 6000, nombreB: 'Marco', ingresoB: 4000, gastos: 3000 },
      ko: { nombreA: '지민', ingresoA: 8400000, nombreB: '민준', ingresoB: 5600000, gastos: 4200000 },
    },
    inflacion: {
      en: { monto: 1000, tasa: 3, cada: 'anio', anios: 10 },
      es: { monto: 100000, tasa: 2, cada: 'mes', anios: 3 },
      pt: { monto: 5000, tasa: 3, cada: 'anio', anios: 10 },
      de: { monto: 1000, tasa: 3, cada: 'anio', anios: 10 },
      ja: { monto: 150000, tasa: 3, cada: 'anio', anios: 10 },
      fr: { monto: 1000, tasa: 3, cada: 'anio', anios: 10 },
      it: { monto: 1000, tasa: 3, cada: 'anio', anios: 10 },
      ko: { monto: 1400000, tasa: 3, cada: 'anio', anios: 10 },
    },
    fire: {
      en: { gastos: 40000, retiro: 4, ahorrado: 50000, aporte: 1500, tasa: 5 },
      es: { gastos: 18000000, retiro: 4, ahorrado: 10000000, aporte: 400000, tasa: 4 },
      pt: { gastos: 200000, retiro: 4, ahorrado: 250000, aporte: 7500, tasa: 5 },
      de: { gastos: 40000, retiro: 4, ahorrado: 50000, aporte: 1500, tasa: 5 },
      ja: { gastos: 6000000, retiro: 4, ahorrado: 7500000, aporte: 225000, tasa: 5 },
      fr: { gastos: 40000, retiro: 4, ahorrado: 50000, aporte: 1500, tasa: 5 },
      it: { gastos: 40000, retiro: 4, ahorrado: 50000, aporte: 1500, tasa: 5 },
      ko: { gastos: 56000000, retiro: 4, ahorrado: 70000000, aporte: 2100000, tasa: 5 },
    },
    deudaTarjeta: {
      en: { saldo: 5000, tasa: 22, pago: 200 },
      es: { saldo: 1200000, tasa: 80, pago: 120000 },
      pt: { saldo: 25000, tasa: 22, pago: 1000 },
      de: { saldo: 5000, tasa: 22, pago: 200 },
      ja: { saldo: 750000, tasa: 22, pago: 30000 },
      fr: { saldo: 5000, tasa: 22, pago: 200 },
      it: { saldo: 5000, tasa: 22, pago: 200 },
      ko: { saldo: 7000000, tasa: 22, pago: 280000 },
    },
    cuotasContado: {
      en: { contado: 1140, cuotas: 12, cuota: 100, tasa: 3, cada: 'anio' },
      es: { contado: 540000, cuotas: 6, cuota: 100000, tasa: 2, cada: 'mes' },
      pt: { contado: 5700, cuotas: 12, cuota: 500, tasa: 3, cada: 'anio' },
      de: { contado: 1140, cuotas: 12, cuota: 100, tasa: 3, cada: 'anio' },
      ja: { contado: 171000, cuotas: 12, cuota: 15000, tasa: 3, cada: 'anio' },
      fr: { contado: 1140, cuotas: 12, cuota: 100, tasa: 3, cada: 'anio' },
      it: { contado: 1140, cuotas: 12, cuota: 100, tasa: 3, cada: 'anio' },
      ko: { contado: 1596000, cuotas: 12, cuota: 140000, tasa: 3, cada: 'anio' },
    },
    autoAccesible: {
      en: { ingreso: 6000, entrada: 4000, tasa: 7, plazo: 48, otros: 250 },
      es: { ingreso: 4000000, entrada: 3000000, tasa: 30, plazo: 48, otros: 150000 },
      pt: { ingreso: 30000, entrada: 20000, tasa: 7, plazo: 48, otros: 1250 },
      de: { ingreso: 6000, entrada: 4000, tasa: 7, plazo: 48, otros: 250 },
      ja: { ingreso: 900000, entrada: 600000, tasa: 7, plazo: 48, otros: 37500 },
      fr: { ingreso: 6000, entrada: 4000, tasa: 7, plazo: 48, otros: 250 },
      it: { ingreso: 6000, entrada: 4000, tasa: 7, plazo: 48, otros: 250 },
      ko: { ingreso: 8400000, entrada: 5600000, tasa: 7, plazo: 48, otros: 350000 },
    },
    sinkingFunds: {
      en: { filas: [{ nombre: 'Car insurance', monto: 1200, meses: 6 }, { nombre: 'Holiday gifts', monto: 600, meses: 12 }, { nombre: 'Vacation', monto: 2400, meses: 8, ahorrado: 400 }, { nombre: 'Car repairs', monto: 800, meses: 12 }] },
      es: { filas: [{ nombre: 'Vacaciones', monto: 1200000, meses: 8, ahorrado: 200000 }, { nombre: 'Regalos de fin de año', monto: 300000, meses: 12 }, { nombre: 'Patente del auto', monto: 240000, meses: 4 }, { nombre: 'Service del auto', monto: 360000, meses: 9 }] },
      pt: { filas: [{ nombre: 'Seguro do carro', monto: 6000, meses: 6 }, { nombre: 'Presentes de fim de ano', monto: 3000, meses: 12 }, { nombre: 'Férias', monto: 12000, meses: 8, ahorrado: 2000 }, { nombre: 'Manutenção do carro', monto: 4000, meses: 12 }] },
      de: { filas: [{ nombre: 'Kfz-Versicherung', monto: 1200, meses: 6 }, { nombre: 'Weihnachtsgeschenke', monto: 600, meses: 12 }, { nombre: 'Urlaub', monto: 2400, meses: 8, ahorrado: 400 }, { nombre: 'Autoreparaturen', monto: 800, meses: 12 }] },
      ja: { filas: [{ nombre: '自動車保険', monto: 180000, meses: 6 }, { nombre: '年末のプレゼント', monto: 90000, meses: 12 }, { nombre: '旅行', monto: 360000, meses: 8, ahorrado: 60000 }, { nombre: '車の整備', monto: 120000, meses: 12 }] },
      fr: { filas: [{ nombre: 'Assurance auto', monto: 1200, meses: 6 }, { nombre: 'Cadeaux de fin d’année', monto: 600, meses: 12 }, { nombre: 'Vacances', monto: 2400, meses: 8, ahorrado: 400 }, { nombre: 'Entretien de la voiture', monto: 800, meses: 12 }] },
      it: { filas: [{ nombre: 'Assicurazione auto', monto: 1200, meses: 6 }, { nombre: 'Regali di Natale', monto: 600, meses: 12 }, { nombre: 'Vacanze', monto: 2400, meses: 8, ahorrado: 400 }, { nombre: 'Manutenzione auto', monto: 800, meses: 12 }] },
      ko: { filas: [{ nombre: '자동차 보험', monto: 1680000, meses: 6 }, { nombre: '연말 선물', monto: 840000, meses: 12 }, { nombre: '여행', monto: 3360000, meses: 8, ahorrado: 560000 }, { nombre: '차량 정비', monto: 1120000, meses: 12 }] },
    },
    // Lote 4 de la tanda del 20/12/2026 (herramientas-e.cjs), en los ocho idiomas: inglés en dólares, español en
    // pesos, portugués × 5 (reales), alemán, francés e italiano × 1 (euros), japonés × 150 (yenes) y coreano × 1.400.
    presupuestoViaje: {
      en: { pasajes: 1200, alojamiento: 1050, porDia: 75, dias: 7, personas: 2, colchon: 10, ahorrado: 630, meses: 6 },
      es: { pasajes: 600000, alojamiento: 560000, porDia: 40000, dias: 7, personas: 2, colchon: 10, ahorrado: 92000, meses: 6 },
      pt: { pasajes: 6000, alojamiento: 5250, porDia: 375, dias: 7, personas: 2, colchon: 10, ahorrado: 3150, meses: 6 },
      de: { pasajes: 1200, alojamiento: 1050, porDia: 75, dias: 7, personas: 2, colchon: 10, ahorrado: 630, meses: 6 },
      ja: { pasajes: 180000, alojamiento: 157500, porDia: 11250, dias: 7, personas: 2, colchon: 10, ahorrado: 94500, meses: 6 },
      fr: { pasajes: 1200, alojamiento: 1050, porDia: 75, dias: 7, personas: 2, colchon: 10, ahorrado: 630, meses: 6 },
      it: { pasajes: 1200, alojamiento: 1050, porDia: 75, dias: 7, personas: 2, colchon: 10, ahorrado: 630, meses: 6 },
      ko: { pasajes: 1680000, alojamiento: 1470000, porDia: 105000, dias: 7, personas: 2, colchon: 10, ahorrado: 882000, meses: 6 },
    },
    duracionAhorros: {
      en: { ahorros: 12000, gastos: 3200, ingresos: 800, recorte: 400 },
      es: { ahorros: 6000000, gastos: 1600000, ingresos: 400000, recorte: 200000 },
      pt: { ahorros: 60000, gastos: 16000, ingresos: 4000, recorte: 2000 },
      de: { ahorros: 12000, gastos: 3200, ingresos: 800, recorte: 400 },
      ja: { ahorros: 1800000, gastos: 480000, ingresos: 120000, recorte: 60000 },
      fr: { ahorros: 12000, gastos: 3200, ingresos: 800, recorte: 400 },
      it: { ahorros: 12000, gastos: 3200, ingresos: 800, recorte: 400 },
      ko: { ahorros: 16800000, gastos: 4480000, ingresos: 1120000, recorte: 560000 },
    },
    // Lote 3 de la tanda del 21/12/2026 (herramientas-f.cjs): 20 % y después 10 % más, con lo que se gana por hora
    // (los de PAGO). Solo el inglés suma un impuesto al pagar (sales tax de EE. UU., 8 %): en los demás países el precio
    // exhibido ya lo incluye. Portugués × 5, alemán, francés e italiano × 1, japonés × 150 y coreano × 1.400.
    descuento: {
      en: { precio: 120, tipo: 'porcentaje', pct1: 20, pct2: 10, impuesto: 8, pago: 28.13, modo: 'hora' },
      es: { precio: 120000, tipo: 'porcentaje', pct1: 20, pct2: 10, pago: 9000, modo: 'hora' },
      pt: { precio: 600, tipo: 'porcentaje', pct1: 20, pct2: 10, pago: 140.65, modo: 'hora' },
      de: { precio: 120, tipo: 'porcentaje', pct1: 20, pct2: 10, pago: 28.13, modo: 'hora' },
      ja: { precio: 18000, tipo: 'porcentaje', pct1: 20, pct2: 10, pago: 4220, modo: 'hora' },
      fr: { precio: 120, tipo: 'porcentaje', pct1: 20, pct2: 10, pago: 28.13, modo: 'hora' },
      it: { precio: 120, tipo: 'porcentaje', pct1: 20, pct2: 10, pago: 28.13, modo: 'hora' },
      ko: { precio: 168000, tipo: 'porcentaje', pct1: 20, pct2: 10, pago: 39400, modo: 'hora' },
    },
  };

  // Francés, italiano y coreano (16/12/2026) en las calculadoras de antes del lote 12: francés e italiano con los
  // números del alemán (euros) y los nombres traducidos; coreano con los del inglés × 1.400 (wones), redondeados a
  // tres cifras, solo en los montos (39.382 → 39.400). Los arma un programa; las páginas traducidas usan estos números.
  EJEMPLOS.horas.fr = { precio: 120, pago: 28.13, modo: 'hora' };
  EJEMPLOS.horas.it = { precio: 120, pago: 28.13, modo: 'hora' };
  EJEMPLOS.horas.ko = { precio: 168000, pago: 39400, modo: 'hora' };
  EJEMPLOS.deudas.fr = { deudas: [{ nombre: 'Carte de crédit', saldo: 4800, tasaAnual: 24.99, pagoMinimo: 144 }, { nombre: 'Carte de magasin', saldo: 900, tasaAnual: 19.99, pagoMinimo: 35 }, { nombre: 'Crédit auto', saldo: 9500, tasaAnual: 7.9, pagoMinimo: 285 }], extra: 100, orden: 'avalancha' };
  EJEMPLOS.deudas.it = { deudas: [{ nombre: 'Carta di credito', saldo: 4800, tasaAnual: 24.99, pagoMinimo: 144 }, { nombre: 'Carta del negozio', saldo: 900, tasaAnual: 19.99, pagoMinimo: 35 }, { nombre: 'Prestito auto', saldo: 9500, tasaAnual: 7.9, pagoMinimo: 285 }], extra: 100, orden: 'avalancha' };
  EJEMPLOS.deudas.ko = { deudas: [{ nombre: '신용카드', saldo: 6720000, tasaAnual: 24.99, pagoMinimo: 202000 }, { nombre: '백화점 카드', saldo: 1260000, tasaAnual: 19.99, pagoMinimo: 49000 }, { nombre: '자동차 대출', saldo: 13300000, tasaAnual: 7.9, pagoMinimo: 399000 }], extra: 140000, orden: 'avalancha' };
  EJEMPLOS.hormiga.fr = { monto: 6.5, veces: 5, pago: 28.13, modo: 'hora', anios: 10, tasa: 10 };
  EJEMPLOS.hormiga.it = { monto: 6.5, veces: 5, pago: 28.13, modo: 'hora', anios: 10, tasa: 10 };
  EJEMPLOS.hormiga.ko = { monto: 9000, veces: 5, pago: 39400, modo: 'hora', anios: 10, tasa: 10 };
  EJEMPLOS.oportunidad.fr = { precio: 120, anios: 20, tasa: 10 };
  EJEMPLOS.oportunidad.it = { precio: 120, anios: 20, tasa: 10 };
  EJEMPLOS.oportunidad.ko = { precio: 168000, anios: 20, tasa: 10 };
  EJEMPLOS.suscripciones.fr = { filas: [{ nombre: 'Vidéo', precio: 15.49, cada: 'mes' }, { nombre: 'Musique', precio: 11.99, cada: 'mes' }, { nombre: 'Stockage cloud', precio: 2.99, cada: 'mes' }, { nombre: 'Salle de sport', precio: 35, cada: 'mes' }, { nombre: 'Une appli', precio: 59.99, cada: 'anio' }], pago: 28.13, modo: 'hora' };
  EJEMPLOS.suscripciones.it = { filas: [{ nombre: 'Video', precio: 15.49, cada: 'mes' }, { nombre: 'Musica', precio: 11.99, cada: 'mes' }, { nombre: 'Spazio cloud', precio: 2.99, cada: 'mes' }, { nombre: 'Palestra', precio: 35, cada: 'mes' }, { nombre: 'Un’app', precio: 59.99, cada: 'anio' }], pago: 28.13, modo: 'hora' };
  EJEMPLOS.suscripciones.ko = { filas: [{ nombre: '동영상', precio: 22000, cada: 'mes' }, { nombre: '음악', precio: 17000, cada: 'mes' }, { nombre: '클라우드', precio: 4000, cada: 'mes' }, { nombre: '헬스장', precio: 49000, cada: 'mes' }, { nombre: '앱', precio: 84000, cada: 'anio' }], pago: 39400, modo: 'hora' };
  EJEMPLOS.metaAhorro.fr = { meta: 2400, ahorrado: 300, modo: 'fecha', meses: 10, porMes: 210, saltear: 12 };
  EJEMPLOS.metaAhorro.it = { meta: 2400, ahorrado: 300, modo: 'fecha', meses: 10, porMes: 210, saltear: 12 };
  EJEMPLOS.metaAhorro.ko = { meta: 3360000, ahorrado: 420000, modo: 'fecha', meses: 10, porMes: 294000, saltear: 17000 };
  EJEMPLOS.costoUso.fr = { a: { precio: 180, usos: 90 }, b: { precio: 60, usos: 12 } };
  EJEMPLOS.costoUso.it = { a: { precio: 180, usos: 90 }, b: { precio: 60, usos: 12 } };
  EJEMPLOS.costoUso.ko = { a: { precio: 252000, usos: 90 }, b: { precio: 84000, usos: 12 } };
  EJEMPLOS.espera.fr = { precio: 120, pago: 28.13, modo: 'hora' };
  EJEMPLOS.espera.it = { precio: 120, pago: 28.13, modo: 'hora' };
  EJEMPLOS.espera.ko = { precio: 168000, pago: 39400, modo: 'hora' };
  EJEMPLOS.reglasNoComprar.fr = { duracion: 'mes', puedo: [0, 1, 2, 3, 4], pausa: [0, 1, 3], pases: 1, tentacion: 0, destino: 'Mon fonds voyage' };
  EJEMPLOS.reglasNoComprar.it = { duracion: 'mes', puedo: [0, 1, 2, 3, 4], pausa: [0, 1, 3], pases: 1, tentacion: 0, destino: 'Il mio fondo viaggi' };
  EJEMPLOS.reglasNoComprar.ko = { duracion: 'mes', puedo: [0, 1, 2, 3, 4], pausa: [0, 1, 3], pases: 1, tentacion: 0, destino: '내 여행 자금' };
  EJEMPLOS.regla503020.fr = { ingreso: 3000, reparto: '50-30-20' };
  EJEMPLOS.regla503020.it = { ingreso: 3000, reparto: '50-30-20' };
  EJEMPLOS.regla503020.ko = { ingreso: 5600000, reparto: '50-30-20' };
  EJEMPLOS.fondoEmergencia.fr = { gastos: 2000, meses: 6, ahorrado: 1000, porMes: 300 };
  EJEMPLOS.fondoEmergencia.it = { gastos: 2000, meses: 6, ahorrado: 1000, porMes: 300 };
  EJEMPLOS.fondoEmergencia.ko = { gastos: 3500000, meses: 6, ahorrado: 1400000, porMes: 420000 };
  EJEMPLOS.interesCompuesto.fr = { capital: 1000, aporte: 100, tasa: 7, anios: 20 };
  EJEMPLOS.interesCompuesto.it = { capital: 1000, aporte: 100, tasa: 7, anios: 20 };
  EJEMPLOS.interesCompuesto.ko = { capital: 1400000, aporte: 140000, tasa: 7, anios: 20 };
  EJEMPLOS.sueldoHora.fr = { sueldo: 52000, cada: 'anio', horas: 40, viaje: 5 };
  EJEMPLOS.sueldoHora.it = { sueldo: 52000, cada: 'anio', horas: 40, viaje: 5 };
  EJEMPLOS.sueldoHora.ko = { sueldo: 72800000, cada: 'anio', horas: 40, viaje: 5 };
  EJEMPLOS.alquiler.fr = { ingreso: 4000, alquiler: 1120, deposito: 3, otros: 500 };
  EJEMPLOS.alquiler.it = { ingreso: 4000, alquiler: 1120, deposito: 3, otros: 500 };
  EJEMPLOS.alquiler.ko = { ingreso: 7000000, alquiler: 1960000, deposito: 1, otros: 840000 };
  EJEMPLOS.patrimonioNeto.fr = { aEfectivo: 2500, aAhorro: 8000, aInversiones: 15000, aAuto: 9000, dAuto: 6000, dPrestamos: 18000, dTarjetas: 1200 };
  EJEMPLOS.patrimonioNeto.it = { aEfectivo: 2500, aAhorro: 8000, aInversiones: 15000, aAuto: 9000, dAuto: 6000, dPrestamos: 18000, dTarjetas: 1200 };
  EJEMPLOS.patrimonioNeto.ko = { aEfectivo: 3500000, aAhorro: 11200000, aInversiones: 21000000, aAuto: 12600000, dAuto: 8400000, dPrestamos: 25200000, dTarjetas: 1680000 };
  EJEMPLOS.tasaAhorro.fr = { ingreso: 3000, ahorro: 300, objetivo: 20 };
  EJEMPLOS.tasaAhorro.it = { ingreso: 3000, ahorro: 300, objetivo: 20 };
  EJEMPLOS.tasaAhorro.ko = { ingreso: 5600000, ahorro: 560000, objetivo: 20 };
  EJEMPLOS.presupuestoMensual.fr = { ingreso: 3000, gastos: { cVivienda: 900, cServicios: 120, cSuper: 330, cTransporte: 150, cSeguros: 75, cDeudas: 75, cSalidas: 225, cSuscripciones: 75, cCompras: 190, cOtros: 110, cAhorro: 450 } };
  EJEMPLOS.presupuestoMensual.it = { ingreso: 3000, gastos: { cVivienda: 900, cServicios: 120, cSuper: 330, cTransporte: 150, cSeguros: 75, cDeudas: 75, cSalidas: 225, cSuscripciones: 75, cCompras: 190, cOtros: 110, cAhorro: 450 } };
  EJEMPLOS.presupuestoMensual.ko = { ingreso: 5600000, gastos: { cVivienda: 1680000, cServicios: 210000, cSuper: 630000, cTransporte: 280000, cSeguros: 140000, cDeudas: 140000, cSalidas: 420000, cSuscripciones: 140000, cCompras: 350000, cOtros: 210000, cAhorro: 840000 } };

  // Neerlandés, polaco y turco (27/12/2026): los números del inglés en euros (× 1), eslotis (× 4) y liras (× 40), con
  // los nombres traducidos. Los arma un programa; las páginas traducidas usan estos números.
  EJEMPLOS.horas.nl = { precio: 120, pago: 28.13, modo: 'hora' };
  EJEMPLOS.horas.pl = { precio: 480, pago: 112.5, modo: 'hora' };
  EJEMPLOS.horas.tr = { precio: 4800, pago: 1125, modo: 'hora' };
  EJEMPLOS.deudas.nl = { deudas: [{ nombre: 'Creditcard', saldo: 4800, tasaAnual: 24.99, pagoMinimo: 144 }, { nombre: 'Klantenkaart', saldo: 900, tasaAnual: 19.99, pagoMinimo: 35 }, { nombre: 'Autolening', saldo: 9500, tasaAnual: 7.9, pagoMinimo: 285 }], extra: 100, orden: 'avalancha' };
  EJEMPLOS.deudas.pl = { deudas: [{ nombre: 'Karta kredytowa', saldo: 19200, tasaAnual: 24.99, pagoMinimo: 576 }, { nombre: 'Karta sklepowa', saldo: 3600, tasaAnual: 19.99, pagoMinimo: 140 }, { nombre: 'Kredyt na auto', saldo: 38000, tasaAnual: 7.9, pagoMinimo: 1140 }], extra: 400, orden: 'avalancha' };
  EJEMPLOS.deudas.tr = { deudas: [{ nombre: 'Kredi kartı', saldo: 192000, tasaAnual: 24.99, pagoMinimo: 5760 }, { nombre: 'Mağaza kartı', saldo: 36000, tasaAnual: 19.99, pagoMinimo: 1400 }, { nombre: 'Araç kredisi', saldo: 380000, tasaAnual: 7.9, pagoMinimo: 11400 }], extra: 4000, orden: 'avalancha' };
  EJEMPLOS.hormiga.nl = { monto: 6.5, veces: 5, pago: 28.13, modo: 'hora', anios: 10, tasa: 10 };
  EJEMPLOS.hormiga.pl = { monto: 26, veces: 5, pago: 112.5, modo: 'hora', anios: 10, tasa: 10 };
  EJEMPLOS.hormiga.tr = { monto: 260, veces: 5, pago: 1125, modo: 'hora', anios: 10, tasa: 10 };
  EJEMPLOS.oportunidad.nl = { precio: 120, anios: 20, tasa: 10 };
  EJEMPLOS.oportunidad.pl = { precio: 480, anios: 20, tasa: 10 };
  EJEMPLOS.oportunidad.tr = { precio: 4800, anios: 20, tasa: 10 };
  EJEMPLOS.suscripciones.nl = { filas: [{ nombre: 'Video', precio: 15.49, cada: 'mes' }, { nombre: 'Muziek', precio: 11.99, cada: 'mes' }, { nombre: 'Cloudopslag', precio: 2.99, cada: 'mes' }, { nombre: 'Sportschool', precio: 35, cada: 'mes' }, { nombre: 'Een app', precio: 59.99, cada: 'anio' }], pago: 28.13, modo: 'hora' };
  EJEMPLOS.suscripciones.pl = { filas: [{ nombre: 'Wideo', precio: 61.96, cada: 'mes' }, { nombre: 'Muzyka', precio: 47.96, cada: 'mes' }, { nombre: 'Dysk w chmurze', precio: 11.96, cada: 'mes' }, { nombre: 'Siłownia', precio: 140, cada: 'mes' }, { nombre: 'Aplikacja', precio: 239.96, cada: 'anio' }], pago: 112.52, modo: 'hora' };
  EJEMPLOS.suscripciones.tr = { filas: [{ nombre: 'Video', precio: 619.6, cada: 'mes' }, { nombre: 'Müzik', precio: 479.6, cada: 'mes' }, { nombre: 'Bulut depolama', precio: 119.6, cada: 'mes' }, { nombre: 'Spor salonu', precio: 1400, cada: 'mes' }, { nombre: 'Bir uygulama', precio: 2399.6, cada: 'anio' }], pago: 1125.2, modo: 'hora' };
  EJEMPLOS.metaAhorro.nl = { meta: 2400, ahorrado: 300, modo: 'fecha', meses: 10, porMes: 210, saltear: 12 };
  EJEMPLOS.metaAhorro.pl = { meta: 9600, ahorrado: 1200, modo: 'fecha', meses: 10, porMes: 840, saltear: 48 };
  EJEMPLOS.metaAhorro.tr = { meta: 96000, ahorrado: 12000, modo: 'fecha', meses: 10, porMes: 8400, saltear: 480 };
  EJEMPLOS.costoUso.nl = { a: { precio: 180, usos: 90 }, b: { precio: 60, usos: 12 } };
  EJEMPLOS.costoUso.pl = { a: { precio: 720, usos: 90 }, b: { precio: 240, usos: 12 } };
  EJEMPLOS.costoUso.tr = { a: { precio: 7200, usos: 90 }, b: { precio: 2400, usos: 12 } };
  EJEMPLOS.espera.nl = { precio: 120, pago: 28.13, modo: 'hora' };
  EJEMPLOS.espera.pl = { precio: 480, pago: 112.5, modo: 'hora' };
  EJEMPLOS.espera.tr = { precio: 4800, pago: 1125, modo: 'hora' };
  EJEMPLOS.reglasNoComprar.nl = { duracion: 'mes', puedo: [0, 1, 2, 3, 4], pausa: [0, 1, 3], pases: 1, tentacion: 0, destino: 'Mijn reispot' };
  EJEMPLOS.reglasNoComprar.pl = { duracion: 'mes', puedo: [0, 1, 2, 3, 4], pausa: [0, 1, 3], pases: 1, tentacion: 0, destino: 'Na moją podróż' };
  EJEMPLOS.reglasNoComprar.tr = { duracion: 'mes', puedo: [0, 1, 2, 3, 4], pausa: [0, 1, 3], pases: 1, tentacion: 0, destino: 'Seyahat birikimim' };
  EJEMPLOS.regla503020.nl = { ingreso: 4000, reparto: '50-30-20' };
  EJEMPLOS.regla503020.pl = { ingreso: 16000, reparto: '50-30-20' };
  EJEMPLOS.regla503020.tr = { ingreso: 160000, reparto: '50-30-20' };
  EJEMPLOS.fondoEmergencia.nl = { gastos: 2500, meses: 6, ahorrado: 1000, porMes: 300 };
  EJEMPLOS.fondoEmergencia.pl = { gastos: 10000, meses: 6, ahorrado: 4000, porMes: 1200 };
  EJEMPLOS.fondoEmergencia.tr = { gastos: 100000, meses: 6, ahorrado: 40000, porMes: 12000 };
  EJEMPLOS.interesCompuesto.nl = { capital: 1000, aporte: 100, tasa: 7, anios: 20 };
  EJEMPLOS.interesCompuesto.pl = { capital: 4000, aporte: 400, tasa: 7, anios: 20 };
  EJEMPLOS.interesCompuesto.tr = { capital: 40000, aporte: 4000, tasa: 7, anios: 20 };
  EJEMPLOS.sueldoHora.nl = { sueldo: 52000, cada: 'anio', horas: 40, viaje: 5 };
  EJEMPLOS.sueldoHora.pl = { sueldo: 208000, cada: 'anio', horas: 40, viaje: 5 };
  EJEMPLOS.sueldoHora.tr = { sueldo: 2080000, cada: 'anio', horas: 40, viaje: 5 };
  EJEMPLOS.alquiler.nl = { ingreso: 5000, alquiler: 1400, deposito: 1, otros: 600 };
  EJEMPLOS.alquiler.pl = { ingreso: 20000, alquiler: 5600, deposito: 1, otros: 2400 };
  EJEMPLOS.alquiler.tr = { ingreso: 200000, alquiler: 56000, deposito: 1, otros: 24000 };
  EJEMPLOS.patrimonioNeto.nl = { aEfectivo: 2500, aAhorro: 8000, aInversiones: 15000, aAuto: 9000, dAuto: 6000, dPrestamos: 18000, dTarjetas: 1200 };
  EJEMPLOS.patrimonioNeto.pl = { aEfectivo: 10000, aAhorro: 32000, aInversiones: 60000, aAuto: 36000, dAuto: 24000, dPrestamos: 72000, dTarjetas: 4800 };
  EJEMPLOS.patrimonioNeto.tr = { aEfectivo: 100000, aAhorro: 320000, aInversiones: 600000, aAuto: 360000, dAuto: 240000, dPrestamos: 720000, dTarjetas: 48000 };
  EJEMPLOS.tasaAhorro.nl = { ingreso: 4000, ahorro: 400, objetivo: 20 };
  EJEMPLOS.tasaAhorro.pl = { ingreso: 16000, ahorro: 1600, objetivo: 20 };
  EJEMPLOS.tasaAhorro.tr = { ingreso: 160000, ahorro: 16000, objetivo: 20 };
  EJEMPLOS.presupuestoMensual.nl = { ingreso: 4000, gastos: { cVivienda: 1200, cServicios: 150, cSuper: 450, cTransporte: 200, cSeguros: 100, cDeudas: 100, cSalidas: 300, cSuscripciones: 100, cCompras: 250, cOtros: 150, cAhorro: 600 } };
  EJEMPLOS.presupuestoMensual.pl = { ingreso: 16000, gastos: { cVivienda: 4800, cServicios: 600, cSuper: 1800, cTransporte: 800, cSeguros: 400, cDeudas: 400, cSalidas: 1200, cSuscripciones: 400, cCompras: 1000, cOtros: 600, cAhorro: 2400 } };
  EJEMPLOS.presupuestoMensual.tr = { ingreso: 160000, gastos: { cVivienda: 48000, cServicios: 6000, cSuper: 18000, cTransporte: 8000, cSeguros: 4000, cDeudas: 4000, cSalidas: 12000, cSuscripciones: 4000, cCompras: 10000, cOtros: 6000, cAhorro: 24000 } };
  EJEMPLOS.gastoDiario.nl = { ingreso: 4000, fijos: 1900, ahorro: 400, gastado: 700, dias: 16 };
  EJEMPLOS.gastoDiario.pl = { ingreso: 16000, fijos: 7600, ahorro: 1600, gastado: 2800, dias: 16 };
  EJEMPLOS.gastoDiario.tr = { ingreso: 160000, fijos: 76000, ahorro: 16000, gastado: 28000, dias: 16 };
  EJEMPLOS.dividirGastos.nl = { nombreA: 'Daan', ingresoA: 6000, nombreB: 'Sophie', ingresoB: 4000, gastos: 3000 };
  EJEMPLOS.dividirGastos.pl = { nombreA: 'Ola', ingresoA: 24000, nombreB: 'Kuba', ingresoB: 16000, gastos: 12000 };
  EJEMPLOS.dividirGastos.tr = { nombreA: 'Elif', ingresoA: 240000, nombreB: 'Mert', ingresoB: 160000, gastos: 120000 };
  EJEMPLOS.inflacion.nl = { monto: 1000, tasa: 3, cada: 'anio', anios: 10 };
  EJEMPLOS.inflacion.pl = { monto: 4000, tasa: 3, cada: 'anio', anios: 10 };
  EJEMPLOS.inflacion.tr = { monto: 40000, tasa: 3, cada: 'anio', anios: 10 };
  EJEMPLOS.fire.nl = { gastos: 40000, retiro: 4, ahorrado: 50000, aporte: 1500, tasa: 5 };
  EJEMPLOS.fire.pl = { gastos: 160000, retiro: 4, ahorrado: 200000, aporte: 6000, tasa: 5 };
  EJEMPLOS.fire.tr = { gastos: 1600000, retiro: 4, ahorrado: 2000000, aporte: 60000, tasa: 5 };
  EJEMPLOS.deudaTarjeta.nl = { saldo: 5000, tasa: 22, pago: 200 };
  EJEMPLOS.deudaTarjeta.pl = { saldo: 20000, tasa: 22, pago: 800 };
  EJEMPLOS.deudaTarjeta.tr = { saldo: 200000, tasa: 22, pago: 8000 };
  EJEMPLOS.cuotasContado.nl = { contado: 1140, cuotas: 12, cuota: 100, tasa: 3, cada: 'anio' };
  EJEMPLOS.cuotasContado.pl = { contado: 4560, cuotas: 12, cuota: 400, tasa: 3, cada: 'anio' };
  EJEMPLOS.cuotasContado.tr = { contado: 45600, cuotas: 12, cuota: 4000, tasa: 3, cada: 'anio' };
  EJEMPLOS.autoAccesible.nl = { ingreso: 6000, entrada: 4000, tasa: 7, plazo: 48, otros: 250 };
  EJEMPLOS.autoAccesible.pl = { ingreso: 24000, entrada: 16000, tasa: 7, plazo: 48, otros: 1000 };
  EJEMPLOS.autoAccesible.tr = { ingreso: 240000, entrada: 160000, tasa: 7, plazo: 48, otros: 10000 };
  EJEMPLOS.sinkingFunds.nl = { filas: [{ nombre: 'Autoverzekering', monto: 1200, meses: 6 }, { nombre: 'Cadeaus voor de feestdagen', monto: 600, meses: 12 }, { nombre: 'Vakantie', monto: 2400, meses: 8, ahorrado: 400 }, { nombre: 'Autoreparaties', monto: 800, meses: 12 }] };
  EJEMPLOS.sinkingFunds.pl = { filas: [{ nombre: 'Ubezpieczenie auta', monto: 4800, meses: 6 }, { nombre: 'Prezenty świąteczne', monto: 2400, meses: 12 }, { nombre: 'Wakacje', monto: 9600, meses: 8, ahorrado: 1600 }, { nombre: 'Naprawy auta', monto: 3200, meses: 12 }] };
  EJEMPLOS.sinkingFunds.tr = { filas: [{ nombre: 'Araba sigortası', monto: 48000, meses: 6 }, { nombre: 'Yılbaşı hediyeleri', monto: 24000, meses: 12 }, { nombre: 'Tatil', monto: 96000, meses: 8, ahorrado: 16000 }, { nombre: 'Araba tamiri', monto: 32000, meses: 12 }] };
  EJEMPLOS.presupuestoViaje.nl = { pasajes: 1200, alojamiento: 1050, porDia: 75, dias: 7, personas: 2, colchon: 10, ahorrado: 630, meses: 6 };
  EJEMPLOS.presupuestoViaje.pl = { pasajes: 4800, alojamiento: 4200, porDia: 300, dias: 7, personas: 2, colchon: 10, ahorrado: 2520, meses: 6 };
  EJEMPLOS.presupuestoViaje.tr = { pasajes: 48000, alojamiento: 42000, porDia: 3000, dias: 7, personas: 2, colchon: 10, ahorrado: 25200, meses: 6 };
  EJEMPLOS.duracionAhorros.nl = { ahorros: 12000, gastos: 3200, ingresos: 800, recorte: 400 };
  EJEMPLOS.duracionAhorros.pl = { ahorros: 48000, gastos: 12800, ingresos: 3200, recorte: 1600 };
  EJEMPLOS.duracionAhorros.tr = { ahorros: 480000, gastos: 128000, ingresos: 32000, recorte: 16000 };
  EJEMPLOS.descuento.nl = { precio: 120, tipo: 'porcentaje', pct1: 20, pct2: 10, impuesto: 8, pago: 28.13, modo: 'hora' };
  EJEMPLOS.descuento.pl = { precio: 480, tipo: 'porcentaje', pct1: 20, pct2: 10, impuesto: 8, pago: 112.5, modo: 'hora' };
  EJEMPLOS.descuento.tr = { precio: 4800, tipo: 'porcentaje', pct1: 20, pct2: 10, impuesto: 8, pago: 1125, modo: 'hora' };

  // Páginas de números, segunda tanda (27/12/2026): cuánto es un cobro por año. Montos redondos de cada idioma.
  EJEMPLOS.cobro = {
    en: { monto: 5000, cada: 'mes', horas: 40, dias: 5 },
    es: { monto: 12000, cada: 'mes', horas: 40, dias: 5 },
    pt: { monto: 3000, cada: 'mes', horas: 44, dias: 5 },
    de: { monto: 3000, cada: 'mes', horas: 40, dias: 5 },
    ja: { monto: 250000, cada: 'mes', horas: 40, dias: 5 },
    fr: { monto: 2000, cada: 'mes', horas: 35, dias: 5 },
    it: { monto: 1500, cada: 'mes', horas: 40, dias: 5 },
    ko: { monto: 3000000, cada: 'mes', horas: 40, dias: 5 },
    nl: { monto: 3000, cada: 'mes', horas: 40, dias: 5 },
    pl: { monto: 6000, cada: 'mes', horas: 40, dias: 5 },
    tr: { monto: 50000, cada: 'mes', horas: 45, dias: 5 },
  };

  // ───────────────────────────── En el navegador ─────────────────────────────

  function valoresDe(form) {
    var v = {};
    var campos = form.querySelectorAll('input, select, textarea');
    for (var i = 0; i < campos.length; i += 1) {
      var c = campos[i];
      if (!c.name) continue;
      if (c.type === 'radio') {
        if (c.checked) v[c.name] = c.value;
      } else if (c.type === 'checkbox') v[c.name] = c.checked ? '1' : '';
      else v[c.name] = c.value;
    }
    return v;
  }

  function iniciarUna(form, doc) {
    var id = form.getAttribute('data-herramienta');
    var def = DEF[id];
    var salida = form.querySelector('[data-salida]');
    if (!def || !salida) return;
    var T = {};
    try {
      T = JSON.parse(form.getAttribute('data-textos') || '{}');
    } catch (error) {
      return; // sin textos no se toca nada: queda el ejemplo del servidor
    }
    var separador = form.getAttribute('data-separador');
    var F = crearFormato({
      locale: form.getAttribute('data-locale') || doc.documentElement.lang || 'en-US',
      simbolo: form.getAttribute('data-simbolo') || '',
      separador: separador === null ? '' : separador,
      sufijo: form.getAttribute('data-sufijo') || '',
      enteros: form.getAttribute('data-enteros') === '1',
      junto: form.getAttribute('data-junto') || '',
    });
    var sugerencias = form.querySelector('[data-sugerencias]');
    var ejemplo = form.querySelector('[data-ejemplo]');
    var tocado = false;

    var pintar = function () {
      var v = valoresDe(form);
      var e = def.estado(v, F, T);
      var html = def.vista(e, T, F, new Date());
      if (salida.innerHTML !== html) salida.innerHTML = html;
      if (sugerencias && def.sugerencias) {
        var chips = def.sugerencias(e, T, F);
        if (sugerencias.innerHTML !== chips) sugerencias.innerHTML = chips;
      }
      // Grupos que dependen de una opción: data-si="campo:valor".
      var grupos = form.querySelectorAll('[data-si]');
      for (var i = 0; i < grupos.length; i += 1) {
        var par = String(grupos[i].getAttribute('data-si')).split(':');
        grupos[i].hidden = v[par[0]] !== par[1];
      }
      if (ejemplo && tocado) ejemplo.hidden = true;
    };

    var alCambiar = function () {
      tocado = true;
      pintar();
    };
    form.addEventListener('input', alCambiar);
    form.addEventListener('change', alCambiar);
    form.addEventListener('submit', function (evento) {
      evento.preventDefault();
      pintar();
    });
    form.addEventListener('click', function (evento) {
      var el = evento.target;
      while (el && el !== form && !(el.getAttribute && (el.hasAttribute('data-poner') || el.hasAttribute('data-agregar') || el.hasAttribute('data-imprimir') || el.hasAttribute('data-copiar')))) el = el.parentNode;
      if (!el || el === form) return;
      if (el.hasAttribute('data-poner')) {
        var campo = form.querySelector('[name="' + el.getAttribute('data-poner') + '"]');
        if (campo) {
          campo.value = el.getAttribute('data-valor') || '';
          alCambiar();
        }
      } else if (el.hasAttribute('data-agregar')) {
        var oculta = form.querySelector('[data-fila][hidden]');
        if (oculta) {
          oculta.hidden = false;
          var primero = oculta.querySelector('input');
          if (primero) primero.focus();
        }
        if (!form.querySelector('[data-fila][hidden]')) el.hidden = true;
      } else if (el.hasAttribute('data-imprimir')) {
        var raizDoc = doc.documentElement;
        raizDoc.classList.add('imprime-herramienta');
        var limpiar = function () {
          raizDoc.classList.remove('imprime-herramienta');
          if (doc.defaultView) doc.defaultView.removeEventListener('afterprint', limpiar);
        };
        if (doc.defaultView) {
          doc.defaultView.addEventListener('afterprint', limpiar);
          doc.defaultView.print();
        }
      } else if (el.hasAttribute('data-copiar')) {
        var renglones = salida.querySelectorAll('[data-linea]');
        var texto = [T.tarjetaTitulo || ''];
        for (var i = 0; i < renglones.length; i += 1) texto.push(renglones[i].textContent);
        // El texto original del botón se guarda una sola vez: con dos toques seguidos no queda en «Copiado».
        var listo = function () {
          if (!el.hasAttribute('data-texto')) el.setAttribute('data-texto', el.textContent);
          el.textContent = T.copiado || el.getAttribute('data-texto');
          clearTimeout(el.tookieReloj);
          el.tookieReloj = setTimeout(function () {
            el.textContent = el.getAttribute('data-texto');
          }, 2000);
        };
        // Sin portapapeles moderno (o si lo rechaza): el camino viejo, con un textarea escondido.
        var aMano = function () {
          try {
            var caja = doc.createElement('textarea');
            caja.value = texto.join('\n');
            caja.setAttribute('readonly', '');
            caja.className = 'solo-lector';
            doc.body.appendChild(caja);
            caja.select();
            var salio = doc.execCommand('copy');
            doc.body.removeChild(caja);
            if (salio) listo();
          } catch (error) {
            /* sin portapapeles: el botón no hace nada */
          }
        };
        var nav = doc.defaultView && doc.defaultView.navigator;
        if (nav && nav.clipboard && nav.clipboard.writeText) nav.clipboard.writeText(texto.join('\n')).then(listo, aMano);
        else aMano();
      }
    });
    pintar();
  }

  function iniciar(doc) {
    if (!doc || !doc.querySelectorAll) return;
    var formas = doc.querySelectorAll('form[data-herramienta]');
    for (var i = 0; i < formas.length; i += 1) iniciarUna(formas[i], doc);
  }

  return {
    // constantes
    HORAS_MES: HORAS_MES,
    HORAS_DIA: HORAS_DIA,
    TASA_INICIAL: TASA_INICIAL,
    ANIOS_INICIAL: ANIOS_INICIAL,
    TOPE_MESES: TOPE_MESES,
    IDS: ['horas', 'deudas', 'hormiga', 'oportunidad', 'suscripciones', 'metaAhorro', 'costoUso', 'espera', 'reglasNoComprar', 'regla503020', 'fondoEmergencia', 'interesCompuesto', 'sueldoHora', 'alquiler', 'patrimonioNeto', 'tasaAhorro', 'presupuestoMensual', 'gastoDiario', 'dividirGastos', 'inflacion', 'fire', 'deudaTarjeta', 'cuotasContado', 'autoAccesible', 'sinkingFunds', 'presupuestoViaje', 'duracionAhorros', 'descuento', 'cobro'],
    EJEMPLOS: EJEMPLOS,
    DEF: DEF,
    // cuentas puras
    valorHora: valorHora,
    valorFuturo: valorFuturo,
    aportesFuturos: aportesFuturos,
    horas: horas,
    ordenDelPlan: ordenDelPlan,
    simularDeudas: simularDeudas,
    compararPlan: compararPlan,
    redondearLindo: redondearLindo,
    sugerenciasExtra: sugerenciasExtra,
    deudas: deudas,
    hormiga: hormiga,
    oportunidad: oportunidad,
    suscripciones: suscripciones,
    metaAhorro: metaAhorro,
    costoUso: costoUso,
    espera: espera,
    regla503020: regla503020,
    fondoEmergencia: fondoEmergencia,
    proyectar: proyectar,
    interesCompuesto: interesCompuesto,
    sueldoHora: sueldoHora,
    alquiler: alquiler,
    patrimonioNeto: patrimonioNeto,
    tasaAhorro: tasaAhorro,
    presupuestoMensual: presupuestoMensual,
    cuotaFija: cuotaFija,
    valorHoyCuotas: valorHoyCuotas,
    mesesParaMeta: mesesParaMeta,
    gastoDiario: gastoDiario,
    dividirGastos: dividirGastos,
    inflacion: inflacion,
    fire: fire,
    deudaTarjeta: deudaTarjeta,
    tasaDeEquilibrio: tasaDeEquilibrio,
    cuotasContado: cuotasContado,
    autoAccesible: autoAccesible,
    PLAZOS_AUTO: PLAZOS_AUTO,
    sinkingFunds: sinkingFunds,
    presupuestoViaje: presupuestoViaje,
    duracionAhorros: duracionAhorros,
    descuento: descuento,
    cobro: cobro,
    CADA_COBRO: CADA_COBRO,
    TIPOS_DESCUENTO: TIPOS_DESCUENTO,
    ACTIVOS: ACTIVOS,
    PASIVOS: PASIVOS,
    CATEGORIAS_PRESUPUESTO: CATEGORIAS_PRESUPUESTO,
    reglasLineas: reglasLineas,
    sumarMeses: sumarMeses,
    sumarDias: sumarDias,
    // textos y números
    crearFormato: crearFormato,
    frase: frase,
    fraseTexto: fraseTexto,
    esc: esc,
    // navegador
    iniciar: iniciar,
  };
});
