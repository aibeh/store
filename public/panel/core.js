/* Marco del panel interno: login por PIN, cabecera, menú de secciones y sesión.
   Cada pestaña es un módulo en su propio archivo (tab-*.js) que se registra con
   Panel.registrar({...}). Para sumar una pestaña nueva: crear su archivo, agregarlo
   en panel.html y sumar su id en ORDEN. */
(function () {
  var panel = /^\/admin/.test(location.pathname) ? 'admin' : 'equipo';
  var TITULOS = { admin: 'Admin AIBEH', equipo: 'Equipo AIBEH' };
  var ORDEN = ['entregas', 'tareas', 'contable', 'caja', 'gastos', 'cocina', 'organizacion', 'horarios', 'clientes', 'crm']; // orden del menú

  var registro = {};   // id -> módulo
  var visibles = [];   // pestañas del rol actual
  var activa = null;   // id de la pestaña abierta
  var rol = null;
  var montadas = {};   // id -> true cuando ya se armó su contenido

  var $ = function (id) { return document.getElementById(id); };
  var fmt = function (n) { return Number(n || 0).toLocaleString('es-AR'); };

  function el(tag, cls, texto) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (texto !== undefined) n.textContent = texto;
    return n;
  }
  function sinTildes(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function guardar(k, v) { try { localStorage.setItem('aibeh_panel_' + panel + '_' + k, v); } catch (e) {} }
  function leer(k) { try { return localStorage.getItem('aibeh_panel_' + panel + '_' + k); } catch (e) { return null; } }

  // Pedido al servidor. Si la sesión venció, vuelve al login.
  function api(url, opciones) {
    var o = { cache: 'no-store', credentials: 'same-origin' };
    Object.keys(opciones || {}).forEach(function (k) { o[k] = opciones[k]; });
    return fetch(url, o).then(function (res) {
      if (res.status === 401) {
        cerrarSesionLocal('La sesión venció. Entrá de nuevo.');
        var e = new Error('Sesión vencida');
        e.vencida = true;
        throw e;
      }
      return res.json().then(function (body) {
        if (!res.ok) throw new Error(body.error || 'Error al leer la planilla');
        return body;
      });
    });
  }

  var util = { el: el, fmt: fmt, plata: function (n) { return '$' + fmt(n); }, sinTildes: sinTildes, guardar: function (k, v) { guardar('x_' + k, v); }, leer: function (k) { return leer('x_' + k); } };

  function registrar(modulo) { registro[modulo.id] = modulo; }

  function mostrarPantalla(cual) { $('login').hidden = cual !== 'login'; $('app').hidden = cual !== 'app'; }

  function mostrarLogin(mensaje) {
    $('login-titulo').textContent = TITULOS[panel];
    $('login-texto').textContent = panel === 'admin'
      ? 'Acceso solo para administración. Ingresá tu PIN.'
      : 'Ingresá el PIN para entrar.';
    $('login-msg').textContent = mensaje || '';
    mostrarPantalla('login');
  }

  function abrirMenu(si) {
    $('tabs').hidden = !si;
    $('menu-fondo').hidden = !si;
    $('menu-btn').setAttribute('aria-expanded', si ? 'true' : 'false');
  }

  function cerrarSesionLocal(mensaje) {
    abrirMenu(false);
    visibles.forEach(function (id) { var m = registro[id]; if (m.ocultar) m.ocultar(); if (m.salir) m.salir(); });
    montadas = {}; activa = null; rol = null;
    $('contenido').textContent = '';
    $('tabs').textContent = '';
    mostrarLogin(mensaje);
  }

  function abrir(id) {
    if (activa && activa !== id) { var ant = registro[activa]; if (ant.ocultar) ant.ocultar(); $('tab-' + activa).hidden = true; }
    activa = id;
    var cont = $('tab-' + id);
    cont.hidden = false;
    var m = registro[id];
    if (!montadas[id]) { montadas[id] = true; m.montar(cont, { rol: rol, panel: panel, api: api, util: util }); }
    if (m.mostrar) m.mostrar();
    Array.prototype.forEach.call($('tabs').children, function (b) {
      if (b.dataset.id === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    $('sub').textContent = m.icono + ' ' + m.titulo;
    abrirMenu(false);
    window.scrollTo(0, 0);
    guardar('tab', id);
    try { history.replaceState(null, '', '#' + id); } catch (e) {}
  }

  function entrar(rolNuevo) {
    rol = rolNuevo;
    $('brand').textContent = TITULOS[panel];
    document.title = TITULOS[panel];

    visibles = ORDEN.filter(function (id) { return registro[id] && registro[id].roles.indexOf(rol) >= 0; });
    var barra = $('tabs'), cont = $('contenido');
    barra.textContent = ''; cont.textContent = '';
    visibles.forEach(function (id) {
      var m = registro[id];
      var b = el('button', '', m.icono + ' ' + m.titulo);
      b.type = 'button'; b.dataset.id = id;
      b.addEventListener('click', function () { abrir(id); });
      barra.appendChild(b);
      var c = el('section', 'tab-panel'); c.id = 'tab-' + id; c.hidden = true;
      cont.appendChild(c);
    });

    mostrarPantalla('app');
    var pedida = (location.hash || '').replace('#', '');
    var inicial = visibles.indexOf(pedida) >= 0 ? pedida : (visibles.indexOf(leer('tab')) >= 0 ? leer('tab') : visibles[0]);
    if (inicial) abrir(inicial);
  }

  function iniciar() {
    fetch('/api/panel/sesion', { cache: 'no-store', credentials: 'same-origin' })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (r) {
        // /admin solo se abre con una sesión de admin; /equipo acepta las dos.
        if (r && (panel === 'equipo' || r.rol === 'admin')) entrar(r.rol);
        else mostrarLogin('');
      })
      .catch(function () { mostrarLogin(''); });
  }

  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var btn = $('login-btn'), msg = $('login-msg');
    msg.textContent = '';
    btn.disabled = true; btn.textContent = 'Entrando…';
    fetch('/api/panel/login', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: $('pin').value, panel: panel })
    })
      .then(function (res) { return res.json().then(function (b) { return { ok: res.ok, body: b }; }); })
      .then(function (r) {
        if (!r.ok) { msg.textContent = r.body.error || 'No se pudo entrar.'; $('pin').select(); return; }
        $('pin').value = '';
        entrar(r.body.rol);
      })
      .catch(function () { msg.textContent = 'Sin conexión. Probá de nuevo.'; })
      .then(function () { btn.disabled = false; btn.textContent = 'Entrar'; });
  });

  $('menu-btn').addEventListener('click', function () { abrirMenu($('tabs').hidden); });
  $('menu-fondo').addEventListener('click', function () { abrirMenu(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') abrirMenu(false); });

  $('logout').addEventListener('click', function () {
    fetch('/api/panel/logout', { method: 'POST', credentials: 'same-origin' }).then(function () {
      cerrarSesionLocal(''); $('pin').focus();
    });
  });

  window.Panel = { registrar: registrar, iniciar: iniciar, util: util, api: api, panel: panel };
})();
