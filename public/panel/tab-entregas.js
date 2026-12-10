/* Pestaña ENTREGAS: el reparto (orden de la ruta) y el empaquetado (por cajón).
   Lee las hojas "Entregas {día}" de la planilla. Escribe dos cosas:
   "Listo" / "No listo" al empaquetar, y "Pagó" / "No pagó" al entregar (solo
   administración), que se anota en el Libro Diario.
   Al personal el servidor le quita los cobros: acá solo se muestra lo que llegue. */
(function () {
  var REFRESH_MS = 60000;
  var U = Panel.util, el = U.el, fmt = U.fmt, plata = U.plata, sinTildes = U.sinTildes;

  var raiz, ctx;
  var datos = null, vista = 'entregar', timer = null, cargando = false;
  // Pagó / No pagó: tarjeta abierta, tarjeta que se está guardando y su último error.
  var abierto = null, guardando = null, errorPago = null;
  // "Listo" que todavía se están guardando ("día|id" -> valor) y los errores por pedido.
  var marcando = {}, erroresListo = {};
  // Cambia cada vez que se guarda algo, para descartar lecturas viejas que lleguen tarde.
  var version = 0;
  var METODOS = [['efectivo', 'Efectivo'], ['transferencia', 'Transferencia'], ['cuenta_dni', 'Cuenta DNI']];

  var ESQUELETO =
    '<div class="toolbar">' +
      '<div class="campo"><label>Reparto</label><select data-r="dia" aria-label="Reparto"></select></div>' +
      '<button class="btn-claro" type="button" data-r="refresh">Actualizar</button>' +
    '</div>' +
    '<div class="barra-estado"><span class="txt" data-r="estado">Cargando…</span></div>' +
    '<div class="banner" data-r="banner" hidden role="alert"></div>' +
    '<div data-r="contenido" hidden>' +
      '<div class="kpis" data-r="kpis">' +
        '<div class="kpi"><div class="t">Entregas</div><div class="v" data-r="k-entregas">0</div></div>' +
        '<div class="kpi cobrar" data-r="k-cobrar"><div class="t">Efectivo a cobrar</div><div class="v" data-r="k-efectivo">$0</div><div class="debe" data-r="k-debe" hidden></div></div>' +
        '<div class="kpi"><div class="t">Cajones</div><div class="v" data-r="k-cajones">0</div></div>' +
      '</div>' +
      '<div class="barra">' +
        '<div class="vistas" role="group" aria-label="Vista">' +
          '<button type="button" data-r="v-entregar" aria-pressed="true">🚚 Entregar</button>' +
          '<button type="button" data-r="v-empaquetar" aria-pressed="false">📦 Empaquetar</button>' +
        '</div>' +
        '<input class="buscar" data-r="buscar" type="search" placeholder="Buscar cliente…" aria-label="Buscar cliente" autocomplete="off">' +
      '</div>' +
      '<div data-r="lista"></div><div data-r="fuera-wrap"></div><div data-r="hechos-wrap"></div>' +
      '<p class="pie" data-r="pie"></p>' +
    '</div>';

  function r(n) { return raiz.querySelector('[data-r="' + n + '"]'); }

  // "2 × Zapallitos rellenos" -> { q: 2, nombre: "Zapallitos rellenos" }
  function parseVianda(linea) {
    var m = /^(\d+)\s*×\s*(.+)$/.exec(linea);
    return m ? { q: Number(m[1]), nombre: m[2] } : { q: 0, nombre: linea };
  }
  function totalViandas(f) { return f.viandas.reduce(function (s, l) { return s + parseVianda(l).q; }, 0); }

  function cajaPago(linea) {
    var cobrar = /^COBRAR EFECTIVO\s+(\$[\d.]+)/i.exec(linea);
    if (cobrar) {
      var c = el('div', 'pago cobrar');
      c.appendChild(el('span', '', 'Cobrar en efectivo'));
      c.appendChild(el('span', 'monto', cobrar[1]));
      return c;
    }
    if (/^Se cobra junto/i.test(linea)) return el('div', 'pago junto', linea);
    if (/^NO PAGÓ/.test(linea)) return el('div', 'pago aviso', linea);
    if (/pagado/i.test(linea)) return el('div', 'pago pagado', linea);
    if (/pendiente/i.test(linea)) return el('div', 'pago pend', linea);
    if (/revisar/i.test(linea)) return el('div', 'pago aviso', linea);
    return el('div', 'pago', linea);
  }

  function listaViandas(f) {
    var ul = el('ul', 'viandas');
    f.viandas.forEach(function (l) {
      var v = parseVianda(l);
      var li = el('li');
      li.appendChild(el('b', '', v.q ? String(v.q) : '•'));
      li.appendChild(el('span', '', v.nombre));
      ul.appendChild(li);
    });
    return ul;
  }

  function tarjeta(f, modo) {
    var card = el('article', 'orden' + (f.listo ? ' listo' : '') + (f.sinPedido ? ' sin-pedido' : '') + (modo === 'empaquetar' ? ' modo-emp' : ''));

    var cab = el('div', 'cab');
    if (modo === 'entregar') cab.appendChild(el('div', 'num', f.n === null ? '—' : String(f.n)));
    else cab.appendChild(el('div', 'num caj', f.cajon ? String(f.cajon) : '–'));

    var quien = el('div', 'quien');
    quien.appendChild(el('h3', '', f.cliente));
    var sub = f.detalle;
    if (modo === 'empaquetar' && f.n !== null) sub = (sub ? sub + ' · ' : '') + 'Parada ' + f.n;
    if (sub) quien.appendChild(el('p', '', sub));
    cab.appendChild(quien);
    if (modo === 'entregar' && f.cajon) cab.appendChild(el('div', 'badge', 'Cajón ' + f.cajon));
    card.appendChild(cab);

    if (f.sinPedido) {
      card.appendChild(el('div', 'pago aviso', '⚠️ No encontré el pedido de esta parada. Elegí quién es en la planilla.'));
      return card;
    }

    var chips = el('div', 'chips');
    if (f.pack) chips.appendChild(el('span', 'chip', f.pack));
    if (f.agrandado) chips.appendChild(el('span', 'chip agr', 'AGRANDADO'));
    if (f.aviso) chips.appendChild(el('span', 'chip warn', f.aviso));
    if (f.listo) chips.appendChild(el('span', 'chip ok', '✔ Listo'));
    card.appendChild(chips);

    if (f.extras.length) {
      var ex = el('div', 'extras');
      ex.appendChild(el('small', '', 'Extras'));
      ex.appendChild(el('span', '', f.extras.join(' · ')));
      card.appendChild(ex);
    }

    if (modo === 'empaquetar') {
      card.appendChild(listaViandas(f));
    } else if (f.viandas.length) {
      var det = el('details', 'v');
      det.appendChild(el('summary', '', 'Ver viandas (' + totalViandas(f) + ')'));
      det.appendChild(listaViandas(f));
      card.appendChild(det);
    }

    // Al empaquetar no se muestra nada de cobros: solo "Listo" / "No listo".
    if (modo === 'empaquetar') {
      card.appendChild(botonListo(f));
      return card;
    }

    var cobros = f.cobros || [];
    var todoPagado = cobros.length && cobros.every(function (c) { return c.pagado; });
    var todoMarcado = cobros.length && cobros.every(function (c) { return c.pagado || c.noPago; });
    (f.pago || []).forEach(function (linea) {
      // Si ya está marcado, alcanza con el cartel verde o rojo.
      if (todoPagado && /✔ pagado/.test(linea)) return;
      if (todoMarcado && /^NO PAGÓ/.test(linea)) return;
      card.appendChild(cajaPago(linea));
    });
    if (cobros.length) card.appendChild(tildePago(f));
    return card;
  }

  function boton(clase, texto, alTocar) {
    var b = el('button', clase, texto);
    b.type = 'button';
    b.disabled = !!guardando;
    b.addEventListener('click', alTocar);
    return b;
  }

  function botonListo(f) {
    var caja = el('div', 'empaque');
    var b = el('button', f.listo ? 'btn-nolisto' : 'btn-listo', f.listo ? '↩️ No listo' : '✅ Listo');
    b.type = 'button';
    b.disabled = (datos.dia + '|' + f.id) in marcando;
    b.addEventListener('click', function () { marcarListo(f, !f.listo); });
    caja.appendChild(b);
    if (erroresListo[datos.dia + '|' + f.id]) {
      var aviso = el('div', 'pago aviso', '⚠️ ' + erroresListo[datos.dia + '|' + f.id]);
      aviso.setAttribute('role', 'alert');
      caja.appendChild(aviso);
    }
    return caja;
  }

  function todas(d) { return d.paradas.concat(d.fuera); }

  function ponerListo(id, valor) {
    todas(datos).forEach(function (f) { if (f.id === id) f.listo = valor; });
  }

  // Lo que se está guardando manda sobre lo que llegue de la planilla.
  function aplicarMarcas(d) {
    todas(d).forEach(function (f) { var k = d.dia + '|' + f.id; if (k in marcando) f.listo = marcando[k]; });
    return d;
  }

  // El pedido se mueve al instante; si no se puede guardar, vuelve y avisa.
  function marcarListo(f, valor) {
    var dia = datos.dia, id = f.id, k = dia + '|' + id;
    if (k in marcando) return;
    marcando[k] = valor;
    delete erroresListo[k];
    version++;
    ponerListo(id, valor);
    renderListas();

    ctx.api('/api/panel/entregas/listo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dia: dia, id: id, listo: valor })
    }).then(function () {
      delete marcando[k];
      version++;
      if (datos && datos.dia === dia) { ponerListo(id, valor); renderListas(); }
    }).catch(function (e) {
      delete marcando[k];
      version++;
      if (e.vencida) return;
      erroresListo[k] = 'No se guardó: ' + (e.message || 'sin conexión') + '.';
      erroresListo[k] = erroresListo[k].replace(/\.\.$/, '.');
      if (datos && datos.dia === dia) { ponerListo(id, !valor); renderListas(); }
    });
  }

  function suma(cobros) { return cobros.reduce(function (s, c) { return s + c.monto; }, 0); }

  function botonDeshacer(f, cobros) {
    return boton('deshacer', 'Deshacer', function () {
      if (window.confirm('¿Desmarcar lo anotado de ' + f.cliente + '?')) guardarPago(f, 'deshacer', cobros);
    });
  }

  function botonPago(f, clase, texto) {
    return boton(clase, texto, function () { abierto = f.id; errorPago = null; renderListas(); });
  }

  // Cada cliente: "Pagó" (y cómo) o "No pagó". Lo marcado se puede deshacer.
  function tildePago(f) {
    var caja = el('div', 'cobro');
    var pendientes = f.cobros.filter(function (c) { return !c.pagado; });
    var sinMarcar = pendientes.filter(function (c) { return !c.noPago; });

    if (guardando === f.id) {
      caja.appendChild(el('div', 'guardando', 'Guardando en el Libro Diario…'));
      return caja;
    }

    if (!pendientes.length) {
      var hecho = el('div', 'hecho');
      var como = METODOS.filter(function (m) {
        return f.cobros.some(function (c) { return c.metodo === m[0]; });
      }).map(function (m) { return m[1]; });
      hecho.appendChild(el('span', '', '✅ Pagado' + (como.length ? ' · ' + como.join(' y ') : '')));
      var pagados = f.cobros.filter(function (c) { return c.deshacer; });
      if (pagados.length) hecho.appendChild(botonDeshacer(f, pagados));
      caja.appendChild(hecho);
    } else if (abierto !== f.id && !sinMarcar.length) {
      var debe = el('div', 'hecho no');
      debe.appendChild(el('span', '', '❌ No pagó · debe ' + plata(suma(pendientes))));
      var anotados = pendientes.filter(function (c) { return c.deshacer; });
      if (anotados.length) debe.appendChild(botonDeshacer(f, anotados));
      caja.appendChild(debe);
      caja.appendChild(botonPago(f, 'si', 'Ya me pagó'));
    } else if (abierto !== f.id) {
      var botones = el('div', 'botones');
      botones.appendChild(botonPago(f, 'si', '✅ Pagó'));
      botones.appendChild(boton('no', '❌ No pagó', function () {
        if (window.confirm('¿Anotar que ' + f.cliente + ' NO pagó ' + plata(suma(sinMarcar)) + '?')) {
          guardarPago(f, 'no_pago', sinMarcar);
        }
      }));
      caja.appendChild(botones);
    } else {
      var panel = el('div', 'elegir');
      var nombres = pendientes.map(function (c) { return c.figura; }).filter(function (n, i, a) { return a.indexOf(n) === i; });
      panel.appendChild(el('p', '', '¿Cómo pagó ' + nombres.join(' y ') + ' los ' + plata(suma(pendientes)) + '?'));
      var opciones = el('div', 'metodos');
      METODOS.forEach(function (m) {
        var esperado = pendientes[0].metodo === m[0];
        opciones.appendChild(boton(esperado ? 'metodo esperado' : 'metodo', m[1], function () {
          guardarPago(f, 'pagar', pendientes, m[0]);
        }));
      });
      panel.appendChild(opciones);
      panel.appendChild(boton('cancelar', 'Cancelar', function () { abierto = null; renderListas(); }));
      caja.appendChild(panel);
    }

    if (errorPago && errorPago.id === f.id) {
      var aviso = el('div', 'pago aviso', '⚠️ ' + errorPago.texto);
      aviso.setAttribute('role', 'alert');
      caja.appendChild(aviso);
    }
    return caja;
  }

  function guardarPago(f, accion, cobros, metodo) {
    if (guardando) return;
    var dia = datos.dia;
    guardando = f.id;
    errorPago = null;
    version++;
    renderListas();

    ctx.api('/api/panel/entregas/pago', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accion: accion, dia: dia, id: f.id, metodo: metodo || '',
        filas: cobros.map(function (c) { return { fila: c.fila, monto: c.monto }; })
      })
    }).then(function (res) {
      guardando = null;
      abierto = null;
      version++;
      // Si mientras tanto se cambió de reparto, no se pisa lo que se está viendo.
      if (datos && datos.dia === dia) { datos = aplicarMarcas(res.datos); render(); }
    }).catch(function (e) {
      guardando = null;
      if (e.vencida) return;
      errorPago = { id: f.id, texto: e.message || 'Sin conexión. Probá de nuevo.' };
      if (datos) renderListas();
    });
  }

  function filtradas(filas) {
    var q = sinTildes(r('buscar').value.trim());
    if (!q) return filas;
    return filas.filter(function (f) { return sinTildes(f.cliente).indexOf(q) >= 0; });
  }

  function agrupadoPorCajon(filas) {
    var grupos = {};
    filas.forEach(function (f, i) { var k = f.cajon || ''; (grupos[k] = grupos[k] || []).push({ f: f, i: i }); });
    var claves = Object.keys(grupos).sort(function (a, b) {
      if (!a) return 1; if (!b) return -1;
      var na = parseInt(a, 10), nb = parseInt(b, 10);
      if (isNaN(na) !== isNaN(nb)) return isNaN(na) ? 1 : -1;
      return (na - nb) || (a < b ? -1 : a > b ? 1 : 0);
    });
    return claves.map(function (k) {
      grupos[k].sort(function (x, y) { return ((x.f.n === null ? 9999 : x.f.n) - (y.f.n === null ? 9999 : y.f.n)) || (x.i - y.i); });
      return { cajon: k, filas: grupos[k].map(function (o) { return o.f; }) };
    });
  }

  function renderListas() {
    var abiertos = {};
    ['fuera-wrap', 'hechos-wrap'].forEach(function (n) {
      var det = r(n).querySelector('details');
      abiertos[n] = !!(det && det.open);
    });
    renderLista();
    renderFuera();
    renderHechos();
    ['fuera-wrap', 'hechos-wrap'].forEach(function (n) {
      var det = r(n).querySelector('details');
      if (det && abiertos[n]) det.open = true;
    });
  }

  function grilla(filas, modo) {
    var g = el('div', 'grid');
    filas.forEach(function (f) { g.appendChild(tarjeta(f, modo)); });
    return g;
  }

  function pedidos(n) { return n + (n === 1 ? ' pedido' : ' pedidos'); }

  function renderLista() {
    var cont = r('lista');
    cont.textContent = '';
    var filas = filtradas(datos.paradas);
    var buscando = !!r('buscar').value.trim();

    if (!datos.paradas.length) {
      cont.appendChild(el('div', 'vacio', 'Esta hoja todavía no tiene paradas.'));
      return;
    }

    if (vista === 'entregar') {
      if (!filas.length) {
        cont.appendChild(el('div', 'vacio', 'Ningún cliente coincide con la búsqueda.'));
        return;
      }
      var orden = filas.map(function (f, i) { return { f: f, i: i }; }).sort(function (a, b) {
        return ((a.f.n === null ? 9999 : a.f.n) - (b.f.n === null ? 9999 : b.f.n)) || (a.i - b.i);
      });
      cont.appendChild(grilla(orden.map(function (o) { return o.f; }), 'entregar'));
      return;
    }

    // Empaquetar: arriba solo lo que falta.
    var empacables = todas(datos).filter(function (f) { return !f.sinPedido; });
    var hechos = empacables.filter(function (f) { return f.listo; }).length;
    cont.appendChild(el('p', 'avance', hechos + ' de ' + pedidos(empacables.length) + (hechos === 1 ? ' empaquetado' : ' empaquetados')));

    var faltan = filas.filter(function (f) { return !f.listo; });
    if (!faltan.length) {
      cont.appendChild(el('div', 'vacio', buscando
        ? 'Ningún pedido sin empaquetar coincide con la búsqueda.'
        : '🎉 Todo lo de esta ruta está empaquetado.'));
      return;
    }

    agrupadoPorCajon(faltan).forEach(function (grupo, idx) {
      var cab = el('div', 'grupo' + (idx === 0 ? ' primero' : ''));
      cab.appendChild(el('h2', '', grupo.cajon ? 'Cajón ' + grupo.cajon : 'Sin cajón asignado'));
      var viandas = grupo.filas.reduce(function (s, f) { return s + totalViandas(f); }, 0);
      cab.appendChild(el('span', '', pedidos(grupo.filas.length) + ' · ' + viandas + ' viandas'));
      cont.appendChild(cab);
      cont.appendChild(grilla(grupo.filas, 'empaquetar'));
    });
  }

  function desplegable(clase, titulo, filas, modo) {
    var det = el('details', clase);
    det.appendChild(el('summary', '', titulo + ' (' + filas.length + ')'));
    det.appendChild(grilla(filas, modo));
    return det;
  }

  function renderFuera() {
    var wrap = r('fuera-wrap');
    wrap.textContent = '';
    var filas = filtradas(datos.fuera).filter(function (f) { return vista === 'entregar' || !f.listo; });
    if (!filas.length) return;
    wrap.appendChild(desplegable('fuera', 'Pedidos de la semana que no están en esta ruta', filas, vista));
  }

  function renderHechos() {
    var wrap = r('hechos-wrap');
    wrap.textContent = '';
    if (vista !== 'empaquetar') return;
    var filas = filtradas(todas(datos)).filter(function (f) { return f.listo && !f.sinPedido; });
    if (!filas.length) return;
    var det = desplegable('fuera hechos', '✅ Empaquetados', filas, 'empaquetar');
    // Si se está buscando a alguien, se abre solo para que aparezca.
    if (r('buscar').value.trim()) det.open = true;
    wrap.appendChild(det);
  }

  function render() {
    r('estado').textContent = datos.mes + ' · Semana ' + datos.semana + ' · Actualizado ' + datos.actualizado + ' · ' + datos.paradas.length + (datos.paradas.length === 1 ? ' pedido' : ' pedidos');
    r('k-entregas').textContent = fmt(datos.totales.entregas);

    // Sin importe de efectivo (personal): no se muestra la tarjeta de cobros.
    var conCobros = datos.totales.efectivo !== undefined && datos.totales.efectivo !== null;
    var verCobros = conCobros && vista === 'entregar';
    r('k-cobrar').hidden = !verCobros;
    r('kpis').classList.toggle('sin-cobro', !verCobros);
    if (conCobros) r('k-efectivo').textContent = plata(datos.totales.efectivo);
    var deben = datos.paradas.concat(datos.fuera).reduce(function (s, f) {
      return s + suma((f.cobros || []).filter(function (c) { return c.noPago; }));
    }, 0);
    r('k-debe').hidden = !deben;
    r('k-debe').textContent = 'Quedaron debiendo ' + plata(deben);

    var cajones = {};
    datos.paradas.forEach(function (f) { if (f.cajon) cajones[f.cajon] = true; });
    r('k-cajones').textContent = fmt(Object.keys(cajones).length);
    r('v-entregar').setAttribute('aria-pressed', vista === 'entregar' ? 'true' : 'false');
    r('v-empaquetar').setAttribute('aria-pressed', vista === 'empaquetar' ? 'true' : 'false');
    r('contenido').hidden = false;
    r('banner').hidden = true;
    var pie = vista === 'empaquetar' ? '“Listo” se guarda en la planilla y lo ven todos.'
      : (conCobros ? '“Pagó” y “No pagó” se anotan en el Libro Diario.' : '');
    r('pie').textContent = (pie ? pie + ' ' : '') + 'Para cambiar otra cosa, editá la hoja en la planilla y tocá “Actualizar”.';
    renderListas();
  }

  function error(mensaje) {
    var b = r('banner');
    b.textContent = datos ? 'No se pudo actualizar (' + mensaje + '). Se muestran los datos de las ' + datos.actualizado + '.' : mensaje;
    b.hidden = false;
    if (!datos) r('estado').textContent = 'Sin datos';
  }

  function cargarLista() {
    return ctx.api('/api/panel/entregas/lista').then(function (res) {
      var sel = r('dia');
      var actual = sel.value || U.leer('entregas_dia') || '';
      sel.textContent = '';
      res.hojas.forEach(function (h) {
        var o = el('option', '', h.dia + ' · ' + String(h.mes).slice(0, 3) + ' S' + h.semana);
        o.value = h.dia;
        sel.appendChild(o);
      });
      if (!res.hojas.length) return [];
      sel.value = res.hojas.some(function (h) { return h.dia === actual; }) ? actual : res.hojas[0].dia;
      return res.hojas;
    });
  }

  function cargar(auto) {
    if (cargando) return Promise.resolve();
    // No se refresca solo mientras se busca o se está marcando un pago.
    if (auto && (document.activeElement === r('buscar') || abierto || guardando)) return Promise.resolve();
    var alEmpezar = version;
    cargando = true;
    r('refresh').disabled = true;

    return cargarLista()
      .then(function (hojas) {
        if (!hojas.length) {
          datos = null;
          r('contenido').hidden = true;
          r('estado').textContent = 'Sin hojas';
          error('Todavía no hay hojas de entregas armadas. Armá una desde la pestaña “Entregas” de la planilla.');
          return null;
        }
        U.guardar('entregas_dia', r('dia').value);
        return ctx.api('/api/panel/entregas/data?dia=' + encodeURIComponent(r('dia').value));
      })
      .then(function (d) {
        if (!d) return false;
        if (alEmpezar !== version) return !datos; // llegó tarde; si no hay nada en pantalla, se pide de nuevo
        datos = aplicarMarcas(d);
        render();
        return false;
      })
      .catch(function (e) { if (!e.vencida) error(e.message || 'Sin conexión'); return false; })
      .then(function (repetir) {
        cargando = false;
        if (raiz) r('refresh').disabled = false;
        if (repetir === true) cargar(false);
      });
  }

  function iniciarRefresco() {
    if (timer) return;
    timer = setInterval(function () { if (!document.hidden) cargar(true); }, REFRESH_MS);
  }
  function detenerRefresco() { if (timer) { clearInterval(timer); timer = null; } }

  function elegirVista(v) { vista = v; U.guardar('entregas_vista', v); if (datos) render(); }

  Panel.registrar({
    id: 'entregas', titulo: 'Entregas', icono: '🚚', roles: ['admin', 'equipo'],
    montar: function (contenedor, c) {
      raiz = contenedor; ctx = c;
      raiz.classList.add('t-entregas');
      raiz.innerHTML = ESQUELETO;
      var guardada = U.leer('entregas_vista');
      if (guardada === 'entregar' || guardada === 'empaquetar') vista = guardada;
      r('v-entregar').addEventListener('click', function () { elegirVista('entregar'); });
      r('v-empaquetar').addEventListener('click', function () { elegirVista('empaquetar'); });
      r('buscar').addEventListener('input', function () { if (datos) renderListas(); });
      r('refresh').addEventListener('click', function () { cargar(false); });
      r('dia').addEventListener('change', function () { datos = null; abierto = null; errorPago = null; cargar(false); });
      document.addEventListener('visibilitychange', function () { if (!document.hidden && timer) cargar(true); });
    },
    mostrar: function () { cargar(false); iniciarRefresco(); },
    ocultar: detenerRefresco,
    salir: function () { detenerRefresco(); datos = null; abierto = null; errorPago = null; marcando = {}; erroresListo = {}; }
  });
})();
