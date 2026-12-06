/* Pestaña CLIENTES (solo admin): registros nuevos, clientes con fueguitos, canjes y cumpleaños.
   Es el mismo contenido del panel /clientes de antes, ahora dentro de /admin. */
(function () {
  var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var WEB = location.origin.indexOf('localhost') >= 0 ? 'somosaibeh.com' : location.host;

  var raiz, ctx;
  var datos = { nuevos: [], clientes: [], cumples: [], canjes: [] };
  var abierto = null;     // cliente con el detalle abierto (fila)
  var sub = 'nuevos';     // sub-pestaña: nuevos | clientes | canjes
  var ultimaCarga = 0, cargando = false, toastT = null;

  var ESQUELETO =
    '<div class="barra-estado"><span class="txt sub">Registros, fueguitos y cumpleaños</span>' +
    '<button class="btn-claro" type="button" data-acc="recargar">↻ Actualizar</button></div>' +
    '<div class="err hidden" data-r="err"></div>' +
    '<div class="cumples hidden" data-r="cumples"><h2>🎂 Cumpleaños</h2>' +
      '<div class="sub">Los 10 🔥 de regalo se suman solos el día del cumple. Vos solo mandales el saludo.</div>' +
      '<div data-r="lista-cumples"></div></div>' +
    '<nav class="stabs">' +
      '<button class="stab on" type="button" data-sub="nuevos">Nuevos <span class="pill hidden" data-r="pill"></span></button>' +
      '<button class="stab" type="button" data-sub="clientes">Clientes</button>' +
      '<button class="stab" type="button" data-sub="canjes">Canjes <span class="pill hidden" data-r="pill-canjes"></span></button>' +
    '</nav>' +
    '<section data-r="s-nuevos"><div class="aviso">Cada vez que alguien se registra te llega un mail y aparece acá. Revisá el usuario y la contraseña y tocá <b>Dar de alta y enviar por WhatsApp</b>: se guarda la cuenta, se le suman los 10 🔥 de bienvenida y se abre WhatsApp con el mensaje listo.</div><div data-r="lista-nuevos"></div></section>' +
    '<section data-r="s-clientes" class="hidden"><input class="search" data-r="buscar" placeholder="Buscar por nombre, usuario o WhatsApp…"><div data-r="lista-clientes"></div></section>' +
    '<section data-r="s-canjes" class="hidden"><div class="aviso">Cada vez que un cliente canjea fueguitos recibe un cupón único. Cuando hace su pedido con ese cupón, el regalo te aparece solo en <b>Pedidos</b>, en el <b>Libro Diario</b> y en <b>Observaciones</b> (en rojo), y el cupón pasa a <b>Usado</b>.</div><div data-r="lista-canjes"></div></section>' +
    '<div class="toast" data-r="toast"></div>';

  function r(n) { return raiz.querySelector('[data-r="' + n + '"]'); }

  var esc = function (t) {
    return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  };
  var slug = function (n) {
    return n.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, '').trim().split(/\s+/).slice(0, 2).join('.');
  };
  var pass = function () {
    return ['mani', 'palta', 'limon', 'miel', 'menta', 'coco', 'nuez', 'kiwi'][Math.floor(Math.random() * 8)] + (100 + Math.floor(Math.random() * 900));
  };

  // Número argentino → formato de wa.me (549 + característica + número)
  function waNumero(texto) {
    var d = String(texto).replace(/\D/g, '');
    d = d.replace(/^54/, '').replace(/^9/, '').replace(/^0/, '');
    if (d.length === 12 && d.slice(2, 4) === '15') d = d.slice(0, 2) + d.slice(4);
    return '549' + d;
  }
  function abrirWhatsApp(ventana, numero, texto) {
    var url = 'https://wa.me/' + waNumero(numero) + '?text=' + encodeURIComponent(texto);
    if (ventana && !ventana.closed) ventana.location.href = url; else window.open(url, '_blank');
  }

  function toast(msg) {
    var t = r('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }

  function postear(tipo, campos) {
    return ctx.api('/api/panel/clientes/accion', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ tipo: tipo }, campos))
    });
  }

  function mostrarError(msg) { var e = r('err'); e.textContent = msg; e.classList.toggle('hidden', !msg); }

  function cargar() {
    if (cargando) return Promise.resolve();
    cargando = true;
    mostrarError('');
    return ctx.api('/api/panel/clientes/datos')
      .then(function (d) {
        // Lo que ya habías editado (usuario/contraseña) de los registros nuevos no se pisa al actualizar.
        var previos = {};
        datos.nuevos.forEach(function (c) { previos[c.fila] = c; });
        (d.nuevos || []).forEach(function (c) { var p = previos[c.fila]; if (p) { c.user = p.user; c.pass = p.pass; } });
        datos = Object.assign({ nuevos: [], clientes: [], cumples: [], canjes: [] }, d);
        ultimaCarga = Date.now();
        render();
      })
      .catch(function (err) { if (!err.vencida) mostrarError(err.message); })
      .then(function () { cargando = false; });
  }

  function render() { renderNuevos(); renderClientes(r('buscar').value); renderCumples(); renderCanjes(); }

  /* ---------- Canjes ---------- */
  function renderCanjes() {
    var lista = datos.canjes || [];
    var sinUsar = lista.filter(function (c) { return c.estado === 'Sin usar'; }).length;
    r('pill-canjes').textContent = sinUsar; r('pill-canjes').classList.toggle('hidden', !sinUsar);
    if (!lista.length) { r('lista-canjes').innerHTML = '<div class="empty">Todavía no hubo canjes.</div>'; return; }
    r('lista-canjes').innerHTML = lista.map(function (c) {
      var usado = c.estado !== 'Sin usar';
      return '<div class="card" style="' + (usado ? 'opacity:.7' : 'border-left:4px solid var(--brand)') + '">' +
        '<div class="row"><div>' +
          '<div class="name" style="font-family:ui-monospace,monospace;font-size:15px">' + esc(c.codigo) + '</div>' +
          '<div class="meta">' + esc(c.nombre) + ' (@' + esc(c.usuario) + ') · ' + esc(c.premio) + ' · −' + esc(c.fueguitos) + ' 🔥 · ' + esc(c.fecha) + '</div>' +
          (usado ? '<div class="meta">Usado el ' + esc(c.fechaUso) + (c.pedidoDe ? ' · pedido de ' + esc(c.pedidoDe) : '') + '</div>' : '') +
        '</div><span class="badge" style="' + (usado ? 'background:#eafaf0;color:var(--wa)' : '') + '">' + (usado ? 'Usado' : 'Sin usar') + '</span></div></div>';
    }).join('');
  }

  /* ---------- Nuevos ---------- */
  function renderNuevos() {
    var n = datos.nuevos.length;
    r('pill').textContent = n; r('pill').classList.toggle('hidden', !n);
    if (!n) { r('lista-nuevos').innerHTML = '<div class="empty">No hay registros nuevos. 🙌</div>'; return; }
    r('lista-nuevos').innerHTML = datos.nuevos.map(function (c, i) {
      c.user = c.user || slug(c.nombre); c.pass = c.pass || pass();
      return '<div class="card nuevo">' +
        '<div class="row"><div><div class="name">' + esc(c.nombre) + '</div><div class="meta">📱 ' + esc(c.whatsapp) + ' · ' + esc(c.fecha) + '</div></div><span class="badge">Nuevo</span></div>' +
        '<div class="creds">' +
          '<label class="f">Usuario<input data-u="' + i + '" value="' + esc(c.user) + '" autocapitalize="none"></label>' +
          '<label class="f">Contraseña<input data-p="' + i + '" value="' + esc(c.pass) + '" autocapitalize="none"></label>' +
        '</div>' +
        '<div class="err hidden" data-e="' + i + '"></div>' +
        '<button class="btn wa" type="button" data-acc="alta" data-i="' + i + '">Dar de alta y enviar por WhatsApp</button></div>';
    }).join('');
  }

  function darAlta(i) {
    var c = datos.nuevos[i];
    c.user = raiz.querySelector('[data-u="' + i + '"]').value.trim().toLowerCase();
    c.pass = raiz.querySelector('[data-p="' + i + '"]').value.trim();
    var boton = raiz.querySelector('[data-acc="alta"][data-i="' + i + '"]');
    var err = raiz.querySelector('[data-e="' + i + '"]');
    boton.disabled = true; boton.textContent = 'Guardando…';
    err.classList.add('hidden');
    var ventana = window.open('', '_blank'); // se abre ya para que el celular no la bloquee

    postear('alta', { fila: c.fila, usuario: c.user, password: c.pass })
      .then(function () {
        abrirWhatsApp(ventana, c.whatsapp,
          '¡Hola ' + c.nombre.split(' ')[0] + '! Ya tenés tu cuenta AIBEH.\n\nUsuario: ' + c.user + '\nContraseña: ' + c.pass +
          '\n\nEntrá en ' + WEB + ' y tocá el botón de arriba a la derecha. Desde tu Perfil podés cambiar la contraseña cuando quieras.\n\n¡Ya tenés 10 fueguitos de bienvenida!');
        toast('Listo: ' + c.user + ' dado de alta con 10 🔥');
        return cargar();
      })
      .catch(function (e) {
        if (ventana) ventana.close();
        if (e.vencida) return;
        boton.disabled = false; boton.textContent = 'Dar de alta y enviar por WhatsApp';
        err.textContent = e.message; err.classList.remove('hidden');
      });
  }

  /* ---------- Clientes ---------- */
  function renderClientes(q) {
    q = String(q || '').toLowerCase();
    var lista = datos.clientes.map(function (c, i) { return [c, i]; })
      .filter(function (par) { var c = par[0]; return !q || (c.nombre + c.usuario + c.whatsapp).toLowerCase().indexOf(q) >= 0; });
    if (!lista.length) {
      r('lista-clientes').innerHTML = '<div class="empty">' + (datos.clientes.length ? 'No hay coincidencias.' : 'Todavía no hay clientes con cuenta.') + '</div>';
      return;
    }
    r('lista-clientes').innerHTML = lista.map(function (par) {
      var c = par[0], i = par[1];
      return '<div class="card cl ' + (abierto === c.fila ? 'open' : '') + '" data-fila="' + c.fila + '">' +
        '<div class="row"><div><div class="name">' + esc(c.nombre) + '</div><div class="meta">@' + esc(c.usuario) + ' · 📱 ' + esc(c.whatsapp) +
          (c.cumple ? ' · 🎂 ' + c.cumple.dia + ' de ' + MESES[c.cumple.mes - 1] : '') + '</div></div>' +
          '<div style="text-align:right"><div class="fire">🔥 ' + esc(c.fueguitos) + '</div>' + (c.racha ? '<span class="badge">racha ' + esc(c.racha) + ' sem.</span>' : '') + '</div></div>' +
        '<div class="detail">' +
          '<div class="meta">Sumar fueguitos</div><div class="chips">' +
            '<button class="btn ghost sm" type="button" data-acc="sumar" data-i="' + i + '" data-n="5" data-m="Historia en Instagram">+5 Historia IG</button>' +
            '<button class="btn ghost sm" type="button" data-acc="sumar" data-i="' + i + '" data-n="15" data-m="Trajo un amigo">+15 Trajo un amigo</button>' +
            '<button class="btn ghost sm" type="button" data-acc="otro" data-i="' + i + '">Otro…</button></div>' +
          '<div class="meta">Descontar por canje</div><div class="chips">' +
            '<button class="btn ghost sm" type="button" data-acc="sumar" data-i="' + i + '" data-n="-15" data-m="Canje: 1 pancake">−15 Pancake</button>' +
            '<button class="btn ghost sm" type="button" data-acc="sumar" data-i="' + i + '" data-n="-30" data-m="Canje: 1 vianda + 2 pancakes">−30</button>' +
            '<button class="btn ghost sm" type="button" data-acc="sumar" data-i="' + i + '" data-n="-60" data-m="Canje: 2 viandas + 1 pan AIBEH">−60</button>' +
            '<button class="btn ghost sm" type="button" data-acc="sumar" data-i="' + i + '" data-n="-100" data-m="Canje: 4 viandas">−100</button></div>' +
          '<button class="btn dark sm" type="button" data-acc="pass" data-i="' + i + '">🔑 Nueva contraseña y enviar por WhatsApp</button>' +
        '</div></div>';
    }).join('');
  }

  function sumar(i, cantidad, motivo) {
    var c = datos.clientes[i];
    if (cantidad < 0 && !confirm('¿Descontar ' + (-cantidad) + ' fueguitos a ' + c.nombre + '? (' + motivo + ')')) return;
    postear('sumar', { fila: c.fila, cantidad: cantidad, motivo: motivo })
      .then(function () { toast((cantidad > 0 ? '+' : '') + cantidad + ' 🔥 · ' + c.nombre); return cargar(); })
      .catch(function (e) { if (!e.vencida) toast(e.message); });
  }

  function sumarOtro(i) {
    var n = Number(prompt('¿Cuántos fueguitos? (usá un número negativo para descontar)'));
    if (!n) return;
    var motivo = prompt('Motivo (se ve en su historial)', 'Ajuste') || 'Ajuste';
    sumar(i, Math.round(n), motivo);
  }

  function nuevaPass(i) {
    var c = datos.clientes[i];
    var nueva = prompt('Nueva contraseña para ' + c.nombre + ':', pass());
    if (!nueva) return;
    var ventana = window.open('', '_blank');
    postear('password', { fila: c.fila, password: nueva.trim() })
      .then(function () {
        abrirWhatsApp(ventana, c.whatsapp, '¡Hola ' + c.nombre.split(' ')[0] + '! Te pasamos tu nueva contraseña de AIBEH.\n\nUsuario: ' + c.usuario + '\nContraseña: ' + nueva.trim() + '\n\nDespués la podés cambiar desde tu Perfil.');
        toast('Contraseña cambiada');
      })
      .catch(function (e) { if (ventana) ventana.close(); if (!e.vencida) toast(e.message); });
  }

  /* ---------- Cumpleaños ---------- */
  function renderCumples() {
    var lista = datos.cumples || [];
    r('cumples').classList.toggle('hidden', !lista.length);
    var pendientes = lista.filter(function (c) { return c.dias <= 0; });
    var proximos = lista.filter(function (c) { return c.dias > 0; });
    function item(c, k) {
      var cuando = c.dias === 0 ? '¡HOY!' : c.dias === -1 ? 'fue ayer' : c.dias < 0 ? 'fue hace ' + (-c.dias) + ' días' : c.dias === 1 ? 'mañana' : 'en ' + c.dias + ' días';
      return '<div class="cu"><div><div class="name" style="font-size:15px">' + esc(c.nombre) + '</div>' +
        '<span class="when">' + cuando + ' · ' + c.dia + ' de ' + MESES[c.mes - 1] + '</span>' +
        '<div class="meta">' + (c.dias <= 0 ? '✅ Ya tiene sus 10 🔥' : 'Los 10 🔥 se le suman solos ese día') + '</div></div>' +
        (c.dias <= 0 ? '<div class="acts"><button class="btn ghost sm" type="button" data-acc="saludado" data-k="' + k + '">Ya lo saludé</button>' +
          '<button class="btn wa sm" type="button" style="width:auto" data-acc="saludar" data-k="' + k + '">Saludar</button></div>' : '') + '</div>';
    }
    r('lista-cumples').innerHTML =
      (pendientes.length ? '<div class="meta" style="margin-top:10px;font-weight:700">Pendientes de saludar</div>' + pendientes.map(function (c) { return item(c, lista.indexOf(c)); }).join('') : '') +
      (proximos.length ? '<div class="meta" style="margin-top:12px;font-weight:700">Próximos 7 días</div>' + proximos.map(function (c) { return item(c, lista.indexOf(c)); }).join('') : '');
  }

  function marcarSaludado(c) { return postear('saludado', { fila: c.fila, anio: c.anio }).then(cargar); }

  function saludar(k) {
    var c = datos.cumples[k];
    abrirWhatsApp(null, c.whatsapp, 'Que los cumplas feliz, que los cumplas felizzzzz!!!\n\nFeliz cumple!!! Esperamos que pases un hermoso día!!\n\nDe parte de AIBEH te regalamos 10 fueguitos. Ya los tenés en tu panel.\n\nSaludos, Agus y Bauti!');
    marcarSaludado(c).then(function () { toast('Saludo a ' + c.nombre.split(' ')[0] + ' marcado'); }).catch(function (e) { if (!e.vencida) toast(e.message); });
  }

  function yaSaludado(k) {
    var c = datos.cumples[k];
    marcarSaludado(c).then(function () { toast('Listo, ' + c.nombre.split(' ')[0] + ' ya no aparece como pendiente'); }).catch(function (e) { if (!e.vencida) toast(e.message); });
  }

  function elegirSub(s) {
    sub = s;
    Array.prototype.forEach.call(raiz.querySelectorAll('.stab'), function (b) { b.classList.toggle('on', b.dataset.sub === s); });
    ['nuevos', 'clientes', 'canjes'].forEach(function (t) { r('s-' + t).classList.toggle('hidden', t !== s); });
  }

  Panel.registrar({
    id: 'clientes', titulo: 'Clientes', icono: '🔥', roles: ['admin'],
    montar: function (contenedor, c) {
      raiz = contenedor; ctx = c;
      raiz.classList.add('t-clientes');
      raiz.innerHTML = ESQUELETO;

      raiz.addEventListener('click', function (e) {
        var sub_ = e.target.closest('[data-sub]');
        if (sub_) { elegirSub(sub_.dataset.sub); return; }

        var b = e.target.closest('[data-acc]');
        if (b) {
          var i = Number(b.dataset.i), k = Number(b.dataset.k);
          switch (b.dataset.acc) {
            case 'recargar': cargar(); break;
            case 'alta': darAlta(i); break;
            case 'sumar': sumar(i, Number(b.dataset.n), b.dataset.m); break;
            case 'otro': sumarOtro(i); break;
            case 'pass': nuevaPass(i); break;
            case 'saludar': saludar(k); break;
            case 'saludado': yaSaludado(k); break;
          }
          return;
        }

        // Tocar la tarjeta de un cliente abre o cierra su detalle (no si tocás un campo o botón).
        var card = e.target.closest('.cl');
        if (card && !e.target.closest('button, input')) {
          var fila = Number(card.dataset.fila);
          abierto = abierto === fila ? null : fila;
          renderClientes(r('buscar').value);
        }
      });
      r('buscar').addEventListener('input', function (e) { renderClientes(e.target.value); });
    },
    mostrar: function () { if (Date.now() - ultimaCarga > 30000) cargar(); },
    salir: function () { datos = { nuevos: [], clientes: [], cumples: [], canjes: [] }; abierto = null; ultimaCarga = 0; }
  });
})();
