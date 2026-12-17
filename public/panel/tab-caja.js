/* Pestaña CAJA (solo administración): lo cobrado, lo que falta que ingrese y los gastos.
   Sale del Libro Diario de la planilla, por semana o por mes completo. */
(function () {
  var REFRESH_MS = 90000;
  var U = Panel.util, el = U.el, plata = U.plata, sinTildes = U.sinTildes;
  var METODOS = [['efectivo', 'Efectivo'], ['transferencia', 'Transferencia'], ['cuenta_dni', 'Cuenta DNI']];

  var raiz, ctx;
  var datos = null, vista = 'realizado', timer = null;
  // Lo elegido en los selectores ('' = lo que decida la planilla: la semana activa).
  var mes = '', semana = '';
  var abierto = null, guardando = null, errorPago = null;
  // Cambia con cada pedido nuevo, para descartar respuestas viejas que lleguen tarde.
  var version = 0, cargando = 0;

  var ESQUELETO =
    '<div class="toolbar">' +
      '<div class="campo"><label>Mes</label><select data-r="mes" aria-label="Mes"></select></div>' +
      '<div class="campo"><label>Semana</label><select data-r="semana" aria-label="Semana"></select></div>' +
      '<button class="btn-claro" type="button" data-r="refresh">Actualizar</button>' +
    '</div>' +
    '<div class="barra-estado"><span class="txt" data-r="estado">Cargando…</span></div>' +
    '<div class="banner" data-r="banner" hidden role="alert"></div>' +
    '<div data-r="contenido" hidden>' +
      '<div class="totales">' +
        '<div class="total entro"><div class="t">Cobrado</div><div class="v" data-r="t-cobrado">$0</div></div>' +
        '<div class="total falta"><div class="t">Falta que ingrese</div><div class="v" data-r="t-falta">$0</div></div>' +
        '<div class="total"><div class="t">Gastos</div><div class="v" data-r="t-gastos">$0</div></div>' +
        '<div class="total"><div class="t">Cobrado menos gastos</div><div class="v" data-r="t-queda">$0</div></div>' +
        '<div class="total debo"><div class="t">Debo (en cuenta)</div><div class="v" data-r="t-debo">$0</div></div>' +
        '<div class="total"><div class="t">Queda para el negocio</div><div class="v" data-r="t-negocio">$0</div></div>' +
        '<div class="total ancho"><div class="t">Queda si cobrás todo lo que falta</div><div class="v" data-r="t-todo">$0</div></div>' +
      '</div>' +
      '<p class="nota-totales">Lo que debo suma todo lo pendiente de las cuentas, sin importar la semana. Queda para el negocio = cobrado − gastos − lo que debo.</p>' +
      '<div class="vistas" role="group" aria-label="Qué ver">' +
        '<button type="button" data-r="v-realizado"></button>' +
        '<button type="button" data-r="v-pendiente"></button>' +
        '<button type="button" data-r="v-gastos"></button>' +
        '<button type="button" data-r="v-cuenta"></button>' +
      '</div>' +
      '<input class="buscar" data-r="buscar" type="search" placeholder="Buscar…" aria-label="Buscar" autocomplete="off">' +
      '<div class="resumen" data-r="resumen"></div>' +
      '<div class="lista" data-r="lista"></div>' +
      '<p class="pie">Sale del Libro Diario. Los gastos se cargan en Gastos o en la planilla; lo que debés en cuentas se paga desde Gastos → Pendientes.</p>' +
    '</div>';

  function r(n) { return raiz.querySelector('[data-r="' + n + '"]'); }
  function suma(lista) { return lista.reduce(function (s, x) { return s + x.monto; }, 0); }
  function plataCon(n) { return n < 0 ? '−' + plata(-n) : plata(n); }
  function nombreMetodo(id) {
    var m = METODOS.filter(function (x) { return x[0] === id; })[0];
    return m ? m[1] : 'Sin método';
  }
  function cobrados() { return datos.ingresos.filter(function (x) { return x.pagado; }); }
  // Los que marcaste "No pagó" van primero.
  function pendientes() {
    return datos.ingresos.filter(function (x) { return !x.pagado; })
      .map(function (x, i) { return { x: x, i: i }; })
      .sort(function (a, b) { return (b.x.noPago - a.x.noPago) || (a.i - b.i); })
      .map(function (o) { return o.x; });
  }
  function filtrar(lista, texto) {
    var q = sinTildes(r('buscar').value.trim());
    if (!q) return lista;
    return lista.filter(function (x) { return sinTildes(texto(x)).indexOf(q) >= 0; });
  }
  function clave(x) { return x.fila + '|' + x.cliente + '|' + x.monto; }

  function boton(clase, texto, alTocar) {
    var b = el('button', clase, texto);
    b.type = 'button';
    b.disabled = !!guardando;
    b.addEventListener('click', alTocar);
    return b;
  }

  function ficha(titulo, detalle, monto) {
    var card = el('article', 'mov');
    var cab = el('div', 'cab');
    var quien = el('div', 'quien');
    quien.appendChild(el('h3', '', titulo));
    if (detalle) quien.appendChild(el('p', '', detalle));
    cab.appendChild(quien);
    cab.appendChild(el('div', 'monto', plata(monto)));
    card.appendChild(cab);
    return card;
  }

  function deSemana(x) { return datos.semana ? '' : 'Semana ' + x.semana; }

  function tarjetaIngreso(x) {
    var conQue = { efectivo: 'efectivo', transferencia: 'transferencia', cuenta_dni: 'Cuenta DNI' }[x.metodo];
    var detalle = [deSemana(x), x.pagado ? nombreMetodo(x.metodo) : (conQue ? 'Paga con ' + conQue : '')]
      .filter(Boolean).join(' · ');
    var card = ficha(x.cliente, detalle, x.monto);
    if (x.noPago) card.classList.add('nopago');
    var id = clave(x);

    if (guardando === id) {
      card.appendChild(el('div', 'guardando', 'Guardando en el Libro Diario…'));
      return card;
    }

    var acciones = el('div', 'acciones');
    if (x.noPago) acciones.appendChild(el('span', 'etiqueta', '❌ No pagó'));
    if (x.deshacer) {
      acciones.appendChild(boton('deshacer', 'Deshacer', function () {
        if (window.confirm('¿Desmarcar lo anotado de ' + x.cliente + '?')) guardar(x, 'deshacer');
      }));
    }
    if (!x.pagado && !x.fila) acciones.appendChild(el('span', 'nota', 'No está en el Libro Diario (no hubo lugar).'));
    if (!x.pagado && x.fila && abierto !== id) {
      acciones.appendChild(boton('si', '✅ Pagó', function () { abierto = id; errorPago = null; renderLista(); }));
    }
    if (acciones.childNodes.length) card.appendChild(acciones);

    if (!x.pagado && x.fila && abierto === id) {
      var panel = el('div', 'elegir');
      panel.appendChild(el('p', '', '¿Cómo pagó los ' + plata(x.monto) + '?'));
      METODOS.forEach(function (m) {
        panel.appendChild(boton(x.metodo === m[0] ? 'metodo esperado' : 'metodo', m[1], function () { guardar(x, 'pagar', m[0]); }));
      });
      panel.appendChild(boton('deshacer', 'Cancelar', function () { abierto = null; renderLista(); }));
      card.appendChild(panel);
    }

    if (errorPago && errorPago.id === id) {
      var aviso = el('div', 'error', '⚠️ ' + errorPago.texto);
      aviso.setAttribute('role', 'alert');
      card.appendChild(aviso);
    }
    return card;
  }

  function chips(pares) {
    var cont = r('resumen');
    cont.textContent = '';
    pares.forEach(function (p) {
      var c = el('div', 'parte');
      c.appendChild(el('span', '', p[0]));
      c.appendChild(el('b', '', plata(p[1])));
      cont.appendChild(c);
    });
  }

  function porMetodo(lista) {
    return METODOS.concat([['', 'Sin método']]).map(function (m) {
      return [m[1], suma(lista.filter(function (x) { return (x.metodo || '') === m[0]; }))];
    }).filter(function (p) { return p[1] > 0; });
  }

  function porCategoria(lista) {
    var totales = {};
    lista.forEach(function (g) {
      var c = g.categoria || 'Sin categoría';
      totales[c] = (totales[c] || 0) + g.monto;
    });
    return Object.keys(totales).map(function (c) { return [c, totales[c]]; }).sort(function (a, b) { return b[1] - a[1]; });
  }

  function renderLista() {
    var cont = r('lista');
    cont.textContent = '';
    var todos, filas;

    if (vista === 'cuenta') {
      todos = datos.enCuenta || [];
      chips(porCategoria(todos));
      filas = filtrar(todos, function (x) { return x.lugar + ' ' + x.detalle + ' ' + x.categoria; });
      var lugares = {}, orden = [];
      filas.forEach(function (x) {
        if (!lugares[x.lugar]) { lugares[x.lugar] = []; orden.push(x.lugar); }
        lugares[x.lugar].push(x);
      });
      orden.forEach(function (lugar) {
        var items = lugares[lugar];
        var card = ficha(lugar, items.length + (items.length === 1 ? ' gasto' : ' gastos') + ' sin pagar', suma(items));
        items.forEach(function (x) {
          var linea = el('div', 'linea-cuenta');
          linea.appendChild(el('span', '', x.detalle + ' · ' + x.categoria));
          linea.appendChild(el('b', '', plata(x.monto)));
          card.appendChild(linea);
        });
        cont.appendChild(card);
      });
    } else if (vista === 'gastos') {
      todos = datos.gastos;
      chips(porCategoria(todos));
      filas = filtrar(todos, function (g) { return g.descripcion + ' ' + g.categoria + ' ' + g.obs; });
      filas.forEach(function (g) {
        // En la planilla la columna J a veces tiene un acumulado: solo se muestra si es texto.
        var obs = /^[\d.,$\s-]*$/.test(g.obs) ? '' : g.obs;
        var detalle = [deSemana(g), g.descripcion ? g.categoria : '', obs].filter(Boolean).join(' · ');
        cont.appendChild(ficha(g.descripcion || g.categoria, detalle, g.monto));
      });
    } else {
      todos = vista === 'realizado' ? cobrados() : pendientes();
      chips(porMetodo(todos));
      filas = filtrar(todos, function (x) { return x.cliente; });
      filas.forEach(function (x) { cont.appendChild(tarjetaIngreso(x)); });
    }

    if (!filas.length) {
      var vacio = { realizado: 'Todavía no hay pagos en este período.', pendiente: 'No falta cobrar nada. 🎉', gastos: 'No hay gastos cargados en este período.', cuenta: 'No debés nada en cuentas. Se cargan desde Gastos → Lo dejé en cuenta.' };
      cont.appendChild(el('div', 'vacio', todos.length ? 'Nada coincide con la búsqueda.' : vacio[vista]));
    }
  }

  function opciones(select, lista, elegida) {
    select.textContent = '';
    lista.forEach(function (o) {
      var op = el('option', '', o[1]);
      op.value = o[0];
      select.appendChild(op);
    });
    select.value = elegida;
  }

  function render() {
    opciones(r('mes'), datos.meses.map(function (m) { return [m, m]; }), datos.mes);
    var semanas = datos.semanas.slice();
    if (datos.semana && semanas.indexOf(datos.semana) < 0) semanas.push(datos.semana);
    opciones(r('semana'), [['0', 'Mes completo']].concat(semanas.map(function (s) { return [String(s), 'Semana ' + s]; })), String(datos.semana));

    var si = cobrados(), no = pendientes();
    var gastos = suma(datos.gastos), queda = suma(si) - gastos;
    var debo = suma(datos.enCuenta || []), negocio = queda - debo, todo = negocio + suma(no);
    r('estado').textContent = datos.mes + ' · ' + (datos.semana ? 'Semana ' + datos.semana : 'Mes completo') + ' · Actualizado ' + datos.actualizado;
    r('t-cobrado').textContent = plata(suma(si));
    r('t-falta').textContent = plata(suma(no));
    r('t-gastos').textContent = plata(gastos);
    r('t-queda').textContent = plataCon(queda);
    r('t-queda').classList.toggle('negativo', queda < 0);
    r('t-debo').textContent = plata(debo);
    r('t-negocio').textContent = plataCon(negocio);
    r('t-negocio').classList.toggle('negativo', negocio < 0);
    r('t-todo').textContent = plataCon(todo);
    r('t-todo').classList.toggle('negativo', todo < 0);
    r('v-realizado').textContent = '✅ Realizado (' + si.length + ')';
    r('v-pendiente').textContent = '⏳ Pendiente (' + no.length + ')';
    r('v-gastos').textContent = '🧾 Gastos (' + datos.gastos.length + ')';
    r('v-cuenta').textContent = '🕒 En cuenta (' + (datos.enCuenta || []).length + ')';
    ['realizado', 'pendiente', 'gastos', 'cuenta'].forEach(function (v) {
      r('v-' + v).setAttribute('aria-pressed', vista === v ? 'true' : 'false');
    });
    r('contenido').hidden = false;
    r('banner').hidden = true;
    renderLista();
  }

  function error(mensaje) {
    var b = r('banner');
    b.textContent = datos ? 'No se pudo actualizar (' + mensaje + '). Se muestran los datos de las ' + datos.actualizado + '.' : mensaje;
    b.hidden = false;
    if (!datos) r('estado').textContent = 'Sin datos';
  }

  function cargar(auto) {
    // No se refresca solo mientras se busca o se está marcando un pago.
    if (auto && (cargando || guardando || abierto || document.activeElement === r('buscar'))) return;
    var mia = ++version;
    cargando++;
    r('refresh').disabled = true;
    if (!datos) r('estado').textContent = 'Cargando…';

    ctx.api('/api/panel/caja?mes=' + encodeURIComponent(mes) + '&semana=' + encodeURIComponent(semana))
      .then(function (d) { if (mia === version) { datos = d; render(); } })
      .catch(function (e) { if (!e.vencida && mia === version) error(e.message || 'Sin conexión'); })
      .then(function () { cargando--; if (!cargando) r('refresh').disabled = false; });
  }

  function guardar(x, accion, metodo) {
    if (guardando) return;
    var id = clave(x);
    guardando = id;
    errorPago = null;
    var mia = ++version;
    renderLista();

    ctx.api('/api/panel/caja', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accion: accion, metodo: metodo || '', mes: datos.mes, semana: datos.semana,
        fila: x.fila, monto: x.monto, cliente: x.cliente
      })
    }).then(function (res) {
      guardando = null;
      abierto = null;
      // Si mientras tanto se eligió otro período, se vuelve a leer ese.
      if (mia === version) { datos = res.datos; render(); } else cargar(false);
    }).catch(function (e) {
      guardando = null;
      if (e.vencida) return;
      errorPago = { id: id, texto: e.message || 'Sin conexión. Probá de nuevo.' };
      if (datos) renderLista();
    });
  }

  function elegirPeriodo(nuevoMes, nuevaSemana) {
    mes = nuevoMes;
    semana = nuevaSemana;
    abierto = null;
    errorPago = null;
    datos = null;
    r('contenido').hidden = true;
    cargar(false);
  }

  function elegirVista(v) {
    vista = v;
    abierto = null;
    if (datos) render();
  }

  function iniciarRefresco() {
    if (timer) return;
    timer = setInterval(function () { if (!document.hidden) cargar(true); }, REFRESH_MS);
  }
  function detenerRefresco() { if (timer) { clearInterval(timer); timer = null; } }

  Panel.registrar({
    id: 'caja', titulo: 'Caja', icono: '💰', roles: ['admin'],
    montar: function (contenedor, c) {
      raiz = contenedor; ctx = c;
      raiz.classList.add('t-caja');
      raiz.innerHTML = ESQUELETO;
      ['realizado', 'pendiente', 'gastos', 'cuenta'].forEach(function (v) {
        r('v-' + v).addEventListener('click', function () { elegirVista(v); });
      });
      r('mes').addEventListener('change', function () { elegirPeriodo(r('mes').value, ''); });
      r('semana').addEventListener('change', function () { elegirPeriodo(r('mes').value, r('semana').value); });
      r('buscar').addEventListener('input', function () { if (datos) renderLista(); });
      r('refresh').addEventListener('click', function () { cargar(false); });
    },
    mostrar: function () { cargar(false); iniciarRefresco(); },
    ocultar: detenerRefresco,
    salir: function () { detenerRefresco(); datos = null; mes = ''; semana = ''; abierto = null; errorPago = null; }
  });
})();
