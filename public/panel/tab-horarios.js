/* Pestaña HORARIOS: cada una elige su nombre y carga entrada y salida.
   Administración además ve cuánto pagarle a cada una por semana (lunes a domingo),
   y al pagar queda anotado como gasto de Personal en el Libro Diario.
   Al equipo el servidor no le manda plata: acá solo se muestra lo que llegue. */
(function () {
  var U = Panel.util, el = U.el, plata = U.plata;
  var DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

  var raiz, ctx;
  var datos = null, cargando = false, guardando = false, version = 0;
  var vista = '', quien = '', semana = ''; // semana = fecha del lunes que se está viendo
  var borrador = null;                    // lo que se está escribiendo en el formulario
  var pagando = '';                       // a quién se le está por cerrar la semana ('pend:ID' = pagar una semana pendiente)
  var modoCierre = '';                    // '' = elegir cómo cierra · 'pago' = pidiendo mes y semana del Libro Diario
  var mensaje = null;                     // { texto, clase }

  var ESQUELETO =
    '<div class="barra-estado"><span class="txt" data-r="estado">Cargando…</span>' +
      '<button class="btn-claro" type="button" data-r="refresh">Actualizar</button></div>' +
    '<div class="banner" data-r="banner" hidden role="alert"></div>' +
    '<div data-r="contenido"></div>';

  function r(n) { return raiz.querySelector('[data-r="' + n + '"]'); }

  // ── fechas (siempre "2026-12-10") ──
  function aDia(iso) { return new Date(iso + 'T00:00:00Z'); }
  function aIso(d) { return d.toISOString().slice(0, 10); }
  function sumar(iso, dias) { var d = aDia(iso); d.setUTCDate(d.getUTCDate() + dias); return aIso(d); }
  function lunes(iso) { return sumar(iso, -((aDia(iso).getUTCDay() + 6) % 7)); }
  function corta(iso) { var d = aDia(iso); return d.getUTCDate() + '/' + (d.getUTCMonth() + 1); }
  function conDia(iso) { return DIAS[aDia(iso).getUTCDay()] + ' ' + corta(iso); }

  function duracion(min) {
    var h = Math.floor(min / 60), m = min % 60;
    return h + ' h' + (m ? ' ' + m + ' min' : '');
  }
  function minutosDe(turnos) { return turnos.reduce(function (s, t) { return s + t.minutos; }, 0); }
  function deLaSemana(t) { return t.fecha >= semana && t.fecha <= sumar(semana, 6); }

  function boton(clase, texto, alTocar) {
    var b = el('button', clase, texto);
    b.type = 'button';
    b.disabled = guardando;
    b.addEventListener('click', alTocar);
    return b;
  }

  function campo(etiqueta, tipo, valor, alCambiar) {
    var l = el('label', '', etiqueta);
    var i = el('input');
    i.type = tipo;
    i.value = valor;
    i.addEventListener('input', function () { alCambiar(i.value); });
    l.appendChild(i);
    return l;
  }

  function cartel(cont) {
    if (!mensaje) return;
    var p = el('p', 'msg ' + mensaje.clase, mensaje.texto);
    p.setAttribute('role', 'status');
    cont.appendChild(p);
  }

  function navegador() {
    var nav = el('div', 'semanas');
    var actual = lunes(datos.hoy);
    nav.appendChild(boton('flecha', '‹', function () { semana = sumar(semana, -7); pagando = ''; mensaje = null; render(); }));
    var centro = el('div', 'rango');
    centro.appendChild(el('b', '', semana === actual ? 'Esta semana' : (semana === sumar(actual, -7) ? 'Semana pasada' : 'Semana')));
    centro.appendChild(el('span', '', conDia(semana) + ' al ' + conDia(sumar(semana, 6))));
    nav.appendChild(centro);
    var sig = boton('flecha', '›', function () { semana = sumar(semana, 7); pagando = ''; mensaje = null; render(); });
    sig.disabled = guardando || semana >= actual;
    nav.appendChild(sig);
    return nav;
  }

  // ── Cargar horario ──
  function nuevoBorrador(turno) {
    return turno
      ? { id: turno.id, fecha: turno.fecha, entrada: turno.entrada, salida: turno.salida }
      : { id: '', fecha: datos.hoy, entrada: '', salida: '' };
  }

  function vistaCargar(cont) {
    cont.appendChild(el('h2', '', '¿Quién sos?'));
    var nombres = el('div', 'nombres');
    datos.personas.forEach(function (p) {
      var b = boton('', p.nombre, function () { quien = p.nombre; borrador = null; mensaje = null; render(); });
      b.setAttribute('aria-pressed', quien === p.nombre ? 'true' : 'false');
      nombres.appendChild(b);
    });
    cont.appendChild(nombres);
    if (!quien) return;

    var mios = datos.turnos.filter(function (t) { return t.nombre === quien; });
    var abierto = mios.filter(function (t) { return !t.salida && !t.pagado; })[0];
    // Si quedó una entrada sin salida, el formulario arranca en ese turno.
    if (!borrador) borrador = nuevoBorrador(abierto);

    var form = el('form', 'ficha');
    form.setAttribute('autocomplete', 'off');
    var editando = borrador.id && mios.filter(function (t) { return t.id === borrador.id; })[0];
    form.appendChild(el('h3', '', !editando ? 'Cargar horario de ' + quien
      : (editando.salida ? 'Corregir el ' + conDia(editando.fecha) : '¿A qué hora saliste el ' + conDia(editando.fecha) + '?')));
    var dia = campo('Día', 'date', borrador.fecha, function (v) { borrador.fecha = v; });
    dia.querySelector('input').max = datos.hoy;
    form.appendChild(dia);
    var horas = el('div', 'dos');
    horas.appendChild(campo('Entrada', 'time', borrador.entrada, function (v) { borrador.entrada = v; }));
    horas.appendChild(campo('Salida', 'time', borrador.salida, function (v) { borrador.salida = v; }));
    form.appendChild(horas);
    var guardar = el('button', 'primary', guardando ? 'Guardando…' : 'Guardar');
    guardar.type = 'submit';
    guardar.disabled = guardando;
    form.appendChild(guardar);
    if (borrador.id) {
      form.appendChild(boton('texto', 'Cargar otro día', function () { borrador = nuevoBorrador(); mensaje = null; render(); }));
    }
    cartel(form);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!borrador.fecha) return fallo('Elegí el día.');
      if (!borrador.entrada) return fallo('Poné a qué hora entraste.');
      if (borrador.salida && borrador.salida <= borrador.entrada) return fallo('La salida tiene que ser después de la entrada.');
      enviar({ accion: 'turno_guardar', nombre: quien, id: borrador.id, fecha: borrador.fecha, entrada: borrador.entrada, salida: borrador.salida },
        function () { semana = lunes(borrador.fecha); borrador = null; });
    });
    cont.appendChild(form);

    cont.appendChild(navegador());
    var turnos = mios.filter(deLaSemana);
    var total = el('div', 'total');
    total.appendChild(el('span', '', 'Horas de ' + quien));
    total.appendChild(el('b', '', duracion(minutosDe(turnos))));
    cont.appendChild(total);
    if (!turnos.length) cont.appendChild(el('div', 'vacio', 'No hay horarios cargados en esta semana.'));
    turnos.forEach(function (t) { cont.appendChild(fila(t)); });
  }

  function fila(t) {
    var item = el('article', 'turno' + (t.salida ? '' : ' abierto'));
    var que = el('div', 'que');
    que.appendChild(el('b', '', conDia(t.fecha)));
    que.appendChild(el('span', '', t.entrada + ' a ' + (t.salida || '— falta la salida')));
    item.appendChild(que);
    item.appendChild(el('div', 'horas', t.minutos ? duracion(t.minutos) : ''));
    if (t.pagado) {
      item.appendChild(el('small', 'pagado', '✅ Pagado'));
    } else if (t.cerrado || t.pendId) {
      item.appendChild(el('small', 'pagado', '🕒 Semana cerrada: pendiente de pago'));
    } else {
      var acciones = el('div', 'acciones');
      acciones.appendChild(boton('texto', t.salida ? 'Corregir' : 'Cargar salida', function () {
        borrador = nuevoBorrador(t); mensaje = null; render(); window.scrollTo(0, 0);
      }));
      acciones.appendChild(boton('texto borrar', 'Borrar', function () {
        if (!window.confirm('¿Borrar el turno del ' + conDia(t.fecha) + ' de ' + t.nombre + '?')) return;
        enviar({ accion: 'turno_borrar', id: t.id }, function () { borrador = null; });
      }));
      item.appendChild(acciones);
    }
    return item;
  }

  // ── Pagos (solo administración) ──
  function vistaPagos(cont) {
    cont.appendChild(navegador());
    cartel(cont);
    var totalSemana = 0;
    var tarjetas = datos.personas.map(function (p) {
      var todos = datos.turnos.filter(function (t) { return t.nombre === p.nombre; });
      var turnos = todos.filter(deLaSemana);
      var sinPagar = turnos.filter(function (t) { return !t.pagado && !t.cerrado && t.minutos > 0; });
      var min = minutosDe(sinPagar);
      var monto = Math.round(min / 60 * p.valorHora);
      totalSemana += monto;

      var card = el('article', 'persona');
      var cab = el('div', 'cab');
      cab.appendChild(el('h3', '', p.nombre));
      cab.appendChild(el('span', '', duracion(minutosDe(turnos)) + ' en la semana'));
      card.appendChild(cab);

      // Las horas que se cargaron esta semana, día por día.
      var lista = el('div', 'cargadas');
      if (!turnos.length) {
        lista.appendChild(el('p', 'sin-horas', 'No cargó horas esta semana.'));
      } else {
        turnos.slice().sort(function (a, b) { return (a.fecha + a.entrada) < (b.fecha + b.entrada) ? -1 : 1; }).forEach(function (t) {
          var f = el('div', 'carga' + (t.salida ? '' : ' abierto'));
          f.appendChild(el('b', '', conDia(t.fecha)));
          f.appendChild(el('span', 'rango-h', t.entrada + ' a ' + (t.salida || '— falta la salida')));
          f.appendChild(el('span', 'horas', t.minutos ? duracion(t.minutos) : ''));
          if (t.pagado) f.appendChild(el('span', 'ok-pago', '✅'));
          else if (t.cerrado) f.appendChild(el('span', 'ok-pago', '🕒'));
          lista.appendChild(f);
        });
      }
      card.appendChild(lista);

      var valor = el('form', 'valor');
      var l = el('label', '', 'Valor por hora $');
      var input = el('input');
      input.type = 'number'; input.min = '0'; input.step = '1'; input.inputMode = 'numeric';
      input.value = p.valorHora || '';
      input.placeholder = 'Ej: 4000';
      l.appendChild(input);
      valor.appendChild(l);
      var ok = el('button', 'btn-claro', 'Guardar');
      ok.type = 'submit';
      ok.disabled = guardando;
      ok.hidden = true;
      input.addEventListener('input', function () { ok.hidden = Number(input.value) === p.valorHora; });
      valor.appendChild(ok);
      valor.addEventListener('submit', function (e) {
        e.preventDefault();
        enviar({ accion: 'valor_hora', nombre: p.nombre, valor: Number(input.value) });
      });
      card.appendChild(valor);

      if (turnos.some(function (t) { return !t.salida && !t.pagado; })) {
        card.appendChild(el('p', 'ojo', '⚠️ Tiene un turno sin hora de salida: no se cuenta.'));
      }

      if (min) {
        var debe = el('div', 'debe');
        debe.appendChild(el('span', '', 'A pagar (' + duracion(min) + ')'));
        debe.appendChild(el('b', '', p.valorHora ? plata(monto) : '—'));
        card.appendChild(debe);
        if (!p.valorHora) card.appendChild(el('p', 'ojo', 'Poné el valor por hora para poder pagar.'));
        else if (pagando === p.nombre) card.appendChild(cierre(p, min, monto));
        else card.appendChild(boton('primary', 'Cerrar semana · ' + plata(monto), function () { pagando = p.nombre; modoCierre = ''; mensaje = null; render(); }));
      }

      // Semanas cerradas "pendiente de pago": la deuda está en Gastos → Pendientes.
      var vistos = {};
      turnos.filter(function (t) { return t.cerrado && t.pendId; }).forEach(function (t) {
        if (vistos[t.pendId]) return;
        vistos[t.pendId] = true;
        var deuda = (datos.pendientes || []).filter(function (x) { return x.id === t.pendId; })[0];
        if (!deuda) return;
        var caja = el('div', 'pend-pago');
        var fila = el('div', 'debe');
        fila.appendChild(el('span', '', '🕒 Pendiente de pago'));
        fila.appendChild(el('b', '', plata(deuda.monto)));
        caja.appendChild(fila);
        if (pagando === 'pend:' + deuda.id) {
          caja.appendChild(confirmar(deuda.monto, function (m, sv) {
            enviar({ accion: 'personal_pagar_pend', pendId: deuda.id, total: deuda.monto, mes: m, semana: sv }, function () { pagando = ''; });
          }));
        } else {
          caja.appendChild(boton('primary', 'Pagar ahora · ' + plata(deuda.monto), function () { pagando = 'pend:' + deuda.id; mensaje = null; render(); }));
          caja.appendChild(boton('texto', 'Reabrir semana', function () {
            if (!window.confirm('¿Reabrir la semana de ' + p.nombre + '? Se borra la deuda de ' + plata(deuda.monto) + ' y las horas vuelven a quedar sin cerrar.')) return;
            enviar({ accion: 'personal_reabrir', pendId: deuda.id });
          }));
        }
        card.appendChild(caja);
      });

      // Pagos ya hechos de turnos de esta semana.
      var pagos = {};
      turnos.filter(function (t) { return t.pagado; }).forEach(function (t) {
        var k = t.pagoId || t.pagado;
        pagos[k] = pagos[k] || { id: t.pagoId, cuando: t.pagado, monto: 0 };
        pagos[k].monto += t.importe;
      });
      Object.keys(pagos).forEach(function (k) {
        var x = pagos[k];
        var hecho = el('div', 'hecho');
        hecho.appendChild(el('span', '', '✅ Pagado ' + plata(x.monto) + ' el ' + x.cuando.slice(0, 5)));
        if (x.id && x.id.indexOf('pend:') === 0) {
          hecho.appendChild(el('small', '', 'Se deshace desde Gastos → Pendientes'));
        } else if (x.id) {
          hecho.appendChild(boton('texto', 'Deshacer', function () {
            if (!window.confirm('¿Deshacer el pago de ' + plata(x.monto) + ' a ' + p.nombre + '? También se borra el gasto.')) return;
            enviar({ accion: 'personal_deshacer', pagoId: x.id });
          }));
        }
        card.appendChild(hecho);
      });

      // Aviso de horas sin pagar en otras semanas.
      var atrasados = todos.filter(function (t) { return !t.pagado && t.minutos > 0 && t.fecha < semana; });
      if (atrasados.length) {
        var ultima = lunes(atrasados[0].fecha);
        card.appendChild(boton('texto atraso', 'Tiene ' + duracion(minutosDe(atrasados)) + ' sin pagar de semanas anteriores. Ver', function () {
          semana = ultima; pagando = ''; mensaje = null; render();
        }));
      }
      return card;
    });

    var total = el('div', 'total');
    total.appendChild(el('span', '', 'Falta pagar esta semana'));
    total.appendChild(el('b', '', plata(totalSemana)));
    cont.appendChild(total);
    var grid = el('div', 'grid');
    tarjetas.forEach(function (t) { grid.appendChild(t); });
    cont.appendChild(grid);
  }

  // Pide mes y semana del Libro Diario y confirma el pago.
  function confirmar(monto, alConfirmar) {
    var caja = el('div', 'confirmar');
    caja.appendChild(el('p', '', 'Se anota como gasto de Personal en el Libro Diario de:'));
    var dos = el('div', 'dos');
    var mes = el('select'), sem = el('select');
    datos.libro.meses.forEach(function (m) { var o = el('option', '', m); o.value = m; mes.appendChild(o); });
    [1, 2, 3, 4, 5].forEach(function (n) { var o = el('option', '', 'Semana ' + n); o.value = n; sem.appendChild(o); });
    mes.value = datos.libro.mes;
    sem.value = datos.libro.semana;
    mes.setAttribute('aria-label', 'Mes');
    sem.setAttribute('aria-label', 'Semana');
    dos.appendChild(mes);
    dos.appendChild(sem);
    caja.appendChild(dos);
    caja.appendChild(boton('primary', guardando ? 'Guardando…' : 'Confirmar pago de ' + plata(monto), function () {
      alConfirmar(mes.value, Number(sem.value));
    }));
    caja.appendChild(boton('texto', 'Cancelar', function () { pagando = ''; modoCierre = ''; render(); }));
    return caja;
  }

  // Cerrar la semana: se paga ahora o queda pendiente de pago.
  function cierre(p, min, monto) {
    var datosCierre = { nombre: p.nombre, minutos: min, valorHora: p.valorHora, desde: semana, hasta: sumar(semana, 6) };
    if (modoCierre === 'pago') {
      return confirmar(monto, function (m, sv) {
        enviar(Object.assign({ accion: 'personal_pagar', mes: m, semana: sv }, datosCierre), function () { pagando = ''; modoCierre = ''; });
      });
    }
    var caja = el('div', 'confirmar');
    caja.appendChild(el('p', '', 'Cerrar la semana de ' + p.nombre + ' (' + plata(monto) + '). ¿Cómo queda?'));
    caja.appendChild(boton('primary', '✅ Pago', function () { modoCierre = 'pago'; render(); }));
    caja.appendChild(boton('pendiente', '🕒 Pendiente de pago', function () {
      enviar(Object.assign({ accion: 'personal_cerrar_pend' }, datosCierre), function () { pagando = ''; modoCierre = ''; });
    }));
    caja.appendChild(el('p', 'aviso-chico', 'Pendiente de pago: la semana se cierra y queda como deuda en Gastos → Pendientes. No va al Libro Diario hasta que la pagues.'));
    caja.appendChild(boton('texto', 'Cancelar', function () { pagando = ''; modoCierre = ''; render(); }));
    return caja;
  }

  function render() {
    if (!datos) return;
    if (!vista) vista = datos.admin ? 'pagos' : 'cargar';
    if (!semana) semana = lunes(datos.hoy);
    if (!pagando || pagando.indexOf('pend:') === 0) modoCierre = '';
    r('estado').textContent = datos.admin && vista === 'pagos' ? 'Lo que hay que pagarle a cada una' : 'Cargá tu entrada y tu salida';
    var cont = r('contenido');
    cont.textContent = '';
    if (datos.admin) {
      var vistas = el('div', 'vistas');
      [['pagos', '💵 Pagos'], ['cargar', '🕐 Cargar horario']].forEach(function (v) {
        var b = boton('', v[1], function () { vista = v[0]; mensaje = null; pagando = ''; render(); });
        b.setAttribute('aria-pressed', vista === v[0] ? 'true' : 'false');
        vistas.appendChild(b);
      });
      cont.appendChild(vistas);
    }
    if (datos.admin && vista === 'pagos') vistaPagos(cont);
    else vistaCargar(cont);
    r('banner').hidden = true;
  }

  function fallo(texto) { mensaje = { texto: '⚠️ ' + texto, clase: 'err' }; render(); }

  function enviar(cuerpo, alTerminar) {
    if (guardando) return;
    guardando = true;
    version++;
    mensaje = null;
    render();
    ctx.api('/api/panel/horarios', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo)
    }).then(function (res) {
      guardando = false;
      version++;
      datos = res.datos;
      if (alTerminar) alTerminar();
      mensaje = { texto: '✅ ' + res.mensaje, clase: 'ok' };
      render();
    }).catch(function (e) {
      guardando = false;
      if (!e.vencida) fallo(e.message || 'Sin conexión. Probá de nuevo.');
    });
  }

  function cargar() {
    if (cargando) return;
    cargando = true;
    var alEmpezar = version;
    r('refresh').disabled = true;
    ctx.api('/api/panel/horarios')
      .then(function (d) {
        if (alEmpezar !== version) return;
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
    id: 'horarios', titulo: 'Horarios', icono: '🕐', roles: ['admin', 'equipo'],
    montar: function (contenedor, c) {
      raiz = contenedor; ctx = c;
      raiz.classList.add('t-horarios');
      raiz.innerHTML = ESQUELETO;
      r('refresh').addEventListener('click', function () { mensaje = null; cargar(); });
    },
    mostrar: cargar,
    // El teléfono puede ser compartido: al salir de la pestaña se vuelve a elegir el nombre.
    ocultar: function () { quien = ''; borrador = null; mensaje = null; pagando = ''; modoCierre = ''; },
    salir: function () { datos = null; vista = ''; quien = ''; semana = ''; borrador = null; mensaje = null; pagando = ''; modoCierre = ''; guardando = false; }
  });
})();
