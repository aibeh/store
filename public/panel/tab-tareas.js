/* Pestaña TAREAS (solo administración): objetivos de la semana, tareas por día con
   orden de trabajo, tareas repetidas y pendientes sin día.
   Vistas: "Día" (tira de la semana + línea de tiempo) y "Semana" (lista de los 7 días).
   Se guarda en la pestaña "Tareas" del Drive. Bauti y Agus entran con el mismo PIN:
   el filtro de arriba muestra lo de cada uno. */
(function () {
  var U = Panel.util, el = U.el;
  var DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
  var DIAS_CORTO = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var PESO = { Alta: 0, Media: 1, Baja: 2 };
  // Cada área tiene su ícono y su color.
  var COLOR_AREA = { '🍳': '#f97316', '📣': '#ec4899', '🛒': '#16a34a', '🚚': '#2563eb', '👥': '#9333ea', '💰': '#ca8a04', '💻': '#0891b2', '🤝': '#e11d48', '📝': '#64748b' };

  var raiz, ctx, fab;
  var datos = null, cargando = false, enCurso = 0;
  var filtro = 'Todos';     // Todos / Bauti / Agus
  var vista = 'dia';        // dia / semana
  var dia = '';             // día que se está mirando (2026-12-10)
  var semana = '';          // lunes de ese día
  var form = null;          // tarea que se está creando o corrigiendo (null = se ve la agenda)
  var mensaje = null;
  var ordenando = false;    // muestra las flechas para acomodar
  var cerrados = {};        // secciones plegadas (se recuerdan en este celular)

  var ESQUELETO =
    '<div class="barra-estado"><span class="txt" data-r="estado">Cargando…</span>' +
      '<button class="btn-claro" type="button" data-r="refresh">Actualizar</button></div>' +
    '<div class="banner" data-r="banner" hidden role="alert"></div>' +
    '<div data-r="contenido"></div>';

  function r(n) { return raiz.querySelector('[data-r="' + n + '"]'); }

  // ── fechas (siempre "2026-12-10") ──
  function aDia(iso) { return new Date(iso + 'T00:00:00Z'); }
  function sumar(iso, dias) { var d = aDia(iso); d.setUTCDate(d.getUTCDate() + dias); return d.toISOString().slice(0, 10); }
  function lunes(iso) { return sumar(iso, -((aDia(iso).getUTCDay() + 6) % 7)); }
  function corta(iso) { var d = aDia(iso); return d.getUTCDate() + '/' + (d.getUTCMonth() + 1); }
  function conDia(iso) { return DIAS_CORTO[aDia(iso).getUTCDay()] + ' ' + corta(iso); }
  function nombreDia(iso) { return DIAS[(aDia(iso).getUTCDay() + 6) % 7]; }

  function boton(clase, texto, alTocar) {
    var b = el('button', clase, texto);
    b.type = 'button';
    b.addEventListener('click', alTocar);
    return b;
  }

  function icono(area) { return Array.from(area || '')[0] || '•'; }
  function color(area) { return COLOR_AREA[icono(area)] || '#64748b'; }

  function leerCerrados() {
    try { cerrados = JSON.parse(U.leer('tareas_cerrados') || '{}') || {}; } catch (e) { cerrados = {}; }
  }
  function alternar(clave) {
    if (cerrados[clave]) delete cerrados[clave]; else cerrados[clave] = 1;
    // Solo se recuerdan los días cercanos; las secciones fijas siempre.
    var limite = sumar(datos.hoy, -30);
    Object.keys(cerrados).forEach(function (k) { if (/^\d{4}-/.test(k) && k < limite) delete cerrados[k]; });
    U.guardar('tareas_cerrados', JSON.stringify(cerrados));
  }

  // Título que se toca para abrir o cerrar. "resumen" es el texto chico de la derecha.
  function cabecera(clave, titulo, resumen, mas) {
    var cab = el('div', 'cab-dia');
    var b = el('button', 'plegar');
    b.type = 'button';
    b.setAttribute('aria-expanded', cerrados[clave] ? 'false' : 'true');
    b.appendChild(el('span', 'flechita', cerrados[clave] ? '▸' : '▾'));
    b.appendChild(el('h2', '', titulo));
    if (resumen) b.appendChild(el('span', 'resumen', resumen));
    b.addEventListener('click', function () { alternar(clave); render(); });
    cab.appendChild(b);
    if (mas) cab.appendChild(mas);
    return cab;
  }

  function visible(t) { return filtro === 'Todos' || t.resp === filtro || t.resp === 'Los dos'; }

  // Lo que se ve en cada semana: tareas con día en esa semana y las repetidas (una por semana).
  function instancias(lun) {
    var salida = [];
    datos.items.forEach(function (t) {
      if (!visible(t)) return;
      if (t.tipo === 'tarea' && t.fecha && t.fecha >= lun && t.fecha <= sumar(lun, 6)) {
        salida.push({ t: t, fecha: t.fecha, hecho: t.hecho });
      } else if (t.tipo === 'repetida' && lunes(t.creada || datos.hoy) <= lun) {
        salida.push({ t: t, fecha: sumar(lun, t.dia - 1), hecho: t.hechas.indexOf(lun) >= 0 });
      }
    });
    return salida;
  }

  // Orden de trabajo: primero lo pendiente. Lo que ya se acomodó va según su número;
  // lo nuevo va después, de más a menos prioridad.
  function ordenar(lista) {
    return lista.slice().sort(function (a, b) {
      return ((a.hecho ? 1 : 0) - (b.hecho ? 1 : 0)) ||
        ((a.t.orden || 1e9) - (b.t.orden || 1e9)) ||
        (PESO[a.t.prioridad] - PESO[b.t.prioridad]);
    });
  }

  // Sube o baja una tarea entre las pendientes de su lista y guarda el orden.
  function mover(lista, i, delta) {
    var pend = lista.filter(function (x) { return !x.hecho; });
    var j = i + delta;
    if (j < 0 || j >= pend.length) return;
    var tmp = pend[i]; pend[i] = pend[j]; pend[j] = tmp;
    var ids = pend.concat(lista.filter(function (x) { return x.hecho; })).map(function (x) { return x.t.id; });
    ids.forEach(function (id, n) {
      datos.items.forEach(function (t) { if (t.id === id) t.orden = n + 1; });
    });
    render();
    enviar({ accion: 'orden', ids: ids }, null, true);
  }

  function flechas(lista, i) {
    var pend = lista.filter(function (x) { return !x.hecho; });
    var caja = el('div', 'orden-btns');
    var sube = boton('', '▲', function () { mover(lista, i, -1); });
    var baja = boton('', '▼', function () { mover(lista, i, 1); });
    sube.disabled = i === 0;
    baja.disabled = i >= pend.length - 1;
    sube.setAttribute('aria-label', 'Subir');
    baja.setAttribute('aria-label', 'Bajar');
    caja.appendChild(sube);
    caja.appendChild(baja);
    return caja;
  }

  function chipsDe(t, atrasada, fecha) {
    var chips = el('div', 'chips');
    if (t.tipo === 'repetida') chips.appendChild(el('span', 'chip rep', '🔁 Cada ' + DIAS[t.dia - 1]));
    if (atrasada) chips.appendChild(el('span', 'chip mal', 'Era del ' + conDia(fecha)));
    if (t.prioridad === 'Alta') chips.appendChild(el('span', 'chip alta', '● Alta'));
    if (t.prioridad === 'Baja') chips.appendChild(el('span', 'chip baja', 'Baja'));
    if (filtro === 'Todos') chips.appendChild(el('span', 'chip quien', t.resp));
    return chips;
  }

  function hacerClicable(nodo, t) {
    nodo.setAttribute('role', 'button');
    nodo.tabIndex = 0;
    var abrir = function () { abrirForm(t); };
    nodo.addEventListener('click', abrir);
    nodo.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); } });
  }

  function tilde(inst, area) {
    var b = boton('tilde', inst.hecho ? '✔' : '', function () { tildar(inst); });
    b.setAttribute('aria-pressed', inst.hecho ? 'true' : 'false');
    b.setAttribute('aria-label', inst.hecho ? 'Marcar como pendiente' : 'Marcar como hecha');
    if (area) { b.style.borderColor = color(area); if (inst.hecho) b.style.background = color(area); }
    return b;
  }

  // ── línea de tiempo del día ──
  function itemLinea(inst, lista, i, ultimo) {
    var t = inst.t;
    var card = el('article', 'lin' + (inst.hecho ? ' hecha' : ''));
    var riel = el('div', 'riel');
    var ico = el('span', 'ico', icono(t.area));
    ico.style.background = color(t.area) + '26';
    ico.style.borderColor = color(t.area);
    riel.appendChild(ico);
    if (!ultimo) riel.appendChild(el('span', 'hilo'));
    card.appendChild(riel);

    var cuerpo = el('div', 'cuerpo');
    cuerpo.appendChild(el('span', 'area-txt', (t.area || '').replace(/^\S+\s*/, '') || 'Sin área'));
    cuerpo.appendChild(el('b', '', t.titulo));
    cuerpo.appendChild(chipsDe(t, false, inst.fecha));
    if (t.nota) cuerpo.appendChild(el('p', 'nota', t.nota));
    hacerClicable(cuerpo, t);
    card.appendChild(cuerpo);

    card.appendChild(ordenando && !inst.hecho ? flechas(lista, i) : tilde(inst, t.area));
    return card;
  }

  // ── tarjeta común (vista semana, atrasadas, pendientes) ──
  function tarjeta(inst, atrasada, lista, i) {
    var t = inst.t;
    var card = el('article', 'tarea' + (inst.hecho ? ' hecha' : '') + (atrasada ? ' atrasada' : ''));
    card.appendChild(tilde(inst, null));

    var cuerpo = el('div', 'cuerpo');
    cuerpo.appendChild(el('b', '', t.titulo));
    var chips = chipsDe(t, atrasada, inst.fecha);
    if (t.area) chips.insertBefore(el('span', 'chip', t.area), chips.firstChild);
    cuerpo.appendChild(chips);
    if (t.nota) cuerpo.appendChild(el('p', 'nota', t.nota));
    hacerClicable(cuerpo, t);
    card.appendChild(cuerpo);

    if (ordenando && lista && !inst.hecho) {
      card.appendChild(flechas(lista, i));
    } else if (!t.fecha && t.tipo === 'tarea' && !inst.hecho) {
      var poner = el('select', 'poner');
      poner.setAttribute('aria-label', 'Poner en un día');
      var o0 = el('option', '', 'Poner en…'); o0.value = '';
      poner.appendChild(o0);
      for (var k = 0; k < 7; k++) {
        var f = sumar(semana, k), o = el('option', '', DIAS_CORTO[aDia(f).getUTCDay()] + ' ' + corta(f));
        o.value = f;
        poner.appendChild(o);
      }
      poner.addEventListener('change', function () {
        var elegido = poner.value;
        if (elegido) guardar(copia(t, { fecha: elegido }), function () { abrirDia(elegido); });
      });
      card.appendChild(poner);
    }
    return card;
  }

  function copia(t, cambios) {
    var c = { id: t.id, tipo: t.tipo, titulo: t.titulo, area: t.area, prioridad: t.prioridad, resp: t.resp, fecha: t.fecha, dia: t.dia, nota: t.nota };
    Object.keys(cambios).forEach(function (k) { c[k] = cambios[k]; });
    return c;
  }

  // ── cabecera: mes, filtro y vista ──
  function encabezado(cont) {
    var d = aDia(dia);
    var mes = el('div', 'mes');
    var titulo = el('h1', '', MESES[d.getUTCMonth()] + ' ');
    titulo.appendChild(el('span', '', String(d.getUTCFullYear())));
    mes.appendChild(titulo);
    var der = el('div', 'mes-btns');
    if (dia !== datos.hoy) der.appendChild(boton('hoy-btn', 'Hoy', function () { dia = datos.hoy; render(); }));
    var ant = boton('flecha', '‹', function () { dia = sumar(dia, -7); render(); });
    var sig = boton('flecha', '›', function () { dia = sumar(dia, 7); render(); });
    ant.setAttribute('aria-label', 'Semana anterior');
    sig.setAttribute('aria-label', 'Semana siguiente');
    der.appendChild(ant);
    der.appendChild(sig);
    mes.appendChild(der);
    cont.appendChild(mes);

    var barra = el('div', 'controles');
    var quien = el('div', 'seg');
    ['Todos', 'Bauti', 'Agus'].forEach(function (n) {
      var b = boton('', n, function () { filtro = n; U.guardar('tareas_filtro', n); render(); });
      b.setAttribute('aria-pressed', filtro === n ? 'true' : 'false');
      quien.appendChild(b);
    });
    barra.appendChild(quien);
    var como = el('div', 'seg');
    [['dia', 'Día'], ['semana', 'Semana']].forEach(function (v) {
      var b = boton('', v[1], function () { vista = v[0]; U.guardar('tareas_vista', vista); render(); });
      b.setAttribute('aria-pressed', vista === v[0] ? 'true' : 'false');
      como.appendChild(b);
    });
    barra.appendChild(como);
    cont.appendChild(barra);

    if (mensaje) {
      var m = el('p', 'msg ' + mensaje.clase, mensaje.texto);
      m.setAttribute('role', 'status');
      cont.appendChild(m);
    }
  }

  // Tira de la semana: un botón por día, con puntitos de colores según sus tareas.
  function tira(cont) {
    var delaSemana = instancias(semana);
    var caja = el('div', 'tira');
    caja.setAttribute('role', 'group');
    caja.setAttribute('aria-label', 'Días de la semana');
    for (var i = 0; i < 7; i++) {
      var fecha = sumar(semana, i);
      var b = el('button', 'cel' + (fecha === dia ? ' sel' : '') + (fecha === datos.hoy ? ' es-hoy' : ''));
      b.type = 'button';
      b.setAttribute('aria-pressed', fecha === dia ? 'true' : 'false');
      b.setAttribute('aria-label', nombreDia(fecha) + ' ' + corta(fecha));
      b.appendChild(el('span', 'dn', DIAS_CORTO[aDia(fecha).getUTCDay()] + '.'));
      b.appendChild(el('span', 'num', String(aDia(fecha).getUTCDate())));
      var puntos = el('span', 'puntos');
      ordenar(delaSemana.filter(function (x) { return x.fecha === fecha; })).slice(0, 4).forEach(function (x) {
        var p = el('i');
        p.style.background = color(x.t.area);
        if (x.hecho) p.style.opacity = '.3';
        puntos.appendChild(p);
      });
      b.appendChild(puntos);
      b.addEventListener('click', (function (f) { return function () { dia = f; render(); }; })(fecha));
      caja.appendChild(b);
    }
    // Deslizar hacia los costados cambia de semana.
    var x0 = null, y0 = null;
    caja.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    caja.addEventListener('touchend', function (e) {
      if (x0 === null) return;
      var dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 60 && Math.abs(dy) < 40) { dia = sumar(dia, dx < 0 ? 7 : -7); render(); }
    }, { passive: true });
    cont.appendChild(caja);
  }

  function objetivos(cont) {
    var lista = datos.items.filter(function (t) { return t.tipo === 'objetivo' && t.fecha === semana && visible(t); });
    var cumplidos = lista.filter(function (t) { return t.hecho; }).length;
    var caja = el('section', 'objetivos');
    caja.appendChild(cabecera('objetivos', '🎯 Objetivos de la semana', lista.length ? cumplidos + '/' + lista.length : ''));
    if (!cerrados.objetivos) {
      if (!lista.length) caja.appendChild(el('p', 'vacio-chico', 'Poné los 2 o 3 más importantes.'));
      lista.forEach(function (t) {
        var fila = el('div', 'obj' + (t.hecho ? ' hecha' : ''));
        fila.appendChild(tilde({ t: t, hecho: t.hecho }, null));
        fila.appendChild(el('span', 'txt', t.titulo));
        if (filtro === 'Todos' && t.resp !== 'Los dos') fila.appendChild(el('span', 'chip quien', t.resp));
        var x = boton('borrar', '✕', function () {
          if (window.confirm('¿Borrar el objetivo "' + t.titulo + '"?')) enviar({ accion: 'borrar', id: t.id });
        });
        x.setAttribute('aria-label', 'Borrar objetivo');
        fila.appendChild(x);
        caja.appendChild(fila);
      });
      var nuevo = el('form', 'agregar');
      var campoObj = el('input');
      campoObj.type = 'text'; campoObj.maxLength = 150; campoObj.placeholder = 'Nuevo objetivo…'; campoObj.setAttribute('aria-label', 'Nuevo objetivo');
      var ok = el('button', 'btn-claro', 'Agregar');
      ok.type = 'submit';
      nuevo.appendChild(campoObj);
      nuevo.appendChild(ok);
      nuevo.addEventListener('submit', function (e) {
        e.preventDefault();
        var texto = campoObj.value.trim();
        if (!texto) return;
        guardar({ tipo: 'objetivo', titulo: texto, area: '📝 Otros', prioridad: 'Alta', resp: filtro === 'Todos' ? 'Los dos' : filtro, fecha: semana });
      });
      caja.appendChild(nuevo);
    }
    cont.appendChild(caja);
  }

  function botonOrden() {
    var b = boton('orden-toggle' + (ordenando ? ' activo' : ''), ordenando ? '✔ Listo' : '↕ Ordenar', function () { ordenando = !ordenando; render(); });
    b.setAttribute('aria-pressed', ordenando ? 'true' : 'false');
    return b;
  }

  // Atrasadas, pendientes sin día y hechas sin día: van debajo en las dos vistas.
  function secciones(cont) {
    var actual = lunes(datos.hoy);
    if (semana === actual) {
      var atrasadas = ordenar(datos.items.filter(function (t) {
        return t.tipo === 'tarea' && !t.hecho && t.fecha && t.fecha < actual && visible(t);
      }).map(function (t) { return { t: t, fecha: t.fecha, hecho: false }; }));
      if (atrasadas.length) {
        var sec = el('section', 'dia atrasadas');
        sec.appendChild(cabecera('atrasadas', '⚠️ Atrasadas', String(atrasadas.length)));
        if (!cerrados.atrasadas) atrasadas.forEach(function (i) { sec.appendChild(tarjeta(i, true)); });
        cont.appendChild(sec);
      }
    }

    var sinDia = ordenar(datos.items.filter(function (t) { return t.tipo === 'tarea' && !t.fecha && !t.hecho && visible(t); })
      .map(function (t) { return { t: t, fecha: '', hecho: false }; }));
    var pend = el('section', 'dia pendientes');
    pend.appendChild(cabecera('pendientes', '📥 Pendientes sin día', String(sinDia.length)));
    if (!cerrados.pendientes) {
      if (!sinDia.length) pend.appendChild(el('p', 'vacio-chico', 'No hay nada suelto. Lo que cargues sin día aparece acá.'));
      sinDia.forEach(function (i, n) { pend.appendChild(tarjeta(i, false, sinDia, n)); });
    }
    cont.appendChild(pend);

    var hechasSinDia = datos.items.filter(function (t) { return t.tipo === 'tarea' && !t.fecha && t.hecho && visible(t) && t.hechoEl >= sumar(datos.hoy, -14); })
      .sort(function (a, b) { return a.hechoEl < b.hechoEl ? 1 : -1; });
    if (hechasSinDia.length) {
      var det = el('details', 'hechas-det');
      det.appendChild(el('summary', '', '✅ Hechas sin día, últimos 14 días (' + hechasSinDia.length + ')'));
      hechasSinDia.forEach(function (t) { det.appendChild(tarjeta({ t: t, fecha: '', hecho: true }, false)); });
      cont.appendChild(det);
    }
  }

  // ── vista Día ──
  function vistaDia(cont) {
    tira(cont);
    objetivos(cont);

    var delDia = ordenar(instancias(semana).filter(function (x) { return x.fecha === dia; }));
    var hechas = delDia.filter(function (x) { return x.hecho; }).length;
    var info = el('div', 'info-dia');
    var texto = el('div', 'que-dia');
    texto.appendChild(el('b', '', nombreDia(dia) + ' ' + corta(dia) + (dia === datos.hoy ? ' · hoy' : '')));
    texto.appendChild(el('span', '', delDia.length ? hechas + ' de ' + delDia.length + (delDia.length === 1 ? ' tarea hecha' : ' tareas hechas') : 'Sin tareas'));
    info.appendChild(texto);
    if (delDia.filter(function (x) { return !x.hecho; }).length > 1) info.appendChild(botonOrden());
    cont.appendChild(info);

    if (!delDia.length) {
      cont.appendChild(el('div', 'vacio', 'No hay tareas para este día. Tocá ＋ para agregar una.'));
    } else {
      var linea = el('div', 'linea');
      delDia.forEach(function (x, i) { linea.appendChild(itemLinea(x, delDia, i, i === delDia.length - 1)); });
      cont.appendChild(linea);
    }
    secciones(cont);
  }

  // ── vista Semana ──
  function vistaSemana(cont) {
    var actual = lunes(datos.hoy);
    var rango = el('div', 'rango-sem');
    rango.appendChild(el('b', '', semana === actual ? 'Esta semana' : (semana === sumar(actual, 7) ? 'Semana que viene' : (semana === sumar(actual, -7) ? 'Semana pasada' : 'Semana'))));
    rango.appendChild(el('span', '', conDia(semana) + ' al ' + conDia(sumar(semana, 6))));
    cont.appendChild(rango);

    var dias = instancias(semana);
    var hechas = dias.filter(function (i) { return i.hecho; }).length;
    var linea = el('div', 'info-dia');
    linea.appendChild(el('p', 'avance', dias.length ? hechas + ' de ' + dias.length + ' tareas hechas en la semana' : 'Todavía no hay tareas con día en esta semana.'));
    linea.appendChild(botonOrden());
    cont.appendChild(linea);
    objetivos(cont);

    for (var d = 0; d < 7; d++) {
      var fecha = sumar(semana, d);
      var delDia = ordenar(dias.filter(function (i) { return i.fecha === fecha; }));
      var seccion = el('section', 'dia' + (fecha === datos.hoy ? ' hoy' : ''));
      var hechasDia = delDia.filter(function (i) { return i.hecho; }).length;
      var mas = boton('mas', '＋', (function (f) { return function () { abrirForm(null, f); }; })(fecha));
      mas.setAttribute('aria-label', 'Agregar tarea a este día');
      seccion.appendChild(cabecera(fecha, DIAS[d] + ' ' + corta(fecha) + (fecha === datos.hoy ? ' · hoy' : ''),
        delDia.length ? hechasDia + '/' + delDia.length : '', mas));
      if (!cerrados[fecha]) delDia.forEach(function (i, n) { seccion.appendChild(tarjeta(i, false, delDia, n)); });
      cont.appendChild(seccion);
    }
    secciones(cont);
  }

  // ── formulario ──
  function abrirForm(t, fecha) {
    var recordada = U.leer('tareas_area');
    form = t
      ? { id: t.id, titulo: t.titulo, area: t.area, prioridad: t.prioridad, resp: t.resp, fecha: t.fecha, nota: t.nota, repite: t.tipo === 'repetida', dia: t.tipo === 'repetida' ? t.dia : 0 }
      : { id: '', titulo: '', area: datos.areas.indexOf(recordada) >= 0 ? recordada : '📝 Otros', prioridad: 'Media', resp: filtro === 'Todos' ? 'Los dos' : filtro, fecha: fecha || '', nota: '', repite: false, dia: 0 };
    mensaje = null;
    ordenando = false;
    render();
    window.scrollTo(0, 0);
  }

  // Si se guarda una tarea en un día cerrado (vista Semana), se abre para que se vea.
  function abrirDia(fecha) {
    if (fecha && cerrados[fecha]) alternar(fecha);
  }

  function campo(etiqueta, control) {
    var l = el('label', '', etiqueta);
    l.appendChild(control);
    return l;
  }
  function selector(valores, actual, alCambiar) {
    var s = el('select');
    valores.forEach(function (v) { var o = el('option', '', v); o.value = v; s.appendChild(o); });
    s.value = actual;
    s.addEventListener('change', function () { alCambiar(s.value); });
    return s;
  }

  function vistaForm(cont) {
    var f = form;
    var formulario = el('form', 'ficha');
    formulario.setAttribute('autocomplete', 'off');
    formulario.appendChild(el('h2', '', f.id ? 'Corregir tarea' : 'Nueva tarea'));

    var titulo = el('input');
    titulo.type = 'text'; titulo.maxLength = 150; titulo.value = f.titulo; titulo.placeholder = 'Ej: Pedir bolsas';
    titulo.addEventListener('input', function () { f.titulo = titulo.value; });
    formulario.appendChild(campo('¿Qué hay que hacer?', titulo));

    var dos = el('div', 'dos');
    dos.appendChild(campo('Área', selector(datos.areas, f.area, function (v) { f.area = v; })));
    dos.appendChild(campo('Prioridad', selector(datos.prioridades, f.prioridad, function (v) { f.prioridad = v; })));
    formulario.appendChild(dos);

    var quien = el('div', 'quien-btns');
    datos.responsables.forEach(function (n) {
      var b = boton('', n, function () { f.resp = n; render(); });
      b.setAttribute('aria-pressed', f.resp === n ? 'true' : 'false');
      quien.appendChild(b);
    });
    formulario.appendChild(campo('Responsable', quien));

    var rep = el('label', 'check');
    var chk = el('input'); chk.type = 'checkbox'; chk.checked = f.repite;
    rep.appendChild(chk);
    rep.appendChild(el('span', '', '🔁 Repetir todas las semanas'));
    formulario.appendChild(rep);

    var cuando = el('div', 'cuando');
    if (f.repite) {
      f.dia = f.dia || 1;
      cuando.appendChild(campo('¿Qué día?', selector(DIAS, DIAS[f.dia - 1], function (v) { f.dia = DIAS.indexOf(v) + 1; })));
      if (f.id) cuando.appendChild(el('p', 'aviso-chico', 'Los cambios valen para todas las semanas.'));
    } else {
      var fecha = el('input'); fecha.type = 'date'; fecha.value = f.fecha;
      fecha.addEventListener('input', function () { f.fecha = fecha.value; });
      cuando.appendChild(campo('Día (si todavía no sabés, dejalo vacío)', fecha));
    }
    formulario.appendChild(cuando);
    chk.addEventListener('change', function () { f.repite = chk.checked; if (f.repite && !f.dia) f.dia = f.fecha ? ((aDia(f.fecha).getUTCDay() + 6) % 7) + 1 : 1; render(); });

    var nota = el('textarea');
    nota.rows = 3; nota.maxLength = 600; nota.value = f.nota; nota.placeholder = 'Detalles, link, a quién llamar…';
    nota.addEventListener('input', function () { f.nota = nota.value; });
    formulario.appendChild(campo('Nota (opcional)', nota));

    var guardarBtn = el('button', 'primary', enCurso ? 'Guardando…' : 'Guardar');
    guardarBtn.type = 'submit';
    guardarBtn.disabled = enCurso > 0;
    formulario.appendChild(guardarBtn);
    formulario.appendChild(boton('texto', 'Cancelar', function () { form = null; render(); }));
    if (f.id) {
      formulario.appendChild(boton('texto borrar-t', 'Borrar tarea', function () {
        if (window.confirm('¿Borrar "' + f.titulo + '"?' + (f.repite ? ' Se borra de todas las semanas.' : ''))) enviar({ accion: 'borrar', id: f.id }, function () { form = null; });
      }));
    }
    if (mensaje) {
      var m = el('p', 'msg ' + mensaje.clase, mensaje.texto);
      m.setAttribute('role', 'alert');
      formulario.appendChild(m);
    }
    formulario.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!f.titulo.trim()) { mensaje = { texto: '⚠️ Escribí qué hay que hacer.', clase: 'err' }; render(); return; }
      U.guardar('tareas_area', f.area);
      guardar({
        id: f.id, tipo: f.repite ? 'repetida' : 'tarea', titulo: f.titulo.trim(), area: f.area, prioridad: f.prioridad,
        resp: f.resp, fecha: f.repite ? '' : f.fecha, dia: f.repite ? f.dia : 0, nota: f.nota
      }, function () { form = null; if (!f.repite && f.fecha) { dia = f.fecha; abrirDia(f.fecha); } });
    });
    cont.appendChild(formulario);
  }

  function render() {
    if (!datos) return;
    if (!dia) dia = datos.hoy;
    semana = lunes(dia);
    r('estado').textContent = 'Lo de la semana, de ' + (filtro === 'Todos' ? 'Bauti y Agus' : filtro);
    var cont = r('contenido');
    cont.textContent = '';
    if (form) {
      vistaForm(cont);
    } else {
      encabezado(cont);
      if (vista === 'dia') vistaDia(cont); else vistaSemana(cont);
    }
    fab.hidden = !!form;
    r('banner').hidden = true;
  }

  // ── guardado ──
  function guardar(t, alTerminar) { enviar({ accion: 'guardar', tipo: t.tipo, id: t.id || '', titulo: t.titulo, area: t.area, prioridad: t.prioridad, resp: t.resp, fecha: t.fecha || '', dia: t.dia || 0, nota: t.nota || '' }, alTerminar); }

  // Tildar se ve al instante; si no se puede guardar, vuelve atrás y avisa.
  function tildar(inst) {
    var t = inst.t, nuevo = !inst.hecho, lun = semana;
    if (t.tipo === 'repetida') {
      t.hechas = t.hechas.filter(function (s) { return s !== lun; });
      if (nuevo) t.hechas.push(lun);
    } else {
      t.hecho = nuevo;
      t.hechoEl = nuevo ? datos.hoy : '';
    }
    render();
    enviar({ accion: 'hecho', id: t.id, hecho: nuevo, semana: lun }, null, true);
  }

  function enviar(cuerpo, alTerminar, silencioso) {
    enCurso++;
    mensaje = null;
    if (!silencioso && form) render();
    ctx.api('/api/panel/tareas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo)
    }).then(function (res) {
      enCurso--;
      // Con varios guardados seguidos se espera al último para no mostrar datos viejos.
      if (!enCurso) datos = res.datos;
      if (alTerminar) alTerminar();
      if (!silencioso) mensaje = { texto: '✅ ' + res.mensaje, clase: 'ok' };
      render();
    }).catch(function (e) {
      enCurso--;
      if (e.vencida) return;
      mensaje = { texto: '⚠️ ' + (e.message || 'Sin conexión. Probá de nuevo.'), clase: 'err' };
      // Se vuelve a leer lo que dice la planilla.
      cargar();
      render();
    });
  }

  function cargar() {
    if (cargando) return;
    cargando = true;
    r('refresh').disabled = true;
    ctx.api('/api/panel/tareas')
      .then(function (d) {
        if (enCurso) return;
        datos = d;
        render();
      })
      .catch(function (e) {
        if (e.vencida) return;
        r('banner').textContent = e.message || 'Sin conexión';
        r('banner').hidden = false;
        if (!datos) r('estado').textContent = 'Sin datos';
      })
      .then(function () { cargando = false; r('refresh').disabled = false; });
  }

  Panel.registrar({
    id: 'tareas', titulo: 'Tareas', icono: '✅', roles: ['admin'],
    montar: function (contenedor, c) {
      raiz = contenedor; ctx = c;
      raiz.classList.add('t-tareas');
      raiz.innerHTML = ESQUELETO;
      fab = el('button', 'fab', '＋');
      fab.type = 'button';
      fab.hidden = true;
      fab.setAttribute('aria-label', 'Nueva tarea');
      fab.addEventListener('click', function () { if (datos) abrirForm(null, dia); });
      raiz.appendChild(fab);
      var guardado = U.leer('tareas_filtro');
      if (guardado === 'Bauti' || guardado === 'Agus') filtro = guardado;
      if (U.leer('tareas_vista') === 'semana') vista = 'semana';
      leerCerrados();
      r('refresh').addEventListener('click', function () { mensaje = null; cargar(); });
    },
    mostrar: function () { if (!form) cargar(); },
    ocultar: function () { ordenando = false; },
    salir: function () { datos = null; dia = ''; semana = ''; form = null; mensaje = null; enCurso = 0; ordenando = false; fab.hidden = true; }
  });
})();
