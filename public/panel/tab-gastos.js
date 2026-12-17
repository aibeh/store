/* Pestaña GASTOS (solo administración): se carga un gasto y queda anotado en el
   Libro Diario, en la sección de gastos de la semana elegida.
   Si el gasto quedó "en cuenta" en un lugar (se saca ahora y se paga después), va a
   Pendientes y recién se anota en el Libro Diario cuando se paga, en la semana en que se paga.
   Abajo se ven los de esa semana; los cargados desde acá se pueden borrar. */
(function () {
  var U = Panel.util, el = U.el, plata = U.plata;

  var raiz, ctx;
  var datos = null, cargando = false, guardando = false, version = 0;
  var mes = '', semana = '';
  var vista = 'gastos';     // gastos / pendientes
  var modo = 'pagado';      // pagado / cuenta (en el formulario)
  var pagando = '';         // lugar que se está por pagar (se pide confirmar)

  var ESQUELETO =
    '<div class="barra-estado"><span class="txt" data-r="estado">Cargando…</span>' +
      '<button class="btn-claro" type="button" data-r="refresh">Actualizar</button></div>' +
    '<div class="banner" data-r="banner" hidden role="alert"></div>' +
    '<div data-r="contenido" hidden>' +
      '<div class="seg" data-r="vistas"></div>' +
      '<div data-r="vista-gastos">' +
        '<form class="ficha" data-r="form" autocomplete="off">' +
          '<h2>Nuevo gasto</h2>' +
          '<div class="seg" data-r="modo"></div>' +
          '<label>Categoría<select data-r="categoria" required></select></label>' +
          '<label data-r="lugar-campo" hidden>Lugar (dónde quedó la cuenta)' +
            '<input data-r="lugar" type="text" maxlength="60" list="gastos-lugares" placeholder="Ej: Verdulería Pepe">' +
            '<datalist id="gastos-lugares" data-r="lugares"></datalist></label>' +
          '<label>Detalle<input data-r="detalle" type="text" maxlength="150" placeholder="Ej: Pollo 10 kg" required></label>' +
          '<label>Importe<input data-r="importe" type="text" inputmode="decimal" placeholder="Ej: 45000" required></label>' +
          '<p class="vista-previa" data-r="previa" aria-live="polite"></p>' +
          '<div class="dos" data-r="cuando">' +
            '<label>Mes<select data-r="mes"></select></label>' +
            '<label>Semana<select data-r="semana"></select></label>' +
          '</div>' +
          '<p class="aviso-chico" data-r="nota-cuenta" hidden>No va al Libro Diario todavía: se anota cuando lo pagues.</p>' +
          '<button class="primary" type="submit" data-r="guardar">Guardar gasto</button>' +
          '<p class="msg" data-r="msg" role="status"></p>' +
        '</form>' +
        '<div class="total"><span data-r="titulo"></span><b data-r="suma">$0</b></div>' +
        '<div data-r="lista"></div>' +
      '</div>' +
      '<div data-r="vista-pend" hidden>' +
        '<div class="total"><span>Debés en total</span><b data-r="deuda">$0</b></div>' +
        '<p class="msg" data-r="msg-pend" role="status"></p>' +
        '<div data-r="pendientes"></div>' +
        '<div data-r="pagados"></div>' +
      '</div>' +
    '</div>';

  function r(n) { return raiz.querySelector('[data-r="' + n + '"]'); }

  // "45.000" -> 45000 · "1500,50" -> 1500.5 · lo que no se entiende -> NaN
  function numero(texto) {
    var t = String(texto).replace(/[$\s]/g, '');
    if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) t = t.replace(/\./g, '');
    else if (!/^\d+([.,]\d{1,2})?$/.test(t)) return NaN;
    return Number(t.replace(',', '.'));
  }

  function opciones(select, valores, elegido, texto) {
    select.textContent = '';
    valores.forEach(function (v) {
      var o = el('option', '', texto ? texto(v) : String(v));
      o.value = v;
      select.appendChild(o);
    });
    if (elegido !== undefined) select.value = elegido;
  }

  function aviso(texto, clase) {
    ['msg', 'msg-pend'].forEach(function (n) {
      var m = r(n);
      m.textContent = texto;
      m.className = 'msg' + (clase ? ' ' + clase : '');
    });
  }

  function previa() {
    var t = r('importe').value.trim(), n = numero(t);
    r('previa').textContent = !t ? '' : (n > 0 ? (modo === 'cuenta' ? 'Queda pendiente ' : 'Se anota ') + plata(n) : 'Escribí solo el número. Ej: 45000');
  }

  function corta(iso) { return iso ? Number(iso.slice(8, 10)) + '/' + Number(iso.slice(5, 7)) : ''; }

  function segmento(contenedor, opcionesSeg, actual, alElegir) {
    contenedor.textContent = '';
    opcionesSeg.forEach(function (o) {
      var b = el('button', '', o[1]);
      b.type = 'button';
      b.setAttribute('aria-pressed', actual === o[0] ? 'true' : 'false');
      b.addEventListener('click', function () { alElegir(o[0]); });
      contenedor.appendChild(b);
    });
  }

  function boton(clase, texto, alTocar) {
    var b = el('button', clase, texto);
    b.type = 'button';
    b.disabled = guardando;
    b.addEventListener('click', alTocar);
    return b;
  }

  function elegirModo(nuevo) {
    modo = nuevo;
    render();
    previa();
  }

  function pintarFormulario() {
    var cuenta = modo === 'cuenta';
    segmento(r('modo'), [['pagado', '✅ Ya lo pagué'], ['cuenta', '🕒 Lo dejé en cuenta']], modo, elegirModo);
    r('lugar-campo').hidden = !cuenta;
    r('cuando').hidden = cuenta;
    r('nota-cuenta').hidden = !cuenta;
    r('guardar').textContent = cuenta ? 'Guardar en pendientes' : 'Guardar gasto';
    opciones(r('lugares'), datos.pend.lugares, undefined);
  }

  function pintarGastos() {
    var categoria = r('categoria').value;
    opciones(r('categoria'), [''].concat(datos.categorias), categoria, function (c) { return c || 'Elegí una…'; });
    opciones(r('mes'), datos.meses, datos.mes);
    opciones(r('semana'), datos.semanas, datos.semana, function (s) { return 'Semana ' + s; });
    r('titulo').textContent = 'Gastos de ' + datos.mes + ' · Semana ' + datos.semana;
    r('suma').textContent = plata(datos.gastos.reduce(function (s, g) { return s + g.monto; }, 0));

    var lista = r('lista');
    lista.textContent = '';
    if (!datos.gastos.length) lista.appendChild(el('div', 'vacio', 'Todavía no hay gastos en esta semana.'));
    datos.gastos.slice().reverse().forEach(function (g) {
      var item = el('article', 'gasto');
      var texto = el('div', 'que');
      texto.appendChild(el('b', '', g.descripcion || g.categoria));
      texto.appendChild(el('span', '', g.categoria));
      item.appendChild(texto);
      item.appendChild(el('div', 'monto', plata(g.monto)));
      if (g.borrar) {
        var b = el('button', 'borrar', 'Borrar');
        b.type = 'button';
        b.disabled = guardando;
        b.addEventListener('click', function () {
          if (!window.confirm('¿Borrar "' + g.descripcion + '" por ' + plata(g.monto) + '?')) return;
          enviar({ accion: 'borrar', fila: g.fila, monto: g.monto, descripcion: g.descripcion });
        });
        item.appendChild(b);
      } else if (g.origen === 'pendiente') {
        item.appendChild(el('small', '', 'Salió de Pendientes: se deshace desde ahí.'));
      } else if (g.pago) {
        item.appendChild(el('small', '', 'Pago de personal: se deshace desde Horarios.'));
      }
      lista.appendChild(item);
    });
  }

  // Los pendientes, agrupados por lugar, cada uno con su botón de pagar el total.
  function pintarPendientes() {
    var pend = datos.pend;
    r('deuda').textContent = plata(pend.pendientes.reduce(function (s, x) { return s + x.monto; }, 0));
    var caja = r('pendientes');
    caja.textContent = '';
    if (!pend.pendientes.length) {
      caja.appendChild(el('div', 'vacio', 'No debés nada. Lo que dejes en cuenta aparece acá.'));
    }
    var porLugar = {}, orden = [];
    pend.pendientes.forEach(function (x) {
      if (!porLugar[x.lugar]) { porLugar[x.lugar] = []; orden.push(x.lugar); }
      porLugar[x.lugar].push(x);
    });
    orden.forEach(function (lugar) {
      var items = porLugar[lugar];
      var total = items.reduce(function (s, x) { return s + x.monto; }, 0);
      var tarjeta = el('section', 'lugar');
      var cab = el('div', 'cab-lugar');
      cab.appendChild(el('h3', '', lugar));
      cab.appendChild(el('b', 'monto', plata(total)));
      tarjeta.appendChild(cab);
      items.forEach(function (x) {
        var fila = el('div', 'item-pend');
        var que = el('div', 'que');
        que.appendChild(el('b', '', x.detalle));
        que.appendChild(el('span', '', x.categoria + ' · sacado el ' + corta(x.sacado)));
        fila.appendChild(que);
        fila.appendChild(el('div', 'monto', plata(x.monto)));
        var deLaSemana = x.lugar.indexOf('Personal · ') === 0;
        var b = el('button', 'borrar', deLaSemana ? 'Reabrir semana' : 'Borrar');
        b.type = 'button';
        b.disabled = guardando;
        b.addEventListener('click', function () {
          var pregunta = deLaSemana
            ? '¿Reabrir la semana de ' + x.lugar.slice(11) + '? Se borra la deuda de ' + plata(x.monto) + ' y las horas vuelven a quedar sin cerrar.'
            : '¿Borrar "' + x.detalle + '" de ' + x.lugar + ' por ' + plata(x.monto) + '? No se anotó en el Libro Diario.';
          if (!window.confirm(pregunta)) return;
          enviar({ accion: 'pendiente_borrar', id: x.id });
        });
        fila.appendChild(b);
        tarjeta.appendChild(fila);
      });

      if (pagando === lugar) {
        var conf = el('div', 'confirmar');
        conf.appendChild(el('p', '', 'Vas a pagar ' + plata(total) + ' a ' + lugar + '. Se anota en el Libro Diario en:'));
        var dos = el('div', 'dos');
        var lm = el('label', '', 'Mes'), sm = el('select');
        lm.appendChild(sm);
        var ls = el('label', '', 'Semana'), ss = el('select');
        ls.appendChild(ss);
        opciones(sm, datos.meses, datos.mes);
        opciones(ss, datos.semanas, datos.semana, function (s) { return 'Semana ' + s; });
        sm.addEventListener('change', function () { mes = sm.value; semana = ''; cargar(); });
        ss.addEventListener('change', function () { semana = ss.value; });
        dos.appendChild(lm);
        dos.appendChild(ls);
        conf.appendChild(dos);
        var ok = el('button', 'primary', 'Confirmar pago de ' + plata(total));
        ok.type = 'button';
        ok.disabled = guardando;
        ok.addEventListener('click', function () {
          enviar({ accion: 'pendiente_pagar', ids: items.map(function (x) { return x.id; }), total: total, semana: Number(ss.value), mes: sm.value }, function () { pagando = ''; });
        });
        conf.appendChild(ok);
        conf.appendChild(boton('texto', 'Cancelar', function () { pagando = ''; render(); }));
        tarjeta.appendChild(conf);
      } else {
        var pagar = el('button', 'primary', 'Pagar todo · ' + plata(total));
        pagar.type = 'button';
        pagar.disabled = guardando;
        pagar.addEventListener('click', function () { pagando = lugar; render(); });
        tarjeta.appendChild(pagar);
      }
      caja.appendChild(tarjeta);
    });

    // Pagados en los últimos 30 días, agrupados por pago, para poder deshacer.
    var recientes = r('pagados');
    recientes.textContent = '';
    var grupos = {}, ordenGrupos = [];
    pend.pagados.forEach(function (x) {
      if (!grupos[x.pagoId]) { grupos[x.pagoId] = []; ordenGrupos.push(x.pagoId); }
      grupos[x.pagoId].push(x);
    });
    if (ordenGrupos.length) {
      var det = el('details', 'pagados-det');
      det.appendChild(el('summary', '', '✅ Pagados (últimos 30 días)'));
      ordenGrupos.forEach(function (id) {
        var g = grupos[id];
        var total = g.reduce(function (s, x) { return s + x.monto; }, 0);
        var lugares = g.map(function (x) { return x.lugar; }).filter(function (l, i, a) { return a.indexOf(l) === i; }).join(', ');
        var fila = el('div', 'item-pend');
        var que = el('div', 'que');
        que.appendChild(el('b', '', lugares));
        que.appendChild(el('span', '', 'Pagado el ' + corta(g[0].pagadoEl) + ' · ' + g.length + (g.length === 1 ? ' gasto' : ' gastos') + ' · ' + g[0].mes + ', Semana ' + g[0].semana));
        fila.appendChild(que);
        fila.appendChild(el('div', 'monto', plata(total)));
        fila.appendChild(boton('borrar', 'Deshacer', function () {
          if (!window.confirm('¿Deshacer el pago de ' + plata(total) + ' a ' + lugares + '? Vuelve a pendientes y sale del Libro Diario.')) return;
          enviar({ accion: 'pendiente_deshacer', pagoId: id });
        }));
        det.appendChild(fila);
      });
      recientes.appendChild(det);
    }
  }

  function render() {
    mes = datos.mes; semana = String(datos.semana);
    if (pagando && !datos.pend.pendientes.some(function (x) { return x.lugar === pagando; })) pagando = '';
    r('estado').textContent = 'Actualizado ' + datos.actualizado;
    var cuantos = datos.pend.pendientes.length;
    segmento(r('vistas'), [['gastos', '💸 Gastos'], ['pendientes', '🕒 Pendientes' + (cuantos ? ' (' + cuantos + ')' : '')]], vista, function (v) { vista = v; render(); });
    r('vista-gastos').hidden = vista !== 'gastos';
    r('vista-pend').hidden = vista !== 'pendientes';
    pintarFormulario();
    pintarGastos();
    pintarPendientes();
    r('contenido').hidden = false;
    r('banner').hidden = true;
  }

  function enviar(cuerpo, alTerminar) {
    if (guardando) return;
    guardando = true;
    version++;
    r('guardar').disabled = true;
    aviso('Guardando…');
    // El mes y la semana de pagar pendientes los elige el botón de confirmar.
    if (cuerpo.mes === undefined) { cuerpo.mes = mes; cuerpo.semana = Number(semana); }
    ctx.api('/api/panel/gastos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo)
    }).then(function (res) {
      guardando = false;
      version++;
      r('guardar').disabled = false;
      datos = res.datos;
      if (alTerminar) alTerminar();
      render();
      aviso('✅ ' + res.mensaje, 'ok');
    }).catch(function (e) {
      guardando = false;
      r('guardar').disabled = false;
      if (!e.vencida) { aviso('⚠️ ' + (e.message || 'Sin conexión. Probá de nuevo.'), 'err'); if (datos) render(); }
    });
  }

  function cargar() {
    if (cargando) return;
    cargando = true;
    var alEmpezar = version, pedido = mes + '|' + semana;
    r('refresh').disabled = true;
    ctx.api('/api/panel/gastos?mes=' + encodeURIComponent(mes) + '&semana=' + encodeURIComponent(semana))
      .then(function (d) {
        if (alEmpezar === version && pedido === mes + '|' + semana) { datos = d; render(); }
      })
      .catch(function (e) {
        if (e.vencida) return;
        r('banner').textContent = e.message || 'Sin conexión';
        r('banner').hidden = false;
        if (!datos) r('estado').textContent = 'Sin datos';
      })
      .then(function () {
        cargando = false;
        r('refresh').disabled = false;
        // Si mientras tanto se eligió otra semana, se pide esa.
        if (datos && pedido !== mes + '|' + semana) cargar();
      });
  }

  Panel.registrar({
    id: 'gastos', titulo: 'Gastos', icono: '💸', roles: ['admin'],
    montar: function (contenedor, c) {
      raiz = contenedor; ctx = c;
      raiz.classList.add('t-gastos');
      raiz.innerHTML = ESQUELETO;
      r('refresh').addEventListener('click', cargar);
      r('importe').addEventListener('input', previa);
      r('mes').addEventListener('change', function () { mes = r('mes').value; semana = ''; cargar(); });
      r('semana').addEventListener('change', function () { semana = r('semana').value; cargar(); });
      r('form').addEventListener('submit', function (e) {
        e.preventDefault();
        var categoria = r('categoria').value, detalle = r('detalle').value.trim(), monto = numero(r('importe').value);
        var lugar = r('lugar').value.trim();
        if (!categoria) return aviso('⚠️ Elegí la categoría.', 'err');
        if (modo === 'cuenta' && !lugar) return aviso('⚠️ Escribí en qué lugar quedó la cuenta.', 'err');
        if (!detalle) return aviso('⚠️ Escribí el detalle.', 'err');
        if (!(monto > 0)) return aviso('⚠️ Revisá el importe: solo el número, por ejemplo 45000.', 'err');
        enviar({ accion: modo === 'cuenta' ? 'pendiente_agregar' : 'agregar', categoria: categoria, descripcion: detalle, monto: monto, lugar: lugar }, function () {
          r('detalle').value = ''; r('importe').value = ''; previa();
        });
      });
    },
    mostrar: cargar,
    salir: function () { datos = null; mes = ''; semana = ''; guardando = false; pagando = ''; vista = 'gastos'; modo = 'pagado'; }
  });
})();
