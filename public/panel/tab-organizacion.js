/* Pestaña ORGANIZACIÓN: qué llevó cada preparación (cocina y administración),
   buscador del historial para calcular la próxima, y precios/costos (solo administración). */
(function () {
  var U = Panel.util, el = U.el, fmt = U.fmt, plata = U.plata, sinTildes = U.sinTildes;
  var UNIDADES = ['kg', 'g', 'cajones', 'bolsas', 'unidades', 'litros', 'paquetes', 'atados', 'maples', 'latas'];
  var UNA = { kg: 'kg', g: 'g', cajones: 'cajón', bolsas: 'bolsa', unidades: 'unidad', litros: 'litro', paquetes: 'paquete', atados: 'atado', maples: 'maple', latas: 'lata' };
  var ALCANZO = ['Sobró', 'Justo', 'Faltó'];

  var raiz, ctx;
  var datos = null, menu = null, errorMenu = '', vista = 'semana', cargando = false;
  var edicion = null;            // el formulario abierto (se conserva aunque se actualicen los datos)
  var preciosEscritos = {}, avisoPrecio = {};

  var ESQUELETO =
    '<div class="barra-estado"><span class="txt" data-r="estado">Cargando…</span>' +
      '<button class="btn-claro" type="button" data-r="refresh">Actualizar</button></div>' +
    '<div class="banner" data-r="banner" hidden role="alert"></div>' +
    '<div data-r="contenido" hidden>' +
      '<div class="vistas" role="group" aria-label="Qué ver">' +
        '<button type="button" data-r="v-semana">📝 Esta semana</button>' +
        '<button type="button" data-r="v-buscar">🔎 Buscar</button>' +
        '<button type="button" data-r="v-precios" hidden>💲 Precios</button>' +
      '</div>' +
      '<div data-r="filtros" hidden>' +
        '<input class="buscar" data-r="buscar" type="search" placeholder="Buscar ingrediente o plato (ej: papa)" aria-label="Buscar ingrediente o plato" autocomplete="off">' +
        '<label class="para">¿Para cuántas viandas? <input data-r="cuantas" type="text" inputmode="numeric" placeholder="Ej: 60" autocomplete="off"></label>' +
      '</div>' +
      '<div data-r="lista"></div>' +
    '</div>' +
    '<datalist id="orga-ingredientes" data-r="sugerencias"></datalist>';

  function r(n) { return raiz.querySelector('[data-r="' + n + '"]'); }

  // "Papas" y "papa" son lo mismo.
  function clave(t) {
    return sinTildes(String(t || '')).toLowerCase().replace(/[.]/g, ' ').replace(/\s+/g, ' ').trim()
      .split(' ').map(function (w) { return w.length > 3 ? w.replace(/s$/, '') : w; }).join(' ');
  }
  function num(n) { return n.toLocaleString('es-AR', { maximumFractionDigits: n < 1 ? 2 : 1 }); }
  function conUnidad(n, u) { return num(n) + ' ' + (num(n) === '1' ? UNA[u] || u : u); }
  function leerNumero(t) {
    var n = Number(String(t || '').trim().replace(',', '.'));
    return isFinite(n) ? n : NaN;
  }

  function precioDe(item) {
    var p = datos.precios.filter(function (x) { return clave(x.ingrediente) === clave(item.ingrediente) && x.unidad === item.unidad; })[0];
    return p ? p.precio : 0;
  }
  function costo(items) {
    var total = 0, faltan = [];
    items.forEach(function (x) {
      var p = precioDe(x);
      if (p) total += p * x.cantidad; else faltan.push(x.ingrediente);
    });
    return { total: total, faltan: faltan };
  }

  function boton(clase, texto, alTocar) {
    var b = el('button', clase, texto);
    b.type = 'button';
    b.addEventListener('click', alTocar);
    return b;
  }

  // Lo que se anotó esta semana para un plato, y la vez anterior que se hizo.
  function deEstaSemana(plato) {
    return datos.registros.filter(function (g) {
      return g.mes === menu.mes && g.semana === menu.semana && clave(g.plato) === clave(plato) && Date.now() / 1000 - g.id < 180 * 86400;
    })[0];
  }
  function vezAnterior(plato, actual) {
    return datos.registros.filter(function (g) { return g !== actual && clave(g.plato) === clave(plato); })[0];
  }

  function listaItems(g, paraCuantas, buscado) {
    var ul = el('ul', 'items');
    g.items.forEach(function (x) {
      var li = el('li', buscado && clave(x.ingrediente).indexOf(buscado) >= 0 ? 'hallado' : '');
      var linea = el('div', 'linea');
      linea.appendChild(el('span', 'ing', x.ingrediente));
      linea.appendChild(el('b', '', conUnidad(x.cantidad, x.unidad)));
      if (x.resultado) linea.appendChild(el('span', 'alc ' + (x.resultado === 'Faltó' ? 'falto' : x.resultado === 'Sobró' ? 'sobro' : 'justo'), x.resultado));
      li.appendChild(linea);
      if (paraCuantas && g.viandas) {
        li.appendChild(el('div', 'calc', 'Para ' + fmt(paraCuantas) + ' viandas: aprox. ' + conUnidad(x.cantidad * paraCuantas / g.viandas, x.unidad)));
      }
      ul.appendChild(li);
    });
    return ul;
  }

  function lineaCosto(g, paraCuantas) {
    var c = costo(g.items);
    var caja = el('div', 'costo');
    if (c.total) {
      var porVianda = g.viandas ? c.total / g.viandas : 0;
      caja.appendChild(el('b', '', 'Costo: ' + plata(Math.round(c.total)) + (porVianda ? ' · ' + plata(Math.round(porVianda)) + ' por vianda' : '')));
      if (paraCuantas && porVianda) caja.appendChild(el('span', '', 'Para ' + fmt(paraCuantas) + ': aprox. ' + plata(Math.round(porVianda * paraCuantas))));
    }
    if (c.faltan.length) caja.appendChild(el('span', 'faltan', (c.total ? 'Sin contar: ' : 'Falta el precio de: ') + c.faltan.join(', ')));
    return caja;
  }

  // ── Formulario ──
  function filaVacia() { return { ingrediente: '', cantidad: '', unidad: 'kg', resultado: '' }; }

  function abrirFormulario(id, base) {
    var g = base.registro, items;
    if (g) {
      items = g.items.map(function (x) { return { ingrediente: x.ingrediente, cantidad: String(x.cantidad).replace('.', ','), unidad: x.unidad, resultado: x.resultado }; });
    } else if (base.anterior) {
      // Vienen los mismos ingredientes que la última vez: solo hay que poner cantidades.
      items = base.anterior.items.map(function (x) { return { ingrediente: x.ingrediente, cantidad: '', unidad: x.unidad, resultado: '' }; });
    } else {
      items = [filaVacia()];
    }
    edicion = {
      id: id, mes: base.mes, semana: base.semana, plato: base.plato,
      viandas: String(g ? g.viandas : base.viandas || ''), reemplaza: g ? g.id : 0,
      items: items, error: '', guardando: false
    };
    renderLista();
  }

  function campo(valor, atributos, alEscribir) {
    var i = el('input');
    i.type = 'text';
    i.autocomplete = 'off';
    Object.keys(atributos).forEach(function (k) { i.setAttribute(k, atributos[k]); });
    i.value = valor;
    i.addEventListener('input', function () { alEscribir(i.value, i); });
    return i;
  }

  function formulario() {
    var e = edicion;
    var f = el('div', 'formu');

    var v = el('label', 'viandas-campo', '¿Cuántas viandas salieron? ');
    v.appendChild(campo(e.viandas, { inputmode: 'numeric', 'aria-label': 'Viandas' }, function (t) { e.viandas = t; }));
    f.appendChild(v);

    e.items.forEach(function (x, i) {
      var fila = el('div', 'fila');
      var arriba = el('div', 'arriba');
      var sel = el('select');
      sel.setAttribute('aria-label', 'Medida');
      UNIDADES.forEach(function (u) { var o = el('option', '', u); o.value = u; sel.appendChild(o); });
      sel.value = x.unidad;
      sel.addEventListener('change', function () { x.unidad = sel.value; });

      arriba.appendChild(campo(x.ingrediente, { placeholder: 'Ingrediente (ej: Papa)', list: 'orga-ingredientes', 'aria-label': 'Ingrediente', class: 'nombre' }, function (t) {
        x.ingrediente = t;
        // Si ya se usó antes, se propone la misma medida.
        var antes = null;
        datos.registros.some(function (g) {
          antes = g.items.filter(function (y) { return clave(y.ingrediente) === clave(t); })[0];
          return !!antes;
        });
        if (antes && !x.cantidad) { x.unidad = antes.unidad; sel.value = antes.unidad; }
      }));
      arriba.appendChild(campo(x.cantidad, { placeholder: 'Cant.', inputmode: 'decimal', 'aria-label': 'Cantidad', class: 'cant' }, function (t) { x.cantidad = t; }));
      arriba.appendChild(sel);
      fila.appendChild(arriba);

      var abajo = el('div', 'abajo');
      ALCANZO.forEach(function (a) {
        var b = boton('op' + (x.resultado === a ? ' on ' + (a === 'Faltó' ? 'falto' : a === 'Sobró' ? 'sobro' : 'justo') : ''), a, function () {
          x.resultado = x.resultado === a ? '' : a;
          renderLista();
        });
        b.setAttribute('aria-pressed', x.resultado === a ? 'true' : 'false');
        abajo.appendChild(b);
      });
      abajo.appendChild(boton('quitar', 'Quitar', function () { e.items.splice(i, 1); renderLista(); }));
      fila.appendChild(abajo);
      f.appendChild(fila);
    });

    f.appendChild(boton('agregar', '+ Agregar ingrediente', function () { e.items.push(filaVacia()); renderLista(); }));
    if (e.error) {
      var aviso = el('div', 'error', '⚠️ ' + e.error);
      aviso.setAttribute('role', 'alert');
      f.appendChild(aviso);
    }
    var guardarBtn = boton('primary', e.guardando ? 'Guardando…' : 'Guardar', guardar);
    guardarBtn.disabled = e.guardando;
    f.appendChild(guardarBtn);
    var cancelar = boton('cancelar', 'Cancelar', function () { edicion = null; renderLista(); });
    cancelar.disabled = e.guardando;
    f.appendChild(cancelar);
    return f;
  }

  function guardar() {
    var e = edicion;
    if (!e || e.guardando) return;
    function mal(texto) { e.error = texto; renderLista(); }

    var llenas = e.items.filter(function (x) { return x.ingrediente.trim() || x.cantidad.trim(); });
    var viandas = leerNumero(e.viandas);
    if (!(viandas > 0)) return mal('Poné cuántas viandas salieron.');
    for (var i = 0; i < llenas.length; i++) {
      if (!llenas[i].ingrediente.trim()) return mal('Falta el nombre de un ingrediente.');
      if (!(leerNumero(llenas[i].cantidad) > 0)) return mal('Falta la cantidad de ' + llenas[i].ingrediente.trim() + '.');
    }
    if (!llenas.length) {
      if (!e.reemplaza) return mal('Agregá al menos un ingrediente.');
      if (!window.confirm('¿Borrar lo anotado de "' + e.plato + '"?')) return;
    }

    e.guardando = true;
    e.error = '';
    renderLista();
    ctx.api('/api/panel/organizacion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accion: 'guardar', mes: e.mes, semana: e.semana, plato: e.plato, viandas: viandas, reemplaza: e.reemplaza,
        items: llenas.map(function (x) { return { ingrediente: x.ingrediente.trim(), cantidad: leerNumero(x.cantidad), unidad: x.unidad, resultado: x.resultado }; })
      })
    }).then(function (d) {
      datos = d;
      if (edicion === e) edicion = null;
      render();
    }).catch(function (err) {
      if (err.vencida) return;
      e.guardando = false;
      mal(err.message || 'Sin conexión. Probá de nuevo.');
    });
  }

  // ── Vistas ──
  function vistaSemana(cont) {
    if (!menu) { cont.appendChild(el('div', 'vacio', errorMenu || 'No se pudo leer el menú de la semana.')); return; }
    if (!menu.menu.length) { cont.appendChild(el('div', 'vacio', 'Todavía no hay menú cargado para esta semana.')); return; }

    cont.appendChild(el('p', 'periodo', menu.mes + ' · Semana ' + menu.semana + ' — anotá lo que llevó cada preparación.'));
    menu.menu.forEach(function (m, i) {
      var id = 'semana|' + i;
      var hecho = deEstaSemana(m.nombre);
      var anterior = vezAnterior(m.nombre, hecho);
      var card = el('article', 'prep' + (hecho ? ' hecho' : ''));
      card.appendChild(el('h3', '', m.nombre));
      card.appendChild(el('p', 'sub', fmt(m.total) + ' viandas pedidas' + (hecho ? ' · ✅ Anotado (' + fmt(hecho.viandas) + ')' : '')));

      if (edicion && edicion.id === id) {
        card.appendChild(formulario());
      } else if (hecho) {
        card.appendChild(listaItems(hecho));
        if (datos.admin) card.appendChild(lineaCosto(hecho));
        card.appendChild(boton('secundario', 'Corregir', function () { abrirFormulario(id, { registro: hecho, mes: hecho.mes, semana: hecho.semana, plato: hecho.plato }); }));
      } else {
        if (anterior && m.total) {
          var ref = el('div', 'referencia');
          ref.appendChild(el('p', '', 'La última vez (' + anterior.mes + ', semana ' + anterior.semana + ') salieron ' + fmt(anterior.viandas) + ' viandas:'));
          ref.appendChild(listaItems(anterior, m.total));
          card.appendChild(ref);
        }
        card.appendChild(boton('anotar', '➕ Anotar lo que llevó', function () {
          abrirFormulario(id, { anterior: anterior, mes: menu.mes, semana: menu.semana, plato: m.nombre, viandas: m.total });
        }));
      }
      cont.appendChild(card);
    });
  }

  function vistaBuscar(cont) {
    var q = clave(r('buscar').value);
    var paraCuantas = Math.round(leerNumero(r('cuantas').value)) || 0;
    var lista = datos.registros.filter(function (g) {
      return !q || clave(g.plato).indexOf(q) >= 0 || g.items.some(function (x) { return clave(x.ingrediente).indexOf(q) >= 0; });
    });

    if (!lista.length) {
      cont.appendChild(el('div', 'vacio', datos.registros.length ? 'No hay ninguna preparación con eso.' : 'Todavía no hay nada guardado. Se va armando a medida que anoten en “Esta semana”.'));
      return;
    }
    cont.appendChild(el('p', 'periodo', lista.length + (lista.length === 1 ? ' preparación' : ' preparaciones') + (lista.length > 30 ? ' (se muestran las 30 más nuevas)' : '')));
    lista.slice(0, 30).forEach(function (g) {
      var id = 'hist|' + g.id + '|' + g.mes + '|' + g.semana + '|' + clave(g.plato);
      var card = el('article', 'prep');
      card.appendChild(el('h3', '', g.plato));
      card.appendChild(el('p', 'sub', g.mes + ', semana ' + g.semana + ' · ' + fmt(g.viandas) + ' viandas' + (g.fecha ? ' · ' + g.fecha : '')));
      if (edicion && edicion.id === id) {
        card.appendChild(formulario());
      } else {
        card.appendChild(listaItems(g, paraCuantas, q));
        if (datos.admin) card.appendChild(lineaCosto(g, paraCuantas));
        card.appendChild(boton('secundario', 'Corregir', function () { abrirFormulario(id, { registro: g, mes: g.mes, semana: g.semana, plato: g.plato }); }));
      }
      cont.appendChild(card);
    });
  }

  function ingredientesUsados() {
    var vistos = {};
    var lista = [];
    function sumar(ingrediente, unidad) {
      var k = clave(ingrediente) + '|' + unidad;
      if (vistos[k]) return;
      vistos[k] = true;
      lista.push({ k: k, ingrediente: ingrediente, unidad: unidad, precio: precioDe({ ingrediente: ingrediente, unidad: unidad }) });
    }
    datos.registros.forEach(function (g) { g.items.forEach(function (x) { sumar(x.ingrediente, x.unidad); }); });
    datos.precios.forEach(function (p) { sumar(p.ingrediente, p.unidad); });
    // Primero los que no tienen precio.
    return lista.sort(function (a, b) { return (!!a.precio - !!b.precio) || a.ingrediente.localeCompare(b.ingrediente, 'es'); });
  }

  function vistaPrecios(cont) {
    var lista = ingredientesUsados();
    if (!lista.length) { cont.appendChild(el('div', 'vacio', 'Cuando anoten ingredientes, aparecen acá para ponerles precio.')); return; }
    cont.appendChild(el('p', 'periodo', 'Poné cuánto sale cada uno. Solo lo ven vos y Agus.'));
    lista.forEach(function (x) {
      var fila = el('div', 'precio' + (x.precio ? '' : ' sin'));
      var nombre = el('div', 'que');
      nombre.appendChild(el('b', '', x.ingrediente));
      nombre.appendChild(el('span', '', 'por ' + (UNA[x.unidad] || x.unidad)));
      fila.appendChild(nombre);
      var valor = preciosEscritos[x.k] !== undefined ? preciosEscritos[x.k] : (x.precio ? String(x.precio) : '');
      fila.appendChild(el('span', 'signo', '$'));
      fila.appendChild(campo(valor, { inputmode: 'decimal', placeholder: '0', 'aria-label': 'Precio de ' + x.ingrediente }, function (t) { preciosEscritos[x.k] = t; }));
      fila.appendChild(boton('secundario', 'Guardar', function () { guardarPrecio(x); }));
      if (avisoPrecio[x.k]) fila.appendChild(el('div', 'aviso', avisoPrecio[x.k]));
      cont.appendChild(fila);
    });
  }

  function guardarPrecio(x) {
    var texto = preciosEscritos[x.k];
    if (texto === undefined) return;
    // "18.000" es dieciocho mil.
    var precio = texto.trim() === '' ? 0 : leerNumero(texto.replace(/\.(?=\d{3}(\D|$))/g, ''));
    if (!(precio >= 0)) { avisoPrecio[x.k] = '⚠️ Escribí solo el número.'; renderLista(); return; }
    avisoPrecio[x.k] = 'Guardando…';
    renderLista();
    ctx.api('/api/panel/organizacion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accion: 'precio', ingrediente: x.ingrediente, unidad: x.unidad, precio: precio })
    }).then(function (d) {
      datos = d;
      delete preciosEscritos[x.k];
      avisoPrecio[x.k] = '✔ Guardado';
      render();
    }).catch(function (err) {
      if (err.vencida) return;
      avisoPrecio[x.k] = '⚠️ ' + (err.message || 'Sin conexión');
      renderLista();
    });
  }

  function renderLista() {
    var cont = r('lista');
    cont.textContent = '';
    if (vista === 'semana') vistaSemana(cont);
    else if (vista === 'buscar') vistaBuscar(cont);
    else vistaPrecios(cont);
  }

  function render() {
    if (!datos.admin && vista === 'precios') vista = 'semana';
    r('v-precios').hidden = !datos.admin;
    ['semana', 'buscar', 'precios'].forEach(function (v) { r('v-' + v).setAttribute('aria-pressed', vista === v ? 'true' : 'false'); });
    r('filtros').hidden = vista !== 'buscar';

    var sug = r('sugerencias');
    sug.textContent = '';
    var vistos = {};
    datos.registros.forEach(function (g) {
      g.items.forEach(function (x) {
        if (vistos[clave(x.ingrediente)]) return;
        vistos[clave(x.ingrediente)] = true;
        var o = el('option');
        o.value = x.ingrediente;
        sug.appendChild(o);
      });
    });

    r('estado').textContent = datos.registros.length + (datos.registros.length === 1 ? ' preparación guardada' : ' preparaciones guardadas');
    r('contenido').hidden = false;
    renderLista();
  }

  function cargar() {
    if (cargando) return;
    cargando = true;
    r('refresh').disabled = true;
    var pedidoMenu = ctx.api('/api/panel/cocina')
      .then(function (m) { menu = m; errorMenu = ''; })
      .catch(function (e) { if (e.vencida) throw e; errorMenu = e.message || 'No se pudo leer el menú.'; });

    Promise.all([ctx.api('/api/panel/organizacion'), pedidoMenu])
      .then(function (res) {
        datos = res[0];
        r('banner').hidden = true;
        // Si alguien está escribiendo, no se le redibuja el formulario.
        if (!raiz.querySelector('.formu')) render();
        r('contenido').hidden = false;
      })
      .catch(function (e) {
        if (e.vencida) return;
        var b = r('banner');
        b.textContent = e.message || 'Sin conexión';
        b.hidden = false;
        if (!datos) r('estado').textContent = 'Sin datos';
      })
      .then(function () { cargando = false; if (raiz) r('refresh').disabled = false; });
  }

  // Lo que se esté anotando se conserva aunque se vaya a buscar y se vuelva.
  function elegirVista(v) { vista = v; avisoPrecio = {}; if (datos) render(); }

  Panel.registrar({
    id: 'organizacion', titulo: 'Organización', icono: '📋', roles: ['admin', 'equipo'],
    montar: function (contenedor, c) {
      raiz = contenedor; ctx = c;
      raiz.classList.add('t-orga');
      raiz.innerHTML = ESQUELETO;
      ['semana', 'buscar', 'precios'].forEach(function (v) { r('v-' + v).addEventListener('click', function () { elegirVista(v); }); });
      r('buscar').addEventListener('input', function () { if (datos) renderLista(); });
      r('cuantas').addEventListener('input', function () { if (datos) renderLista(); });
      r('refresh').addEventListener('click', cargar);
    },
    mostrar: cargar,
    ocultar: function () {},
    salir: function () { datos = null; menu = null; edicion = null; preciosEscritos = {}; avisoPrecio = {}; vista = 'semana'; }
  });
})();
