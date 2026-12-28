/* Pestaña CRM (solo admin): a quién escribirle y qué respondió cada cliente.
   Los datos salen de la planilla (pestañas "CRM Clientes" y "CRM Seguimiento") a través del script del CRM.
   La pantalla principal es una sola lista corta: a quién escribirle esta semana. Lo demás está en "Más".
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
  // Para volver a escribir a quien había tenido una queja.
  MENSAJES['Queja'] =
    'Buenasss {nombre}! Acá Bauti de AIBEH 😊\n\nQuería saber si quedó todo bien con lo que nos contaste. Cualquier cosa avisame, nos ayuda un montón para mejorar ❤️';
  // Días hasta volver a escribirle, según cómo fue la última vez.
  var PLAZOS = { 'Positivo': 90, 'Negativo': 60, 'Queja': 14, 'Sin respuesta': 90 };
  var PLAZO_COMUN = 90;          // contactos anotados sin resultado
  var RESULTADOS = [['Positivo', '👍 Positivo'], ['Negativo', '👎 Negativo'], ['Queja', '⚠️ Queja'], ['Sin respuesta', 'No contestó aún']];
  var CAMPANIA_DE = { 'Fiel': 'Pedir opinión', 'Habitual perdido': '¿Pasó algo?' };
  var SEGMENTOS = ['Habitual perdido', 'Atrasado', 'Fiel', 'Nuevo', 'Ocasional'];
  var CLASE_SEG = { 'Habitual perdido': 'perdido', 'Atrasado': 'atrasado', 'Fiel': 'fiel', 'Nuevo': 'nuevo', 'Ocasional': 'ocasional' };

  var raiz, ctx;
  var datos = null;
  var CUPO = 10;                 // como mucho esta cantidad de mensajes por semana
  var vista = 'semana';          // semana | mas
  var sub = 'difusion';          // dentro de "Más": difusion | todos | respuestas
  var recien = [];               // anotados en esta visita: { nombre, campania, fecha, resultado, texto, fila, nuevo }
  var telEscrito = {};           // nombre -> número a medio escribir
  var esperaAbierta = false;
  var filtro = 'Todos';          // segmento elegido en "Todos"
  var abierto = null;            // cliente con el detalle abierto (nombre)
  var formulario = null;         // { nombre, campania, fecha, resultado, texto, fila }: cuadro "Enviado" abierto
  var semDif = 'actual';         // difusión: 'actual' (la semana que se está vendiendo) o 'siguiente'
  var ultimaCarga = 0, cargando = false, toastT = null;

  var ESQUELETO =
    '<div class="barra-estado"><span class="txt sub" data-r="estado">Cargando…</span>' +
    '<button class="btn-claro" type="button" data-acc="recargar">↻ Actualizar</button></div>' +
    '<div class="err hidden" data-r="err"></div>' +
    '<section data-r="s-semana"></section>' +
    '<div data-r="mas" class="hidden">' +
      '<button class="btn ghost" type="button" data-acc="volver">‹ Volver a la lista</button>' +
      '<div class="aviso hidden" data-r="avisos" style="margin-top:12px"></div>' +
      '<nav class="stabs">' +
        '<button class="stab on" type="button" data-sub="difusion">Difusión</button>' +
        '<button class="stab" type="button" data-sub="todos">Todos</button>' +
        '<button class="stab" type="button" data-sub="respuestas">Respuestas <span class="pill gris hidden" data-r="pill-resp"></span></button>' +
      '</nav>' +
      '<section data-r="s-difusion"></section>' +
      '<section data-r="s-todos" class="hidden"></section>' +
      '<section data-r="s-respuestas" class="hidden"></section>' +
    '</div>' +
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
  function dosCifras(n) { return ('0' + n).slice(-2); }
  function ddmmaaaa(ms) { var d = new Date(ms); return dosCifras(d.getDate()) + '/' + dosCifras(d.getMonth() + 1) + '/' + d.getFullYear(); }
  function aIso(txt) { var p = String(txt || '').split('/'); return p.length === 3 ? p[2] + '-' + dosCifras(p[1]) + '-' + dosCifras(p[0]) : ''; }
  function deIso(iso) { var p = String(iso || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : ''; }
  function plazo(resultado) { return PLAZOS[resultado] || PLAZO_COMUN; }
  function proximoAviso(fecha, resultado) {
    var ms = fechaAMs(fecha);
    if (!ms) return '';
    var d = new Date(ms);
    d.setDate(d.getDate() + plazo(resultado));
    return ddmmaaaa(d.getTime());
  }
  function tieneRespuesta(x) { return !!(x.llegada || x.favoritas || x.noGusto || x.problema || x.mejorar || x.comentario); }

  /* ---------- Datos ---------- */
  function enviar(cuerpo) {
    return ctx.api('/api/panel/crm/accion', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo)
    });
  }
  function guardarContacto(c, campania, campos) {
    return enviar(Object.assign({ cliente: c.nombre, campania: campania }, campos || {}));
  }
  // Lo que sabe hacer el script del CRM que está publicado (el viejo no manda esta lista).
  function puede(funcion) { return ((datos && datos.funciones) || []).indexOf(funcion) >= 0; }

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
    r('estado').textContent = 'Semana en curso: ' + datos.semanaEnCurso;

    var av = datos.avisos || {}, partes = [];
    if (av.sinCliente) partes.push('Hay <b>' + av.sinCliente + '</b> pedido(s) sin cliente en la columna N del Libro Diario: no se cuentan hasta que los completes.');
    if (av.noEstaEnFicha && av.noEstaEnFicha.length) partes.push('No están en la Ficha de clientes: <b>' + esc(av.noEstaEnFicha.join(', ')) + '</b>.');
    r('avisos').innerHTML = partes.join('<br>');
    r('avisos').classList.toggle('hidden', !partes.length);

    renderSemana(); renderDifusion(); renderTodos(); renderRespuestas();
  }

  /* ---------- La lista de la semana ---------- */
  function indiceDe(c) { return datos.clientes.indexOf(c); }

  function stats(c) {
    var partes = [];
    if (c.ritmo) partes.push(numero(c.ritmo) + ' viandas por semana');
    partes.push('último pedido ' + (c.ultimoPedido || '—') + (c.desdeUltimo ? ' (hace ' + c.desdeUltimo + ' sem.)' : ''));
    partes.push('gastó ' + plata(c.gastado));
    return partes.join(' · ');
  }

  function ultimo(c) { return (c.contactos || [])[0]; }   // vienen del más nuevo al más viejo
  function diasDesde(x) { return Math.round((hoyMs() - fechaAMs(x.fecha)) / 86400000); }
  function buscarRecien(nombre) { return recien.filter(function (e) { return e.nombre === nombre; })[0]; }
  function quitarRecien(nombre) { recien = recien.filter(function (e) { return e.nombre !== nombre; }); }
  function porGasto(a, b) { return b.c.gastado - a.c.gastado; }

  // A quién conviene escribirle, en orden: quejas a revisar, nuevos, a quienes ya toca volver a escribir,
  // los que dejaron de pedir y los fieles.
  function candidatos() {
    var quejas = [], nuevos = [], volver = [], perdidos = [], fieles = [];
    datos.clientes.forEach(function (c) {
      if (buscarRecien(c.nombre) || /^No \(Ficha/.test(c.puedeEscribir)) return;
      var u = ultimo(c);
      if (u) {
        if (diasDesde(u) < plazo(u.resultado)) return;
        var queja = u.resultado === 'Queja';
        var campania = c.segmento === 'Habitual perdido' ? '¿Pasó algo?' : 'Pedir opinión';
        (queja ? quejas : volver).push({
          c: c, campania: campania, mensaje: queja ? 'Queja' : campania, icono: queja ? '⚠️' : '🔁',
          motivo: (queja ? 'Ver si se resolvió la queja' : 'Volver a escribirle') + ' · la última vez fue el ' + u.fecha
        });
        return;
      }
      if (c.puedeEscribir !== 'Sí') return;
      // Primer y único pedido en la semana en curso: todavía no recibió las viandas.
      var sinRecibir = c.yaPidio && c.pedidos === 1;
      function sumar(lista, camp, icono, motivo) { lista.push({ c: c, campania: camp, mensaje: camp, icono: icono, motivo: motivo }); }
      if (c.opinionNuevo && !sinRecibir) sumar(nuevos, 'Opinión nuevo', '🆕', 'Primera compra');
      else if (c.segmento === 'Habitual perdido') sumar(perdidos, '¿Pasó algo?', '💤', c.desdeUltimo ? 'Hace ' + c.desdeUltimo + ' sem. que no pide' : 'Dejó de pedir');
      else if (c.segmento === 'Fiel') sumar(fieles, 'Pedir opinión', '⭐', 'Pide seguido');
    });
    return { quejas: quejas.sort(porGasto), resto: nuevos.sort(porGasto).concat(volver.sort(porGasto), perdidos.sort(porGasto), fieles.sort(porGasto)) };
  }

  // Cuántas personas ya se escribieron en los últimos 7 días (para no pasar del cupo).
  function escritosEstaSemana() {
    var nombres = {};
    datos.clientes.forEach(function (c) {
      if ((c.contactos || []).some(function (x) { var d = diasDesde(x); return d >= 0 && d < 7; })) nombres[c.nombre] = true;
    });
    recien.forEach(function (e) { if (diasDesde(e) < 7) nombres[e.nombre] = true; });
    return Object.keys(nombres).length;
  }

  function telefonoHtml(c) {
    if (c.whatsapp) return '';
    if (!puede('telefono')) return '<div class="meta" style="margin-top:6px">Sin número: elegís el contacto en WhatsApp.</div>';
    return '<div class="tel"><input type="tel" inputmode="tel" data-tel="' + esc(c.nombre) + '" value="' + esc(telEscrito[c.nombre] || '') + '" ' +
      'placeholder="Falta el número: pegalo acá" aria-label="WhatsApp de ' + esc(c.nombre) + '">' +
      '<button class="btn dark sm" type="button" data-acc="telefono" data-i="' + indiceDe(c) + '">Guardar</button></div>';
  }

  function botones(c, campania, mensaje) {
    var i = indiceDe(c);
    return '<div class="acc"><button class="btn wa" type="button" data-acc="escribir" data-i="' + i + '" data-c="' + esc(mensaje) + '">WhatsApp</button>' +
      '<button class="btn ghost" type="button" data-acc="enviado" data-i="' + i + '" data-c="' + esc(campania) + '">Enviado</button></div>';
  }

  function fila(x) {
    var c = x.c, abierta = formulario && formulario.nombre === c.nombre;
    return '<div class="card fila"><div class="row"><div><div class="name">' + x.icono + ' ' + esc(c.nombre) + '</div><div class="meta">' + esc(x.motivo) + '</div></div>' +
      botones(c, x.campania, x.mensaje) + '</div>' + (abierta ? formularioHtml(c) : telefonoHtml(c)) + '</div>';
  }

  function textoProximo() {
    if (!formulario.resultado) return '';
    var fecha = proximoAviso(deIso(formulario.fecha), formulario.resultado);
    return fecha ? 'Te vuelvo a avisar el ' + fecha + '.' : '';
  }

  function formularioHtml(c) {
    var nombre = esc(primerNombre(c.nombre)), completo = puede('resultado');
    var etiqueta = !completo ? 'Lo que te contestó ' + nombre : formulario.resultado === 'Queja' ? '¿Qué pasó?' : 'Nota (opcional)';
    return '<div class="formu">' +
      (completo ?
        '<label class="f">¿Cuándo le escribiste?<input type="date" data-f="fecha" value="' + esc(formulario.fecha) + '" max="' + aIso(datos.hoy) + '"></label>' +
        '<div><div class="meta" style="margin-bottom:4px">¿Cómo fue?</div><div class="resultados">' + RESULTADOS.map(function (x) {
          var on = formulario.resultado === x[0];
          return '<button class="chipf ' + (on ? 'on' : '') + '" type="button" aria-pressed="' + on + '" data-acc="resultado" data-i="' + indiceDe(c) + '" data-v="' + x[0] + '">' + x[1] + '</button>';
        }).join('') + '</div></div>' : '') +
      '<label class="f">' + etiqueta + '<textarea rows="3" data-f="respuesta">' + esc(formulario.texto) + '</textarea></label>' +
      (completo ? '<div class="meta proximo">' + textoProximo() + '</div>' : '') +
      '<div class="chips" style="margin:0"><button class="btn wa sm" type="button" style="width:auto" data-acc="guardar" data-i="' + indiceDe(c) + '">Guardar</button>' +
      '<button class="btn ghost sm" type="button" data-acc="cancelar">Cancelar</button></div></div>';
  }

  function filaRecien(e) {
    var c = datos.clientes.filter(function (x) { return x.nombre === e.nombre; })[0];
    if (!c) return '';
    var i = indiceDe(c), abierta = formulario && formulario.nombre === c.nombre;
    var detalle = 'Enviado el ' + e.fecha + (e.resultado ? ' · ' + e.resultado + ' · te aviso el ' + proximoAviso(e.fecha, e.resultado) : '');
    return '<div class="card fila"><div class="row"><div><div class="name">✓ ' + esc(c.nombre) + '</div><div class="meta">' + esc(detalle) + '</div></div>' +
      (abierta ? '' : '<div class="acc">' +
        (e.fila && puede('resultado') ? '<button class="btn ghost sm" type="button" data-acc="corregir" data-i="' + i + '">Corregir</button>' : '') +
        (e.nuevo && puede('deshacer') ? '<button class="btn ghost sm" type="button" data-acc="deshacer" data-i="' + i + '">Deshacer</button>' : '') +
      '</div>') + '</div>' + (abierta ? formularioHtml(c) : '') + '</div>';
  }

  function renderSemana() {
    var grupos = candidatos();
    var escritos = escritosEstaSemana();
    // Las quejas se muestran siempre; el resto completa el cupo.
    var visibles = grupos.quejas.concat(grupos.resto.slice(0, Math.max(0, CUPO - escritos - grupos.quejas.length)));
    var quedan = grupos.quejas.length + grupos.resto.length - visibles.length;

    var titulo = visibles.length ? 'Para escribir esta semana <span class="pill">' + visibles.length + '</span>' :
      (escritos ? 'Listo por esta semana 🎉' : 'No hay nadie para escribirle por ahora 🙌');
    var ayuda = [];
    if (escritos) ayuda.push('Ya escribiste a ' + escritos + ' esta semana.');
    if (quedan) ayuda.push('Quedan ' + quedan + ' para más adelante.');

    var html = (puede('resultado') ? '' : '<div class="falta">Para anotar fecha y resultado falta pegar el archivo nuevo del CRM.</div>') +
      '<h3 class="seccion">' + titulo + '</h3>' +
      (ayuda.length ? '<div class="sub" style="margin-bottom:10px">' + ayuda.join(' ') + '</div>' : '') +
      visibles.map(fila).join('');

    var sinFicha = datos.nuevosSinFicha || [];
    if (sinFicha.length) {
      html += '<div class="falta">Compraron por primera vez y les falta “Cliente (ficha)” en el Libro Diario: <b>' + esc(sinFicha.join(', ')) + '</b>.</div>';
    }

    if (recien.length) html += '<h3 class="seccion">Recién anotados</h3>' + recien.map(filaRecien).join('');

    var esperando = datos.clientes.filter(function (c) {
      var u = ultimo(c);
      return !buscarRecien(c.nombre) && u && (u.resultado === 'Sin respuesta' || (!u.resultado && !tieneRespuesta(u))) && diasDesde(u) <= 60;
    });
    if (esperando.length) {
      html += '<button class="btn ghost plegar" type="button" data-acc="espera" aria-expanded="' + esperaAbierta + '">' +
        (esperaAbierta ? '▾' : '▸') + ' Esperando respuesta (' + esperando.length + ')</button>';
      if (esperaAbierta) {
        html += esperando.map(function (c) {
          var u = ultimo(c), abierta = formulario && formulario.nombre === c.nombre;
          return '<div class="card fila"><div class="row"><div><div class="name">' + esc(c.nombre) + '</div><div class="meta">Le escribiste el ' + esc(u.fecha) + '</div></div>' +
            (abierta ? '' : '<div class="acc"><button class="btn dark sm" type="button" data-acc="responder" data-i="' + indiceDe(c) + '">Anotar respuesta</button></div>') + '</div>' +
            (abierta ? formularioHtml(c) : '') + '</div>';
        }).join('');
      }
    }

    html += '<button class="btn ghost plegar" type="button" data-acc="mas">Más: difusión, todos los clientes y respuestas ›</button>';
    r('s-semana').innerHTML = html;
  }

  function redibujar() { renderSemana(); renderTodos(); }

  // Abre el cuadro "Enviado": nuevo (con la fecha de hoy) o sobre un contacto ya anotado.
  function abrirFormulario(c, campania, previo) {
    var res = previo && previo.resultado;
    formulario = {
      nombre: c.nombre, campania: previo ? previo.campania : campania,
      fecha: aIso(previo ? previo.fecha : datos.hoy),
      resultado: res && res !== 'Sin respuesta' ? res : '',
      texto: previo ? (previo.texto || previo.problema || previo.comentario || '') : '',
      fila: previo && previo.fila ? String(previo.fila) : ''
    };
    redibujar();
  }

  function marcarEnviado(c, campania, boton) {
    if (puede('resultado')) return abrirFormulario(c, campania);
    // Con el script viejo solo se puede anotar que se le escribió hoy.
    boton.disabled = true;
    guardarContacto(c, campania)
      .then(function () { quitarRecien(c.nombre); recien.push({ nombre: c.nombre, campania: campania, fecha: datos.hoy, nuevo: true }); redibujar(); return cargar(); })
      .catch(function (e) { boton.disabled = false; if (!e.vencida) toast(e.message); });
  }

  function guardar(c, boton) {
    var f = formulario;
    if (!f) return;
    var texto = String(f.texto || '').trim(), completo = puede('resultado'), campos;
    if (completo) {
      if (!f.fecha) { toast('Poné la fecha en que le escribiste'); return; }
      if (!f.resultado) { toast('Elegí cómo fue'); return; }
      campos = { fecha: f.fecha, resultado: f.resultado, fila: f.fila };
      campos[f.resultado === 'Queja' ? 'problema' : 'comentario'] = texto;
    } else {
      if (!texto) { toast('Escribí qué te contestó'); return; }
      campos = { comentario: texto };
    }
    boton.disabled = true; boton.textContent = 'Guardando…';
    guardarContacto(c, f.campania, campos)
      .then(function (resp) {
        var antes = buscarRecien(c.nombre);
        formulario = null;
        quitarRecien(c.nombre);
        if (completo) {
          recien.push({ nombre: c.nombre, campania: f.campania, fecha: deIso(f.fecha), resultado: f.resultado, texto: texto,
            fila: resp && resp.fila, nuevo: antes ? antes.nuevo : !f.fila });
        }
        toast('Guardado: ' + primerNombre(c.nombre));
        redibujar();
        return cargar();
      })
      .catch(function (e) { boton.disabled = false; boton.textContent = 'Guardar'; if (!e.vencida) toast(e.message); });
  }

  function deshacer(c, boton) {
    var e = buscarRecien(c.nombre);
    if (!e) return;
    boton.disabled = true;
    enviar({ accion: 'deshacer', cliente: c.nombre, campania: e.campania, fila: String(e.fila || '') })
      .then(function () {
        quitarRecien(c.nombre);
        // Al borrarse una fila, las de abajo suben un lugar.
        if (e.fila) recien.forEach(function (x) { if (x.fila > e.fila) x.fila -= 1; });
        formulario = null; toast('Listo, lo saqué de los enviados'); redibujar(); return cargar();
      })
      .catch(function (err) { boton.disabled = false; if (!err.vencida) toast(err.message); });
  }

  function guardarTelefono(c, boton) {
    var numeroTel = String(telEscrito[c.nombre] || '').trim();
    if (numeroTel.replace(/\D/g, '').length < 8) { toast('Escribí el número con característica'); return; }
    boton.disabled = true; boton.textContent = 'Guardando…';
    enviar({ accion: 'telefono', cliente: c.nombre, whatsapp: numeroTel })
      .then(function () { c.whatsapp = numeroTel; delete telEscrito[c.nombre]; toast('Número guardado en la Ficha'); redibujar(); })
      .catch(function (err) { boton.disabled = false; boton.textContent = 'Guardar'; if (!err.vencida) toast(err.message); });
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
        return '<div class="hist"><b>' + esc(x.fecha) + '</b> · ' + esc(x.campania) + (x.resultado ? ' · <b>' + esc(x.resultado) + '</b>' : '') +
          [['Llegada', x.llegada], ['Favoritas', x.favoritas], ['No le gustó', x.noGusto], ['Problema', x.problema], ['Mejoraría', x.mejorar], ['Comentario', x.comentario]]
            .filter(function (p) { return p[1]; }).map(function (p) { return '<div><span>' + p[0] + ':</span> ' + esc(p[1]) + '</div>'; }).join('') + '</div>';
      }).join('') || '<div class="meta">Todavía no hay contactos anotados.</div>';
      detalle = '<div class="detalle">' +
        '<div class="datos">' + dato('Pedidos', c.pedidos) + dato('Viandas en total', c.viandas) + dato('Viandas por semana', numero(c.ritmo)) +
          dato('Le alcanzan (sem.)', numero(c.cobertura)) + dato('Atraso (sem.)', c.atraso ? numero(c.atraso) : '0') + dato('Gastó', plata(c.gastado)) +
          dato('WhatsApp', c.whatsapp || '—') + dato('Zona', c.zona || '—') + dato('Estado en la Ficha', c.estadoFicha || '—') + '</div>' +
        (c.notas && c.notas.length ? '<div class="meta" style="margin:6px 0">' + esc(c.notas.join('. ')) + '</div>' : '') +
        (/^No \(Ficha/.test(c.puedeEscribir) ? '<div class="meta" style="margin:10px 0 4px;font-weight:700">¿Se puede escribir? ' + esc(c.puedeEscribir) + '</div>' : '') +
        '<div class="chips">' +
          (camp ? '<button class="btn wa sm" type="button" style="width:auto" data-acc="escribir" data-i="' + i + '" data-c="' + esc(camp) + '">Escribir: ' + esc(camp) + '</button>' : '') +
          (c.opinionNuevo ? '<button class="btn wa sm" type="button" style="width:auto" data-acc="escribir" data-i="' + i + '" data-c="Opinión nuevo">Escribir: Opinión nuevo</button>' : '') +
          '<button class="btn dark sm" type="button" data-acc="enviado" data-i="' + i + '" data-c="' + esc(camp || (c.opinionNuevo ? 'Opinión nuevo' : 'Otra')) + '">Enviado</button></div>' +
          (ultimo(c) ? '<div class="meta" style="margin:8px 0 0">Próximo aviso: <b>' + proximoAviso(ultimo(c).fecha, ultimo(c).resultado) + '</b></div>' : '') +
          (c.yaPidio ? '<div class="meta" style="margin:8px 0 0">Ya pidió esta semana.</div>' : (c.difusionActual ? '<div class="meta" style="margin:8px 0 0">Difusión esta semana: <b>' + esc(c.difusionActual.grupo) + '</b>' + (c.difusionActual.prob ? ' (≈' + c.difusionActual.prob + '%)' : '') + ' · ' + esc(c.difusionActual.motivo) + '</div>' : '')) +
        (formulario && formulario.nombre === c.nombre ? formularioHtml(c) : '') +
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
    var cuenta = {};
    datos.clientes.forEach(function (c) { (c.contactos || []).forEach(function (x) { if (x.resultado) cuenta[x.resultado] = (cuenta[x.resultado] || 0) + 1; }); });
    var resumen = Object.keys(cuenta).length ? '<div class="aviso">' + RESULTADOS.map(function (x) { return x[1] + ': <b>' + (cuenta[x[0]] || 0) + '</b>'; }).join(' · ') + '</div>' : '';
    if (!lista.length) {
      r('s-respuestas').innerHTML = resumen + '<div class="empty">Todavía no hay respuestas escritas.</div>';
      return;
    }
    var grupos = [['Cómo llegan las viandas', 'llegada'], ['Las que más les gustaron', 'favoritas'], ['Las que no les gustaron', 'noGusto'],
      ['Problemas', 'problema'], ['Qué mejorarían', 'mejorar'], ['Lo que contestaron', 'comentario']];
    r('s-respuestas').innerHTML = resumen +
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
    ['difusion', 'todos', 'respuestas'].forEach(function (t) { r('s-' + t).classList.toggle('hidden', t !== s); });
  }
  function elegirVista(v) {
    vista = v;
    r('s-semana').classList.toggle('hidden', v !== 'semana');
    r('mas').classList.toggle('hidden', v !== 'mas');
    window.scrollTo(0, 0);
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
            case 'mas': elegirVista('mas'); break;
            case 'volver': elegirVista('semana'); break;
            case 'espera': esperaAbierta = !esperaAbierta; renderSemana(); break;
            case 'escribir': abrirWhatsApp(cliente.whatsapp, mensajePara(cliente, b.dataset.c)); break;
            case 'enviado': abierto = cliente.nombre; marcarEnviado(cliente, b.dataset.c, b); break;
            case 'responder': abrirFormulario(cliente, ultimo(cliente).campania, ultimo(cliente)); break;
            case 'corregir': abrirFormulario(cliente, buscarRecien(cliente.nombre).campania, buscarRecien(cliente.nombre)); break;
            case 'resultado': if (formulario) { formulario.resultado = b.dataset.v; redibujar(); } break;
            case 'guardar': guardar(cliente, b); break;
            case 'cancelar': formulario = null; redibujar(); break;
            case 'deshacer': deshacer(cliente, b); break;
            case 'telefono': guardarTelefono(cliente, b); break;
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
      raiz.addEventListener('input', function (e) {
        var t = e.target;
        if (t.matches('[data-r="buscar"]')) renderTodos();
        else if (t.matches('[data-tel]')) telEscrito[t.dataset.tel] = t.value;
        else if (t.matches('[data-f="respuesta"]') && formulario) formulario.texto = t.value;
        else if (t.matches('[data-f="fecha"]') && formulario) {
          formulario.fecha = t.value;
          t.closest('.formu').querySelector('.proximo').textContent = textoProximo();
        }
      });
    },
    mostrar: function () { if (!datos || Date.now() - ultimaCarga > 30000) cargar(); },
    salir: function () { datos = null; semDif = 'actual'; abierto = null; formulario = null; recien = []; telEscrito = {}; esperaAbierta = false; vista = 'semana'; ultimaCarga = 0; }
  });
})();
