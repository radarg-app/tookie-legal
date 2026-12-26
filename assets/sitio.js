// JS propio de la web de Tookie (sale como assets/sitio.js). Sin dependencias.
// Todo funciona sin esto salvo la calculadora de "¿Lo compro?" (y Nara animada, que es otro archivo).
//   1. Sombra del encabezado al bajar.
//   2. Menú del celular (<details>): se cierra al tocar un link, con Escape, tocando afuera o si el foco sale.
//   3. Calculadora de "¿Lo compro?": horas de trabajo y "si lo invertís".
//   4. Año del pie.
//   5. Movimiento de la web (17/11/2026): barra de avance de lectura, aparecer al entrar en pantalla, cifras
//      que cuentan, el link del menú de la sección que se está leyendo y el selector de funciones.
//   6. Carrusel de la ciencia.
//   7. Aviso de visitas (27/11/2026): una señal por visita a la función `visita-web` de Supabase.
//   8. Lista de espera (27/11/2026; 07/12/2026): los campos de correo (sin JavaScript no se muestran) y la
//      tarjeta de «ya te anotaste», compartida por todos los bloques de la página.
//   9. «Avisame» (`data-ir-aviso`): lleva al campo del correo más cercano y deja el cursor ahí.
//  10. Barra fija del teléfono (solo la portada).
//  11. El eco de la calculadora: el cierre y la barra repiten el número de horas de la persona.
//  12. Aviso al tocar el botón del App Store (14/12/2026): una señal a la función `visita-web`.
//  13. Aviso de lo que hace la gente (16/12/2026): pasar a otra página, usar una calculadora, abrir una pregunta,
//      llegar al final, cambiar de idioma o abrir un link; una señal a la función `visita-web` por cada cosa.
//      Con "Reducir movimiento" (o sin IntersectionObserver) no se anima nada: todo se ve de entrada.
(function () {
  'use strict';

  var raiz = document.documentElement;
  // El script del <head> puso la clase `anima` (ver plantillas/base.cjs) y espera esta señal: si a los 4 s no
  // llegó, la saca para que nada quede escondido.
  window.tookieListo = true;
  // Si este archivo tardó más de 4 s, el <head> ya volvió la página al estado "sin JavaScript" (el correo de
  // contacto en vez del campo): ahora que llegó, vuelve el campo.
  raiz.classList.replace('sin-js', 'con-js');
  var anima = raiz.classList.contains('anima') && 'IntersectionObserver' in window;
  if (!anima) raiz.classList.remove('anima');

  // Lo que comparten la lista de espera, «Avisame» y la barra fija (secciones 8 a 10).
  var aviso = { anotado: false };
  var bloques = Array.prototype.slice.call(document.querySelectorAll('[data-captacion]'));

  // 1. Sombra del encabezado ------------------------------------------------------------------------
  var encabezado = document.querySelector('[data-encabezado]');
  if (encabezado) {
    var pendiente = false;
    var barra = encabezado.querySelector('[data-progreso]');
    var revisar = function () {
      pendiente = false;
      if (window.scrollY > 8) encabezado.setAttribute('data-sombra', '');
      else encabezado.removeAttribute('data-sombra');
      // Barra de avance: cuánto de la página ya se recorrió.
      if (barra) {
        var total = raiz.scrollHeight - window.innerHeight;
        var avance = total > 0 ? Math.min(1, Math.max(0, window.scrollY / total)) : 0;
        barra.style.transform = 'scaleX(' + avance.toFixed(4) + ')';
      }
    };
    window.addEventListener('resize', revisar, { passive: true });
    window.addEventListener(
      'scroll',
      function () {
        if (!pendiente) {
          pendiente = true;
          window.requestAnimationFrame(revisar);
        }
      },
      { passive: true }
    );
    revisar();
  }

  // 2. Menú del celular -----------------------------------------------------------------------------
  // Menú de idiomas (<details>): se cierra con Escape o tocando afuera.
  var idiomas = document.querySelector('[data-idiomas]');
  if (idiomas) {
    document.addEventListener('click', function (e) {
      if (idiomas.open && !idiomas.contains(e.target)) idiomas.open = false;
    });
    document.addEventListener('keydown', function (e) {
      if (idiomas.open && (e.key === 'Escape' || e.key === 'Esc')) {
        idiomas.open = false;
        var s = idiomas.querySelector('summary');
        if (s) s.focus();
      }
    });
  }
  var menu = document.querySelector('[data-menu]');
  if (menu) {
    var boton = menu.querySelector('summary');
    var etiqueta = function () {
      if (!boton) return;
      var texto = menu.open ? boton.getAttribute('data-cerrar') : boton.getAttribute('data-abrir');
      if (texto) boton.setAttribute('aria-label', texto);
    };
    var cerrar = function (devolverFoco) {
      if (!menu.open) return;
      menu.open = false;
      if (devolverFoco && boton) boton.focus();
    };
    menu.addEventListener('toggle', etiqueta);
    menu.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('a')) cerrar(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') cerrar(true);
    });
    document.addEventListener('click', function (e) {
      if (menu.open && !menu.contains(e.target)) cerrar(false);
    });
    // Con el teclado: si el foco sale del menú (Tab desde el último link), se cierra, así el panel no queda
    // abierto tapando lo que se enfoca después. Cerrarlo no mueve la página (el panel flota).
    menu.addEventListener('focusout', function (e) {
      if (menu.open && e.relatedTarget && !menu.contains(e.relatedTarget)) cerrar(false);
    });
    var ancho = window.matchMedia('(min-width: 900px)');
    var alCambiar = function (m) {
      if (m.matches) cerrar(false);
    };
    if (ancho.addEventListener) ancho.addEventListener('change', alCambiar);
  }

  // 3. Calculadora de "¿Lo compro?" -----------------------------------------------------------------
  // Mismas cuentas que la app: horas = precio / valor hora (calcularHoras en
  // src/screens/herramientas/calculos.ts; con sueldo por mes, valor hora = sueldo / (8 h × 5 días × 52/12),
  // calcularValorHora en src/utils/finanzas.ts) y "si lo invertís" = precio × (1 + tasa)^años
  // (proyectarInversion en src/screens/herramientas/contrato.ts, sin aportes), a 20 años y 10 % anual.
  var calc = document.querySelector('[data-calculadora]');
  if (calc) {
    var dato = function (nombre, defecto) {
      var v = calc.getAttribute('data-' + nombre);
      return v === null || v === '' ? defecto : v;
    };
    var locale = dato('locale', document.documentElement.lang || 'es');
    var anios = Number(dato('anios', 20));
    var tasa = Number(dato('tasa', 10)) / 100;
    var horasMes = Number(dato('horas-mes', 0));
    var simbolo = dato('simbolo', '');
    // "$ 54.000" en español y "$6,538.12" en inglés: lo decide la plantilla (data-separador).
    var separador = calc.getAttribute('data-separador');
    if (separador === null) separador = ' ';
    // Euros y yenes van detrás de la cifra ("120 €", "18,000円"); el yen, sin decimales; en japonés, las
    // unidades pegadas ("4時間16分").
    var sufijo = dato('sufijo', '');
    var enteros = dato('enteros', '') === '1';
    // data-junto="1": todo pegado ("4時間16分"); "2": la unidad pegada a la cifra y un espacio entre las horas y los
    // minutos ("4시간 16분").
    var junto = dato('junto', '');
    var esp = junto === '1' || junto === '2' ? '' : ' ';
    var entre = junto === '1' ? '' : ' ';
    var uHora = dato('u-hora', 'h');
    var uMinuto = dato('u-minuto', 'min');
    var uMenos = dato('u-menos', '< 1 ' + uMinuto);
    var precio = calc.querySelector('[name="precio"]');
    var sueldo = calc.querySelector('[name="sueldo"]');
    var resultados = calc.querySelector('[data-resultados]');
    var vacio = calc.querySelector('[data-vacio]');
    var salidaHoras = calc.querySelector('[data-resultado="horas"] [data-valor]');
    var salidaInvertido = calc.querySelector('[data-resultado="invertido"] [data-valor]');

    var formato = function (opciones) {
      try {
        return new Intl.NumberFormat(locale, opciones);
      } catch (e) {
        return new Intl.NumberFormat(undefined, opciones);
      }
    };
    var entero = formato({ maximumFractionDigits: 0 });
    var partes = formato({}).formatToParts(11111.1);
    var simboloDe = function (tipo, defecto) {
      for (var i = 0; i < partes.length; i += 1) if (partes[i].type === tipo) return partes[i].value;
      return defecto;
    };
    var miles = simboloDe('group', ',');
    var decimal = simboloDe('decimal', '.');

    // "120.000" o "1.234,56" en español; "120,000" o "12.5" en inglés. Si el separador de miles aparece una
    // sola vez y no le siguen exactamente 3 cifras ("12.5" en español), se toma como coma decimal.
    var leer = function (texto) {
      var s = String(texto || '').replace(/[\s  ]/g, '').replace(/[^0-9.,]/g, '');
      if (!s) return NaN;
      if (s.indexOf(decimal) < 0) {
        var trozos = s.split(miles);
        if (trozos.length === 2 && trozos[1].length !== 3) s = trozos[0] + '.' + trozos[1];
        else s = trozos.join('');
      } else {
        s = s.split(miles).join('').replace(decimal, '.');
      }
      var n = parseFloat(s);
      return isFinite(n) ? n : NaN;
    };

    // formatDuracionTrabajo de src/utils/finanzas.ts (sin los días): "13 h 20 min".
    var duracion = function (horas) {
      if (!isFinite(horas) || horas < 0) return '—';
      if (horas < 1 / 60) return uMenos;
      if (horas < 1) return Math.round(horas * 60) + esp + uMinuto;
      var h = Math.floor(horas);
      var min = Math.round((horas - h) * 60);
      if (min === 60) {
        h += 1;
        min = 0;
      }
      return min > 0 ? entero.format(h) + esp + uHora + entre + min + esp + uMinuto : entero.format(h) + esp + uHora;
    };

    var monto = function (valor) {
      if (!isFinite(valor)) return '—';
      // Sin decimales desde 100; por debajo, siempre dos ("$7.40", "$ 7,40"; nunca "7.4"), como en la plantilla.
      var texto = formato(valor >= 100 || enteros ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(valor);
      if (sufijo) return texto + sufijo;
      return simbolo ? simbolo + separador + texto : texto;
    };

    var calcular = function () {
      var p = leer(precio && precio.value);
      var s = leer(sueldo && sueldo.value);
      var valorHora = horasMes > 0 ? s / horasMes : s;
      var listo = p > 0 && valorHora > 0;
      if (resultados) resultados.hidden = !listo && !!vacio;
      if (vacio) vacio.hidden = listo;
      poner(salidaHoras, listo ? duracion(p / valorHora) : '—');
      poner(salidaInvertido, listo ? monto(p * Math.pow(1 + tasa, anios)) : '—');
      // El eco (sección 11): solo con un número que la persona escribió, nunca con el ejemplo de entrada.
      if (tocada) ponerEco(listo ? duracion(p / valorHora) : '');
    };
    var tocada = false;
    // Escribe el resultado y, si cambió, le da un saltito (la clase vuelve a arrancar la animación del CSS).
    var poner = function (salida, texto) {
      if (!salida || salida.textContent === texto) return;
      salida.textContent = texto;
      if (!anima) return;
      salida.classList.remove('resultado__valor--cambio');
      void salida.offsetWidth;
      salida.classList.add('resultado__valor--cambio');
    };

    calc.addEventListener('input', function () {
      tocada = true;
      calcular();
    });
    calc.addEventListener('submit', function (e) {
      e.preventDefault();
      calcular();
    });
    calcular();
  }

  // 4. Año del pie ----------------------------------------------------------------------------------
  var anio = document.querySelector('[data-anio]');
  if (anio) {
    var actual = new Date().getFullYear();
    if (actual > Number(anio.getAttribute('data-anio'))) anio.textContent = String(actual);
  }

  // 5. Movimiento de la web -------------------------------------------------------------------------
  var lista = function (selector) {
    return Array.prototype.slice.call(document.querySelectorAll(selector));
  };

  // 5a. Aparecer al entrar en pantalla: lo que lleva `revelar` recibe `en-vista` (y con eso se llenan las
  // barras de los dibujos). Después de la entrada se le saca `revelar`, así su transición no demora lo que
  // venga después (por ejemplo, levantarse al pasar el mouse).
  var cifras = lista('[data-contar]');
  var contar = function (el) {
    var destino = Number(el.getAttribute('data-contar'));
    if (!anima || !isFinite(destino) || destino <= 0) return;
    var inicio = null;
    var duracionMs = 900;
    var paso = function (ahora) {
      if (inicio === null) inicio = ahora;
      var t = Math.min(1, (ahora - inicio) / duracionMs);
      // Frena al final (curva cúbica de salida).
      el.textContent = String(Math.round(destino * (1 - Math.pow(1 - t, 3))));
      if (t < 1) window.requestAnimationFrame(paso);
    };
    el.textContent = '0';
    window.requestAnimationFrame(paso);
  };
  var revelables = lista('.revelar');
  if (anima) {
    var alVer = new IntersectionObserver(
      function (entradas) {
        entradas.forEach(function (entrada) {
          if (!entrada.isIntersecting) return;
          var el = entrada.target;
          alVer.unobserve(el);
          if (el.hasAttribute('data-contar')) {
            contar(el);
            return;
          }
          el.classList.add('en-vista');
          window.setTimeout(function () {
            el.classList.remove('revelar');
          }, 1600);
        });
      },
      { rootMargin: '0px 0px -6% 0px', threshold: 0.08 }
    );
    revelables.forEach(function (el) {
      alVer.observe(el);
    });
    cifras.forEach(function (el) {
      alVer.observe(el);
    });
  } else {
    revelables.forEach(function (el) {
      el.classList.add('en-vista');
    });
  }

  // 5b. El link del menú de la sección que se está leyendo.
  var enlaces = lista('.nav a[href^="#"]');
  if (enlaces.length && 'IntersectionObserver' in window) {
    var porId = {};
    var visibles = {};
    enlaces.forEach(function (a) {
      var id = a.getAttribute('href').slice(1);
      var seccion = id && document.getElementById(id);
      if (seccion) {
        porId[id] = a;
        espia(seccion);
      }
    });
  }
  function espia(seccion) {
    if (!espia.observador) {
      espia.observador = new IntersectionObserver(
        function (entradas) {
          entradas.forEach(function (entrada) {
            visibles[entrada.target.id] = entrada.isIntersecting;
          });
          var actualId = null;
          for (var id in porId) if (visibles[id]) actualId = id;
          for (var otro in porId) {
            if (otro === actualId) porId[otro].setAttribute('aria-current', 'true');
            else porId[otro].removeAttribute('aria-current');
          }
        },
        // Cuenta la sección que cruza la franja del medio de la pantalla.
        { rootMargin: '-45% 0px -50% 0px' }
      );
    }
    espia.observador.observe(seccion);
  }

  // 5d. "Lleva puesto: …": cada vez que Nara cambia de atuendo (evento del runtime de Nara, ver
  // web/nara/runtime/entrada.tsx), el cartelito dice qué tiene puesto. Los textos vienen armados en el HTML.
  document.addEventListener('nara:atuendo', function (e) {
    var id = e.detail && e.detail.id;
    var cartel = id ? document.querySelector('[data-atuendo="' + id + '"]') : null;
    var salida = cartel && cartel.querySelector('[data-atuendo-texto]');
    if (!salida) return;
    var textos = cartel.tookieAtuendos;
    if (!textos) {
      try {
        textos = JSON.parse(cartel.getAttribute('data-atuendos') || '[]');
      } catch (error) {
        textos = [];
      }
      cartel.tookieAtuendos = textos;
      cartel.tookiePaso = 0;
    }
    if (!textos.length) return;
    cartel.tookiePaso = (cartel.tookiePaso + 1) % textos.length;
    salida.textContent = textos[cartel.tookiePaso];
    cartel.classList.remove('atuendo--cambio');
    void cartel.offsetWidth;
    cartel.classList.add('atuendo--cambio');
  });

  // 5c. El selector de funciones (funciona solo, con botones de opción y CSS). Acá: se bajan las capturas de
  // las demás funciones apenas la persona se acerca, para que el cambio sea instantáneo, y en el celular la
  // función elegida queda a la vista dentro de la fila de botones.
  var explorador = document.querySelector('[data-explorador]');
  if (explorador) {
    var precargado = false;
    var precargar = function () {
      if (precargado) return;
      precargado = true;
      lista('[data-explorador] img[loading="lazy"]').forEach(function (img) {
        img.loading = 'eager';
      });
    };
    ['pointerenter', 'touchstart', 'focusin'].forEach(function (evento) {
      explorador.addEventListener(evento, precargar, { passive: true });
    });
    explorador.addEventListener('change', function (e) {
      precargar();
      var etiqueta = e.target && e.target.id ? explorador.querySelector('label[for="' + e.target.id + '"]') : null;
      var fila = etiqueta && etiqueta.parentNode;
      if (!fila || fila.scrollWidth <= fila.clientWidth) return;
      var destino = etiqueta.offsetLeft - (fila.clientWidth - etiqueta.offsetWidth) / 2;
      try {
        fila.scrollTo({ left: destino, behavior: anima ? 'smooth' : 'auto' });
      } catch (error) {
        fila.scrollLeft = destino;
      }
    });
  }

  // 6. Carrusel de los estudios (#ciencia, 18/11/2026). Sin esto igual se desliza con el dedo o la rueda
  // (scroll-snap); acá se suman las flechas y los puntos: el punto marcado es la tarjeta que arranca a la
  // izquierda, y tocar uno lleva a esa tarjeta.
  lista('[data-carrusel]').forEach(function (carrusel) {
    var pista = carrusel.querySelector('[data-carrusel-pista]');
    if (!pista) return;
    var tarjetas = Array.prototype.slice.call(pista.children);
    var puntos = Array.prototype.slice.call(carrusel.querySelectorAll('[data-carrusel-punto]'));
    var atras = carrusel.querySelector('[data-carrusel-atras]');
    var adelante = carrusel.querySelector('[data-carrusel-adelante]');
    var actual = 0;
    var margen = function () {
      return parseFloat(window.getComputedStyle(pista).paddingLeft) || 0;
    };
    var alFinal = function () {
      return pista.scrollLeft + pista.clientWidth >= pista.scrollWidth - 4;
    };
    var marcarPunto = function (indice) {
      actual = indice;
      puntos.forEach(function (p, i) {
        if (i === indice) p.setAttribute('aria-current', 'true');
        else p.removeAttribute('aria-current');
      });
    };
    var ir = function (i) {
      var indice = Math.max(0, Math.min(tarjetas.length - 1, i));
      var t = tarjetas[indice];
      if (!t) return;
      // El punto se marca enseguida; al terminar de deslizarse, marcar() lo confirma.
      marcarPunto(indice);
      var destino = t.offsetLeft - margen();
      try {
        pista.scrollTo({ left: destino, behavior: anima ? 'smooth' : 'auto' });
      } catch (error) {
        pista.scrollLeft = destino;
      }
    };
    var marcar = function () {
      var base = pista.scrollLeft + margen();
      var mejor = 0;
      var distancia = Infinity;
      tarjetas.forEach(function (t, i) {
        var d = Math.abs(t.offsetLeft - base);
        if (d < distancia) {
          distancia = d;
          mejor = i;
        }
      });
      // Al llegar al final se marca la última, aunque haya varias a la vista.
      if (alFinal() && pista.scrollLeft > 4) mejor = tarjetas.length - 1;
      marcarPunto(mejor);
      if (atras) atras.disabled = pista.scrollLeft <= 4;
      if (adelante) adelante.disabled = alFinal();
    };
    var espera = null;
    var alMover = function () {
      window.clearTimeout(espera);
      espera = window.setTimeout(marcar, 60);
    };
    pista.addEventListener('scroll', alMover, { passive: true });
    window.addEventListener('resize', alMover);
    // La primera tarjeta que se ve entera desde la izquierda (al final, con varias a la vista, `actual` es la
    // última: para volver una se parte de esta).
    var primeraEntera = function () {
      var base = pista.scrollLeft + margen();
      for (var i = 0; i < tarjetas.length; i++) if (tarjetas[i].offsetLeft >= base - 4) return i;
      return tarjetas.length - 1;
    };
    puntos.forEach(function (p, i) {
      p.addEventListener('click', function () {
        ir(i);
      });
    });
    if (atras) {
      atras.addEventListener('click', function () {
        ir((alFinal() ? primeraEntera() : actual) - 1);
      });
    }
    if (adelante) {
      adelante.addEventListener('click', function () {
        ir(actual + 1);
      });
    }
    marcar();
  });

  // 7. Aviso de visitas (27/11/2026; docs/AVISO_VISITAS_WEB.md) ----------------------------------------
  // Una señal por visita (una vez por pestaña) a la función `visita-web` de Supabase, que le avisa a Santi
  // al iPhone. Solo en tookieapps.com. Sin cookies: manda la página, el idioma, la zona horaria, si es
  // celular y el sitio de donde vino (solo el dominio). Para que no cuente tus propias visitas, abrí una vez
  // tookieapps.com/?no-contar=1 en ese navegador (y ?contar=1 para volver a contarlas).
  (function () {
    var destino = raiz.getAttribute('data-visitas');
    var host = location.hostname;
    if (!destino || (host !== 'tookieapps.com' && host !== 'www.tookieapps.com')) return;
    if (navigator.webdriver || !navigator.sendBeacon) return;
    try {
      var params = new URLSearchParams(location.search);
      if (params.get('no-contar') === '1') localStorage.setItem('tookie-no-contar', '1');
      if (params.get('contar') === '1') localStorage.removeItem('tookie-no-contar');
      if (localStorage.getItem('tookie-no-contar') === '1') return;
      if (sessionStorage.getItem('tookie-visita') === '1') return;
    } catch (error) {
      return;
    }
    var origen = '';
    try {
      origen = new URLSearchParams(location.search).get('utm_source') || '';
      if (!origen && document.referrer) {
        var ref = new URL(document.referrer).hostname;
        if (ref !== host) origen = ref;
      }
    } catch (error) {
      origen = '';
    }
    var mandar = function () {
      try {
        sessionStorage.setItem('tookie-visita', '1');
        // El aviso del App Store (§12) usa este origen: en una subpágina el referrer ya es la propia web.
        sessionStorage.setItem('tookie-origen', origen);
        var zona = '';
        try {
          zona = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
        } catch (error) {
          zona = '';
        }
        var datos = {
          pagina: location.pathname,
          idioma: (raiz.lang || 'en').slice(0, 2).toLowerCase(),
          zona: zona,
          celular: /Mobi|iPhone|iPad|Android/i.test(navigator.userAgent),
          origen: origen,
        };
        navigator.sendBeacon(destino, new Blob([JSON.stringify(datos)], { type: 'text/plain' }));
      } catch (error) {
        /* sin aviso, la página sigue igual */
      }
    };
    // Una página precargada en segundo plano no es una visita hasta que se mira.
    if (document.visibilityState === 'visible') mandar();
    else {
      var alVer = function () {
        if (document.visibilityState !== 'visible') return;
        document.removeEventListener('visibilitychange', alVer);
        mandar();
      };
      document.addEventListener('visibilitychange', alVer);
    }
  })();

  // 8. Lista de espera (27/11/2026; rediseño del 07/12/2026; docs/LISTA_DE_ESPERA.md) -------------------
  // Los campos de correo de la página (la portada tiene tres; una subpágina, uno o dos): cada uno manda a la
  // función `lista-espera` de Supabase, que solo acepta pedidos de tookieapps.com. En la compu (localhost) NO
  // manda nada: simula que salió bien, para poder ver cómo queda. Se manda como texto (no JSON) para que el
  // navegador no haga un pedido previo.
  // Cuando la persona ya se anotó (ahora o en otra visita: se recuerda en este navegador con la clave
  // `tookie-lista-espera`, sin cookies), TODOS los bloques de la página muestran la tarjeta de Nara
  // (<template id="plantilla-anotado">) en lugar del campo, la píldora del encabezado dice «Ya estás en la
  // lista» y la barra fija no aparece. «Usar otro correo» vuelve todo atrás.
  var CLAVE_LISTA = 'tookie-lista-espera';
  var formularios = lista('[data-lista-espera]');
  var plantillaAnotado = document.getElementById('plantilla-anotado');
  var conPlantilla = !!(plantillaAnotado && plantillaAnotado.content && plantillaAnotado.content.firstElementChild);
  var pildoras = lista('[data-texto-anotado]');

  var estadoDe = function (form, tipo, texto) {
    var campo = form.querySelector('input[name="email"]');
    var estado = form.querySelector('[role="status"]');
    if (tipo) form.setAttribute('data-estado', tipo);
    else form.removeAttribute('data-estado');
    if (estado) estado.textContent = texto || '';
    if (campo) campo.setAttribute('aria-invalid', tipo === 'error' ? 'true' : 'false');
  };
  var botonDe = function (form, enviando) {
    var boton = form.querySelector('button[type="submit"]');
    if (!boton) return;
    if (!boton.hasAttribute('data-texto')) boton.setAttribute('data-texto', boton.textContent);
    boton.disabled = !!enviando;
    boton.textContent = enviando ? form.getAttribute('data-enviando') || boton.getAttribute('data-texto') : boton.getAttribute('data-texto');
  };
  var tarjetaDe = function (bloque) {
    return bloque ? bloque.querySelector('[data-anotado-tarjeta]') : null;
  };

  // Deja toda la página en «ya te anotaste». `foco` es el bloque donde la persona acaba de anotarse.
  function ponerAnotado(foco) {
    aviso.anotado = true;
    formularios.forEach(function (form) {
      var bloque = form.closest('[data-captacion]');
      var campo = form.querySelector('input[name="email"]');
      if (bloque && conPlantilla) {
        form.hidden = true;
        if (!tarjetaDe(bloque)) bloque.insertBefore(plantillaAnotado.content.firstElementChild.cloneNode(true), form);
        bloque.setAttribute('data-anotado', '');
      } else {
        // Sin la tarjeta (página sin plantilla o navegador viejo): el campo queda bloqueado con el aviso.
        estadoDe(form, 'listo', form.getAttribute('data-listo'));
        botonDe(form, false);
        if (campo) campo.readOnly = true;
        var boton = form.querySelector('button[type="submit"]');
        if (boton) boton.disabled = true;
      }
    });
    pildoras.forEach(function (a) {
      var texto = a.querySelector('[data-ir-aviso-texto]') || a;
      if (!a.hasAttribute('data-texto')) a.setAttribute('data-texto', texto.textContent);
      texto.textContent = a.getAttribute('data-texto-anotado');
      a.setAttribute('data-anotado', '');
    });
    revisarBarra();
    var tarjeta = tarjetaDe(foco);
    if (tarjeta) {
      try {
        tarjeta.focus({ preventScroll: true });
      } catch (error) {
        tarjeta.focus();
      }
    }
  }
  // «Usar otro correo»: vuelve el campo en todos los bloques y pone el cursor en el de `foco`.
  function quitarAnotado(foco) {
    aviso.anotado = false;
    try {
      localStorage.removeItem(CLAVE_LISTA);
    } catch (error) {
      /* nada */
    }
    formularios.forEach(function (form) {
      var bloque = form.closest('[data-captacion]');
      var campo = form.querySelector('input[name="email"]');
      var tarjeta = tarjetaDe(bloque);
      if (tarjeta) tarjeta.parentNode.removeChild(tarjeta);
      if (bloque) bloque.removeAttribute('data-anotado');
      form.hidden = false;
      estadoDe(form, null, '');
      botonDe(form, false);
      if (campo) {
        campo.readOnly = false;
        campo.value = '';
      }
    });
    pildoras.forEach(function (a) {
      var texto = a.querySelector('[data-ir-aviso-texto]') || a;
      if (a.hasAttribute('data-texto')) texto.textContent = a.getAttribute('data-texto');
      a.removeAttribute('data-anotado');
    });
    revisarBarra();
    var campoFoco = foco ? foco.querySelector('input[name="email"]') : null;
    if (campoFoco) campoFoco.focus();
  }

  (function () {
    if (!formularios.length) return;
    var host = location.hostname;
    // Solo en la compu se simula el envío. En cualquier otro dominio (un traductor, una copia archivada) se
    // intenta de verdad: si el servidor lo rechaza, la persona ve el error en vez de un "ya estás" falso.
    var enCompu = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '' || /\.localhost$|\.test$/.test(host);
    var correoValido = function (texto) {
      return /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,24}$/.test(texto) && texto.length <= 254;
    };
    var origen = function () {
      try {
        var o = new URLSearchParams(location.search).get('utm_source') || '';
        if (!o && document.referrer) {
          var ref = new URL(document.referrer).hostname;
          if (ref !== host) o = ref;
        }
        return o;
      } catch (error) {
        return '';
      }
    };
    formularios.forEach(function (form) {
      var destino = form.getAttribute('data-lista-espera');
      var campo = form.querySelector('input[name="email"]');
      var trampa = form.querySelector('input[name="sitio"]');
      var boton = form.querySelector('button[type="submit"]');
      if (!campo || !boton) return;
      campo.addEventListener('input', function () {
        if (form.getAttribute('data-estado') === 'error') estadoDe(form, null, '');
      });
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (boton.disabled || aviso.anotado) return;
        var email = campo.value.trim();
        if (!correoValido(email)) {
          estadoDe(form, 'error', form.getAttribute('data-invalido'));
          campo.focus();
          return;
        }
        botonDe(form, true);
        estadoDe(form, 'enviando', form.getAttribute('data-enviando'));
        var listo = function () {
          try {
            localStorage.setItem(CLAVE_LISTA, '1');
          } catch (error) {
            /* sin memoria del navegador: vale igual para esta visita */
          }
          botonDe(form, false);
          estadoDe(form, 'listo', form.getAttribute('data-listo'));
          ponerAnotado(form.closest('[data-captacion]'));
        };
        var fallo = function (tipo) {
          botonDe(form, false);
          estadoDe(form, 'error', form.getAttribute(tipo === 'email' ? 'data-invalido' : 'data-error'));
        };
        if (enCompu) {
          window.setTimeout(listo, 600);
          return;
        }
        if (!window.fetch) {
          window.setTimeout(function () { fallo(); }, 600);
          return;
        }
        var datos = {
          email: email,
          sitio: trampa ? trampa.value : '',
          idioma: (raiz.lang || '').indexOf('es') === 0 ? 'es' : 'en',
          pagina: location.pathname,
          origen: origen(),
        };
        fetch(destino, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(datos) })
          .then(function (r) {
            return r.json().catch(function () {
              return {};
            }).then(function (cuerpo) {
              if (r.ok && cuerpo.ok) listo();
              else fallo(cuerpo.error);
            });
          })
          .catch(function () {
            fallo();
          });
      });
    });
    try {
      if (localStorage.getItem(CLAVE_LISTA) === '1') ponerAnotado(null);
    } catch (error) {
      /* sin memoria del navegador: se puede volver a anotar, y el servidor no duplica */
    }
  })();

  // La tarjeta de «ya te anotaste»: usar otro correo y compartir la web (el link limpio, sin parámetros).
  document.addEventListener('click', function (e) {
    var objetivo = e.target && e.target.closest ? e.target : null;
    if (!objetivo) return;
    var otro = objetivo.closest('[data-otro-correo]');
    if (otro) {
      quitarAnotado(otro.closest('[data-captacion]'));
      return;
    }
    var compartir = objetivo.closest('[data-compartir]');
    if (!compartir) return;
    var canonica = document.querySelector('link[rel="canonical"]');
    var url = (canonica && canonica.href) || location.origin + location.pathname;
    var titulo = compartir.getAttribute('data-compartir-titulo') || document.title;
    var avisarCopiado = function () {
      var texto = compartir.querySelector('[data-compartir-texto]');
      var copiado = compartir.getAttribute('data-copiado');
      if (!texto || !copiado) return;
      if (!compartir.hasAttribute('data-texto')) compartir.setAttribute('data-texto', texto.textContent);
      texto.textContent = copiado;
      window.setTimeout(function () {
        texto.textContent = compartir.getAttribute('data-texto');
      }, 2600);
    };
    var copiar = function () {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(avisarCopiado, function () {});
        return;
      }
      try {
        var caja = document.createElement('textarea');
        caja.value = url;
        caja.setAttribute('readonly', '');
        caja.className = 'solo-lector';
        document.body.appendChild(caja);
        caja.select();
        if (document.execCommand('copy')) avisarCopiado();
        document.body.removeChild(caja);
      } catch (error) {
        /* sin portapapeles: el botón no hace nada */
      }
    };
    if (navigator.share) {
      navigator.share({ title: titulo, url: url }).catch(function (error) {
        if (!error || error.name !== 'AbortError') copiar();
      });
    } else copiar();
  });

  // 9. Ir al campo del correo (`data-ir-aviso`) -------------------------------------------------------
  // «Avisame» del encabezado, del menú, de la barra fija y de las llamadas de cada sección: llevan al bloque
  // de anotarse y dejan el cursor en el campo (o en la tarjeta, si ya se anotó). Sin esto son links comunes
  // a un ancla. Si en la página no hay ningún bloque a la vista, el link sigue su camino normal.
  var seVe = function (el) {
    return !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
  };
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('[data-ir-aviso]') : null;
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var visibles = bloques.filter(seVe);
    if (!visibles.length) return;
    var destino = null;
    var fijo = !!a.closest('[data-encabezado], [data-barra-fija]');
    var href = a.getAttribute('href') || '';
    if (!fijo && href.charAt(0) === '#') {
      var nombrado = document.getElementById(href.slice(1));
      if (nombrado && visibles.indexOf(nombrado) >= 0) destino = nombrado;
    }
    if (!destino && !fijo) {
      // El primer bloque que viene después del botón.
      for (var i = 0; i < visibles.length && !destino; i += 1) {
        if (a.compareDocumentPosition(visibles[i]) & Node.DOCUMENT_POSITION_FOLLOWING) destino = visibles[i];
      }
    }
    if (!destino) {
      // El más cercano al centro de la pantalla.
      var centro = window.innerHeight / 2;
      var mejor = Infinity;
      visibles.forEach(function (bloque) {
        var caja = bloque.getBoundingClientRect();
        var distancia = Math.abs(caja.top + caja.height / 2 - centro);
        if (distancia < mejor) {
          mejor = distancia;
          destino = bloque;
        }
      });
    }
    if (!destino) return;
    e.preventDefault();
    if (menu && menu.open) menu.open = false;
    var suave = !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    try {
      destino.scrollIntoView({ block: 'center', behavior: suave ? 'smooth' : 'auto' });
    } catch (error) {
      destino.scrollIntoView();
    }
    // El foco va dentro del toque, para que el iPhone abra el teclado.
    var foco = tarjetaDe(destino) || destino.querySelector('input[name="email"]') || destino.querySelector('a[href]');
    if (foco) {
      try {
        foco.focus({ preventScroll: true });
      } catch (error) {
        foco.focus();
      }
    }
  });

  // 10. Barra fija del teléfono (solo la portada, menos de 760 px) -----------------------------------
  // Aparece cuando el campo del héroe ya quedó arriba y no hay otro bloque de anotarse a la vista. No aparece
  // mientras se escribe en un campo (para no tapar el teclado) ni cuando la persona ya se anotó.
  var barraFija = document.querySelector('[data-barra-fija]');
  var barraLista = false;
  var heroePaso = false;
  var bloquesALaVista = [];
  var escribiendo = false;
  var angosto = window.matchMedia ? window.matchMedia('(max-width: 759px)') : null;
  function revisarBarra() {
    if (!barraFija || !barraLista) return;
    var prelanzamiento = !!barraFija.querySelector('[data-ir-aviso]');
    var mostrar = !!(angosto && angosto.matches) && heroePaso && !bloquesALaVista.length && !escribiendo && !(prelanzamiento && aviso.anotado);
    if (mostrar) barraFija.setAttribute('data-visible', '');
    else barraFija.removeAttribute('data-visible');
    raiz.classList.toggle('con-barra-fija', mostrar);
  }
  if (barraFija && bloques.length && 'IntersectionObserver' in window && angosto) {
    barraLista = true;
    barraFija.hidden = false;
    var primero = bloques[0];
    var vigia = new IntersectionObserver(function (entradas) {
      entradas.forEach(function (entrada) {
        var i = bloquesALaVista.indexOf(entrada.target);
        if (entrada.isIntersecting && i < 0) bloquesALaVista.push(entrada.target);
        if (!entrada.isIntersecting && i >= 0) bloquesALaVista.splice(i, 1);
        if (entrada.target === primero) heroePaso = !entrada.isIntersecting && entrada.boundingClientRect.bottom < 0;
      });
      revisarBarra();
    });
    bloques.forEach(function (bloque) {
      vigia.observe(bloque);
    });
    var esCampo = function (el) {
      return !!(el && el.matches && el.matches('input:not([type="checkbox"]):not([type="radio"]), textarea, select'));
    };
    document.addEventListener('focusin', function (e) {
      escribiendo = esCampo(e.target);
      revisarBarra();
    });
    document.addEventListener('focusout', function () {
      escribiendo = false;
      revisarBarra();
    });
    if (angosto.addEventListener) angosto.addEventListener('change', revisarBarra);
  }

  // 11. El eco de la calculadora ---------------------------------------------------------------------
  // Si la persona usó la calculadora, la llamada del cierre y la barra fija repiten SU número de horas. Vive
  // solo en la memoria de esta página: no se guarda ni se manda a ningún lado.
  function ponerEco(texto) {
    lista('[data-eco-valor]').forEach(function (el) {
      el.textContent = texto || '';
    });
    lista('[data-eco-horas], [data-barra-eco]').forEach(function (el) {
      el.hidden = !texto;
    });
    lista('[data-barra-normal]').forEach(function (el) {
      el.hidden = !!texto;
    });
  }

  // 12. Aviso al tocar el botón del App Store (14/12/2026, pedido de Santi; docs/AVISO_VISITAS_WEB.md) ------
  // Cuando alguien toca un link a la ficha de Tookie en el App Store (`data-app-store` del <html>, solo con la
  // app publicada), se manda una señal a la misma función `visita-web`, con `evento: 'app-store'`, y a Santi le
  // llega un aviso al iPhone. Mismos datos que una visita, más en qué parte de la página estaba el botón. Una
  // vez por pestaña, solo en tookieapps.com, y no con ?no-contar=1. La web no puede saber si después la
  // instaló: eso lo dice App Store Connect.
  (function () {
    var destino = raiz.getAttribute('data-visitas');
    var ficha = raiz.getAttribute('data-app-store');
    var host = location.hostname;
    if (!destino || !ficha || (host !== 'tookieapps.com' && host !== 'www.tookieapps.com')) return;
    if (navigator.webdriver || !navigator.sendBeacon) return;
    var lugarDe = function (a) {
      if (a.closest('header')) return 'encabezado';
      if (a.closest('footer')) return 'pie';
      if (a.closest('[data-barra-fija]')) return 'barra';
      var conId = a.closest('[id]');
      return conId ? conId.id.slice(0, 40) : '';
    };
    document.addEventListener(
      'click',
      function (e) {
        var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
        if (!a) return;
        var href = a.getAttribute('href') || '';
        // La ficha, no el link para dejar una reseña.
        if (href.indexOf(ficha) !== 0 || href.indexOf('write-review') !== -1) return;
        try {
          if (localStorage.getItem('tookie-no-contar') === '1') return;
          if (sessionStorage.getItem('tookie-app-store') === '1') return;
          sessionStorage.setItem('tookie-app-store', '1');
          var zona = '';
          try {
            zona = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
          } catch (error) {
            zona = '';
          }
          // De dónde vino la persona: lo que guardó el aviso de visitas (§7) al entrar.
          var origen = sessionStorage.getItem('tookie-origen') || '';
          var datos = {
            evento: 'app-store',
            pagina: location.pathname,
            idioma: (raiz.lang || 'en').slice(0, 2).toLowerCase(),
            zona: zona,
            celular: /Mobi|iPhone|iPad|Android/i.test(navigator.userAgent),
            origen: origen,
            lugar: lugarDe(a),
          };
          navigator.sendBeacon(destino, new Blob([JSON.stringify(datos)], { type: 'text/plain' }));
        } catch (error) {
          /* sin aviso, el link abre el App Store igual */
        }
      },
      true,
    );
  })();
  // 13. Aviso de lo que hace la gente (16/12/2026, pedido de Santi; docs/AVISO_VISITAS_WEB.md) -------------
  // Santi pidió que la web le avise «cuando alguien entra o hace algo». Entrar lo avisa el §7 y el botón del
  // App Store el §12; esto manda, a la misma función `visita-web` y con los mismos datos que una visita
  // (`evento: 'accion'`), cada una de estas cosas, una vez por página:
  //   pagina       pasó a otra página de la web en la misma pestaña (detalle: la página de antes)
  //   calculadora  tocó un campo de una calculadora (detalle: cuál; NUNCA lo que escribió)
  //   pregunta     abrió una pregunta frecuente de la portada (detalle: la pregunta)
  //   final        llegó al final de la página
  //   idioma       eligió otro idioma (detalle: el código)
  //   enlace       abrió un link a otro sitio, como un estudio (detalle: solo el dominio)
  // Solo en tookieapps.com y no con ?no-contar=1. Los avisos le llegan a Santi agrupados.
  (function () {
    var destino = raiz.getAttribute('data-visitas');
    var host = location.hostname;
    if (!destino || (host !== 'tookieapps.com' && host !== 'www.tookieapps.com')) return;
    if (navigator.webdriver || !navigator.sendBeacon) return;
    var anterior = '';
    try {
      if (localStorage.getItem('tookie-no-contar') === '1') return;
      anterior = sessionStorage.getItem('tookie-pagina') || '';
      sessionStorage.setItem('tookie-pagina', location.pathname);
    } catch (error) {
      return;
    }
    var hechas = {};
    var avisar = function (accion, detalle) {
      var clave = accion + '|' + (detalle || '');
      if (hechas[clave]) return;
      hechas[clave] = true;
      try {
        var zona = '';
        try {
          zona = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
        } catch (error) {
          zona = '';
        }
        var datos = {
          evento: 'accion',
          accion: accion,
          detalle: detalle || '',
          pagina: location.pathname,
          idioma: (raiz.lang || 'en').slice(0, 2).toLowerCase(),
          zona: zona,
          celular: /Mobi|iPhone|iPad|Android/i.test(navigator.userAgent),
          origen: sessionStorage.getItem('tookie-origen') || '',
        };
        navigator.sendBeacon(destino, new Blob([JSON.stringify(datos)], { type: 'text/plain' }));
      } catch (error) {
        /* sin aviso, la página sigue igual */
      }
    };
    // Pasó a otra página de la web en la misma pestaña (la primera ya la avisó el §7). Recargar no cuenta.
    if (anterior && anterior !== location.pathname) {
      var alVerla = function () {
        if (document.visibilityState !== 'visible') return;
        document.removeEventListener('visibilitychange', alVerla);
        avisar('pagina', anterior);
      };
      if (document.visibilityState === 'visible') alVerla();
      else document.addEventListener('visibilitychange', alVerla);
    }
    // Usó una calculadora: el primer campo que toca en cada una. Lo que escribe no sale del navegador.
    var alUsar = function (e) {
      var form = e.target && e.target.closest ? e.target.closest('form[data-herramienta], form[data-calculadora]') : null;
      if (!form) return;
      avisar('calculadora', form.getAttribute('data-herramienta') || 'loCompro');
    };
    document.addEventListener('input', alUsar, true);
    document.addEventListener('change', alUsar, true);
    // Abrió una pregunta frecuente de la portada (en las subpáginas las respuestas ya están abiertas).
    lista('details.pregunta').forEach(function (d) {
      d.addEventListener('toggle', function () {
        if (!d.open) return;
        var s = d.querySelector('summary');
        avisar('pregunta', s ? (s.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120) : '');
      });
    });
    // Llegó al final de la página: el pie se ve en pantalla.
    var pie = document.querySelector('footer');
    if (pie && 'IntersectionObserver' in window) {
      var mirar = new IntersectionObserver(function (entradas) {
        entradas.forEach(function (en) {
          if (!en.isIntersecting) return;
          mirar.disconnect();
          avisar('final', '');
        });
      });
      mirar.observe(pie);
    }
    // Eligió otro idioma o abrió un link a otro sitio (el App Store lo avisa el §12).
    document.addEventListener(
      'click',
      function (e) {
        var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
        if (!a) return;
        if (a.closest('.idiomas__lista, .menu__idiomas') || a.classList.contains('idioma') || a.classList.contains('menu__idioma')) {
          var lang = a.getAttribute('hreflang') || a.getAttribute('lang') || '';
          if (lang && a.getAttribute('aria-current') !== 'true') avisar('idioma', lang.slice(0, 2).toLowerCase());
          return;
        }
        var url;
        try {
          url = new URL(a.href, location.href);
        } catch (error) {
          return;
        }
        if (!/^https?:$/.test(url.protocol)) return;
        var dominio = url.hostname.replace(/^www\./, '');
        if (!dominio || /(^|\.)tookieapps\.com$/.test(dominio) || dominio === 'apps.apple.com') return;
        avisar('enlace', dominio);
      },
      true,
    );
  })();
})();
