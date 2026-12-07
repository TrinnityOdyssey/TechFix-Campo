/**
 * TechFix Campo - Asistente de Recepción y Cotización (Integrante 4)
 *
 * Fusiona la recepción del equipo y la cotización en un sólo flujo de 4 pasos:
 *   1. Ubicación  -> GPS (con pre-permiso) o captura manual (municipio, colonia,
 *                    calle, nota y foto opcional de fachada).
 *   2. Cliente    -> nombre, teléfono y falla reportada.
 *   3. Equipo     -> tipo, marca, modelo, número de serie y foto obligatoria.
 *   4. Cotización -> servicio de catalogo_servicios, garantía RN-04, anticipo
 *                    RN-05 y registro de la orden en IndexedDB.
 *
 * Restricciones del proyecto:
 * - 100% Vanilla JS, sin librerías externas.
 * - Sin async/await: new Promise(), .then(), .catch(), Promise.all().
 * - Rutas relativas y sin dependencias externas.
 *
 * API pública: window.TechFixRecepcion.montar(elemento)
 */
(function (window) {
  'use strict';

  var document = window.document;
  var contenedorActual = null;
  var estado = crearEstadoInicial();

  var PASOS = [
    { numero: 1, titulo: 'Ubicación' },
    { numero: 2, titulo: 'Cliente' },
    { numero: 3, titulo: 'Equipo' },
    { numero: 4, titulo: 'Cotización' }
  ];

  var TIPOS_EQUIPO = ['Celular', 'Tablet', 'Laptop', 'Impresora', 'Otro'];

  // =========================================================================
  // ESTADO
  // =========================================================================

  function crearEstadoInicial() {
    return {
      paso: 1,

      // Paso 1: ubicación.
      ubicacion: null,
      ubicacionModo: null,
      ubicacionManual: { municipio: '', colonia: '', calle: '', nota: '' },
      gpsAviso: false,
      gpsCargando: false,
      gpsError: '',
      fotoFachada: null,

      // Paso 2: cliente.
      cliente: { nombre: '', telefono: '', falla: '' },
      clienteError: '',

      // Paso 3: equipo.
      equipo: { tipo: 'Celular', marca: '', modelo: '', numeroSerie: '' },
      fotoEquipo: null,
      equipoError: '',

      // Paso 4: cotización.
      catalogo: [],
      catalogoCargado: false,
      catalogoError: '',
      servicioCodigo: '',
      garantia: null,
      cotizacion: null,
      cotizando: false,
      cotizacionError: '',
      anticipo: 0,
      secuenciaCotizacion: 0,
      guardando: false,
      completado: null,

      // Captura de cámara pendiente: { destino: 'fachada'|'equipo', aviso: boolean }.
      captura: null
    };
  }

  // =========================================================================
  // UTILIDADES
  // =========================================================================

  function esc(valor) {
    return String(valor === null || typeof valor === 'undefined' ? '' : valor)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function dinero(valor) {
    var numero = Number(valor);

    if (!isFinite(numero)) {
      numero = 0;
    }

    return '$' + numero.toFixed(2);
  }

  function fechaCorta(ms) {
    if (!ms) {
      return '—';
    }

    try {
      return new Date(ms).toLocaleString('es-MX', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (ignore) {
      return new Date(ms).toLocaleString();
    }
  }

  function toast(mensaje, tipo) {
    if (window.App && typeof window.App.showToast === 'function') {
      window.App.showToast(mensaje, tipo);
    }
  }

  function buscarAtributo(elemento, atributo) {
    var actual = elemento;

    while (actual && actual !== document) {
      if (actual.getAttribute && actual.getAttribute(atributo)) {
        return actual;
      }

      actual = actual.parentNode;
    }

    return null;
  }

  function enfocarVista() {
    var destino = document.getElementById('view-container');

    if (!destino) {
      return;
    }

    try {
      destino.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (ignore) {
      destino.scrollIntoView(true);
    }
  }

  // =========================================================================
  // RENDER
  // =========================================================================

  function montar(contenedor) {
    if (!contenedor) {
      return Promise.resolve(null);
    }

    contenedorActual = contenedor;
    estado = crearEstadoInicial();
    render();
    return Promise.resolve(contenedor);
  }

  function render() {
    if (!contenedorActual) {
      return;
    }

    // Mientras la cámara está montada no se reemplaza el DOM que la contiene.
    if (estado.captura && estado.captura.enVivo) {
      return;
    }

    var avisoCamara = estado.captura && estado.captura.aviso
      ? renderAvisoCamara()
      : '';

    contenedorActual.innerHTML = [
      '<div class="rc-wizard">',
      renderStepper(),
      avisoCamara,
      '<div class="rc-panel">',
      renderPaso(),
      '</div>',
      '</div>'
    ].join('');

    wire();
  }

  function renderStepper() {
    return '<ol class="rc-stepper" aria-label="Pasos de la recepción">' + PASOS.map(function (paso) {
      var clase = paso.numero === estado.paso
        ? 'activo'
        : (paso.numero < estado.paso ? 'completado' : '');
      var marca = paso.numero < estado.paso ? '✓' : String(paso.numero);

      return '<li class="rc-step ' + clase + '"' +
        (paso.numero === estado.paso ? ' aria-current="step"' : '') + '>' +
        '<span class="rc-step-num">' + marca + '</span>' +
        '<span class="rc-step-title">' + esc(paso.titulo) + '</span>' +
        '</li>';
    }).join('') + '</ol>';
  }

  function renderPaso() {
    switch (estado.paso) {
      case 2:
        return renderPasoCliente();
      case 3:
        return renderPasoEquipo();
      case 4:
        return renderPasoCotizacion();
      case 1:
      default:
        return renderPasoUbicacion();
    }
  }

  // =========================================================================
  // PASO 1: UBICACIÓN
  // =========================================================================

  function renderPasoUbicacion() {
    var html = [
      '<h2 class="rc-title">📍 Ubicación</h2>',
      '<p class="rc-hint">Primero registramos dónde estás. Puedes usar el GPS o capturar la dirección manualmente.</p>'
    ];

    if (estado.ubicacion) {
      html.push(renderUbicacionResumen());
      return html.join('');
    }

    if (estado.gpsAviso) {
      html.push(renderAvisoGps());
      return html.join('');
    }

    if (estado.gpsCargando) {
      html.push(
        '<div class="rc-loading"><span class="spinner"></span>',
        '<p>Obteniendo tu ubicación…</p></div>'
      );
      return html.join('');
    }

    if (estado.ubicacionModo === 'manual') {
      html.push(renderFormularioManual());
      return html.join('');
    }

    if (estado.gpsError) {
      html.push('<div class="rc-error">' + esc(estado.gpsError) + '</div>');
    }

    html.push(
      '<div class="rc-opciones">',
      '  <button type="button" class="rc-opcion" data-action="ubicacion-gps">',
      '    <span class="rc-opcion-icon">🛰️</span>',
      '    <strong>Usar mi GPS</strong>',
      '    <small>Te pediremos confirmación antes de consultar tu ubicación.</small>',
      '  </button>',
      '  <button type="button" class="rc-opcion" data-action="ubicacion-manual">',
      '    <span class="rc-opcion-icon">✍️</span>',
      '    <strong>Capturar manualmente</strong>',
      '    <small>Municipio, colonia, calle y una referencia o foto de fachada.</small>',
      '  </button>',
      '</div>',
      '<p class="rc-alt-link">',
      '  <button type="button" class="rc-link" data-action="recepcion-detallada">',
      '    ¿Recepción a domicilio con validación RN-03? Abrir recepción detallada',
      '  </button>',
      '</p>'
    );

    return html.join('');
  }

  function renderAvisoGps() {
    return [
      '<div class="aviso-etico-card rc-aviso">',
      '  <h4>🔒 Privacidad y uso de ubicación</h4>',
      '  <p>Usaremos tu ubicación <strong>sólo para registrar el lugar de recepción</strong> del equipo. ',
      '  Las coordenadas se guardan en este dispositivo y no se envían a servidores externos.</p>',
      '  <div class="aviso-etico-acciones">',
      '    <button type="button" class="btn btn-secondary" data-action="gps-cancelar">Ahora no</button>',
      '    <button type="button" class="btn btn-primary" data-action="gps-confirmar">Usar mi ubicación</button>',
      '  </div>',
      '</div>'
    ].join('');
  }

  function renderUbicacionResumen() {
    var u = estado.ubicacion;
    var filas = [];

    if (u.modo === 'gps') {
      filas = [
        ['Origen', 'GPS del dispositivo'],
        ['Latitud', String(u.latitud)],
        ['Longitud', String(u.longitud)],
        ['Precisión', '± ' + u.precisionMetros + ' m'],
        ['Capturada', fechaCorta(u.timestamp)]
      ];
    } else {
      filas = [
        ['Origen', 'Captura manual'],
        ['Municipio', u.municipio],
        ['Colonia', u.colonia],
        ['Calle', u.calle]
      ];

      if (u.nota) {
        filas.push(['Nota', u.nota]);
      }
    }

    var html = [
      '<div class="rc-resumen">',
      '  <p class="rc-resumen-titulo">✅ Ubicación lista</p>',
      '  <dl class="rc-datos">',
      filas.map(function (fila) {
        return '<dt>' + esc(fila[0]) + '</dt><dd>' + esc(fila[1]) + '</dd>';
      }).join(''),
      '  </dl>'
    ];

    if (estado.fotoFachada) {
      html.push(renderMiniatura(estado.fotoFachada, 'Foto de fachada'));
    }

    html.push(
      '  <div class="rc-actions">',
      '    <button type="button" class="btn btn-secondary" data-action="ubicacion-editar">Cambiar</button>',
      '    <button type="button" class="btn btn-primary" data-action="ir-paso-2">Continuar</button>',
      '  </div>',
      '</div>'
    );

    return html.join('');
  }

  function renderFormularioManual() {
    var manual = estado.ubicacionManual;

    return [
      '<h3 class="rc-subtitle">Dirección manual</h3>',
      '<div class="rc-form">',
      campoTexto('ubicacionManual', 'municipio', 'Municipio *', manual.municipio, 'Ej. Cuauhtémoc'),
      campoTexto('ubicacionManual', 'colonia', 'Colonia *', manual.colonia, 'Ej. Doctores'),
      campoTexto('ubicacionManual', 'calle', 'Calle y número *', manual.calle, 'Ej. Av. Juárez 123'),
      '<label class="rc-label">Nota o punto de referencia',
      '  <textarea rows="3" data-grupo="ubicacionManual" data-campo="nota"',
      '    placeholder="Entre calles, color de fachada, indicaciones…">' + esc(manual.nota) + '</textarea>',
      '</label>',
      renderCampoFoto('fachada', 'Foto de fachada (opcional)', estado.fotoFachada),
      '</div>',
      '<div class="rc-actions">',
      '  <button type="button" class="btn btn-secondary" data-action="ubicacion-cancelar">Cancelar</button>',
      '  <button type="button" class="btn btn-primary" data-action="ubicacion-manual-guardar">Usar esta ubicación</button>',
      '</div>'
    ].join('');
  }

  // =========================================================================
  // PASO 2: CLIENTE
  // =========================================================================

  function renderPasoCliente() {
    var cliente = estado.cliente;

    return [
      '<h2 class="rc-title">👤 Datos del cliente</h2>',
      '<p class="rc-hint">Registra quién entrega el equipo y qué falla reporta.</p>',
      '<div class="rc-form">',
      campoTexto('cliente', 'nombre', 'Nombre completo *', cliente.nombre, 'Ej. Ana López'),
      campoTexto('cliente', 'telefono', 'Teléfono *', cliente.telefono, '10 dígitos', { tipo: 'tel', inputmode: 'tel' }),
      '<label class="rc-label">Falla reportada *',
      '  <textarea rows="3" data-grupo="cliente" data-campo="falla"',
      '    placeholder="Describe el problema que reporta el cliente…">' + esc(cliente.falla) + '</textarea>',
      '</label>',
      '</div>',
      estado.clienteError ? '<div class="rc-error">' + esc(estado.clienteError) + '</div>' : '',
      '<div class="rc-actions">',
      '  <button type="button" class="btn btn-secondary" data-action="ir-paso-1">Atrás</button>',
      '  <button type="button" class="btn btn-primary" data-action="cliente-continuar">Continuar</button>',
      '</div>'
    ].join('');
  }

  // =========================================================================
  // PASO 3: EQUIPO
  // =========================================================================

  function renderPasoEquipo() {
    var equipo = estado.equipo;

    return [
      '<h2 class="rc-title">🔧 Datos del equipo</h2>',
      '<p class="rc-hint">Identifica el producto y toma una foto de evidencia.</p>',
      '<div class="rc-form">',
      '<label class="rc-label">Tipo de equipo *',
      '  <select data-grupo="equipo" data-campo="tipo">',
      TIPOS_EQUIPO.map(function (tipo) {
        return '<option value="' + esc(tipo) + '"' +
          (equipo.tipo === tipo ? ' selected' : '') + '>' + esc(tipo) + '</option>';
      }).join(''),
      '  </select>',
      '</label>',
      campoTexto('equipo', 'marca', 'Marca', equipo.marca, 'Ej. Samsung'),
      campoTexto('equipo', 'modelo', 'Modelo', equipo.modelo, 'Ej. Galaxy S21'),
      campoTexto('equipo', 'numeroSerie', 'Número de serie *', equipo.numeroSerie, 'Ej. SN-123456'),
      renderCampoFoto('equipo', 'Foto del equipo *', estado.fotoEquipo),
      '</div>',
      estado.equipoError ? '<div class="rc-error">' + esc(estado.equipoError) + '</div>' : '',
      '<div class="rc-actions">',
      '  <button type="button" class="btn btn-secondary" data-action="ir-paso-2">Atrás</button>',
      '  <button type="button" class="btn btn-primary" data-action="equipo-continuar">Continuar a cotización</button>',
      '</div>'
    ].join('');
  }

  // =========================================================================
  // PASO 4: COTIZACIÓN Y REGISTRO (recepción + cotización fusionadas)
  // =========================================================================

  function renderPasoCotizacion() {
    if (estado.completado) {
      return renderExito();
    }

    var html = [
      '<h2 class="rc-title">💰 Cotización y registro</h2>',
      '<p class="rc-hint">La tarifa se toma exclusivamente de <code>catalogo_servicios</code>. ',
      'RN-04 aplica garantía por número de serie y RN-05 exige 30% de anticipo en totales mayores a $1,500.00.</p>'
    ];

    if (!estado.catalogoCargado) {
      html.push('<div class="rc-loading"><span class="spinner"></span><p>Cargando catálogo…</p></div>');
      return html.join('');
    }

    if (estado.catalogoError) {
      html.push('<div class="rc-error">' + esc(estado.catalogoError) + '</div>');
    }

    if (estado.catalogo.length === 0) {
      html.push(
        '<p class="rc-hint">No hay servicios en el catálogo local.</p>',
        '<div class="rc-actions"><button type="button" class="btn btn-secondary" data-action="catalogo-sembrar">Cargar catálogo demo</button></div>'
      );
      return html.join('');
    }

    html.push(
      '<div class="rc-cotizacion-grid">',
      '  <section class="rc-card">',
      '    <h3 class="rc-subtitle">Servicio</h3>',
      '    <label class="rc-label">Servicio del catálogo',
      '      <select data-role="servicio">',
      '        <option value="">Selecciona un servicio</option>',
      estado.catalogo.map(function (item) {
        var nombre = item.nombre || item.descripcion || item.codigoServicio;
        return '<option value="' + esc(item.codigoServicio) + '"' +
          (estado.servicioCodigo === item.codigoServicio ? ' selected' : '') + '>' +
          esc(nombre) + ' · ' + esc(item.codigoServicio) + '</option>';
      }).join(''),
      '      </select>',
      '    </label>',
      '    <label class="rc-label">Anticipo recibido (MXN)',
      '      <input type="number" min="0" step="0.01" inputmode="decimal" data-role="anticipo" value="' +
      esc(estado.anticipo) + '" />',
      '    </label>',
      '    <p class="rc-hint">La tarifa no es editable; el anticipo se recalcula al salir del campo.</p>',
      '  </section>',
      '  <section class="rc-card">',
      '    <h3 class="rc-subtitle">Resumen</h3>',
      renderGarantiaHint(),
      renderResumenCotizacion(),
      '  </section>',
      '</div>',
      '<div class="rc-actions">',
      '  <button type="button" class="btn btn-secondary" data-action="ir-paso-3">Atrás</button>',
      '  <button type="button" class="btn btn-success" data-action="registrar-orden"' +
      (!estado.cotizacion || estado.guardando ? ' disabled' : '') + '>' +
      (estado.guardando ? 'Registrando…' : 'Registrar orden') + '</button>',
      '</div>'
    );

    return html.join('');
  }

  function renderGarantiaHint() {
    var garantia = estado.garantia;

    if (!garantia) {
      return '';
    }

    if (garantia.esGarantia) {
      return '<p class="rc-nota ok">RN-04: garantía activa (' +
        (garantia.diasTranscurridos === null ? 'menos de 30' : garantia.diasTranscurridos) +
        ' días). Mano de obra $0.00.</p>';
    }

    if (garantia.diasTranscurridos !== null) {
      return '<p class="rc-nota warn">Sin garantía: la última entrega fue hace ' +
        garantia.diasTranscurridos + ' días (límite: 30).</p>';
    }

    return '';
  }

  function renderResumenCotizacion() {
    if (estado.cotizando) {
      return '<div class="rc-loading"><span class="spinner"></span><p>Calculando…</p></div>';
    }

    if (estado.cotizacionError) {
      return '<div class="rc-error">' + esc(estado.cotizacionError) + '</div>';
    }

    var cotizacion = estado.cotizacion;

    if (!cotizacion) {
      return '<p class="rc-hint">Selecciona un servicio para ver la cotización.</p>';
    }

    var filas = [
      ['Mano de obra base', dinero(cotizacion.tarifaManoObraBase)],
      ['Mano de obra aplicada', dinero(cotizacion.costoManoObra) + (cotizacion.esGarantia ? ' · garantía' : '')],
      ['Refacción base', dinero(cotizacion.costoRefaccionBase)],
      ['Costo total', dinero(cotizacion.costoTotal)],
      ['Anticipo capturado', dinero(cotizacion.anticipoPagado)],
      ['Saldo pendiente', dinero(cotizacion.saldoPendiente)]
    ];

    var html = filas.map(function (fila, indice) {
      return '<div class="rc-summary-row' + (indice === 3 ? ' total' : '') + '">' +
        '<span>' + esc(fila[0]) + '</span><strong>' + esc(fila[1]) + '</strong></div>';
    }).join('');

    if (cotizacion.requiereAnticipo) {
      html += '<div class="rc-summary-row"><span>Anticipo mínimo (30%)</span><strong>' +
        dinero(cotizacion.anticipoMinimo) + '</strong></div>';

      html += cotizacion.anticipoValido
        ? '<p class="rc-nota ok">RN-05: anticipo mínimo cubierto.</p>'
        : '<p class="rc-nota warn">RN-05: falta anticipo. Se requieren al menos ' +
          dinero(cotizacion.anticipoMinimo) + '.</p>';
    } else if (cotizacion.esGarantia) {
      html += '<p class="rc-nota ok">RN-04: orden en garantía; no se exige anticipo del 30%.</p>';
    } else {
      html += '<p class="rc-nota ok">RN-05: total menor o igual a $1,500.00; no se exige anticipo mínimo.</p>';
    }

    return html;
  }

  function renderExito() {
    var resultado = estado.completado || {};
    var cotizacion = resultado.cotizacion || {};

    return [
      '<div class="rc-exito">',
      '  <h3>✅ Orden registrada</h3>',
      '  <p>Folio <strong>' + esc(resultado.folioOrden || '') + '</strong></p>',
      '  <p>Total ' + esc(dinero(cotizacion.costoTotal)) +
      ' · Saldo ' + esc(dinero(cotizacion.saldoPendiente)) + '</p>',
      '  <p class="rc-hint">La orden quedó en la cola local y se sincronizará automáticamente.</p>',
      '  <div class="rc-actions rc-actions-center">',
      '    <button type="button" class="btn btn-secondary" data-action="nueva-recepcion">Nueva recepción</button>',
      '    <button type="button" class="btn btn-primary" data-action="ver-ordenes">Ver órdenes</button>',
      '  </div>',
      '</div>'
    ].join('');
  }

  // =========================================================================
  // COMPONENTES DE FORMULARIO
  // =========================================================================

  function campoTexto(grupo, campo, etiqueta, valor, placeholder, opciones) {
    opciones = opciones || {};
    var tipo = opciones.tipo || 'text';

    return '<label class="rc-label">' + esc(etiqueta) +
      '<input type="' + esc(tipo) + '"' +
      (opciones.inputmode ? ' inputmode="' + esc(opciones.inputmode) + '"' : '') +
      ' data-grupo="' + esc(grupo) + '" data-campo="' + esc(campo) + '"' +
      ' value="' + esc(valor) + '" placeholder="' + esc(placeholder) + '" />' +
      '</label>';
  }

  function renderCampoFoto(destino, titulo, foto) {
    var html = [
      '<div class="rc-photo-field">',
      '  <span class="rc-photo-title">' + esc(titulo) + '</span>'
    ];

    if (foto) {
      html.push(renderMiniatura(foto, 'Foto lista'));
    }

    html.push(
      '  <div class="rc-photo-actions">',
      '    <button type="button" class="btn btn-secondary" data-action="foto-camara" data-destino="' +
      esc(destino) + '">📷 Tomar foto</button>',
      '    <label class="btn btn-secondary rc-file-btn">🖼 Adjuntar',
      '      <input type="file" accept="image/*" data-role="foto-archivo" data-destino="' + esc(destino) + '" />',
      '    </label>'
    );

    if (foto) {
      html.push(
        '    <button type="button" class="btn btn-danger" data-action="foto-borrar" data-destino="' +
        esc(destino) + '">Quitar</button>'
      );
    }

    html.push('  </div>', '</div>');

    return html.join('');
  }

  function renderMiniatura(foto, leyenda) {
    if (!foto) {
      return '';
    }

    return '<figure class="rc-thumb">' +
      '<img src="' + esc(foto.dataUrl) + '" alt="' + esc(leyenda) + '" />' +
      '<figcaption>' + esc(leyenda) + '</figcaption>' +
      '</figure>';
  }

  function renderAvisoCamara() {
    return [
      '<div class="aviso-etico-card rc-aviso" role="alertdialog" aria-labelledby="rc-aviso-camara-titulo">',
      '  <h4 id="rc-aviso-camara-titulo">🔒 Privacidad y uso de cámara</h4>',
      '  <p>Usaremos la cámara <strong>sólo para la evidencia fotográfica</strong> de la recepción. ',
      '  Las imágenes se guardan en este dispositivo y no se envían a servidores externos.</p>',
      '  <div class="aviso-etico-acciones">',
      '    <button type="button" class="btn btn-secondary" data-action="camara-cancelar">Ahora no</button>',
      '    <button type="button" class="btn btn-primary" data-action="camara-confirmar">Aceptar permiso</button>',
      '  </div>',
      '</div>'
    ].join('');
  }

  // =========================================================================
  // CABLEADO DE EVENTOS
  // =========================================================================

  function wire() {
    if (!contenedorActual) {
      return;
    }

    var raiz = contenedorActual.querySelector('.rc-wizard');

    if (!raiz) {
      return;
    }

    raiz.addEventListener('click', function (event) {
      var objetivo = buscarAtributo(event.target, 'data-action');

      if (!objetivo) {
        return;
      }

      despacharAccion(objetivo.getAttribute('data-action'), objetivo);
    });

    Array.prototype.forEach.call(
      raiz.querySelectorAll('[data-grupo][data-campo]'),
      function (campo) {
        var evento = campo.tagName === 'SELECT' ? 'change' : 'input';

        campo.addEventListener(evento, function () {
          var grupo = campo.getAttribute('data-grupo');
          var clave = campo.getAttribute('data-campo');

          if (estado[grupo] && typeof estado[grupo] === 'object') {
            estado[grupo][clave] = campo.value;
          }
        });
      }
    );

    Array.prototype.forEach.call(
      raiz.querySelectorAll('[data-role="foto-archivo"]'),
      function (input) {
        input.addEventListener('change', function () {
          procesarArchivo(input, input.getAttribute('data-destino') || 'equipo');
        });
      }
    );

    var servicio = raiz.querySelector('[data-role="servicio"]');

    if (servicio) {
      servicio.addEventListener('change', function () {
        estado.servicioCodigo = servicio.value;

        if (servicio.value) {
          recalcularCotizacion();
        } else {
          estado.cotizacion = null;
          estado.garantia = null;
          render();
        }
      });
    }

    var anticipo = raiz.querySelector('[data-role="anticipo"]');

    if (anticipo) {
      anticipo.addEventListener('change', function () {
        var valor = parseFloat(anticipo.value);

        if (!isFinite(valor) || valor < 0) {
          valor = 0;
        }

        estado.anticipo = valor;

        if (estado.servicioCodigo) {
          recalcularCotizacion();
        }
      });
    }
  }

  function despacharAccion(accion, elemento) {
    switch (accion) {
      // Paso 1.
      case 'ubicacion-gps':
        estado.ubicacionModo = 'gps';
        estado.gpsAviso = true;
        estado.gpsError = '';
        render();
        break;
      case 'gps-cancelar':
        estado.gpsAviso = false;
        render();
        break;
      case 'gps-confirmar':
        obtenerUbicacionGps();
        break;
      case 'ubicacion-manual':
        estado.ubicacionModo = 'manual';
        estado.gpsError = '';
        render();
        break;
      case 'ubicacion-cancelar':
        estado.ubicacionModo = null;
        estado.gpsError = '';
        render();
        break;
      case 'ubicacion-manual-guardar':
        guardarUbicacionManual();
        break;
      case 'ubicacion-editar':
        estado.ubicacion = null;
        estado.ubicacionModo = null;
        estado.gpsAviso = false;
        estado.gpsError = '';
        render();
        break;
      case 'ir-paso-2':
        estado.paso = 2;
        render();
        break;
      case 'recepcion-detallada':
        if (window.BusinessLogicUI && typeof window.BusinessLogicUI.renderRecepcion === 'function') {
          window.BusinessLogicUI.renderRecepcion(contenedorActual);
        }
        break;

      // Paso 2.
      case 'ir-paso-1':
        estado.paso = 1;
        render();
        break;
      case 'cliente-continuar':
        continuarAClienteSiguiente();
        break;

      // Paso 3.
      case 'equipo-continuar':
        continuarACotizacion();
        break;
      case 'ir-paso-3':
        estado.paso = 3;
        render();
        break;

      // Fotos.
      case 'foto-camara':
        solicitarFoto(elemento.getAttribute('data-destino') || 'equipo');
        break;
      case 'foto-borrar':
        borrarFoto(elemento.getAttribute('data-destino') || 'equipo');
        break;
      case 'camara-cancelar':
        estado.captura = null;
        render();
        break;
      case 'camara-confirmar':
        iniciarCapturaEnVivo(estado.captura ? estado.captura.destino : 'equipo');
        break;

      // Paso 4.
      case 'catalogo-sembrar':
        sembrarCatalogo();
        break;
      case 'registrar-orden':
        registrarOrden();
        break;
      case 'nueva-recepcion':
        estado = crearEstadoInicial();
        render();
        break;
      case 'ver-ordenes': {
        var boton = document.querySelector('.nav-btn[data-view="ordenes"]');

        if (boton) {
          boton.click();
        }
        break;
      }
      default:
        break;
    }
  }

  // =========================================================================
  // UBICACIÓN: GPS
  // =========================================================================

  function obtenerUbicacionGps() {
    if (!window.TechFixGeo || typeof window.TechFixGeo.obtenerUbicacionActual !== 'function') {
      estado.gpsAviso = false;
      estado.gpsError = 'El módulo de GPS no está disponible en este dispositivo.';
      render();
      return;
    }

    estado.gpsAviso = false;
    estado.gpsCargando = true;
    estado.gpsError = '';
    render();

    window.TechFixGeo.obtenerUbicacionActual({
      enableHighAccuracy: true,
      timeout: 8000,
      maximumAge: 30000
    }).then(function (posicion) {
      estado.gpsCargando = false;
      estado.ubicacion = {
        modo: 'gps',
        latitud: posicion.latitud,
        longitud: posicion.longitud,
        precisionMetros: posicion.precisionMetros,
        timestamp: posicion.timestamp || Date.now()
      };
      render();
    }).catch(function (error) {
      estado.gpsCargando = false;
      estado.gpsError = error && error.message ? error.message : String(error);
      render();
    });
  }

  function guardarUbicacionManual() {
    var manual = estado.ubicacionManual;
    var faltantes = [];

    if (!String(manual.municipio).trim()) {
      faltantes.push('municipio');
    }

    if (!String(manual.colonia).trim()) {
      faltantes.push('colonia');
    }

    if (!String(manual.calle).trim()) {
      faltantes.push('calle');
    }

    if (faltantes.length > 0) {
      toast('Completa los campos obligatorios: ' + faltantes.join(', ') + '.', 'warning');
      return;
    }

    estado.ubicacion = {
      modo: 'manual',
      municipio: String(manual.municipio).trim(),
      colonia: String(manual.colonia).trim(),
      calle: String(manual.calle).trim(),
      nota: String(manual.nota).trim()
    };

    render();
  }

  // =========================================================================
  // CLIENTE Y EQUIPO
  // =========================================================================

  function continuarAClienteSiguiente() {
    var cliente = estado.cliente;
    var errores = [];
    var digitos = String(cliente.telefono).replace(/[^0-9]/g, '');

    if (!String(cliente.nombre).trim()) {
      errores.push('nombre');
    }

    if (digitos.length < 7) {
      errores.push('teléfono (mínimo 7 dígitos)');
    }

    if (!String(cliente.falla).trim()) {
      errores.push('falla reportada');
    }

    if (errores.length > 0) {
      estado.clienteError = 'Completa correctamente: ' + errores.join(', ') + '.';
      render();
      return;
    }

    estado.clienteError = '';
    estado.paso = 3;
    render();
  }

  function continuarACotizacion() {
    var equipo = estado.equipo;
    var errores = [];

    if (!String(equipo.numeroSerie).trim()) {
      errores.push('número de serie');
    }

    if (!estado.fotoEquipo) {
      errores.push('foto del equipo');
    }

    if (errores.length > 0) {
      estado.equipoError = 'Falta: ' + errores.join(', ') + '.';
      render();
      return;
    }

    estado.equipoError = '';
    estado.paso = 4;
    render();
    cargarCatalogo();
  }

  // =========================================================================
  // CATÁLOGO Y COTIZACIÓN
  // =========================================================================

  function obtenerBusiness() {
    return window.BusinessLogic || window.TechFixBusiness || null;
  }

  function cargarCatalogo() {
    var api = obtenerBusiness();

    if (!api) {
      estado.catalogoError = 'El módulo de lógica de negocio no está disponible.';
      estado.catalogoCargado = true;
      render();
      return;
    }

    estado.catalogoCargado = false;
    render();

    api.obtenerCatalogo().then(function (catalogo) {
      estado.catalogo = Array.isArray(catalogo) ? catalogo : [];
      estado.catalogoCargado = true;
      render();
    }).catch(function (error) {
      estado.catalogo = [];
      estado.catalogoCargado = true;
      estado.catalogoError = error && error.message ? error.message : String(error);
      render();
    });
  }

  function sembrarCatalogo() {
    var api = obtenerBusiness();

    if (!api || typeof api.sembrarCatalogoDemo !== 'function') {
      return;
    }

    api.sembrarCatalogoDemo().then(function (resultado) {
      toast(
        resultado.insertados > 0
          ? 'Catálogo demo cargado: ' + resultado.insertados + ' servicio(s).'
          : 'El catálogo ya tenía servicios.',
        'success'
      );
      cargarCatalogo();
    }).catch(function (error) {
      toast('No se pudo cargar el catálogo: ' + (error.message || error), 'error');
    });
  }

  function recalcularCotizacion() {
    var api = obtenerBusiness();

    if (!api || !estado.servicioCodigo) {
      estado.cotizacion = null;
      return;
    }

    var secuencia = ++estado.secuenciaCotizacion;
    var serie = String(estado.equipo.numeroSerie).trim();

    estado.cotizando = true;
    estado.cotizacionError = '';
    render();

    api.detectarGarantia(serie).then(function (garantia) {
      if (secuencia !== estado.secuenciaCotizacion) {
        return null;
      }

      estado.garantia = garantia;

      return api.calcularCotizacion({
        numeroSerie: serie,
        codigoServicio: estado.servicioCodigo,
        esGarantia: garantia.esGarantia,
        anticipoPagado: estado.anticipo
      });
    }).then(function (cotizacion) {
      if (secuencia !== estado.secuenciaCotizacion || !cotizacion) {
        return;
      }

      estado.cotizando = false;
      estado.cotizacion = cotizacion;
      render();
    }).catch(function (error) {
      if (secuencia !== estado.secuenciaCotizacion) {
        return;
      }

      estado.cotizando = false;
      estado.cotizacion = null;
      estado.cotizacionError = error && error.message ? error.message : String(error);
      render();
    });
  }

  function generarFolio() {
    return 'TF-' + Date.now().toString(36).toUpperCase() + '-' +
      Math.floor(Math.random() * 900 + 100);
  }

  function construirOrden() {
    var ubicacion = estado.ubicacion || {};
    var cliente = estado.cliente;
    var equipo = estado.equipo;
    var fotoEquipo = estado.fotoEquipo;

    return {
      folioOrden: generarFolio(),
      cliente: {
        nombre: String(cliente.nombre).trim(),
        telefono: String(cliente.telefono).trim()
      },
      clienteNombre: String(cliente.nombre).trim(),
      telefono: String(cliente.telefono).trim(),
      equipo: {
        tipo: equipo.tipo,
        marca: String(equipo.marca).trim(),
        modelo: String(equipo.modelo).trim(),
        numeroSerie: String(equipo.numeroSerie).trim(),
        fotosEvidenciaBase64: fotoEquipo ? [fotoEquipo.base64] : [],
        accesoriosRecibidos: [],
        condicionEstetica: ''
      },
      numeroSerie: String(equipo.numeroSerie).trim(),
      fallaReportada: String(cliente.falla).trim(),
      codigoServicio: estado.servicioCodigo,
      anticipoPagado: estado.anticipo,
      estatusReparacion: 'recibido',
      fotosEvidenciaBase64: fotoEquipo ? [fotoEquipo.base64] : [],
      pruebaFuncionalSalida: false,
      origenRecepcion: 'asistente-recepcion',
      coordenadasIngreso: ubicacion.modo === 'gps'
        ? {
          latitud: ubicacion.latitud,
          longitud: ubicacion.longitud,
          precisionMetros: ubicacion.precisionMetros,
          timestamp: ubicacion.timestamp,
          origen: 'gps'
        }
        : null,
      direccionManual: ubicacion.modo === 'manual'
        ? {
          municipio: ubicacion.municipio,
          colonia: ubicacion.colonia,
          calle: ubicacion.calle,
          nota: ubicacion.nota
        }
        : null,
      fotoFachadaBase64: estado.fotoFachada ? estado.fotoFachada.base64 : null
    };
  }

  function registrarOrden() {
    var api = obtenerBusiness();

    if (!api || !estado.cotizacion || estado.guardando) {
      return;
    }

    if (!estado.cotizacion.anticipoValido) {
      toast('RN-05: captura el anticipo mínimo antes de registrar.', 'warning');
      return;
    }

    estado.guardando = true;
    estado.cotizacionError = '';
    render();

    api.registrarOrden(construirOrden()).then(function (resultado) {
      estado.guardando = false;
      estado.completado = resultado;
      render();

      if (window.App && typeof window.App.sincronizarTrasGuardar === 'function') {
        window.App.sincronizarTrasGuardar();
      } else if (window.App && typeof window.App.triggerManualSync === 'function') {
        window.App.triggerManualSync();
      }
    }).catch(function (error) {
      estado.guardando = false;
      estado.cotizacionError = error && error.detalle && error.detalle.errores
        ? error.detalle.errores.join(' ')
        : (error && error.message ? error.message : String(error));
      render();
    });
  }

  // =========================================================================
  // FOTOGRAFÍA (cámara del proyecto + archivo como respaldo)
  // =========================================================================

  function solicitarFoto(destino) {
    if (!window.TechFixCamara) {
      toast('El módulo de cámara no está disponible; puedes adjuntar una imagen.', 'error');
      return;
    }

    estado.captura = { destino: destino, aviso: false };

    if (window.TechFixCamara.tienePermiso()) {
      iniciarCapturaEnVivo(destino);
      return;
    }

    estado.captura.aviso = true;
    render();
  }

  function crearHostCamara() {
    var host = document.getElementById('rc-camara-host');

    if (host) {
      return host;
    }

    host = document.createElement('div');
    host.id = 'rc-camara-host';
    host.className = 'rc-camara-host';

    if (contenedorActual) {
      contenedorActual.appendChild(host);
    } else {
      document.body.appendChild(host);
    }

    return host;
  }

  function removerHostCamara() {
    var host = document.getElementById('rc-camara-host');

    if (host && host.parentNode) {
      host.parentNode.removeChild(host);
    }
  }

  function iniciarCapturaEnVivo(destino) {
    var camara = window.TechFixCamara;

    if (!camara) {
      return;
    }

    estado.captura = { destino: destino, aviso: false, enVivo: true };

    var host = crearHostCamara();
    var montaje;

    if (typeof camara.montar === 'function') {
      montaje = camara.montar(host);
    } else {
      var seccion = document.getElementById('camara-section');

      if (seccion) {
        host.appendChild(seccion);
        seccion.hidden = false;
      }

      montaje = Promise.resolve(!!seccion);
    }

    montaje.then(function () {
      return camara.iniciar('environment');
    }).then(function () {
      abrirControlesCamara(destino, host);

      try {
        host.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (ignore) {
        host.scrollIntoView(true);
      }
    }).catch(function (error) {
      estado.captura = null;

      if (typeof camara.ocultar === 'function') {
        try {
          camara.ocultar();
        } catch (ignore) { /* noop */ }
      }

      removerHostCamara();
      toast(
        'No se pudo abrir la cámara: ' + (error.message || error) +
        '. Puedes adjuntar una imagen.',
        'error'
      );
      render();
    });
  }

  function abrirControlesCamara(destino, host) {
    if (!host) {
      return;
    }

    var previo = document.getElementById('rc-camara-controles');

    if (previo) {
      previo.remove();
    }

    var caja = document.createElement('div');
    caja.id = 'rc-camara-controles';
    caja.className = 'rc-camara-controles';
    caja.innerHTML = [
      '<p class="rc-hint">Enfoca ' + (destino === 'equipo' ? 'el equipo' : 'la fachada') +
      ' y captura la evidencia.</p>',
      '<div class="rc-actions">',
      '  <button type="button" class="btn btn-primary" data-accion="capturar">📸 Usar esta foto</button>',
      '  <button type="button" class="btn btn-secondary" data-accion="cerrar">Cancelar</button>',
      '</div>'
    ].join('');

    caja.addEventListener('click', function (event) {
      var boton = buscarAtributo(event.target, 'data-accion');

      if (!boton) {
        return;
      }

      if (boton.getAttribute('data-accion') === 'capturar') {
        capturarFoto(destino);
      } else {
        cerrarCamara();
      }
    });

    host.insertBefore(caja, host.firstChild);
  }

  function capturarFoto(destino) {
    if (!window.TechFixCamara) {
      return;
    }

    window.TechFixCamara.capturar({ calidad: 0.7, anchoMax: 1280 }).then(function (foto) {
      guardarFoto(destino, foto);
      cerrarCamara();
      toast('Foto lista.', 'success');
    }).catch(function (error) {
      toast(error && error.message ? error.message : 'No se pudo capturar la foto.', 'error');
    });
  }

  function cerrarCamara() {
    estado.captura = null;

    var controles = document.getElementById('rc-camara-controles');

    if (controles) {
      controles.remove();
    }

    if (window.TechFixCamara) {
      try {
        if (typeof window.TechFixCamara.ocultar === 'function') {
          window.TechFixCamara.ocultar();
        } else {
          window.TechFixCamara.detener();
        }
      } catch (ignore) { /* noop */ }
    }

    removerHostCamara();
    render();
    enfocarVista();
  }

  function guardarFoto(destino, foto) {
    if (!foto || !foto.dataUrl) {
      return;
    }

    if (destino === 'fachada') {
      estado.fotoFachada = foto;
    } else {
      estado.fotoEquipo = foto;
    }
  }

  function borrarFoto(destino) {
    if (destino === 'fachada') {
      estado.fotoFachada = null;
    } else {
      estado.fotoEquipo = null;
    }

    render();
  }

  /** Lee un archivo de imagen, lo comprime en canvas y lo guarda como foto. */
  function procesarArchivo(input, destino) {
    var archivo = input && input.files && input.files[0];

    if (!archivo) {
      return;
    }

    if (archivo.type && archivo.type.indexOf('image/') !== 0) {
      toast('Selecciona un archivo de imagen.', 'error');
      return;
    }

    var lector = new FileReader();

    lector.onload = function () {
      comprimirImagen(String(lector.result || ''), 1280, 0.7).then(function (foto) {
        guardarFoto(destino, foto);
        render();
        toast('Imagen adjunta.', 'success');
      }).catch(function (error) {
        toast(error && error.message ? error.message : 'No se pudo procesar la imagen.', 'error');
      });
    };

    lector.onerror = function () {
      toast('No se pudo leer el archivo.', 'error');
    };

    lector.readAsDataURL(archivo);
  }

  function comprimirImagen(dataUrl, anchoMax, calidad) {
    return new Promise(function (resolve, reject) {
      var imagen = new Image();

      imagen.onload = function () {
        try {
          var escala = Math.min(1, anchoMax / imagen.width);
          var canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(imagen.width * escala));
          canvas.height = Math.max(1, Math.round(imagen.height * escala));
          canvas.getContext('2d').drawImage(imagen, 0, 0, canvas.width, canvas.height);
          var comprimida = canvas.toDataURL('image/jpeg', calidad);
          resolve({
            base64: comprimida.split(',')[1] || '',
            dataUrl: comprimida,
            ancho: canvas.width,
            alto: canvas.height
          });
        } catch (error) {
          reject(new Error('No se pudo comprimir la imagen.'));
        }
      };

      imagen.onerror = function () {
        reject(new Error('El archivo no es una imagen válida.'));
      };

      imagen.src = dataUrl;
    });
  }

  // =========================================================================
  // API PÚBLICA
  // =========================================================================

  window.TechFixRecepcion = {
    montar: montar,
    obtenerEstado: function () {
      return JSON.parse(JSON.stringify({
        paso: estado.paso,
        ubicacion: estado.ubicacion,
        cliente: estado.cliente,
        equipo: estado.equipo,
        tieneFotoEquipo: !!estado.fotoEquipo,
        tieneFotoFachada: !!estado.fotoFachada,
        cotizacion: estado.cotizacion,
        completado: estado.completado
      }));
    }
  };
})(window);
