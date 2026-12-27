/* Pestaña TAREAS (solo administración): la semana entera de Bauti, con un círculo para
   tildar cada tarea, tareas que se repiten todas las semanas y orden de trabajo.
   Se guarda en la pestaña "Tareas" del Drive. La planilla también tiene área, prioridad y
   responsable: acá no se muestran, y las tareas nuevas se guardan con un valor fijo. */
(function () {
  var U = Panel.util, el = U.el;
  var DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
  var MES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  var FIJOS = { area: '📝 Otros', prioridad: 'Media', resp: 'Bauti' };

  var raiz, ctx, fab;
  var datos = null, cargando = false, enCurso = 0;
  var semana = '';          // lunes de la semana que se está mirando (2026-12-07)
  var form = null;          // tarea que se está creando o corrigiendo (null = se ve la semana)
  var mensaje = null;
  var ordenando = false;    // muestra las flechas para acomodar
  var cerrados = {};        // días plegados (se recuerdan en este celular)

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
  function numeroDia(iso) { return ((aDia(iso).getUTCDay() + 6) % 7) + 1; }
  function corta(iso) { var d = aDia(iso); return d.getUTCDate() + ' ' + MES_CORTO[d.getUTCMonth()]; }
  function nombreDia(iso) { return DIAS[numeroDia(iso) - 1]; }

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
    var limite = sumar(datos.hoy, -30);
    Object.keys(cerrados).forEach(function (k) { if (/^\d{4}-/.test(k) && k < limite) delete cerrados[k]; });
    U.guardar('tareas_cerrados', JSON.stringify(cerrados));
  }

  // Lo que se ve en cada semana: tareas con día en esa semana y las repetidas. Una repetida
  // cuenta desde el día en que se creó, para que no aparezca atrasada de entrada.
  function instancias(lun) {
    var salida = [];
    datos.items.forEach(function (t) {
      if (t.tipo === 'tarea' && t.fecha && t.fecha >= lun && t.fecha <= sumar(lun, 6)) {
        salida.push({ t: t, fecha: t.fecha, hecho: t.hecho });
      } else if (t.tipo === 'repetida') {
        var fecha = sumar(lun, t.dia - 1);
        if (fecha >= (t.creada || datos.hoy)) salida.push({ t: t, fecha: fecha, hecho: t.hechas.indexOf(lun) >= 0 });
      }
    });
    return salida;
  }

  // Orden de trabajo: según el número que se acomodó; lo nuevo va al final.
  // Tildar no mueve la tarea de lugar.
  function ordenar(lista) {
    return lista.slice().sort(function (a, b) {
      return ((a.t.orden || 1e9) - (b.t.orden || 1e9)) || (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0);
    });
  }

  // Sube o baja una tarea dentro de su día y guarda el orden.
  function mover(lista, i, delta) {
    var j = i + delta;
    if (j < 0 || j >= lista.length) return;
    var nueva = lista.slice(), tmp = nueva[i];
    nueva[i] = nueva[j]; nueva[j] = tmp;
    var ids = nueva.map(function (x) { return x.t.id; });
    ids.forEach(function (id, n) {
      datos.items.forEach(function (t) { if (t.id === id) t.orden = n + 1; });
    });
    render();
    enviar({ accion: 'orden', ids: ids }, null, true);
  }

  function flechas(lista, i) {
    var caja = el('div', 'orden-btns');
    var sube = boton('', '▲', function () { mover(lista, i, -1); });
    var baja = boton('', '▼', function () { mover(lista, i, 1); });
    sube.disabled = i === 0;
    baja.disabled = i >= lista.length - 1;
    sube.setAttribute('aria-label', 'Subir');
    baja.setAttribute('aria-label', 'Bajar');
    caja.appendChild(sube);
    caja.appendChild(baja);
    return caja;
  }

  function fila(inst, atrasada, lista, i) {
    var t = inst.t;
    var card = el('div', 'fila' + (inst.hecho ? ' hecha' : ''));
    var tilde = boton('tilde', inst.hecho ? '✔' : '', function () { tildar(inst); });
    tilde.setAttribute('aria-pressed', inst.hecho ? 'true' : 'false');
    tilde.setAttribute('aria-label', (inst.hecho ? 'Marcar como pendiente: ' : 'Marcar como hecha: ') + t.titulo);
    card.appendChild(tilde);

    var cuerpo = el('div', 'cuerpo');
    cuerpo.appendChild(el('b', '', t.titulo));
    var sub = [];
    if (atrasada && inst.fecha) sub.push('Era del ' + nombreDia(inst.fecha) + ' ' + corta(inst.fecha));
    if (t.nota) sub.push(t.nota);
    if (sub.length) cuerpo.appendChild(el('p', 'nota', sub.join(' · ')));
    cuerpo.setAttribute('role', 'button');
    cuerpo.tabIndex = 0;
    cuerpo.addEventListener('click', function () { abrirForm(t); });
    cuerpo.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrirForm(t); } });
    card.appendChild(cuerpo);

    if (ordenando && lista) card.appendChild(flechas(lista, i));
    return card;
  }

  // Un bloque con título que se toca para abrir o cerrar.
  function seccion(clave, clase, titulo, resumen) {
    var s = el('section', 'bloque ' + clase);
    var b = el('button', 'plegar');
    b.type = 'button';
    b.setAttribute('aria-expanded', cerrados[clave] ? 'false' : 'true');
    b.appendChild(el('span', 'flechita', cerrados[clave] ? '▸' : '▾'));
    b.appendChild(el('h2', '', titulo));
    b.appendChild(el('span', 'resumen', resumen));
    b.addEventListener('click', function () { alternar(clave); render(); });
    s.appendChild(b);
    return s;
  }

  function vistaSemana(cont) {
    var actual = lunes(datos.hoy), dias = instancias(semana);
    var hechas = dias.filter(function (i) { return i.hecho; }).length;

    var cab = el('div', 'cab-semana');
    var titulo = el('div', 'titulo-semana');
    titulo.appendChild(el('h1', '', corta(semana) + ' al ' + corta(sumar(semana, 6))));
    titulo.appendChild(el('span', '', dias.length ? hechas + ' de ' + dias.length + ' hechas' : 'Sin tareas esta semana'));
    cab.appendChild(titulo);
    var ant = boton('flecha', '‹', function () { semana = sumar(semana, -7); mensaje = null; render(); });
    var sig = boton('flecha', '›', function () { semana = sumar(semana, 7); mensaje = null; render(); });
    ant.setAttribute('aria-label', 'Semana anterior');
    sig.setAttribute('aria-label', 'Semana siguiente');
    cab.appendChild(ant);
    cab.appendChild(sig);
    cont.appendChild(cab);

    var barra = el('div', 'avance');
    var lleno = el('div');
    lleno.style.width = (dias.length ? Math.round(hechas / dias.length * 100) : 0) + '%';
    barra.appendChild(lleno);
    cont.appendChild(barra);

    var acciones = el('div', 'acciones-semana');
    if (semana !== actual) acciones.appendChild(boton('chico', 'Volver a esta semana', function () { semana = actual; render(); }));
    var orden = boton('chico orden' + (ordenando ? ' activo' : ''), ordenando ? '✔ Listo' : '↕ Ordenar', function () { ordenando = !ordenando; render(); });
    orden.setAttribute('aria-pressed', ordenando ? 'true' : 'false');
    acciones.appendChild(orden);
    cont.appendChild(acciones);

    if (mensaje) {
      var m = el('p', 'msg ' + mensaje.clase, mensaje.texto);
      m.setAttribute('role', 'status');
      cont.appendChild(m);
    }

    // Lo que quedó sin tildar de días anteriores va arriba de todo.
    var esActual = semana === actual;
    if (esActual) {
      var viejas = datos.items.filter(function (t) { return t.tipo === 'tarea' && !t.hecho && t.fecha && t.fecha < actual; })
        .map(function (t) { return { t: t, fecha: t.fecha, hecho: false }; });
      var atrasadas = viejas.concat(dias.filter(function (i) { return !i.hecho && i.fecha < datos.hoy; }))
        .sort(function (a, b) { return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : (a.t.orden || 1e9) - (b.t.orden || 1e9); });
      if (atrasadas.length) {
        var sec = seccion('atrasadas', 'atrasadas', 'Atrasadas', String(atrasadas.length));
        if (!cerrados.atrasadas) atrasadas.forEach(function (i) { sec.appendChild(fila(i, true)); });
        cont.appendChild(sec);
      }
    }

    for (var d = 0; d < 7; d++) {
      var fecha = sumar(semana, d);
      var delDia = ordenar(dias.filter(function (i) { return i.fecha === fecha; }));
      var pasado = esActual && fecha < datos.hoy;
      var visibles = pasado ? delDia.filter(function (i) { return i.hecho; }) : delDia;
      if (!visibles.length && fecha !== datos.hoy) continue;
      var hechasDia = delDia.filter(function (i) { return i.hecho; }).length;
      var bloque = seccion(fecha, fecha === datos.hoy ? 'hoy' : '', DIAS[d] + ' ' + aDia(fecha).getUTCDate() + (fecha === datos.hoy ? ' · hoy' : ''),
        delDia.length ? hechasDia + '/' + delDia.length : '0');
      if (!cerrados[fecha]) {
        if (!visibles.length) bloque.appendChild(el('p', 'vacio-chico', 'No hay tareas para hoy.'));
        visibles.forEach(function (i, n) { bloque.appendChild(fila(i, false, pasado ? null : visibles, n)); });
      }
      cont.appendChild(bloque);
    }

    var sueltas = datos.items.filter(function (t) { return t.tipo === 'tarea' && !t.fecha && !t.hecho; })
      .map(function (t) { return { t: t, fecha: '', hecho: false }; });
    if (sueltas.length) {
      var sin = seccion('pendientes', '', 'Sin día', String(sueltas.length));
      if (!cerrados.pendientes) sueltas.forEach(function (i) { sin.appendChild(fila(i, false)); });
      cont.appendChild(sin);
    }
  }

  // ── formulario ──
  function abrirForm(t) {
    var actual = lunes(datos.hoy);
    form = t
      ? { id: t.id, titulo: t.titulo, area: t.area || FIJOS.area, prioridad: t.prioridad || FIJOS.prioridad, resp: t.resp || FIJOS.resp,
          fecha: t.fecha, nota: t.nota, repite: t.tipo === 'repetida', dia: t.tipo === 'repetida' ? t.dia : 0 }
      : { id: '', titulo: '', area: FIJOS.area, prioridad: FIJOS.prioridad, resp: FIJOS.resp,
          fecha: semana === actual ? datos.hoy : semana, nota: '', repite: false, dia: 0 };
    mensaje = null;
    ordenando = false;
    render();
    window.scrollTo(0, 0);
  }

  function campo(etiqueta, control) {
    var l = el('label', '', etiqueta);
    l.appendChild(control);
    return l;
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

    var rep = el('label', 'check');
    var chk = el('input'); chk.type = 'checkbox'; chk.checked = f.repite;
    chk.addEventListener('change', function () {
      f.repite = chk.checked;
      if (f.repite && !f.dia) f.dia = f.fecha ? numeroDia(f.fecha) : 1;
      render();
    });
    rep.appendChild(chk);
    rep.appendChild(el('span', '', '🔁 Repetir todas las semanas'));
    formulario.appendChild(rep);

    if (f.repite) {
      f.dia = f.dia || 1;
      var dia = el('select');
      DIAS.forEach(function (nombre, n) { var o = el('option', '', nombre); o.value = String(n + 1); dia.appendChild(o); });
      dia.value = String(f.dia);
      dia.addEventListener('change', function () { f.dia = Number(dia.value); });
      formulario.appendChild(campo('¿Qué día?', dia));
      if (f.id) formulario.appendChild(el('p', 'aviso-chico', 'Los cambios valen para todas las semanas.'));
    } else {
      var fecha = el('input'); fecha.type = 'date'; fecha.value = f.fecha;
      fecha.addEventListener('input', function () { f.fecha = fecha.value; });
      formulario.appendChild(campo('Día (podés dejarlo vacío)', fecha));
    }

    var nota = el('textarea');
    nota.rows = 3; nota.maxLength = 600; nota.value = f.nota; nota.placeholder = 'Detalles, link, a quién llamar…';
    nota.addEventListener('input', function () { f.nota = nota.value; });
    formulario.appendChild(campo('Nota (opcional)', nota));

    var guardarBtn = el('button', 'primary', enCurso ? 'Guardando…' : 'Guardar');
    guardarBtn.type = 'submit';
    guardarBtn.disabled = enCurso > 0;
    formulario.appendChild(guardarBtn);
    formulario.appendChild(boton('texto', 'Cancelar', function () { form = null; mensaje = null; render(); }));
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
      // Una repetida nueva para un día que ya pasó recién se ve la semana que viene.
      var despues = f.repite && !f.id && f.dia < numeroDia(datos.hoy);
      enviar({
        accion: 'guardar', id: f.id, tipo: f.repite ? 'repetida' : 'tarea', titulo: f.titulo.trim(), area: f.area,
        prioridad: f.prioridad, resp: f.resp, fecha: f.repite ? '' : f.fecha, dia: f.repite ? f.dia : 0, nota: f.nota
      }, function () {
        form = null;
        if (!f.repite && f.fecha) semana = lunes(f.fecha);
      }, false, despues ? 'Guardada. Aparece desde la semana que viene.' : '');
    });
    cont.appendChild(formulario);
  }

  function render() {
    if (!datos) return;
    if (!semana) semana = lunes(datos.hoy);
    r('estado').textContent = 'Tu semana';
    var cont = r('contenido');
    cont.textContent = '';
    if (form) vistaForm(cont); else vistaSemana(cont);
    fab.hidden = !!form;
    r('banner').hidden = true;
  }

  // ── guardado ──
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

  function enviar(cuerpo, alTerminar, silencioso, aviso) {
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
      if (!silencioso) mensaje = { texto: '✅ ' + (aviso || res.mensaje), clase: 'ok' };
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
      fab.addEventListener('click', function () { if (datos) abrirForm(null); });
      raiz.appendChild(fab);
      leerCerrados();
      r('refresh').addEventListener('click', function () { mensaje = null; cargar(); });
    },
    mostrar: function () { if (!form) cargar(); },
    ocultar: function () { ordenando = false; },
    salir: function () { datos = null; semana = ''; form = null; mensaje = null; enCurso = 0; ordenando = false; fab.hidden = true; }
  });
})();
