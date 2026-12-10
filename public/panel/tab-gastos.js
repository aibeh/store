/* Pestaña GASTOS (solo administración): se carga un gasto y queda anotado en el
   Libro Diario, en la sección de gastos de la semana elegida.
   Abajo se ven los de esa semana; los cargados desde acá se pueden borrar. */
(function () {
  var U = Panel.util, el = U.el, plata = U.plata;

  var raiz, ctx;
  var datos = null, cargando = false, guardando = false, version = 0;
  var mes = '', semana = '';

  var ESQUELETO =
    '<div class="barra-estado"><span class="txt" data-r="estado">Cargando…</span>' +
      '<button class="btn-claro" type="button" data-r="refresh">Actualizar</button></div>' +
    '<div class="banner" data-r="banner" hidden role="alert"></div>' +
    '<div data-r="contenido" hidden>' +
      '<form class="ficha" data-r="form" autocomplete="off">' +
        '<h2>Nuevo gasto</h2>' +
        '<label>Categoría<select data-r="categoria" required></select></label>' +
        '<label>Detalle<input data-r="detalle" type="text" maxlength="150" placeholder="Ej: Pollo 10 kg" required></label>' +
        '<label>Importe<input data-r="importe" type="text" inputmode="decimal" placeholder="Ej: 45000" required></label>' +
        '<p class="vista-previa" data-r="previa" aria-live="polite"></p>' +
        '<div class="dos">' +
          '<label>Mes<select data-r="mes"></select></label>' +
          '<label>Semana<select data-r="semana"></select></label>' +
        '</div>' +
        '<button class="primary" type="submit" data-r="guardar">Guardar gasto</button>' +
        '<p class="msg" data-r="msg" role="status"></p>' +
      '</form>' +
      '<div class="total"><span data-r="titulo"></span><b data-r="suma">$0</b></div>' +
      '<div data-r="lista"></div>' +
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
    var m = r('msg');
    m.textContent = texto;
    m.className = 'msg' + (clase ? ' ' + clase : '');
  }

  function previa() {
    var t = r('importe').value.trim(), n = numero(t);
    r('previa').textContent = !t ? '' : (n > 0 ? 'Se anota ' + plata(n) : 'Escribí solo el número. Ej: 45000');
  }

  function render() {
    mes = datos.mes; semana = String(datos.semana);
    var categoria = r('categoria').value;
    opciones(r('categoria'), [''].concat(datos.categorias), categoria, function (c) { return c || 'Elegí una…'; });
    opciones(r('mes'), datos.meses, datos.mes);
    opciones(r('semana'), datos.semanas, datos.semana, function (s) { return 'Semana ' + s; });
    r('estado').textContent = 'Actualizado ' + datos.actualizado;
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
      } else if (g.pago) {
        item.appendChild(el('small', '', 'Pago de personal: se deshace desde Horarios.'));
      }
      lista.appendChild(item);
    });

    r('contenido').hidden = false;
    r('banner').hidden = true;
  }

  function enviar(cuerpo, alTerminar) {
    if (guardando) return;
    guardando = true;
    version++;
    r('guardar').disabled = true;
    aviso('Guardando en el Libro Diario…');
    cuerpo.mes = mes;
    cuerpo.semana = Number(semana);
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
      if (!e.vencida) aviso('⚠️ ' + (e.message || 'Sin conexión. Probá de nuevo.'), 'err');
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
        if (!categoria) return aviso('⚠️ Elegí la categoría.', 'err');
        if (!detalle) return aviso('⚠️ Escribí el detalle.', 'err');
        if (!(monto > 0)) return aviso('⚠️ Revisá el importe: solo el número, por ejemplo 45000.', 'err');
        enviar({ accion: 'agregar', categoria: categoria, descripcion: detalle, monto: monto }, function () {
          r('detalle').value = ''; r('importe').value = ''; previa();
        });
      });
    },
    mostrar: cargar,
    salir: function () { datos = null; mes = ''; semana = ''; guardando = false; }
  });
})();
