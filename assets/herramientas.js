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
   *       enteros: true (montos siempre sin decimales: yenes), junto: true (unidades pegadas: 4時間16分) }
   */
  function crearFormato(o) {
    o = o || {};
    var locale = o.locale || 'en-US';
    var simbolo = o.simbolo === undefined ? '$' : o.simbolo;
    var separador = o.separador === undefined ? '' : o.separador;
    var sufijo = o.sufijo || '';
    var enteros = !!o.enteros;
    var esp = o.junto ? '' : ' ';
    var nf = function (opciones) {
      try {
        return new Intl.NumberFormat(locale, opciones);
      } catch (error) {
        return new Intl.NumberFormat(undefined, opciones);
      }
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
      return minutos > 0 ? horasTexto + esp + h + esp + minutos + esp + min : horasTexto + esp + h;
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
      junto: form.getAttribute('data-junto') === '1',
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
    IDS: ['horas', 'deudas', 'hormiga', 'oportunidad', 'suscripciones', 'metaAhorro', 'costoUso', 'espera', 'reglasNoComprar', 'regla503020', 'fondoEmergencia', 'interesCompuesto', 'sueldoHora', 'alquiler', 'patrimonioNeto', 'tasaAhorro', 'presupuestoMensual'],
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
