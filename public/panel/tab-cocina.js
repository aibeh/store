/* Pestaña COCINA: totales de la semana por menú, observaciones por menú y extras. */
(function () {
  var REFRESH_MS = 60000;
  var U = Panel.util, el = U.el, fmt = U.fmt;

  var raiz, ctx;
  var lastData = null, timer = null, loading = false;
  // Estado que no debe perderse al actualizar los datos
  var open = {}, drafts = {}, flash = {}, saving = {};

  var ESQUELETO =
    '<div class="barra-estado"><span class="txt" data-r="updated">Cargando…</span>' +
    '<button class="btn-claro" type="button" data-r="refresh">Actualizar</button></div>' +
    '<div class="banner" data-r="banner" hidden role="alert"></div>' +
    '<section class="card" data-r="summary" hidden>' +
      '<p class="eyebrow" data-r="semana">Total de la semana</p>' +
      '<div class="total-row"><div class="big"><span data-r="sum-total">0</span><small>viandas</small></div>' +
      '<div class="chips"><span class="chip std">Estándar <b data-r="sum-std">0</b></span>' +
      '<span class="chip agr">Agrandadas <b data-r="sum-agr">0</b></span></div></div></section>' +
    '<h2>Menú de la semana</h2><div data-r="menu"></div>' +
    '<section class="card" data-r="generales" hidden><p class="eyebrow">Observaciones generales (sin menú asignado)</p><div data-r="generales-list"></div></section>' +
    '<section class="card" data-r="extras" hidden><p class="eyebrow">Extras de la semana</p>' +
      '<div class="extra-row"><span>Pancakes</span><b data-r="ext-pancakes">0</b></div>' +
      '<div class="extra-row"><span>Pan</span><b data-r="ext-pan">0</b></div></section>';

  function r(n) { return raiz.querySelector('[data-r="' + n + '"]'); }

  function chip(kind, label, value) {
    var c = el('span', 'chip ' + kind, label + ' ');
    c.appendChild(el('b', '', fmt(value)));
    return c;
  }

  function notesList(notas) {
    var list = el('div', 'notes');
    notas.forEach(function (n) {
      var item = el('div', 'note');
      item.appendChild(el('time', '', n.fecha));
      item.appendChild(el('p', '', n.texto));
      list.appendChild(item);
    });
    return list;
  }

  function obsButton(m) {
    var tiene = m.notas.length > 0;
    var btn = el('button', 'obs ' + (tiene ? 'has' : 'none'));
    btn.type = 'button';
    btn.setAttribute('aria-expanded', open[m.numero] ? 'true' : 'false');
    if (tiene) {
      btn.appendChild(el('span', 'ast', '*'));
      btn.appendChild(el('span', '', 'Contiene observaciones' + (m.notas.length > 1 ? ' (' + m.notas.length + ')' : '')));
    } else {
      btn.appendChild(el('span', '', 'No contiene observaciones'));
    }
    btn.appendChild(el('span', 'chev', '▾'));
    btn.addEventListener('click', function () {
      open[m.numero] = !open[m.numero];
      delete flash[m.numero];
      renderMenu(lastData);
    });
    return btn;
  }

  function obsPanel(m) {
    var panel = el('div', 'obs-panel');
    if (m.notas.length) panel.appendChild(notesList(m.notas));

    var add = el('div', 'add');
    var label = el('label', 'eyebrow', 'Agregar observación');
    var area = el('textarea');
    area.id = 'cocina-obs-' + m.numero; label.setAttribute('for', area.id);
    area.maxLength = 500;
    area.placeholder = 'Ej: Las de berenjena normales van sin jamón.';
    area.value = drafts[m.numero] || '';

    var counter = el('span', 'counter', area.value.length + ' / 500');
    area.addEventListener('input', function () {
      drafts[m.numero] = area.value;
      counter.textContent = area.value.length + ' / 500';
    });

    var btn = el('button', 'primary', saving[m.numero] ? 'Guardando…' : 'Guardar observación');
    btn.type = 'button';
    btn.disabled = !!saving[m.numero];
    btn.addEventListener('click', function () { saveNote(m.numero); });

    var msg = el('p', 'msg' + (flash[m.numero] ? (flash[m.numero].ok ? ' ok' : ' err') : ''), flash[m.numero] ? flash[m.numero].text : '');
    msg.setAttribute('role', 'status');

    var row = el('div', 'row'); row.appendChild(counter);
    add.appendChild(label); add.appendChild(area); add.appendChild(row); add.appendChild(btn); add.appendChild(msg);
    panel.appendChild(add);
    return panel;
  }

  function renderMenu(data) {
    var box = r('menu');
    box.textContent = '';
    if (!data.menu.length) { box.appendChild(el('div', 'card empty', 'Todavía no hay menú cargado para esta semana.')); return; }

    data.menu.forEach(function (m, i) {
      var card = el('div', 'card item');
      card.appendChild(el('div', 'num', String(i + 1)));
      var body = el('div');
      body.appendChild(el('p', 'item-name', m.nombre));

      var nums = el('div', 'item-nums');
      var big = el('div', 'big', fmt(m.total));
      big.appendChild(el('small', '', 'viandas'));
      nums.appendChild(big);
      var chips = el('div', 'chips');
      chips.appendChild(chip('std', 'Estándar', m.estandar));
      chips.appendChild(chip('agr', 'Agrandadas', m.agrandadas));
      nums.appendChild(chips);
      body.appendChild(nums);

      body.appendChild(obsButton(m));
      if (open[m.numero]) body.appendChild(obsPanel(m));
      card.appendChild(body);
      box.appendChild(card);
    });
  }

  function render(data) {
    lastData = data;
    r('semana').textContent = 'Semana ' + data.semana + ' · ' + data.mes;
    r('updated').textContent = 'Actualizado ' + data.actualizado + ' · ' + data.pedidos + (data.pedidos === 1 ? ' pedido' : ' pedidos');
    r('summary').hidden = false;
    r('sum-total').textContent = fmt(data.totales.total);
    r('sum-std').textContent = fmt(data.totales.estandar);
    r('sum-agr').textContent = fmt(data.totales.agrandadas);
    r('banner').hidden = true;
    renderMenu(data);

    var gen = data.notasGenerales || [];
    var cont = r('generales-list');
    cont.textContent = '';
    r('generales').hidden = !gen.length;
    if (gen.length) cont.appendChild(notesList(gen));

    r('extras').hidden = !data.extras;
    if (data.extras) { r('ext-pancakes').textContent = fmt(data.extras.pancakes); r('ext-pan').textContent = fmt(data.extras.pan); }
  }

  function showError(message) {
    var b = r('banner');
    b.textContent = lastData ? 'No se pudo actualizar (' + message + '). Se muestran los datos de las ' + lastData.actualizado + '.' : message;
    b.hidden = false;
    if (!lastData) r('updated').textContent = 'Sin datos';
  }

  // Si alguien está escribiendo una observación, la actualización automática espera.
  function escribiendo() {
    var a = document.activeElement;
    return !!(a && a.tagName === 'TEXTAREA' && r('menu').contains(a));
  }

  function load(auto) {
    if (loading) return Promise.resolve();
    if (auto && escribiendo()) return Promise.resolve();
    loading = true;
    r('refresh').disabled = true;
    return ctx.api('/api/panel/cocina')
      .then(function (data) { if (!(auto && escribiendo())) render(data); })
      .catch(function (err) { if (!err.vencida) showError(err.message || 'Sin conexión'); })
      .then(function () { loading = false; if (raiz) r('refresh').disabled = false; });
  }

  function saveNote(numero) {
    var texto = (drafts[numero] || '').trim();
    if (!texto) { flash[numero] = { ok: false, text: 'Escribí la observación antes de guardar.' }; renderMenu(lastData); return; }

    saving[numero] = true; delete flash[numero]; renderMenu(lastData);

    ctx.api('/api/panel/cocina/nota', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texto: texto, menu: numero })
    })
      .then(function (data) {
        drafts[numero] = '';
        flash[numero] = { ok: true, text: 'Observación guardada.' };
        open[numero] = true;
        saving[numero] = false;
        render(data);
      })
      .catch(function (err) {
        if (err.vencida) return;
        saving[numero] = false;
        flash[numero] = { ok: false, text: err.message || 'Sin conexión' };
        if (lastData) renderMenu(lastData);
      });
  }

  function iniciarRefresco() {
    if (timer) return;
    timer = setInterval(function () { if (!document.hidden) load(true); }, REFRESH_MS);
  }
  function detenerRefresco() { if (timer) { clearInterval(timer); timer = null; } }

  Panel.registrar({
    id: 'cocina', titulo: 'Cocina', icono: '🍳', roles: ['admin', 'equipo'],
    montar: function (contenedor, c) {
      raiz = contenedor; ctx = c;
      raiz.classList.add('t-cocina');
      raiz.innerHTML = ESQUELETO;
      r('refresh').addEventListener('click', function () { load(false); });
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden && timer) load(true);
      });
    },
    mostrar: function () { load(false); iniciarRefresco(); },
    ocultar: detenerRefresco,
    salir: function () { detenerRefresco(); lastData = null; open = {}; drafts = {}; flash = {}; saving = {}; }
  });
})();
