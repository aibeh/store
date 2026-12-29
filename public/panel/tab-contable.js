/* Pestaña SECTOR CONTABLE (solo administración): cómo viene una semana contra las metas.
   La plata sale del Libro Diario (lo mismo que ve Caja) y las horas de la pestaña Horarios.
   No guarda nada: solo lee y calcula. */
(function () {
  var U = Panel.util, el = U.el;

  // ── Metas del negocio. Para cambiarlas, se cambian acá. ──
  var SUELDOS = 600000;            // Bauti + Agus, por semana
  var MIN_NEGOCIO = 1500000;       // lo mínimo que tiene que quedar
  var VENTAS_MIN = 3500000;        // cumpliendo las metas
  var VENTAS_SEGURO = 3750000;     // aunque comida y personal lleguen al máximo
  var COMIDA_META = 30, COMIDA_MAX = 32;
  var CHICAS_META = 10, CHICAS_MAX = 12;
  var VENTA_POR_HORA_META = 80000; // 1 hora de personal cada tanto vendido
  var VENTA_POR_HORA_TOPE = 65000;

  var MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

  var raiz, ctx;
  var caja = null, horas = null, version = 0;
  var mes = '', semana = '';   // '' = la semana activa de la planilla
  var corrimiento = 0;         // semanas que se movió a mano la semana de horas

  var ESQUELETO =
    '<div class="toolbar">' +
      '<div class="campo"><label>Mes</label><select data-r="mes" aria-label="Mes"></select></div>' +
      '<div class="campo"><label>Semana</label><select data-r="semana" aria-label="Semana"></select></div>' +
      '<button class="btn-claro" type="button" data-r="refresh">Actualizar</button>' +
    '</div>' +
    '<div class="barra-estado"><span class="txt" data-r="estado">Cargando…</span></div>' +
    '<div class="banner" data-r="banner" hidden role="alert"></div>' +
    '<div data-r="contenido"></div>';

  function r(n) { return raiz.querySelector('[data-r="' + n + '"]'); }
  function plata(n) { return (n < 0 ? '−' : '') + '$' + Math.round(Math.abs(n)).toLocaleString('es-AR'); }
  function suma(lista, campo) { return lista.reduce(function (s, x) { return s + (x[campo || 'monto'] || 0); }, 0); }
  function pct(parte, total) { return total > 0 ? Math.round(parte / total * 100) : 0; }

  // ── fechas (siempre "2026-12-10") ──
  function aDia(iso) { return new Date(iso + 'T00:00:00Z'); }
  function sumar(iso, dias) { var d = aDia(iso); d.setUTCDate(d.getUTCDate() + dias); return d.toISOString().slice(0, 10); }
  function lunes(iso) { return sumar(iso, -((aDia(iso).getUTCDay() + 6) % 7)); }
  function corta(iso) { var d = aDia(iso); return d.getUTCDate() + '/' + (d.getUTCMonth() + 1); }

  // El Libro Diario no tiene fechas: la "Semana N" es la del lunes número N de ese mes.
  function lunesDelLibro() {
    var m = MESES.indexOf(caja.mes);
    if (m < 0 || !caja.semana) return lunes(horas.hoy);
    var hoy = aDia(horas.hoy);
    var anio = hoy.getUTCFullYear() - (m > hoy.getUTCMonth() + 1 ? 1 : 0);
    var primero = new Date(Date.UTC(anio, m, 1));
    var dia = 1 + ((8 - primero.getUTCDay()) % 7) + 7 * (caja.semana - 1);
    return new Date(Date.UTC(anio, m, dia)).toISOString().slice(0, 10);
  }

  function esPersonal(g) { return /personal/i.test(g.categoria); }
  function esComida(g) { return /ingrediente|packaging/i.test(g.categoria); }

  function calcular() {
    var desde = sumar(lunesDelLibro(), corrimiento * 7), hasta = sumar(desde, 6);
    var facturado = suma(caja.ingresos);

    var debe = caja.enCuenta || [];
    var delaSemana = debe.filter(function (x) { return x.sacado && lunes(x.sacado) === desde; });
    var comidaPag = suma(caja.gastos.filter(esComida));
    var comidaPend = suma(delaSemana.filter(esComida));
    var otro = function (g) { return !esComida(g) && !esPersonal(g); };
    var otrosPag = suma(caja.gastos.filter(otro));
    var otrosPend = suma(delaSemana.filter(otro));

    var valor = {};
    horas.personas.forEach(function (p) { valor[p.nombre] = p.valorHora; });
    var turnos = horas.turnos.filter(function (t) { return t.fecha >= desde && t.fecha <= hasta; });
    // Semanas anteriores a que existiera Horarios: se usa lo anotado en el Libro Diario.
    var primero = horas.turnos.reduce(function (min, t) { return !min || t.fecha < min ? t.fecha : min; }, '');
    var sinHorarios = !primero || hasta < primero;
    var chicasPag = 0, chicasPend = 0, minutos = 0, abiertos = 0;
    if (sinHorarios) {
      chicasPag = suma(caja.gastos.filter(esPersonal));
    } else {
      turnos.forEach(function (t) {
        if (!t.salida) abiertos++;
        minutos += t.minutos;
        if (t.pagado) chicasPag += t.importe;
        else chicasPend += t.minutos / 60 * (valor[t.nombre] || 0);
      });
      chicasPend = Math.round(chicasPend);
    }

    var comida = comidaPag + comidaPend, chicas = chicasPag + chicasPend, otros = otrosPag + otrosPend;
    var pagado = comidaPag + chicasPag + otrosPag, pendiente = comidaPend + chicasPend + otrosPend;
    return {
      desde: desde, hasta: hasta, facturado: facturado,
      comida: comida, comidaPag: comidaPag, comidaPend: comidaPend,
      chicas: chicas, minutos: minutos, abiertos: abiertos, sinHorarios: sinHorarios,
      otros: otros, pagado: pagado, pendiente: pendiente, total: pagado + pendiente,
      negocio: facturado - comida - chicas - otros - SUELDOS
    };
  }

  // ── dibujo ──
  function bloque(titulo) {
    var s = el('section', 'bloque');
    if (titulo) s.appendChild(el('h2', '', titulo));
    return s;
  }
  function linea(cont, etiqueta, valor, clase) {
    var l = el('div', 'linea' + (clase ? ' ' + clase : ''));
    l.appendChild(el('span', '', etiqueta));
    l.appendChild(el('b', '', valor));
    cont.appendChild(l);
  }
  // Cuánta plata es la meta de la semana según lo facturado, y cuánto margen queda.
  function metaEnPesos(cont, porcentaje, facturado, gastado) {
    if (!(facturado > 0)) return;
    var meta = Math.round(facturado * porcentaje / 100), queda = meta - gastado;
    var caja = el('div', 'meta-pesos' + (queda < 0 ? ' pasado' : ''));
    linea(caja, 'Meta: ' + porcentaje + '% de lo facturado', plata(meta));
    linea(caja, queda < 0 ? 'Te pasaste por' : 'Te queda para gastar', plata(Math.abs(queda)));
    cont.appendChild(caja);
  }
  function marca(cont, texto, etiqueta, nivel) {
    var l = el('div', 'linea resultado');
    l.appendChild(el('span', '', texto));
    l.appendChild(el('span', 'marca ' + nivel, etiqueta));
    cont.appendChild(l);
  }
  function nivel(valor, meta, max) {
    if (valor <= meta) return ['bien', 'En meta'];
    if (valor <= max) return ['ojo', 'Al límite'];
    return ['mal', 'Pasado'];
  }
  function horasTexto(min) {
    var h = Math.floor(min / 60), m = Math.round(min % 60);
    return h + ' h' + (m ? ' ' + m + ' min' : '');
  }

  function render() {
    if (!caja || !horas) return;
    var d = calcular();

    var selMes = r('mes'), selSem = r('semana');
    selMes.textContent = ''; selSem.textContent = '';
    caja.meses.forEach(function (m) { var o = el('option', '', m); o.value = m; selMes.appendChild(o); });
    selMes.value = caja.mes;
    var semanas = caja.semanas.slice();
    if (caja.semana && semanas.indexOf(caja.semana) < 0) semanas.push(caja.semana);
    semanas.forEach(function (s) { var o = el('option', '', 'Semana ' + s); o.value = String(s); selSem.appendChild(o); });
    selSem.value = String(caja.semana);
    r('estado').textContent = caja.mes + ' · Semana ' + caja.semana + ' · Actualizado ' + caja.actualizado;

    var cont = r('contenido');
    cont.textContent = '';

    var nav = el('div', 'semana-horas');
    var ant = el('button', 'flecha', '‹'), sig = el('button', 'flecha', '›');
    ant.type = sig.type = 'button';
    ant.setAttribute('aria-label', 'Semana de horas anterior');
    sig.setAttribute('aria-label', 'Semana de horas siguiente');
    ant.addEventListener('click', function () { corrimiento--; render(); });
    sig.addEventListener('click', function () { corrimiento++; render(); });
    var centro = el('div', 'rango');
    centro.appendChild(el('b', '', 'Del ' + corta(d.desde) + ' al ' + corta(d.hasta)));
    centro.appendChild(el('span', '', 'Si no es la semana correcta, cambiala con las flechas'));
    nav.appendChild(ant); nav.appendChild(centro); nav.appendChild(sig);
    cont.appendChild(nav);
    if (d.hasta >= horas.hoy) cont.appendChild(el('p', 'aviso', 'La semana todavía no terminó: estos números van a cambiar.'));

    // Facturado
    var f = bloque();
    f.appendChild(el('div', 'etq', 'Facturado'));
    f.appendChild(el('div', 'grande', plata(d.facturado)));
    if (d.facturado < VENTAS_MIN) f.appendChild(el('p', 'estado mal', 'Faltan ' + plata(VENTAS_MIN - d.facturado) + ' para el mínimo de ' + plata(VENTAS_MIN)));
    else if (d.facturado < VENTAS_SEGURO) f.appendChild(el('p', 'estado ojo', 'Llegás solo si ingredientes y personal quedan en la meta'));
    else f.appendChild(el('p', 'estado bien', 'Buena semana de ventas'));
    cont.appendChild(f);

    // Ingredientes + Packaging
    var c = bloque('Ingredientes + Packaging');
    linea(c, 'Pagado', plata(d.comidaPag));
    linea(c, 'Pendiente de esta semana', plata(d.comidaPend));
    metaEnPesos(c, COMIDA_META, d.facturado, d.comida);
    var pc = pct(d.comida, d.facturado), nc = nivel(pc, COMIDA_META, COMIDA_MAX);
    marca(c, d.facturado > 0 ? pc + '% de lo facturado' : 'Sin ventas todavía',
      d.facturado > 0 ? nc[1] + ' (meta ' + COMIDA_META + '%, máx. ' + COMIDA_MAX + '%)' : '—', d.facturado > 0 ? nc[0] : '');
    cont.appendChild(c);

    // Personal
    var p = bloque('Personal');
    linea(p, 'Horas meta', Math.round(d.facturado / VENTA_POR_HORA_META) + ' h');
    linea(p, 'Horas tope', Math.round(d.facturado / VENTA_POR_HORA_TOPE) + ' h');
    linea(p, 'Horas cargadas', d.sinHorarios ? 'sin datos' : horasTexto(d.minutos));
    metaEnPesos(p, CHICAS_META, d.facturado, d.chicas);
    var pp = pct(d.chicas, d.facturado), np = nivel(pp, CHICAS_META, CHICAS_MAX);
    marca(p, plata(d.chicas) + (d.facturado > 0 ? ', el ' + pp + '%' : ''),
      d.facturado > 0 ? np[1] + ' (meta ' + CHICAS_META + '%, máx. ' + CHICAS_MAX + '%)' : '—', d.facturado > 0 ? np[0] : '');
    if (d.sinHorarios) p.appendChild(el('p', 'aclara', 'Todavía no se cargaban horarios: el costo sale del Libro Diario.'));
    if (d.abiertos) p.appendChild(el('p', 'aclara', 'Hay ' + d.abiertos + (d.abiertos === 1 ? ' turno sin salida' : ' turnos sin salida') + ': no se está contando.'));
    cont.appendChild(p);

    // Gastos
    var g = bloque('Gastos');
    linea(g, 'Realizados', plata(d.pagado));
    linea(g, 'Pendientes', plata(d.pendiente));
    linea(g, 'Total', plata(d.total), 'total');
    linea(g, 'Equivalente en %', d.facturado > 0 ? pct(d.total, d.facturado) + '%' : '—');
    if (d.otros > 0) linea(g, 'Incluye otros gastos (no ingredientes ni personal)', plata(d.otros), 'chico');
    cont.appendChild(g);

    // Negocio
    var n = bloque();
    linea(n, 'Sueldos Bauti y Agus', plata(SUELDOS));
    n.appendChild(el('div', 'etq', 'Queda para el negocio'));
    n.appendChild(el('div', 'grande' + (d.negocio < 0 ? ' negativo' : ''), plata(d.negocio)));
    var barra = el('div', 'barra');
    var lleno = el('div', d.negocio >= MIN_NEGOCIO ? 'bien' : 'mal');
    lleno.style.width = Math.max(0, Math.min(100, Math.round(d.negocio / MIN_NEGOCIO * 100))) + '%';
    barra.appendChild(lleno);
    n.appendChild(barra);
    n.appendChild(el('p', 'estado ' + (d.negocio >= MIN_NEGOCIO ? 'bien' : 'mal'),
      d.negocio >= MIN_NEGOCIO ? 'Llegaste a los ' + plata(MIN_NEGOCIO) : 'Faltan ' + plata(MIN_NEGOCIO - d.negocio) + ' para llegar a ' + plata(MIN_NEGOCIO)));
    cont.appendChild(n);

    cont.appendChild(el('p', 'pie', 'Alquiler, luz, gas y monotributo solo se restan si los cargás en Gastos en esa semana. Lo que debés se cuenta en la semana en que lo sacaste; cuando lo pagás, pasa a la semana del pago.'));
  }

  function error(texto) {
    r('banner').textContent = texto;
    r('banner').hidden = false;
    if (!caja) r('estado').textContent = 'Sin datos';
  }

  function cargar() {
    var mia = ++version;
    r('refresh').disabled = true;
    r('banner').hidden = true;
    if (!caja) r('estado').textContent = 'Cargando…';
    Promise.all([
      ctx.api('/api/panel/caja?mes=' + encodeURIComponent(mes) + '&semana=' + encodeURIComponent(semana)),
      ctx.api('/api/panel/horarios')
    ]).then(function (res) {
      if (mia !== version) return;
      caja = res[0]; horas = res[1];
      r('refresh').disabled = false;
      render();
    }).catch(function (e) {
      if (e.vencida || mia !== version) return;
      r('refresh').disabled = false;
      error(e.message || 'Sin conexión');
    });
  }

  function elegir(nuevoMes, nuevaSemana) {
    mes = nuevoMes; semana = nuevaSemana; corrimiento = 0;
    caja = null;
    r('contenido').textContent = '';
    cargar();
  }

  Panel.registrar({
    id: 'contable', titulo: 'Sector contable', icono: '💼', roles: ['admin'],
    montar: function (contenedor, c) {
      raiz = contenedor; ctx = c;
      raiz.classList.add('t-contable');
      raiz.innerHTML = ESQUELETO;
      // La planilla no tiene "Mes completo" acá: al cambiar de mes se muestra su última semana.
      r('mes').addEventListener('change', function () { elegir(r('mes').value, ''); });
      r('semana').addEventListener('change', function () { elegir(r('mes').value, r('semana').value); });
      r('refresh').addEventListener('click', cargar);
    },
    mostrar: function () { cargar(); },
    salir: function () { version++; caja = null; horas = null; mes = ''; semana = ''; corrimiento = 0; }
  });
})();
