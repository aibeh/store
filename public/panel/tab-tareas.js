/* Pestaña TAREAS (solo administración): objetivos de la semana, tareas por día,
   tareas repetidas y pendientes sin día. Se guarda en la pestaña "Tareas" del Drive.
   Bauti y Agus entran con el mismo PIN: el filtro de arriba muestra lo de cada uno. */
(function () {
  var U = Panel.util, el = U.el;
  var DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
  var DIAS_CORTO = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  var PESO = { Alta: 0, Media: 1, Baja: 2 };

  var raiz, ctx;
  var datos = null, cargando = false, enCurso = 0;
  var filtro = 'Todos';     // Todos / Bauti / Agus
  var semana = '';          // lunes de la semana que se mira
  var form = null;          // tarea que se está creando o corrigiendo (null = se ve la semana)
  var mensaje = null;
  var cerrados = {};        // días y secciones que se cerraron (se recuerdan en este celular)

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

  function boton(clase, texto, alTocar) {
    var b = el('button', clase, texto);
    b.type = 'button';
    b.addEventListener('click', alTocar);
    return b;
  }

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

  function ordenar(lista) {
    return lista.slice().sort(function (a, b) {
      return (a.hecho - b.hecho) || (PESO[a.t.prioridad] - PESO[b.t.prioridad]) || (a.t.titulo < b.t.titulo ? -1 : 1);
    });
  }

  // ── tarjetas ──
  function tarjeta(inst, atrasada) {
    var t = inst.t;
    var card = el('article', 'tarea' + (inst.hecho ? ' hecha' : '') + (atrasada ? ' atrasada' : ''));
    var tilde = boton('tilde', inst.hecho ? '✔' : '', function () { tildar(inst); });
    tilde.setAttribute('aria-pressed', inst.hecho ? 'true' : 'false');
    tilde.setAttribute('aria-label', inst.hecho ? 'Marcar como pendiente' : 'Marcar como hecha');
    card.appendChild(tilde);

    var cuerpo = el('div', 'cuerpo');
    cuerpo.setAttribute('role', 'button');
    cuerpo.tabIndex = 0;
    cuerpo.appendChild(el('b', '', t.titulo));
    var chips = el('div', 'chips');
    if (t.tipo === 'repetida') chips.appendChild(el('span', 'chip rep', '🔁 Cada ' + DIAS[t.dia - 1]));
    if (atrasada) chips.appendChild(el('span', 'chip mal', 'Era del ' + conDia(inst.fecha)));
    if (t.area) chips.appendChild(el('span', 'chip', t.area));
    if (t.prioridad === 'Alta') chips.appendChild(el('span', 'chip alta', '● Alta'));
    if (t.prioridad === 'Baja') chips.appendChild(el('span', 'chip baja', 'Baja'));
    if (filtro === 'Todos') chips.appendChild(el('span', 'chip quien', t.resp));
    cuerpo.appendChild(chips);
    if (t.nota) cuerpo.appendChild(el('p', 'nota', t.nota));
    var abrir = function () { abrirForm(t); };
    cuerpo.addEventListener('click', abrir);
    cuerpo.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); } });
    card.appendChild(cuerpo);

    if (!t.fecha && t.tipo === 'tarea' && !inst.hecho) {
      var poner = el('select', 'poner');
      poner.setAttribute('aria-label', 'Poner en un día');
      var o0 = el('option', '', 'Poner en…'); o0.value = '';
      poner.appendChild(o0);
      for (var i = 0; i < 7; i++) {
        var f = sumar(semana, i), o = el('option', '', DIAS_CORTO[aDia(f).getUTCDay()] + ' ' + corta(f));
        o.value = f;
        poner.appendChild(o);
      }
      poner.addEventListener('change', function () {
        var dia = poner.value;
        if (dia) guardar(copia(t, { fecha: dia }), function () { abrirDia(dia); });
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

  // ── semana ──
  function navegador() {
    var nav = el('div', 'semanas');
    var actual = lunes(datos.hoy);
    nav.appendChild(boton('flecha', '‹', function () { semana = sumar(semana, -7); render(); }));
    var centro = el('div', 'rango');
    centro.appendChild(el('b', '', semana === actual ? 'Esta semana' : (semana === sumar(actual, 7) ? 'Semana que viene' : (semana === sumar(actual, -7) ? 'Semana pasada' : 'Semana'))));
    centro.appendChild(el('span', '', conDia(semana) + ' al ' + conDia(sumar(semana, 6))));
    nav.appendChild(centro);
    nav.appendChild(boton('flecha', '›', function () { semana = sumar(semana, 7); render(); }));
    return nav;
  }

  function objetivos(cont) {
    var caja = el('section', 'objetivos');
    caja.appendChild(el('h2', '', '🎯 Objetivos de la semana'));
    var lista = datos.items.filter(function (t) { return t.tipo === 'objetivo' && t.fecha === semana && visible(t); });
    if (!lista.length) caja.appendChild(el('p', 'vacio-chico', 'Poné los 2 o 3 más importantes.'));
    lista.forEach(function (t) {
      var fila = el('div', 'obj' + (t.hecho ? ' hecha' : ''));
      var tilde = boton('tilde', t.hecho ? '✔' : '', function () { tildar({ t: t, hecho: t.hecho }); });
      tilde.setAttribute('aria-pressed', t.hecho ? 'true' : 'false');
      tilde.setAttribute('aria-label', t.hecho ? 'Marcar como pendiente' : 'Marcar como cumplido');
      fila.appendChild(tilde);
      var texto = el('span', 'txt', t.titulo);
      fila.appendChild(texto);
      if (filtro === 'Todos' && t.resp !== 'Los dos') fila.appendChild(el('span', 'chip quien', t.resp));
      var x = boton('borrar', '✕', function () {
        if (window.confirm('¿Borrar el objetivo "' + t.titulo + '"?')) enviar({ accion: 'borrar', id: t.id });
      });
      x.setAttribute('aria-label', 'Borrar objetivo');
      fila.appendChild(x);
      caja.appendChild(fila);
    });
    var nuevo = el('form', 'agregar');
    var campo = el('input');
    campo.type = 'text'; campo.maxLength = 150; campo.placeholder = 'Nuevo objetivo…'; campo.setAttribute('aria-label', 'Nuevo objetivo');
    var ok = el('button', 'btn-claro', 'Agregar');
    ok.type = 'submit';
    nuevo.appendChild(campo);
    nuevo.appendChild(ok);
    nuevo.addEventListener('submit', function (e) {
      e.preventDefault();
      var texto = campo.value.trim();
      if (!texto) return;
      guardar({ tipo: 'objetivo', titulo: texto, area: '📝 Otros', prioridad: 'Alta', resp: filtro === 'Todos' ? 'Los dos' : filtro, fecha: semana });
    });
    caja.appendChild(nuevo);
    cont.appendChild(caja);
  }

  function vistaSemana(cont) {
    var actual = lunes(datos.hoy);
    var dias = instancias(semana);

    var barra = el('div', 'filtro');
    ['Todos', 'Bauti', 'Agus'].forEach(function (n) {
      var b = boton('', n, function () { filtro = n; U.guardar('tareas_filtro', n); render(); });
      b.setAttribute('aria-pressed', filtro === n ? 'true' : 'false');
      barra.appendChild(b);
    });
    cont.appendChild(barra);
    cont.appendChild(boton('primary', '＋ Nueva tarea', function () { abrirForm(null); }));
    if (mensaje) {
      var m = el('p', 'msg ' + mensaje.clase, mensaje.texto);
      m.setAttribute('role', 'status');
      cont.appendChild(m);
    }
    cont.appendChild(navegador());

    var hechas = dias.filter(function (i) { return i.hecho; }).length;
    cont.appendChild(el('p', 'avance', dias.length ? hechas + ' de ' + dias.length + ' tareas hechas en la semana' : 'Todavía no hay tareas con día en esta semana.'));
    objetivos(cont);

    // Atrasadas: con día anterior a esta semana y sin hacer (solo se muestran mirando la semana actual).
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

    for (var d = 0; d < 7; d++) {
      var fecha = sumar(semana, d);
      var delDia = ordenar(dias.filter(function (i) { return i.fecha === fecha; }));
      var seccion = el('section', 'dia' + (fecha === datos.hoy ? ' hoy' : ''));
      var hechasDia = delDia.filter(function (i) { return i.hecho; }).length;
      var mas = boton('mas', '＋', (function (f) { return function () { abrirForm(null, f); }; })(fecha));
      mas.setAttribute('aria-label', 'Agregar tarea a este día');
      seccion.appendChild(cabecera(fecha, DIAS[d] + ' ' + corta(fecha) + (fecha === datos.hoy ? ' · hoy' : ''),
        delDia.length ? hechasDia + '/' + delDia.length : '', mas));
      if (!cerrados[fecha]) delDia.forEach(function (i) { seccion.appendChild(tarjeta(i, false)); });
      cont.appendChild(seccion);
    }

    var sinDia = ordenar(datos.items.filter(function (t) { return t.tipo === 'tarea' && !t.fecha && !t.hecho && visible(t); })
      .map(function (t) { return { t: t, fecha: '', hecho: false }; }));
    var pend = el('section', 'dia pendientes');
    pend.appendChild(cabecera('pendientes', '📥 Pendientes sin día', String(sinDia.length)));
    if (!cerrados.pendientes) {
      if (!sinDia.length) pend.appendChild(el('p', 'vacio-chico', 'No hay nada suelto. Lo que cargues sin día aparece acá.'));
      sinDia.forEach(function (i) { pend.appendChild(tarjeta(i, false)); });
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

  // ── formulario ──
  function abrirForm(t, fecha) {
    var recordada = U.leer('tareas_area');
    form = t
      ? { id: t.id, titulo: t.titulo, area: t.area, prioridad: t.prioridad, resp: t.resp, fecha: t.fecha, nota: t.nota, repite: t.tipo === 'repetida', dia: t.tipo === 'repetida' ? t.dia : 0 }
      : { id: '', titulo: '', area: datos.areas.indexOf(recordada) >= 0 ? recordada : '📝 Otros', prioridad: 'Media', resp: filtro === 'Todos' ? 'Los dos' : filtro, fecha: fecha || '', nota: '', repite: false, dia: 0 };
    mensaje = null;
    render();
    window.scrollTo(0, 0);
  }

  // Si se guarda una tarea en un día cerrado, se abre para que se vea.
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
      var dia = selector(DIAS, DIAS[(f.dia || 1) - 1], function (v) { f.dia = DIAS.indexOf(v) + 1; });
      f.dia = f.dia || 1;
      cuando.appendChild(campo('¿Qué día?', dia));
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
      }, function () { form = null; if (!f.repite && f.fecha) { semana = lunes(f.fecha); abrirDia(f.fecha); } });
    });
    cont.appendChild(formulario);
  }

  function render() {
    if (!datos) return;
    if (!semana) semana = lunes(datos.hoy);
    r('estado').textContent = 'Lo de la semana, de ' + (filtro === 'Todos' ? 'Bauti y Agus' : filtro);
    var cont = r('contenido');
    cont.textContent = '';
    if (form) vistaForm(cont); else vistaSemana(cont);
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
      var guardado = U.leer('tareas_filtro');
      if (guardado === 'Bauti' || guardado === 'Agus') filtro = guardado;
      leerCerrados();
      r('refresh').addEventListener('click', function () { mensaje = null; cargar(); });
    },
    mostrar: function () { if (!form) cargar(); },
    salir: function () { datos = null; semana = ''; form = null; mensaje = null; enCurso = 0; }
  });
})();
