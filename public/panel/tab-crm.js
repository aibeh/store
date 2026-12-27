/* Pestaña CRM (solo admin): a quién escribirle y qué respondió cada cliente.
   Los datos salen de la planilla (pestañas "CRM Clientes" y "CRM Seguimiento") a través del script del CRM.
   Los mensajes se mandan siempre 1 a 1 desde el WhatsApp de Bauti: acá solo se abren ya redactados. */
(function () {
  // Los textos de los mensajes. {nombre} se reemplaza por el primer nombre del cliente.
  var MENSAJES = {
    'Pedir opinión':
      'Buenasss! Cómo va? Acá Bauti de AIBEH 😊\n\n' +
      'Hoy me toca mandar mensajitos, y el primero es para agradecerte por elegirnos siempre ❤️\n\n' +
      'También quería saber cómo viene todo con las vianditas. La idea es hacer un seguimiento cada tanto, sin molestar, pero asegurándonos de que todo venga bien. Si tenés un minutito, contame:\n\n' +
      '1) ¿Cómo venís con las viandas? (Gusto y sabor)\n' +
      '2) ¿Cómo te llegan? (puntualidad, estado, etc.)\n' +
      '3) ¿Cuáles fueron tus favoritas? (Lo vamos a tener en cuenta para repetirlas)\n' +
      '4) ¿Hubo alguna que no te gustó, o algún problema?\n' +
      '5) ¿Qué mejorarías?\n\n' +
      'Mil gracias! 🙏❤️ Y de todo corazón gracias por elegirnos y permitirnos trabajar de lo que amamos!',
    '¿Pasó algo?':
      'Buenasss {nombre}! ¿Cómo va? Acá Bauti de AIBEH 😊\n\n' +
      'Hoy me toca escribirle a quienes en algún momento fueron parte de AIBEH, para saber cómo les fue. Primero que nada, no tenés ningún compromiso de responder, pero nos ayudaría un montón: le ponemos mucho amor a lo que hacemos y todos los días queremos seguir mejorando.\n\n' +
      'Con total confianza, ¿pasó algo? ¿Hubo algo de las viandas, la entrega o el precio que no te cerró? ¿O fue por otro motivo que no tiene nada que ver con nosotros?\n\n' +
      'Cualquier cosa que me cuentes nos sirve para mejorar! Espero que no te lo tomes a mal ya que no es la idea... El fin es perfeccionarnos y crecer para que todos tengan una buena experiencia con AIBEH ❤️'
  };
  MENSAJES['Opinión nuevo'] =
    'Buenassss👋 Cómo estasss? Por acá Bauti de AIBEH ❤️  No queremos molestarte, pero como fue tu primera compra con nosotros queríamos conocer tu experiencia🫠♥️\n\n' +
    'Que te parecieron las viandas?\n' +
    '• Porción (Cantidad)\n' +
    '• Sabor / Gusto\n' +
    '• Presentación \n\n' +
    'Y por otro lado, respecto al servicio:\n' +
    '• Entrega \n' +
    '• Atención\n\n' +
    'Este mensajito lo mandamos siempre a todos los clientes nuevos de aibeh para conocer su experiencia💚 Y seguir mejorando día a día🥳🔥';
  var CAMPANIA_DE = { 'Fiel': 'Pedir opinión', 'Habitual perdido': '¿Pasó algo?' };
  var DIAS_REPETIR = 90;   // a quien ya se le hizo esa campaña hace menos de esto, no se le vuelve a ofrecer
  var SEGMENTOS = ['Habitual perdido', 'Atrasado', 'Fiel', 'Nuevo', 'Ocasional'];
  var CLASE_SEG = { 'Habitual perdido': 'perdido', 'Atrasado': 'atrasado', 'Fiel': 'fiel', 'Nuevo': 'nuevo', 'Ocasional': 'ocasional' };

  var raiz, ctx;
  var datos = null;
  var sub = 'escribir';          // escribir | todos | respuestas
  var filtro = 'Todos';          // segmento elegido en "Todos"
  var abierto = null;            // cliente con el detalle abierto (nombre)
  var pendiente = {};            // nombre -> campaña: abrió WhatsApp y falta confirmar que lo mandó
  var formulario = null;         // { nombre, campania }: formulario de respuesta abierto
  var semDif = 'actual';         // difusión: 'actual' (la semana que se está vendiendo) o 'siguiente'
  var ultimaCarga = 0, cargando = false, toastT = null;

  var ESQUELETO =
    '<div class="barra-estado"><span class="txt sub" data-r="estado">Cargando…</span>' +
    '<button class="btn-claro" type="button" data-acc="recargar">↻ Actualizar</button></div>' +
    '<div class="err hidden" data-r="err"></div>' +
    '<div class="aviso hidden" data-r="avisos"></div>' +
    '<nav class="stabs">' +
      '<button class="stab on" type="button" data-sub="escribir">Para escribir <span class="pill hidden" data-r="pill"></span></button>' +
      '<button class="stab" type="button" data-sub="difusion">Difusión</button>' +
      '<button class="stab" type="button" data-sub="todos">Todos</button>' +
      '<button class="stab" type="button" data-sub="respuestas">Respuestas <span class="pill gris hidden" data-r="pill-resp"></span></button>' +
    '</nav>' +
    '<section data-r="s-escribir"></section>' +
    '<section data-r="s-difusion" class="hidden"></section>' +
    '<section data-r="s-todos" class="hidden"></section>' +
    '<section data-r="s-respuestas" class="hidden"></section>' +
    '<div class="toast" data-r="toast"></div>';

  function r(n) { return raiz.querySelector('[data-r="' + n + '"]'); }
  var esc = function (t) {
    return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  };
  var plata = function (n) { return '$' + Number(n || 0).toLocaleString('es-AR'); };
  var primerNombre = function (n) { return String(n || '').trim().split(/\s+/)[0] || ''; };
  var numero = function (n) { return n === null || n === undefined || n === '' ? '—' : String(n).replace('.', ','); };

  // Número argentino → formato de wa.me (549 + característica + número)
  function waNumero(texto) {
    var d = String(texto).replace(/\D/g, '');
    d = d.replace(/^54/, '').replace(/^9/, '').replace(/^0/, '');
    if (d.length === 12 && d.slice(2, 4) === '15') d = d.slice(0, 2) + d.slice(4);
    return '549' + d;
  }
  // Sin número cargado en la Ficha, WhatsApp se abre con el mensaje listo y se elige el contacto a mano.
  function abrirWhatsApp(numeroTexto, texto) {
    var destino = String(numeroTexto || '').replace(/\D/g, '') ? waNumero(numeroTexto) : '';
    window.open('https://wa.me/' + destino + '?text=' + encodeURIComponent(texto), '_blank');
  }
  function mensajePara(c, campania) {
    return (MENSAJES[campania] || '').replace(/\{nombre\}/g, primerNombre(c.nombre));
  }

  function toast(msg) {
    var t = r('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(function () { t.classList.remove('show'); }, 2800);
  }
  function mostrarError(msg) { var e = r('err'); e.textContent = msg; e.classList.toggle('hidden', !msg); }

  function fechaAMs(txt) {
    var m = String(txt || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    return m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getTime() : 0;
  }
  function hoyMs() { return fechaAMs(datos && datos.hoy) || Date.now(); }
  // ¿Ya se le hizo esta campaña hace menos de DIAS_REPETIR días?
  function campaniaReciente(c, campania) {
    return (c.contactos || []).some(function (x) {
      return x.campania === campania && (hoyMs() - fechaAMs(x.fecha)) / 86400000 < DIAS_REPETIR;
    });
  }
  function tieneRespuesta(x) { return !!(x.llegada || x.favoritas || x.noGusto || x.problema || x.mejorar || x.comentario); }

  /* ---------- Datos ---------- */
  function guardarContacto(c, campania, campos) {
    return ctx.api('/api/panel/crm/accion', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ cliente: c.nombre, campania: campania }, campos || {}))
    });
  }

  function cargar() {
    if (cargando) return Promise.resolve();
    cargando = true;
    mostrarError('');
    return ctx.api('/api/panel/crm/datos')
      .then(function (d) { datos = d; ultimaCarga = Date.now(); render(); })
      .catch(function (err) { if (!err.vencida) { mostrarError(err.message); if (!datos) r('estado').textContent = ''; } })
      .then(function () { cargando = false; });
  }

  function render() {
    if (!datos) return;
    var res = datos.resumen || {};
    r('estado').textContent = 'Semana en curso: ' + datos.semanaEnCurso + ' · ' + datos.total + ' clientes · ' +
      'fieles ' + (res['Fiel'] || 0) + ' · atrasados ' + (res['Atrasado'] || 0) + ' · perdidos ' + (res['Habitual perdido'] || 0);

    var av = datos.avisos || {}, partes = [];
    if (av.sinCliente) partes.push('Hay <b>' + av.sinCliente + '</b> pedido(s) sin cliente en la columna N del Libro Diario: no se cuentan hasta que los completes.');
    if (av.noEstaEnFicha && av.noEstaEnFicha.length) partes.push('No están en la Ficha de clientes: <b>' + esc(av.noEstaEnFicha.join(', ')) + '</b>.');
    r('avisos').innerHTML = partes.join('<br>');
    r('avisos').classList.toggle('hidden', !partes.length);

    renderEscribir(); renderDifusion(); renderTodos(); renderRespuestas();
  }

  /* ---------- Para escribir ---------- */
  function indiceDe(c) { return datos.clientes.indexOf(c); }

  function stats(c) {
    var partes = [];
    if (c.ritmo) partes.push(numero(c.ritmo) + ' viandas por semana');
    partes.push('último pedido ' + (c.ultimoPedido || '—') + (c.desdeUltimo ? ' (hace ' + c.desdeUltimo + ' sem.)' : ''));
    partes.push('gastó ' + plata(c.gastado));
    return partes.join(' · ');
  }

  function tarjetaEscribir(c, campania) {
    var i = indiceDe(c);
    var tend = c.tendencia === 'Baja' ? ' <span class="badge rojo">consume menos</span>' : '';
    var accion;
    if (pendiente[c.nombre] === campania) {
      accion = '<div class="confirma">¿Mandaste el mensaje?' +
        '<div class="chips"><button class="btn wa sm" type="button" style="width:auto" data-acc="mande" data-i="' + i + '" data-c="' + esc(campania) + '">Sí, lo mandé</button>' +
        '<button class="btn ghost sm" type="button" data-acc="nomande" data-i="' + i + '">Todavía no</button>' +
        '<button class="btn ghost sm" type="button" data-acc="reabrir" data-i="' + i + '" data-c="' + esc(campania) + '">Abrir WhatsApp de nuevo</button></div></div>';
    } else {
      accion = '<button class="btn wa" type="button" data-acc="escribir" data-i="' + i + '" data-c="' + esc(campania) + '">' +
        (c.whatsapp ? 'Escribir por WhatsApp' : 'Abrir WhatsApp con el mensaje') + '</button>' +
        (c.whatsapp ? '' : '<div class="falta" style="margin-top:8px">Todavía no tiene el WhatsApp cargado en la Ficha: se abre WhatsApp con el mensaje listo y elegís el contacto vos.</div>');
    }
    return '<div class="card"><div class="row"><div><div class="name">' + esc(c.nombre) + '</div><div class="meta">' + esc(stats(c)) + '</div></div>' +
      '<span class="badge seg ' + CLASE_SEG[c.segmento] + '">' + esc(c.segmento) + '</span></div>' + (tend ? '<div style="margin-top:6px">' + tend + '</div>' : '') +
      '<div style="margin-top:10px">' + accion + '</div></div>';
  }

  function listaCampania(titulo, ayuda, campania, clientes) {
    return '<h3 class="seccion">' + esc(titulo) + ' <span class="pill gris">' + clientes.length + '</span></h3>' +
      '<div class="sub" style="margin-bottom:10px">' + ayuda + '</div>' +
      (clientes.length ? clientes.map(function (c) { return tarjetaEscribir(c, campania); }).join('') :
        '<div class="empty">No hay nadie para escribirle por ahora. 🙌</div>');
  }

  function formularioHtml(c, campania) {
    var nuevo = campania === 'Opinión nuevo';
    var op = campania === 'Pedir opinión' || nuevo;
    function campo(clave, etiqueta, ph) {
      return '<label class="f">' + etiqueta + '<textarea rows="2" data-f="' + clave + '" placeholder="' + esc(ph || '') + '"></textarea></label>';
    }
    var selector = '<label class="f">Campaña<select data-f="campania">' + datos.campanias.map(function (x) {
      return '<option' + (x === campania ? ' selected' : '') + '>' + esc(x) + '</option>';
    }).join('') + '</select></label>';
    var campos = '';
    if (nuevo) {
      campos = campo('favoritas', 'Qué le pareció de las viandas', 'Porción, sabor, presentación…') +
        campo('noGusto', 'Qué no le gustó') +
        campo('llegada', 'Servicio: entrega y atención') +
        campo('problema', 'Algún problema') + campo('mejorar', 'Qué mejoraría') + campo('comentario', 'Comentario');
    } else {
      campos = (op ? campo('llegada', 'Cómo llegan las viandas', 'Gusto, sabor, puntualidad, estado…') +
            campo('favoritas', 'Las que más le gustaron') + campo('noGusto', 'Las que no le gustaron') : '') +
        campo('problema', 'Algún problema') +
        campo('mejorar', 'Qué mejoraría') +
        campo('comentario', op ? 'Comentario' : 'Qué contó / motivo', op ? '' : 'Por qué dejó de pedir, lo que haya dicho…');
    }
    return '<div class="formu" data-form="' + esc(c.nombre) + '">' +
      '<div class="meta" style="font-weight:700;margin-bottom:6px">Anotar lo que respondió ' + esc(primerNombre(c.nombre)) + '</div>' + selector + campos +
      '<div class="chips"><button class="btn wa sm" type="button" style="width:auto" data-acc="guardar" data-i="' + indiceDe(c) + '">Guardar respuesta</button>' +
      '<button class="btn ghost sm" type="button" data-acc="cancelar">Cancelar</button></div></div>';
  }

  function renderEscribir() {
    var fieles = [], perdidos = [], nuevos = [], esperando = [];
    datos.clientes.forEach(function (c) {
      var puede = c.puedeEscribir === 'Sí';
      if (c.segmento === 'Fiel' && puede && !campaniaReciente(c, 'Pedir opinión')) fieles.push(c);
      if (c.segmento === 'Habitual perdido' && puede && !campaniaReciente(c, '¿Pasó algo?')) perdidos.push(c);
      // Primer y único pedido en la semana en curso: todavía no recibió las viandas.
      var sinRecibir = c.yaPidio && c.pedidos === 1;
      if (c.opinionNuevo && !sinRecibir && puede && !(c.contactos || []).some(function (x) { return x.campania === 'Opinión nuevo'; })) nuevos.push(c);

      // Contactados hace poco y todavía sin respuesta anotada
      var u = (c.contactos || [])[0];
      if (u && (u.campania === 'Pedir opinión' || u.campania === '¿Pasó algo?' || u.campania === 'Opinión nuevo') &&
          (hoyMs() - fechaAMs(u.fecha)) / 86400000 <= 60 && !c.contactos.some(tieneRespuesta)) esperando.push(c);
    });

    var total = fieles.length + perdidos.length + nuevos.length;
    r('pill').textContent = total; r('pill').classList.toggle('hidden', !total);

    var espera = esperando.length ?
      '<h3 class="seccion">Esperando respuesta <span class="pill gris">' + esperando.length + '</span></h3>' +
      '<div class="sub" style="margin-bottom:10px">Les escribiste y todavía no anotaste qué contestaron. Cuando te respondan, tocá <b>Anotar respuesta</b>.</div>' +
      esperando.map(function (c) {
        var u = c.contactos[0];
        return '<div class="card"><div class="row"><div><div class="name">' + esc(c.nombre) + '</div><div class="meta">' + esc(u.campania) + ' · le escribiste el ' + esc(u.fecha) + '</div></div>' +
          '<button class="btn dark sm" type="button" data-acc="responder" data-i="' + indiceDe(c) + '" data-c="' + esc(u.campania) + '">Anotar respuesta</button></div>' +
          (formulario && formulario.nombre === c.nombre ? formularioHtml(c, formulario.campania) : '') + '</div>';
      }).join('') : '';

    var ayudaNuevos = datos.nuevosDesde ?
      'Compraron por primera vez desde ' + esc(datos.nuevosDesde.toLowerCase()) + ' y ya recibieron las viandas. Quedan acá hasta que les escribas.' :
      'Hicieron su primer pedido hace poco. Una vez que probaron las viandas, contale que te cuenten qué les pareció.';
    var sinFicha = datos.nuevosSinFicha || [];
    if (sinFicha.length) ayudaNuevos += '<br><b>Faltan en la lista</b> (completá “Cliente (ficha)” en el Libro Diario): ' + esc(sinFicha.join(', ')) + '.';

    r('s-escribir').innerHTML =
      listaCampania('Fieles: pedir opinión', 'Piden con regularidad y están al día. Se les escribe una sola vez cada ' + DIAS_REPETIR + ' días. Los que más gastaron van primero.', 'Pedir opinión', fieles) +
      listaCampania('Nuevos: pedir opinión', ayudaNuevos, 'Opinión nuevo', nuevos) +
      listaCampania('Habitual perdido: ¿pasó algo?', 'Pedían con regularidad y dejaron de hacerlo. Los que más gastaron van primero.', '¿Pasó algo?', perdidos) +
      espera;
  }

  function escribir(c, campania) {
    abrirWhatsApp(c.whatsapp, mensajePara(c, campania));
    pendiente[c.nombre] = campania;
    renderEscribir(); renderTodos();
  }

  function confirmarEnvio(c, campania) {
    guardarContacto(c, campania)
      .then(function () { delete pendiente[c.nombre]; toast('Anotado: le escribiste a ' + primerNombre(c.nombre)); return cargar(); })
      .catch(function (e) { if (!e.vencida) toast(e.message); });
  }

  function guardarRespuesta(c) {
    var cont = Array.prototype.filter.call(r('s-' + sub).querySelectorAll('[data-form]'), function (x) { return x.dataset.form === c.nombre; })[0];
    if (!cont) return;
    var campos = {};
    Array.prototype.forEach.call(cont.querySelectorAll('[data-f]'), function (x) { campos[x.dataset.f] = x.value.trim(); });
    var campania = campos.campania; delete campos.campania;
    var hay = Object.keys(campos).some(function (k) { return campos[k]; });
    if (!hay && !confirm('No escribiste ninguna respuesta. ¿Guardar igual solo como contacto?')) return;
    var boton = cont.querySelector('[data-acc="guardar"]');
    boton.disabled = true; boton.textContent = 'Guardando…';
    guardarContacto(c, campania, campos)
      .then(function () { formulario = null; delete pendiente[c.nombre]; toast('Respuesta de ' + primerNombre(c.nombre) + ' guardada'); return cargar(); })
      .catch(function (e) { boton.disabled = false; boton.textContent = 'Guardar respuesta'; if (!e.vencida) toast(e.message); });
  }

  /* ---------- Todos ---------- */
  function renderTodos() {
    var q = (r('s-todos').querySelector('[data-r="buscar"]') || {}).value || '';
    var enfoque = document.activeElement && document.activeElement.getAttribute && document.activeElement.getAttribute('data-r') === 'buscar';
    var qn = ctx.util.sinTildes(q);

    var chips = ['Todos'].concat(SEGMENTOS).map(function (s) {
      var n = s === 'Todos' ? datos.total : (datos.resumen[s] || 0);
      return '<button class="chipf ' + (filtro === s ? 'on' : '') + '" type="button" data-filtro="' + esc(s) + '">' + esc(s) + ' <b>' + n + '</b></button>';
    }).join('');

    var lista = datos.clientes.filter(function (c) {
      return (filtro === 'Todos' || c.segmento === filtro) &&
        (!qn || ctx.util.sinTildes(c.nombre + ' ' + c.whatsapp).indexOf(qn) >= 0);
    });

    r('s-todos').innerHTML =
      '<input class="search" data-r="buscar" placeholder="Buscar por nombre o WhatsApp…" value="' + esc(q) + '">' +
      '<div class="filtros">' + chips + '</div>' +
      (lista.length ? lista.map(tarjetaTodos).join('') : '<div class="empty">No hay coincidencias.</div>');

    if (enfoque) { var b = r('s-todos').querySelector('[data-r="buscar"]'); b.focus(); b.setSelectionRange(q.length, q.length); }
  }

  function dato(t, v) { return '<div class="dato"><span>' + esc(t) + '</span><b>' + esc(v) + '</b></div>'; }

  function tarjetaTodos(c) {
    var i = indiceDe(c);
    var abiertoEste = abierto === c.nombre;
    var tend = c.tendencia && c.tendencia !== '—' && c.tendencia !== 'Sin dato' ? (c.tendencia === 'Baja' ? ' · ⬇ consume menos' : c.tendencia === 'Sube' ? ' · ⬆ consume más' : '') : '';
    var camp = CAMPANIA_DE[c.segmento];
    var detalle = '';
    if (abiertoEste) {
      var hist = (c.contactos || []).map(function (x) {
        return '<div class="hist"><b>' + esc(x.fecha) + '</b> · ' + esc(x.campania) +
          [['Llegada', x.llegada], ['Favoritas', x.favoritas], ['No le gustó', x.noGusto], ['Problema', x.problema], ['Mejoraría', x.mejorar], ['Comentario', x.comentario]]
            .filter(function (p) { return p[1]; }).map(function (p) { return '<div><span>' + p[0] + ':</span> ' + esc(p[1]) + '</div>'; }).join('') + '</div>';
      }).join('') || '<div class="meta">Todavía no hay contactos anotados.</div>';
      detalle = '<div class="detalle">' +
        '<div class="datos">' + dato('Pedidos', c.pedidos) + dato('Viandas en total', c.viandas) + dato('Viandas por semana', numero(c.ritmo)) +
          dato('Le alcanzan (sem.)', numero(c.cobertura)) + dato('Atraso (sem.)', c.atraso ? numero(c.atraso) : '0') + dato('Gastó', plata(c.gastado)) +
          dato('WhatsApp', c.whatsapp || '—') + dato('Zona', c.zona || '—') + dato('Estado en la Ficha', c.estadoFicha || '—') + '</div>' +
        (c.notas && c.notas.length ? '<div class="meta" style="margin:6px 0">' + esc(c.notas.join('. ')) + '</div>' : '') +
        '<div class="meta" style="margin:10px 0 4px;font-weight:700">¿Se puede escribir? ' + esc(c.puedeEscribir) + '</div>' +
        '<div class="chips">' +
          (camp ? '<button class="btn wa sm" type="button" style="width:auto" data-acc="escribir" data-i="' + i + '" data-c="' + esc(camp) + '">Escribir: ' + esc(camp) + '</button>' : '') +
          (c.opinionNuevo ? '<button class="btn wa sm" type="button" style="width:auto" data-acc="escribir" data-i="' + i + '" data-c="Opinión nuevo">Escribir: Opinión nuevo</button>' : '') +
          '<button class="btn dark sm" type="button" data-acc="responder" data-i="' + i + '" data-c="' + esc(camp || (c.opinionNuevo ? 'Opinión nuevo' : 'Otra')) + '">Anotar respuesta</button></div>' +
          (c.yaPidio ? '<div class="meta" style="margin:8px 0 0">Ya pidió esta semana.</div>' : (c.difusionActual ? '<div class="meta" style="margin:8px 0 0">Difusión esta semana: <b>' + esc(c.difusionActual.grupo) + '</b>' + (c.difusionActual.prob ? ' (≈' + c.difusionActual.prob + '%)' : '') + ' · ' + esc(c.difusionActual.motivo) + '</div>' : '')) +
        (pendiente[c.nombre] ? '<div class="confirma">¿Mandaste el mensaje?<div class="chips"><button class="btn wa sm" type="button" style="width:auto" data-acc="mande" data-i="' + i + '" data-c="' + esc(pendiente[c.nombre]) + '">Sí, lo mandé</button><button class="btn ghost sm" type="button" data-acc="nomande" data-i="' + i + '">Todavía no</button></div></div>' : '') +
        (formulario && formulario.nombre === c.nombre ? formularioHtml(c, formulario.campania) : '') +
        '<div class="meta" style="margin:12px 0 4px;font-weight:700">Contactos anotados</div>' + hist + '</div>';
    }
    return '<div class="card cl ' + (abiertoEste ? 'open' : '') + '" data-nombre="' + esc(c.nombre) + '">' +
      '<div class="row"><div><div class="name">' + esc(c.nombre) + '</div><div class="meta">' + esc(stats(c) + tend) + '</div></div>' +
      '<span class="badge seg ' + CLASE_SEG[c.segmento] + '">' + esc(c.segmento) + '</span></div>' + detalle + '</div>';
  }

  /* ---------- Difusión ---------- */
  var GRUPOS = ['Muy probable', 'Probable', 'Puede ser'];
  var CLASE_GRUPO = { 'Muy probable': 'fiel', 'Probable': 'atrasado', 'Puede ser': 'ocasional' };

  function copiar(texto, mensaje) {
    function listo() { toast(mensaje); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(texto).then(listo, function () { copiarViejo(texto); listo(); });
    } else { copiarViejo(texto); listo(); }
  }
  function copiarViejo(texto) {
    var t = document.createElement('textarea');
    t.value = texto; t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(t);
  }
  // La predicción que corresponde a la semana elegida (y null si no se incluye).
  function difDe(c) { return semDif === 'actual' ? c.difusionActual : c.difusion; }

  function gruposDifusion() {
    var por = {};
    GRUPOS.forEach(function (g) { por[g] = []; });
    datos.clientes.forEach(function (c) { var d = difDe(c); if (d && por[d.grupo]) por[d.grupo].push(c); });
    GRUPOS.forEach(function (g) { por[g].sort(function (a, b) { return b.gastado - a.gastado; }); });
    return por;
  }

  function renderDifusion() {
    var d = datos.difusion || {}, prueba = d.prueba, por = gruposDifusion();
    var total = GRUPOS.reduce(function (n, g) { return n + por[g].length; }, 0);

    var pruebaHtml = '';
    if (prueba && prueba.semanas) {
      var pc = function (v) { return v === null || v === undefined ? '—' : v + '%'; };
      pruebaHtml = '<div class="aviso"><b>¿Qué tan bien acierta?</b> Probé este criterio con las últimas ' + prueba.semanas + ' semanas: ' +
        'de los clientes que marcó como <b>Muy probable</b>, compró el <b>' + pc(prueba.grupos['Muy probable'].acierto) + '</b>; ' +
        'como <b>Probable</b>, el <b>' + pc(prueba.grupos['Probable'].acierto) + '</b>; y como <b>Puede ser</b>, el <b>' + pc(prueba.grupos['Puede ser'].acierto) + '</b>. ' +
        'Además, el <b>' + pc(prueba.cobertura) + '</b> de los que compraron cada semana estaba en la lista.</div>';
    }

    var yaPidieron = datos.clientes.filter(function (c) { return c.yaPidio; }).length;
    var selector = '<div class="filtros" style="margin-bottom:10px">' +
      '<button class="chipf ' + (semDif === 'actual' ? 'on' : '') + '" type="button" data-semdif="actual">Esta semana (' + esc(d.despuesDe || '—') + ')</button>' +
      '<button class="chipf ' + (semDif === 'siguiente' ? 'on' : '') + '" type="button" data-semdif="siguiente">La semana que sigue</button></div>';
    var titulo = semDif === 'actual' ? 'Difusión para ' + esc(d.despuesDe || 'esta semana') : 'Difusión para la semana que sigue a ' + esc(d.despuesDe || '—');
    var ayuda = semDif === 'actual' ?
      total + ' clientes que todavía no pidieron esta semana. Ya pidieron ' + yaPidieron + ' y no están en la lista.' :
      total + ' clientes para la semana que sigue (incluye a los que ya pidieron esta semana y podrían volver a pedir).';
    var cabecera = selector + '<div class="row" style="margin-bottom:10px"><div><h3 class="seccion" style="margin:0">' + titulo + '</h3>' +
      '<div class="sub">' + ayuda + ' El porcentaje es cuántos de los que estaban en su misma situación compraron la semana siguiente, en tus semanas anteriores. Ordenados por lo que gastaron.</div></div>' +
      (total ? '<button class="btn ghost sm" type="button" data-acc="copiar" data-g="__todos" data-t="n">Copiar todos los nombres</button>' : '') + '</div>';

    var bloques = GRUPOS.map(function (g) {
      var lista = por[g];
      var items = lista.length ? lista.map(function (c) {
        return '<div class="difu"><div><div class="name" style="font-size:15px">' + esc(c.nombre) +
          (difDe(c).prob ? ' <span class="prob">≈' + difDe(c).prob + '%</span>' : '') + '</div><div class="meta">' + esc(difDe(c).motivo) +
          ' · ' + (c.ritmo ? numero(c.ritmo) + ' viandas por semana' : 'sin ritmo todavía') + '</div></div>' +
          (c.whatsapp ? '' : '<span class="badge rojo">sin WhatsApp</span>') + '</div>';
      }).join('') : '<div class="empty" style="padding:14px">Nadie en este grupo.</div>';
      return '<div class="card"><div class="row"><div class="name">' + esc(g) + ' <span class="badge seg ' + CLASE_GRUPO[g] + '">' + lista.length + '</span></div>' +
        (lista.length ? '<div class="chips" style="margin:0"><button class="btn ghost sm" type="button" data-acc="copiar" data-g="' + esc(g) + '" data-t="n">Copiar nombres</button>' +
        '<button class="btn ghost sm" type="button" data-acc="copiar" data-g="' + esc(g) + '" data-t="w">Copiar números</button></div>' : '') + '</div>' + items + '</div>';
    }).join('');

    r('s-difusion').innerHTML = pruebaHtml + cabecera + bloques;
  }

  function copiarGrupo(g, tipo) {
    var por = gruposDifusion();
    var lista = g === '__todos' ? GRUPOS.reduce(function (a, x) { return a.concat(por[x]); }, []) : por[g];
    var items = lista.filter(function (c) { return tipo === 'n' || c.whatsapp; });
    var texto = items.map(function (c) { return tipo === 'n' ? c.nombre : c.whatsapp; }).join('\n');
    copiar(texto, (tipo === 'n' ? 'Copiaste ' + items.length + ' nombres' : 'Copiaste ' + items.length + ' números'));
  }

  /* ---------- Respuestas ---------- */
  function renderRespuestas() {
    var lista = datos.respuestas || [];
    r('pill-resp').textContent = lista.length; r('pill-resp').classList.toggle('hidden', !lista.length);
    if (!lista.length) {
      r('s-respuestas').innerHTML = '<div class="empty">Todavía no anotaste respuestas. Cuando un cliente te conteste, tocá <b>Anotar respuesta</b>.</div>';
      return;
    }
    var grupos = [['Cómo llegan las viandas', 'llegada'], ['Las que más les gustaron', 'favoritas'], ['Las que no les gustaron', 'noGusto'],
      ['Problemas', 'problema'], ['Qué mejorarían', 'mejorar'], ['Comentarios y motivos', 'comentario']];
    r('s-respuestas').innerHTML =
      '<div class="sub" style="margin-bottom:10px">Todo lo que respondieron, ordenado por tema. ' + lista.length + ' respuesta(s) anotadas.</div>' +
      grupos.map(function (g) {
        var items = lista.filter(function (x) { return x[g[1]]; });
        if (!items.length) return '';
        return '<div class="card"><div class="name" style="font-size:15px">' + g[0] + ' <span class="pill gris">' + items.length + '</span></div>' +
          items.map(function (x) {
            return '<div class="resp"><span>' + esc(x.cliente) + ' · ' + esc(x.fecha) + '</span>' + esc(x[g[1]]) + '</div>';
          }).join('') + '</div>';
      }).join('');
  }

  /* ---------- Navegación ---------- */
  function elegirSub(s) {
    sub = s;
    Array.prototype.forEach.call(raiz.querySelectorAll('.stab'), function (b) { b.classList.toggle('on', b.dataset.sub === s); });
    ['escribir', 'difusion', 'todos', 'respuestas'].forEach(function (t) { r('s-' + t).classList.toggle('hidden', t !== s); });
  }

  Panel.registrar({
    id: 'crm', titulo: 'CRM', icono: '💬', roles: ['admin'],
    montar: function (contenedor, c) {
      raiz = contenedor; ctx = c;
      raiz.classList.add('t-clientes', 't-crm');
      raiz.innerHTML = ESQUELETO;

      raiz.addEventListener('click', function (e) {
        var s = e.target.closest('[data-sub]');
        if (s) { elegirSub(s.dataset.sub); return; }

        var sd = e.target.closest('[data-semdif]');
        if (sd) { semDif = sd.dataset.semdif; renderDifusion(); return; }

        var f = e.target.closest('[data-filtro]');
        if (f) { filtro = f.dataset.filtro; renderTodos(); return; }

        var b = e.target.closest('[data-acc]');
        if (b) {
          var cliente = datos && datos.clientes[Number(b.dataset.i)];  // (en 'copiar' no se usa)
          switch (b.dataset.acc) {
            case 'recargar': cargar(); break;
            case 'escribir': case 'reabrir': escribir(cliente, b.dataset.c); break;
            case 'mande': confirmarEnvio(cliente, b.dataset.c); break;
            case 'nomande': delete pendiente[cliente.nombre]; renderEscribir(); renderTodos(); break;
            case 'responder': formulario = { nombre: cliente.nombre, campania: b.dataset.c }; abierto = cliente.nombre; renderEscribir(); renderTodos(); break;
            case 'guardar': guardarRespuesta(cliente); break;
            case 'cancelar': formulario = null; renderEscribir(); renderTodos(); break;
            case 'copiar': copiarGrupo(b.dataset.g, b.dataset.t); break;
          }
          return;
        }

        // Tocar una tarjeta de "Todos" abre o cierra su detalle (no si tocás un campo o botón).
        var card = e.target.closest('.cl');
        if (card && !e.target.closest('button, input, textarea, select, label, .detalle')) {
          abierto = abierto === card.dataset.nombre ? null : card.dataset.nombre;
          renderTodos();
        }
      });
      raiz.addEventListener('input', function (e) { if (e.target.matches('[data-r="buscar"]')) renderTodos(); });
    },
    mostrar: function () { if (!datos || Date.now() - ultimaCarga > 30000) cargar(); },
    salir: function () { datos = null; semDif = 'actual'; abierto = null; formulario = null; pendiente = {}; ultimaCarga = 0; }
  });
})();
