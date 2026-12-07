// === app.js - Orquestador principal ===
(function() {
  'use strict';

  let currentView = 'recepcion';
  const SYNC_TAG = 'techfix-sync-outbox';

  // Registro y puente de mensajes del Service Worker (Integrante 1 / 3)
  function setupServiceWorker() {
    if (!('serviceWorker' in navigator)) {
      console.warn('[App] Service Workers no soportados en este navegador');
      return;
    }

    // Escuchar mensajes enviados desde sw.js hacia la UI
    navigator.serviceWorker.addEventListener('message', function(event) {
      if (event.data && event.data.type) {
        window.dispatchEvent(new CustomEvent('sw-message', {
          detail: event.data
        }));
      }
    });

    const registerSW = function() {
      navigator.serviceWorker.register('./sw.js')
        .then(function(registration) {
          console.log('[App] SW registrado con scope:', registration.scope);
        })
        .catch(function(error) {
          console.error('[App] Fallo en registro del SW:', error);
        });
    };

    if (document.readyState === 'complete') {
      registerSW();
    } else {
      window.addEventListener('load', registerSW);
    }
  }

  // === MÓDULO 4: estado de UI (cotizador y panel de taller) ===
  var cotizadorState = {
    catalogo: [],
    garantia: null,
    cotizacion: null,
    secuencia: 0
  };

  var tallerState = {
    ordenes: []
  };

  // Inicialización
  function init() {
    setupServiceWorker();
    setupNavigation();
    setupOnlineOfflineDetection();
    setupSWMessages();
    loadView(currentView);
    updateSyncStatus();
  }

  // Navegación entre vistas
  function setupNavigation() {
    const navButtons = document.querySelectorAll('.nav-btn');

    navButtons.forEach(function(btn) {
      btn.addEventListener('click', function() {
        const view = this.getAttribute('data-view');

        // Actualizar botón activo
        navButtons.forEach(function(b) { b.classList.remove('active'); });
        this.classList.add('active');

        // Cargar vista
        currentView = view;
        loadView(view);
      });
    });
  }

  // Promisificación explícita de temporizadores; consumo con .then() / .catch().
  function delay(milliseconds) {
    return new Promise(function(resolve) {
      setTimeout(resolve, milliseconds);
    });
  }

  // Cargar vista según módulo
  function loadView(viewName) {
    const container = document.getElementById('view-container');

    // Mostrar loading
    container.innerHTML = '<div class="loading-state"><div class="spinner"></div><p>Cargando...</p></div>';

    // Simular carga de vista (aquí cada integrante implementará su módulo)
    return delay(500)
      .then(function() {
        switch(viewName) {
          case 'recepcion':
            // Flujo fusionado Recepción + Cotización (Módulo 4).
            if (window.TechFixRecepcion && typeof window.TechFixRecepcion.montar === 'function') {
              window.TechFixRecepcion.montar(container);
              break;
            }

            // Respaldo: validación de visita del Integrante 3.
            container.innerHTML =
              '<h2>📋 Recepción de Equipos</h2>' +
              '<p class="mt-2">Validación de visita (Integrante 3).</p>' +
              '<div id="visita-container"></div>';
            if (window.TechFixVisita && typeof window.TechFixVisita.montar === 'function') {
              window.TechFixVisita.montar(document.getElementById('visita-container'));
            }
            break;
          case 'ordenes':
            if (typeof renderPanelTaller === 'function') {
              renderPanelTaller(container);
              break;
            }
            container.innerHTML = '<h2>📦 Órdenes de Servicio</h2><p class="mt-2">Módulo del Integrante 4 (Panel de Taller)</p>';
            break;
          case 'cotizador':
            renderCotizador(container);
            break;
          case 'taller':
            if (typeof renderMetricasTaller === 'function') {
              renderMetricasTaller(container);
              break;
            }
            container.innerHTML = '<h2>🏭 Panel de Taller</h2><p class="mt-2">Módulo del Integrante 4 (Métricas)</p>';
            break;
        }
      })
      .catch(function(error) {
        console.error('Error al cargar vista:', error);
      });
  }

  // =========================================================================
  // MÓDULO 4: HELPERS DE UI
  // =========================================================================

  function getBusiness() {
    return window.BusinessLogic || null;
  }

  function getDB() {
    return window.DBHelper || window.TechFixDB || null;
  }

  function escapeHtml(value) {
    return String(value === null || typeof value === 'undefined' ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatMoney(value) {
    var numero = Number(value);

    if (!isFinite(numero)) {
      numero = 0;
    }

    return '$' + numero.toFixed(2);
  }

  function formatDate(value) {
    if (!value) {
      return '—';
    }

    var fecha = new Date(value);

    if (isNaN(fecha.getTime())) {
      return String(value);
    }

    try {
      return fecha.toLocaleString('es-MX', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (ignore) {
      return fecha.toLocaleString();
    }
  }

  function labelEstatus(estatus) {
    var api = getBusiness();
    var normalizado = api ? api.normalizarEstatus(estatus) : estatus;
    var etiquetas = {
      'recibido': 'Recibido',
      'diagnóstico': 'Diagnóstico',
      'en reparación': 'En reparación',
      'listo': 'Listo',
      'entregado': 'Entregado'
    };

    return etiquetas[normalizado] || normalizado || 'Sin estatus';
  }

  function slugEstatus(estatus) {
    var api = getBusiness();
    var normalizado = api ? api.normalizarEstatus(estatus) : estatus;
    var slugs = {
      'recibido': 'recibido',
      'diagnóstico': 'diagnostico',
      'en reparación': 'en-reparacion',
      'listo': 'listo',
      'entregado': 'entregado'
    };

    return slugs[normalizado] || 'otro';
  }

  function labelSync(estado) {
    var etiquetas = {
      'pendiente': 'Pendiente sync',
      'sincronizado': 'Sincronizada',
      'rechazado': 'Sync rechazado'
    };

    return etiquetas[estado] || 'Pendiente sync';
  }

  function opcionesEstatus(actual) {
    var api = getBusiness();
    var lista = (api && api.ESTATUS_REPARACION) ||
      ['recibido', 'diagnóstico', 'en reparación', 'listo', 'entregado'];
    var normalizado = api ? api.normalizarEstatus(actual) : actual;
    var opciones = [];

    for (var i = 0; i < lista.length; i++) {
      if (lista[i] === normalizado) {
        continue;
      }

      opciones.push(
        '<option value="' + escapeHtml(lista[i]) + '">' +
        escapeHtml(labelEstatus(lista[i])) + '</option>'
      );
    }

    return opciones.join('');
  }

  function emptyState(mensaje) {
    return '<div class="bl-empty">' + escapeHtml(mensaje) + '</div>';
  }

  function renderModuleError(container, modulo) {
    container.innerHTML =
      '<h2>Módulo no disponible</h2>' +
      '<div class="bl-inline-error">No se encontró <strong>' + escapeHtml(modulo) +
      '</strong>. Verifica que los scripts estén cargados antes de <code>app.js</code>.</div>';
  }

  function numeroCatalogo(servicio, llaves) {
    for (var i = 0; i < llaves.length; i++) {
      if (servicio && servicio[llaves[i]] !== undefined &&
          servicio[llaves[i]] !== null && servicio[llaves[i]] !== '') {
        var numero = Number(servicio[llaves[i]]);
        return isFinite(numero) ? numero : 0;
      }
    }

    return 0;
  }

  // =========================================================================
  // MÓDULO 4: COTIZADOR DE SERVICIOS
  // =========================================================================

  function renderCotizador(container) {
    var api = getBusiness();

    if (!api) {
      renderModuleError(container, 'BusinessLogic');
      return;
    }

    container.innerHTML = [
      '<div class="bl-view-head">',
      '  <div>',
      '    <h2>💰 Cotizador de Servicios</h2>',
      '    <p class="bl-muted">Tarifas tomadas exclusivamente de <code>catalogo_servicios</code>. ',
      '    RN-04 detecta garantía por número de serie; RN-05 exige 30% de anticipo en totales mayores a $1,500.00.</p>',
      '  </div>',
      '  <button type="button" class="btn btn-secondary" id="cot-recargar">↻ Recargar catálogo</button>',
      '</div>',
      '<div class="bl-grid-2">',
      '  <section class="bl-card">',
      '    <h3>1. Equipo y servicio</h3>',
      '    <div class="bl-field">',
      '      <label for="cot-serie">Número de serie</label>',
      '      <input id="cot-serie" type="text" autocomplete="off" placeholder="Ej. SN-123456" />',
      '      <small id="cot-garantia" class="bl-hint">Ingresa el número de serie para detectar garantía automáticamente.</small>',
      '    </div>',
      '    <div class="bl-field">',
      '      <label for="cot-servicio">Servicio del catálogo</label>',
      '      <select id="cot-servicio"><option value="">Cargando catálogo...</option></select>',
      '    </div>',
      '    <div id="cot-tarifas" class="bl-tarifas"></div>',
      '    <div class="bl-field">',
      '      <label for="cot-anticipo">Anticipo recibido (MXN)</label>',
      '      <input id="cot-anticipo" type="number" min="0" step="0.01" value="0" inputmode="decimal" />',
      '      <small class="bl-hint">Las tarifas base no son editables; el anticipo mínimo se calcula solo.</small>',
      '    </div>',
      '    <div id="cot-resumen" class="bl-summary">',
      '      <p class="bl-empty">Selecciona un servicio para ver la cotización.</p>',
      '    </div>',
      '    <div class="bl-actions">',
      '      <button type="button" class="btn btn-primary" id="cot-calcular">Calcular cotización</button>',
      '      <button type="button" class="btn btn-secondary hidden" id="cot-sembrar">Cargar catálogo demo</button>',
      '    </div>',
      '  </section>',
      '  <section class="bl-card">',
      '    <h3>2. Registro rápido de orden</h3>',
      '    <p class="bl-muted">Formulario de prueba para RN-05. La recepción completa con fotos y GPS corresponde al Módulo 3.</p>',
      '    <div class="bl-field">',
      '      <label for="cot-cliente">Cliente</label>',
      '      <input id="cot-cliente" type="text" autocomplete="off" placeholder="Nombre del cliente" />',
      '    </div>',
      '    <div class="bl-field">',
      '      <label for="cot-telefono">Teléfono (opcional)</label>',
      '      <input id="cot-telefono" type="tel" autocomplete="off" placeholder="10 dígitos" />',
      '    </div>',
      '    <div class="bl-field">',
      '      <label for="cot-falla">Falla reportada</label>',
      '      <textarea id="cot-falla" rows="3" placeholder="Describe el problema del equipo"></textarea>',
      '    </div>',
      '    <div id="cot-errores" class="bl-inline-error hidden"></div>',
      '    <div class="bl-actions">',
      '      <button type="button" class="btn btn-success" id="cot-registrar" disabled>Registrar orden</button>',
      '    </div>',
      '  </section>',
      '</div>'
    ].join('');

    wireCotizador(container);
    cargarCatalogoCotizador(container);
  }

  function wireCotizador(container) {
    var serie = container.querySelector('#cot-serie');
    var servicio = container.querySelector('#cot-servicio');
    var anticipo = container.querySelector('#cot-anticipo');
    var calcular = container.querySelector('#cot-calcular');
    var recargar = container.querySelector('#cot-recargar');
    var sembrar = container.querySelector('#cot-sembrar');
    var registrar = container.querySelector('#cot-registrar');
    var temporizador = null;

    function programarCalculo() {
      if (temporizador) {
        clearTimeout(temporizador);
      }

      temporizador = setTimeout(function () {
        recalcularCotizacion(container);
      }, 350);
    }

    if (serie) {
      serie.addEventListener('input', programarCalculo);
    }

    if (servicio) {
      servicio.addEventListener('change', function () {
        actualizarTarifasCotizador(container);
        recalcularCotizacion(container);
      });
    }

    if (anticipo) {
      anticipo.addEventListener('input', programarCalculo);
    }

    if (calcular) {
      calcular.addEventListener('click', function () {
        recalcularCotizacion(container);
      });
    }

    if (recargar) {
      recargar.addEventListener('click', function () {
        cargarCatalogoCotizador(container);
      });
    }

    if (sembrar) {
      sembrar.addEventListener('click', function () {
        sembrarCatalogoCotizador(container);
      });
    }

    if (registrar) {
      registrar.addEventListener('click', function () {
        registrarOrdenDesdeCotizador(container);
      });
    }
  }

  function cargarCatalogoCotizador(container) {
    var api = getBusiness();
    var select = container.querySelector('#cot-servicio');
    var sembrar = container.querySelector('#cot-sembrar');
    var resumen = container.querySelector('#cot-resumen');

    if (!api || !select) {
      return;
    }

    var secuencia = ++cotizadorState.secuencia;
    select.disabled = true;
    select.innerHTML = '<option value="">Cargando catálogo...</option>';

    api.obtenerCatalogo().then(function (catalogo) {
      if (currentView !== 'cotizador' || secuencia !== cotizadorState.secuencia) {
        return;
      }

      cotizadorState.catalogo = Array.isArray(catalogo) ? catalogo : [];
      select.disabled = false;

      if (cotizadorState.catalogo.length === 0) {
        select.innerHTML = '<option value="">Catálogo vacío</option>';

        if (sembrar) {
          sembrar.classList.remove('hidden');
        }

        if (resumen) {
          resumen.innerHTML = emptyState(
            'No hay servicios en catalogo_servicios. Carga el catálogo demo para probar el cotizador.'
          );
        }

        return;
      }

      if (sembrar) {
        sembrar.classList.add('hidden');
      }

      var opciones = ['<option value="">Selecciona un servicio</option>'];

      for (var i = 0; i < cotizadorState.catalogo.length; i++) {
        var item = cotizadorState.catalogo[i];
        var nombre = item.nombre || item.descripcion || item.codigoServicio;

        opciones.push(
          '<option value="' + escapeHtml(item.codigoServicio) + '">' +
          escapeHtml(nombre) + ' · ' + escapeHtml(item.codigoServicio) + '</option>'
        );
      }

      select.innerHTML = opciones.join('');

      if (cotizadorState.catalogo.length === 1) {
        select.value = cotizadorState.catalogo[0].codigoServicio;
        actualizarTarifasCotizador(container);
        recalcularCotizacion(container);
      }
    }).catch(function (error) {
      if (currentView !== 'cotizador') {
        return;
      }

      select.disabled = false;
      select.innerHTML = '<option value="">Error al cargar catálogo</option>';

      if (resumen) {
        resumen.innerHTML = '<div class="bl-inline-error">' +
          escapeHtml(error && error.message ? error.message : error) + '</div>';
      }
    });
  }

  function actualizarTarifasCotizador(container) {
    var select = container.querySelector('#cot-servicio');
    var tarifas = container.querySelector('#cot-tarifas');

    if (!select || !tarifas) {
      return;
    }

    var codigo = select.value;
    var servicio = null;

    for (var i = 0; i < cotizadorState.catalogo.length; i++) {
      if (cotizadorState.catalogo[i].codigoServicio === codigo) {
        servicio = cotizadorState.catalogo[i];
        break;
      }
    }

    if (!servicio) {
      tarifas.innerHTML = '';
      return;
    }

    var manoObra = numeroCatalogo(servicio, ['costoManoObra', 'manoObra', 'precioManoObra', 'tarifaManoObra']);
    var refaccion = numeroCatalogo(servicio, ['costoRefaccionBase', 'costoRefaccion', 'precioRefaccion', 'refaccionBase']);

    tarifas.innerHTML = [
      '<div class="bl-tarifas-row"><span>Mano de obra base (catálogo)</span><strong>' + formatMoney(manoObra) + '</strong></div>',
      '<div class="bl-tarifas-row"><span>Refacción base (catálogo)</span><strong>' + formatMoney(refaccion) + '</strong></div>',
      '<p class="bl-hint">Estos importes son de sólo lectura; se toman de catalogo_servicios.</p>'
    ].join('');
  }

  function recalcularCotizacion(container) {
    var api = getBusiness();
    var serie = container.querySelector('#cot-serie');
    var select = container.querySelector('#cot-servicio');
    var anticipo = container.querySelector('#cot-anticipo');
    var resumen = container.querySelector('#cot-resumen');
    var registrar = container.querySelector('#cot-registrar');

    if (!api || !select || !resumen) {
      return;
    }

    var codigo = select.value;

    if (!codigo) {
      cotizadorState.garantia = null;
      cotizadorState.cotizacion = null;
      resumen.innerHTML = emptyState('Selecciona un servicio para ver la cotización.');
      updateGarantiaHint(container, null);

      if (registrar) {
        registrar.disabled = true;
      }

      return;
    }

    var numeroSerie = serie ? serie.value.trim() : '';
    var anticipoNumero = anticipo ? parseFloat(anticipo.value) : 0;

    if (!isFinite(anticipoNumero) || anticipoNumero < 0) {
      anticipoNumero = 0;
    }

    resumen.innerHTML = '<div class="bl-loading">Calculando cotización...</div>';

    api.detectarGarantia(numeroSerie).then(function (garantia) {
      cotizadorState.garantia = garantia;
      updateGarantiaHint(container, garantia);

      return api.calcularCotizacion({
        numeroSerie: numeroSerie,
        codigoServicio: codigo,
        esGarantia: garantia.esGarantia,
        anticipoPagado: anticipoNumero
      });
    }).then(function (cotizacion) {
      if (currentView !== 'cotizador') {
        return;
      }

      cotizadorState.cotizacion = cotizacion;
      pintarResumenCotizacion(container, cotizacion);

      if (registrar) {
        registrar.disabled = false;
      }
    }).catch(function (error) {
      if (currentView !== 'cotizador') {
        return;
      }

      cotizadorState.cotizacion = null;
      resumen.innerHTML = '<div class="bl-inline-error">' +
        escapeHtml(error && error.message ? error.message : error) + '</div>';

      if (registrar) {
        registrar.disabled = true;
      }
    });
  }

  function updateGarantiaHint(container, garantia) {
    var hint = container.querySelector('#cot-garantia');

    if (!hint) {
      return;
    }

    hint.classList.remove('ok', 'warn');

    if (!garantia) {
      hint.textContent = 'Ingresa el número de serie para detectar garantía automáticamente.';
      return;
    }

    if (garantia.esGarantia) {
      hint.classList.add('ok');
      hint.textContent = 'RN-04: garantía activa. Entrega previa hace ' +
        (garantia.diasTranscurridos === null ? 'menos de 30' : garantia.diasTranscurridos) +
        ' día(s). Mano de obra aplicada: $0.00.';
      return;
    }

    if (garantia.diasTranscurridos !== null) {
      hint.classList.add('warn');
      hint.textContent = 'Sin garantía: la última entrega fue hace ' +
        garantia.diasTranscurridos + ' día(s) (límite: 30).';
      return;
    }

    hint.textContent = 'Sin entregas previas para este número de serie; se cobra mano de obra normal.';
  }

  function pintarResumenCotizacion(container, cotizacion) {
    var resumen = container.querySelector('#cot-resumen');

    if (!resumen) {
      return;
    }

    var filas = [
      ['Tarifa mano de obra base', formatMoney(cotizacion.tarifaManoObraBase)],
      [
        'Mano de obra aplicada',
        formatMoney(cotizacion.costoManoObra) + (cotizacion.esGarantia ? ' · garantía' : '')
      ],
      ['Refacción base', formatMoney(cotizacion.costoRefaccionBase)]
    ];

    var html = ['<div class="bl-summary-title">Resumen de cotización</div>'];

    for (var i = 0; i < filas.length; i++) {
      html.push(
        '<div class="bl-summary-row"><span>' + escapeHtml(filas[i][0]) +
        '</span><strong>' + escapeHtml(filas[i][1]) + '</strong></div>'
      );
    }

    html.push(
      '<div class="bl-summary-row total"><span>Costo total</span><strong>' +
      formatMoney(cotizacion.costoTotal) + '</strong></div>'
    );

    html.push(
      '<div class="bl-summary-row"><span>Anticipo capturado</span><strong>' +
      formatMoney(cotizacion.anticipoPagado) + '</strong></div>'
    );

    html.push(
      '<div class="bl-summary-row"><span>Saldo pendiente</span><strong>' +
      formatMoney(cotizacion.saldoPendiente) + '</strong></div>'
    );

    if (cotizacion.requiereAnticipo) {
      html.push(
        '<div class="bl-summary-row"><span>Anticipo mínimo obligatorio (30%)</span><strong>' +
        formatMoney(cotizacion.anticipoMinimo) + '</strong></div>'
      );

      if (cotizacion.anticipoValido) {
        html.push('<p class="bl-note ok">RN-05: anticipo mínimo cubierto. La orden puede registrarse.</p>');
      } else {
        html.push(
          '<p class="bl-note warn">RN-05: falta anticipo. Se requieren al menos ' +
          formatMoney(cotizacion.anticipoMinimo) + ' para registrar la orden.</p>'
        );
      }
    } else if (cotizacion.esGarantia) {
      html.push('<p class="bl-note ok">RN-04: orden en garantía; no se exige anticipo del 30%.</p>');
    } else {
      html.push('<p class="bl-note ok">RN-05: total menor o igual a $1,500.00; no se exige anticipo mínimo.</p>');
    }

    resumen.innerHTML = html.join('');
  }

  function sembrarCatalogoCotizador(container) {
    var api = getBusiness();
    var boton = container.querySelector('#cot-sembrar');

    if (!api || !boton) {
      return;
    }

    boton.disabled = true;
    boton.textContent = 'Cargando catálogo...';

    api.sembrarCatalogoDemo().then(function (resultado) {
      showToast(
        resultado.insertados > 0
          ? 'Catálogo demo cargado: ' + resultado.insertados + ' servicio(s).'
          : 'El catálogo ya tenía servicios; no se insertó nada.',
        'success'
      );

      boton.disabled = false;
      boton.textContent = 'Cargar catálogo demo';
      cargarCatalogoCotizador(container);
    }).catch(function (error) {
      showToast('No se pudo cargar el catálogo: ' + (error.message || error), 'error');
      boton.disabled = false;
      boton.textContent = 'Cargar catálogo demo';
    });
  }

  function mostrarErroresCotizador(container, errores) {
    var caja = container.querySelector('#cot-errores');

    if (!caja) {
      return;
    }

    if (!errores || errores.length === 0) {
      caja.textContent = '';
      caja.classList.add('hidden');
      return;
    }

    caja.innerHTML = errores.map(function (error) {
      return '<div>⚠ ' + escapeHtml(error) + '</div>';
    }).join('');
    caja.classList.remove('hidden');
  }

  function generarFolioOrden() {
    return 'TF-' + Date.now().toString(36).toUpperCase() + '-' +
      Math.floor(Math.random() * 900 + 100);
  }

  function registrarOrdenDesdeCotizador(container) {
    var api = getBusiness();
    var cotizacion = cotizadorState.cotizacion;
    var boton = container.querySelector('#cot-registrar');
    var clienteInput = container.querySelector('#cot-cliente');
    var telefonoInput = container.querySelector('#cot-telefono');
    var fallaInput = container.querySelector('#cot-falla');
    var serieInput = container.querySelector('#cot-serie');
    var errores = [];

    if (!api || !boton) {
      return;
    }

    if (!cotizacion) {
      errores.push('Primero calcula una cotización válida.');
    }

    var cliente = clienteInput ? clienteInput.value.trim() : '';
    var telefono = telefonoInput ? telefonoInput.value.trim() : '';
    var falla = fallaInput ? fallaInput.value.trim() : '';
    var numeroSerie = serieInput ? serieInput.value.trim() : '';

    if (!cliente) {
      errores.push('El nombre del cliente es obligatorio.');
    }

    if (!falla) {
      errores.push('La falla reportada es obligatoria.');
    }

    if (!numeroSerie) {
      errores.push('El número de serie es obligatorio para RN-04.');
    }

    mostrarErroresCotizador(container, errores);

    if (errores.length > 0) {
      showToast('Revisa los campos marcados.', 'warning');
      return;
    }

    var orden = {
      folioOrden: generarFolioOrden(),
      cliente: {
        nombre: cliente,
        telefono: telefono
      },
      clienteNombre: cliente,
      equipo: {
        tipo: 'Equipo',
        marca: '',
        modelo: '',
        numeroSerie: numeroSerie,
        fotosEvidenciaBase64: [],
        accesoriosRecibidos: [],
        condicionEstetica: ''
      },
      numeroSerie: numeroSerie,
      fallaReportada: falla,
      codigoServicio: cotizacion.codigoServicio,
      esGarantia: cotizacion.esGarantia,
      anticipoPagado: cotizacion.anticipoPagado,
      estatusReparacion: 'recibido',
      fotosEvidenciaBase64: [],
      coordenadasIngreso: null,
      pruebaFuncionalSalida: false
    };

    boton.disabled = true;
    boton.textContent = 'Registrando...';

    api.registrarOrden(orden).then(function (resultado) {
      showToast(
        'Orden ' + resultado.folioOrden + ' registrada. Total ' +
        formatMoney(resultado.cotizacion.costoTotal) + ', saldo ' +
        formatMoney(resultado.cotizacion.saldoPendiente) + '.',
        'success'
      );

      mostrarErroresCotizador(container, []);
      boton.textContent = 'Registrar orden';
      boton.disabled = false;

      if (clienteInput) {
        clienteInput.value = '';
      }

      if (telefonoInput) {
        telefonoInput.value = '';
      }

      if (fallaInput) {
        fallaInput.value = '';
      }

      var anticipo = container.querySelector('#cot-anticipo');

      if (anticipo) {
        anticipo.value = '0';
      }

      recalcularCotizacion(container);
      solicitarSincronizacionTrasGuardar();
    }, function (error) {
      var detalle = error && error.detalle && error.detalle.errores
        ? error.detalle.errores
        : [error && error.message ? error.message : String(error)];

      mostrarErroresCotizador(container, detalle);
      showToast('No se registró la orden. Revisa RN-04 / RN-05.', 'error');
      boton.textContent = 'Registrar orden';
      boton.disabled = false;
    });
  }

  // =========================================================================
  // MÓDULO 4: PANEL DE TALLER (RN-06 / RN-07)
  // =========================================================================

  function renderPanelTaller(container) {
    var db = getDB();

    if (!db || typeof db.obtenerTodasLasOrdenes !== 'function') {
      renderModuleError(container, 'DBHelper');
      return;
    }

    container.innerHTML = [
      '<div class="bl-view-head">',
      '  <div>',
      '    <h2>📦 Panel de Taller</h2>',
      '    <p class="bl-muted">Cambios de estatus con RN-06 (saldo y prueba funcional) y RN-07 (recepción sincronizada inmutable).</p>',
      '  </div>',
      '  <button type="button" class="btn btn-secondary" id="taller-recargar">↻ Actualizar órdenes</button>',
      '</div>',
      '<div class="bl-toolbar">',
      '  <label for="taller-filtro">Filtrar</label>',
      '  <select id="taller-filtro">',
      '    <option value="todas">Todas las órdenes</option>',
      '    <option value="pendientes-sync">Pendientes de sincronizar</option>',
      '    <option value="garantias">Sólo garantías</option>',
      '    <option value="recibido">Recibidas</option>',
      '    <option value="diagnóstico">En diagnóstico</option>',
      '    <option value="en reparación">En reparación</option>',
      '    <option value="listo">Listas para entrega</option>',
      '    <option value="entregado">Entregadas</option>',
      '  </select>',
      '</div>',
      '<div id="taller-lista" class="bl-order-list">',
      '  <div class="bl-loading">Cargando órdenes...</div>',
      '</div>'
    ].join('');

    container.querySelector('#taller-recargar').addEventListener('click', function () {
      cargarPanelTaller(container);
    });

    container.querySelector('#taller-filtro').addEventListener('change', function () {
      renderListaTaller(container);
    });

    container.querySelector('#taller-lista').addEventListener('click', function (event) {
      manejarAccionTaller(event, container);
    });

    cargarPanelTaller(container);
  }

  function cargarPanelTaller(container) {
    var db = getDB();
    var lista = container.querySelector('#taller-lista');

    if (!db || typeof db.obtenerTodasLasOrdenes !== 'function') {
      if (lista) {
        lista.innerHTML = '<div class="bl-inline-error">DBHelper no está disponible.</div>';
      }

      return;
    }

    if (lista) {
      lista.innerHTML = '<div class="bl-loading">Cargando órdenes...</div>';
    }

    db.obtenerTodasLasOrdenes().then(function (ordenes) {
      if (currentView !== 'ordenes') {
        return;
      }

      tallerState.ordenes = Array.isArray(ordenes) ? ordenes : [];
      renderListaTaller(container);
    }).catch(function (error) {
      if (currentView !== 'ordenes' || !lista) {
        return;
      }

      lista.innerHTML = '<div class="bl-inline-error">No se pudieron leer las órdenes: ' +
        escapeHtml(error && error.message ? error.message : error) + '</div>';
    });
  }

  function fechaOrdenMs(orden) {
    var candidatos = [
      orden.fechaRegistroLocal,
      orden.fechaRecepcion,
      orden.fechaActualizacion,
      orden.fechaCreacion
    ];

    for (var i = 0; i < candidatos.length; i++) {
      var ms = Date.parse(candidatos[i]);

      if (!isNaN(ms)) {
        return ms;
      }
    }

    return 0;
  }

  function renderListaTaller(container) {
    var lista = container.querySelector('#taller-lista');
    var filtroElemento = container.querySelector('#taller-filtro');
    var api = getBusiness();

    if (!lista) {
      return;
    }

    var filtro = filtroElemento ? filtroElemento.value : 'todas';
    var ordenes = tallerState.ordenes.slice().sort(function (a, b) {
      return fechaOrdenMs(b) - fechaOrdenMs(a);
    });

    var filtradas = ordenes.filter(function (orden) {
      var estatus = api ? api.normalizarEstatus(orden.estatusReparacion || 'recibido') : orden.estatusReparacion;
      var sync = String(orden.estadoSincronizacion || orden.estado || 'pendiente').toLowerCase();

      if (filtro === 'todas') {
        return true;
      }

      if (filtro === 'pendientes-sync') {
        return sync === 'pendiente';
      }

      if (filtro === 'garantias') {
        return orden.esGarantia === true;
      }

      return estatus === filtro;
    });

    if (filtradas.length === 0) {
      lista.innerHTML = emptyState(
        ordenes.length === 0
          ? 'Aún no hay órdenes locales. Registra una desde el Cotizador para probar el panel.'
          : 'No hay órdenes que coincidan con el filtro seleccionado.'
      );
      return;
    }

    lista.innerHTML = filtradas.map(ordenCardHtml).join('');
  }

  function ordenCardHtml(orden) {
    var api = getBusiness();
    var estatus = api ? api.normalizarEstatus(orden.estatusReparacion || 'recibido') :
      (orden.estatusReparacion || 'recibido');
    var sync = String(orden.estadoSincronizacion || orden.estado || 'pendiente').toLowerCase();
    var sincronizada = api ? api.estaSincronizada(orden) : false;
    var saldo = api ? api.obtenerSaldoPendiente(orden) : (Number(orden.saldoPendiente) || 0);
    var total = Number(orden.costoTotal) || 0;
    var anticipo = Number(orden.anticipoPagado) || 0;
    var folio = orden.folioOrden || '(sin folio)';
    var cliente = api ? api.getClienteNombre(orden) : (orden.clienteNombre || '');
    var falla = api ? api.getFalla(orden) : (orden.fallaReportada || '');
    var serie = api ? api.getNumeroSerie(orden) : (orden.numeroSerie || '');
    var equipo = orden.equipo || {};
    var equipoTexto = [equipo.marca, equipo.modelo, equipo.tipo].filter(function (valor) {
      return !!valor;
    }).join(' ');

    if (!equipoTexto) {
      equipoTexto = 'Equipo sin modelo';
    }

    var badges = [
      '<span class="bl-badge estatus-' + slugEstatus(estatus) + '">' + escapeHtml(labelEstatus(estatus)) + '</span>',
      '<span class="bl-badge sync-' + escapeHtml(sync) + '">' + escapeHtml(labelSync(sync)) + '</span>'
    ];

    if (orden.esGarantia === true) {
      badges.push('<span class="bl-badge garantia">Garantía · MO $0.00</span>');
    }

    if (sincronizada) {
      badges.push('<span class="bl-badge locked">🔒 Recepción bloqueada</span>');
    }

    var dinero = total > 0
      ? '<span>Total <strong>' + formatMoney(total) + '</strong></span>' +
        '<span>Anticipo <strong>' + formatMoney(anticipo) + '</strong></span>' +
        '<span class="' + (saldo > 0 ? 'bl-saldo-warn' : '') + '">Saldo <strong>' +
        formatMoney(saldo) + '</strong></span>'
      : '<span class="bl-muted">Sin cotización registrada</span>';

    var acciones = '';

    if (estatus === 'entregado') {
      acciones = '<p class="bl-hint">Entregado: ' +
        escapeHtml(formatDate(orden.fechaEntrega || orden.fechaActualizacion)) + '</p>';
    } else {
      acciones = [
        '<div class="bl-order-actions">',
        '  <label class="bl-field-inline"><span>Nuevo estatus</span>',
        '    <select data-role="estatus">' + opcionesEstatus(estatus) + '</select>',
        '  </label>',
        '  <label class="bl-check"><input type="checkbox" data-role="prueba" /> Prueba funcional de salida OK</label>',
        '  <label class="bl-field-inline"><span>Liquidación (MXN)</span>',
        '    <input type="number" min="0" step="0.01" inputmode="decimal" data-role="pago" placeholder="Saldo: ' +
        formatMoney(saldo) + '" />',
        '  </label>',
        '  <button type="button" class="btn btn-primary" data-action="cambiar-estatus">Actualizar estatus</button>',
        '</div>',
        saldo > 0
          ? '<p class="bl-hint">RN-06: para entregar, registra la liquidación y confirma la prueba funcional. RN-07 impide editar fotos, serie o coordenadas de una orden sincronizada.</p>'
          : '<p class="bl-hint">RN-06: la entrega requiere confirmar la prueba funcional de salida.</p>'
      ].join('');
    }

    return [
      '<article class="bl-order" data-folio="' + escapeHtml(folio) + '">',
      '  <div class="bl-order-head">',
      '    <div class="bl-order-title"><strong>' + escapeHtml(folio) + '</strong>',
      '      <span class="bl-order-client">' + escapeHtml(cliente || 'Cliente sin nombre') + '</span>',
      '    </div>',
      '    <div class="bl-badges">' + badges.join('') + '</div>',
      '  </div>',
      '  <p class="bl-order-meta">' + escapeHtml(equipoTexto) +
      (serie ? ' · Serie <strong>' + escapeHtml(serie) + '</strong>' : '') + '</p>',
      '  <p class="bl-order-falla"><strong>Falla:</strong> ' +
      escapeHtml(falla || 'Sin falla registrada') + '</p>',
      '  <div class="bl-order-money">' + dinero + '</div>',
      acciones,
      '  <div data-role="error" class="bl-inline-error hidden"></div>',
      '</article>'
    ].join('');
  }

  function buscarElementoConAtributo(objetivo, limite, atributo, valor) {
    var actual = objetivo;

    while (actual && actual !== limite) {
      if (actual.getAttribute && actual.getAttribute(atributo) === valor) {
        return actual;
      }

      actual = actual.parentNode;
    }

    return null;
  }

  function buscarAncestroClase(objetivo, limite, clase) {
    var actual = objetivo;

    while (actual && actual !== limite) {
      if (actual.classList && actual.classList.contains(clase)) {
        return actual;
      }

      actual = actual.parentNode;
    }

    return null;
  }

  function manejarAccionTaller(event, container) {
    var boton = buscarElementoConAtributo(event.target, container, 'data-action', 'cambiar-estatus');

    if (!boton) {
      return;
    }

    var tarjeta = buscarAncestroClase(boton, container, 'bl-order');
    var api = getBusiness();

    if (!tarjeta || !api) {
      return;
    }

    var folio = tarjeta.getAttribute('data-folio');
    var select = tarjeta.querySelector('[data-role="estatus"]');
    var prueba = tarjeta.querySelector('[data-role="prueba"]');
    var pago = tarjeta.querySelector('[data-role="pago"]');
    var cajaError = tarjeta.querySelector('[data-role="error"]');
    var textoOriginal = boton.textContent;
    var monto = pago ? parseFloat(pago.value) : 0;

    if (!select || !select.value) {
      return;
    }

    if (!isFinite(monto) || monto < 0) {
      monto = 0;
    }

    boton.disabled = true;
    boton.textContent = 'Guardando...';

    if (cajaError) {
      cajaError.textContent = '';
      cajaError.classList.add('hidden');
    }

    api.cambiarEstatusOrden(folio, select.value, {
      pruebaFuncionalSalida: prueba ? prueba.checked : false,
      montoLiquidacion: monto,
      metodoPago: 'efectivo',
      observacion: 'Cambio de estatus desde Panel de Taller'
    }).then(function (resultado) {
      showToast(
        'Orden ' + folio + ' actualizada a ' + labelEstatus(resultado.estatusReparacion) + '.',
        'success'
      );
      cargarPanelTaller(container);
      solicitarSincronizacionTrasGuardar();
    }, function (error) {
      var mensaje = error && error.message ? error.message : String(error);
      showToast('No se pudo actualizar: ' + mensaje, 'error');
      boton.disabled = false;
      boton.textContent = textoOriginal;

      if (cajaError) {
        cajaError.textContent = mensaje;
        cajaError.classList.remove('hidden');
      }
    });
  }
  // =========================================================================
  // MÓDULO 4: TABLERO DE MÉTRICAS
  // =========================================================================

  function renderMetricasTaller(container) {
    var api = getBusiness();

    if (!api) {
      renderModuleError(container, 'BusinessLogic');
      return;
    }

    container.innerHTML = [
      '<div class="bl-view-head">',
      '  <div>',
      '    <h2>🏭 Tablero de Métricas</h2>',
      '    <p class="bl-muted">Totales por estatus, pendientes de sincronizar, tiempo promedio de atención y fallas más recurrentes.</p>',
      '  </div>',
      '  <button type="button" class="btn btn-secondary" id="metricas-recargar">↻ Recalcular</button>',
      '</div>',
      '<div id="metricas-contenido">',
      '  <div class="bl-loading">Calculando métricas desde IndexedDB...</div>',
      '</div>'
    ].join('');

    container.querySelector('#metricas-recargar').addEventListener('click', function () {
      cargarMetricasTaller(container);
    });

    cargarMetricasTaller(container);
  }

  function cargarMetricasTaller(container) {
    var api = getBusiness();
    var contenido = container.querySelector('#metricas-contenido');

    if (!api || !contenido) {
      return;
    }

    contenido.innerHTML = '<div class="bl-loading">Calculando métricas desde IndexedDB...</div>';

    api.obtenerMetricasTaller().then(function (metricas) {
      if (currentView !== 'taller') {
        return;
      }

      pintarMetricasTaller(container, metricas);
    }).catch(function (error) {
      if (currentView !== 'taller') {
        return;
      }

      contenido.innerHTML = '<div class="bl-inline-error">No se pudieron calcular las métricas: ' +
        escapeHtml(error && error.message ? error.message : error) + '</div>';
    });
  }

  function kpiHtml(etiqueta, valor, nota) {
    return [
      '<div class="bl-kpi">',
      '  <span class="bl-kpi-label">' + escapeHtml(etiqueta) + '</span>',
      '  <strong class="bl-kpi-value">' + escapeHtml(valor) + '</strong>',
      nota ? '  <span class="bl-kpi-note">' + escapeHtml(nota) + '</span>' : '',
      '</div>'
    ].join('');
  }

  function formatHoras(valor) {
    var numero = Number(valor);

    if (!isFinite(numero)) {
      numero = 0;
    }

    if (numero > 0 && numero < 0.1) {
      return '< 0.1 h';
    }

    return numero.toFixed(1) + ' h';
  }

  function pintarMetricasTaller(container, metricas) {
    var contenido = container.querySelector('#metricas-contenido');

    if (!contenido) {
      return;
    }

    var total = metricas.totalOrdenes;
    var kpis = [
      kpiHtml('Órdenes totales', String(total), 'Registros en outbox_ordenes'),
      kpiHtml('En taller', String(metricas.enTaller), 'Aún no entregadas'),
      kpiHtml('Entregadas', String(metricas.entregadas), 'Con prueba funcional'),
      kpiHtml('Pendientes de sync', String(metricas.pendientesSincronizar), 'Requieren conexión'),
      kpiHtml('Tiempo promedio', formatHoras(metricas.tiempoPromedioAtencionHoras), metricas.muestrasTiempo + ' muestra(s)'),
      kpiHtml('Garantías', String(metricas.garantias), 'Mano de obra $0.00')
    ];

    var estatusBase = ['recibido', 'diagnóstico', 'en reparación', 'listo', 'entregado'];
    var estatusExtra = [];

    Object.keys(metricas.porEstatus || {}).forEach(function (clave) {
      if (estatusBase.indexOf(clave) === -1) {
        estatusExtra.push(clave);
      }
    });

    var barras = [];

    estatusBase.concat(estatusExtra).forEach(function (estatus) {
      var cantidad = metricas.porEstatus[estatus] || 0;
      var porcentaje = total > 0 ? Math.round((cantidad / total) * 100) : 0;

      barras.push([
        '<div class="bl-bar-row">',
        '  <div class="bl-bar-head"><span>' + escapeHtml(labelEstatus(estatus)) +
        '</span><strong>' + cantidad + '</strong></div>',
        '  <div class="bl-bar-track"><div class="bl-bar-fill estatus-' + slugEstatus(estatus) +
        '" style="width:' + porcentaje + '%"></div></div>',
        '</div>'
      ].join(''));
    });

    var ranking = metricas.rankingFallas || [];
    var rankingHtml = '';

    if (ranking.length === 0) {
      rankingHtml = emptyState('Aún no hay fallas registradas para calcular el ranking.');
    } else {
      rankingHtml = '<ol class="bl-ranking">' + ranking.map(function (item, indice) {
        return [
          '<li class="bl-ranking-item">',
          '  <span class="bl-rank">#' + (indice + 1) + '</span>',
          '  <div class="bl-ranking-info">',
          '    <strong>' + escapeHtml(item.falla) + '</strong>',
          '    <span class="bl-muted">' + item.total + ' orden(es) · ' +
          (Number(item.porcentaje) || 0).toFixed(1) + '%</span>',
          '  </div>',
          '  <span class="bl-ranking-total">' + item.total + '</span>',
          '</li>'
        ].join('');
      }).join('') + '</ol>';
    }

    contenido.innerHTML = [
      '<div class="bl-kpi-grid">' + kpis.join('') + '</div>',
      '<div class="bl-grid-2 mt-3">',
      '  <section class="bl-card">',
      '    <h3>Órdenes por estatus</h3>',
      '    <div class="bl-bars">' + barras.join('') + '</div>',
      '  </section>',
      '  <section class="bl-card">',
      '    <h3>Ranking de fallas recurrentes</h3>',
      rankingHtml,
      '  </section>',
      '</div>',
      '<section class="bl-card mt-3">',
      '  <h3>Resumen de sincronización y cobranza</h3>',
      '  <div class="bl-summary">',
      '    <div class="bl-summary-row"><span>Sincronizadas</span><strong>' +
      metricas.sincronizadas + '</strong></div>',
      '    <div class="bl-summary-row"><span>Rechazadas por sync</span><strong>' +
      metricas.rechazadas + '</strong></div>',
      '    <div class="bl-summary-row"><span>Total cotizado</span><strong>' +
      formatMoney(metricas.totalCotizado) + '</strong></div>',
      '    <div class="bl-summary-row"><span>Anticipos capturados</span><strong>' +
      formatMoney(metricas.totalAnticipos) + '</strong></div>',
      '    <div class="bl-summary-row total"><span>Saldo por cobrar</span><strong>' +
      formatMoney(metricas.totalSaldoPendiente) + '</strong></div>',
      '  </div>',
      '  <p class="bl-hint">Calculado: ' + escapeHtml(formatDate(metricas.generadoEn)) + '</p>',
      '</section>'
    ].join('');
  }

  // Detección online/offline
  function setupOnlineOfflineDetection() {
    window.addEventListener('online', function() {
      updateSyncStatus();
      showToast('Conexión restaurada', 'success');

      // Native: el SW ejecuta el outbox y notifica SYNC_STARTED/COMPLETED/ERROR.
      if ('SyncManager' in window) {
        registrarSincronizacionBackground().catch(function(error) {
          console.error('[App] No se pudo registrar Background Sync:', error);
        });
        return;
      }

      // Fallback EXCLUSIVO para Safari/iOS (sin SyncManager).
      triggerManualSync();
    });

    window.addEventListener('offline', function() {
      updateSyncStatus();
      showToast('Modo offline activado', 'warning');
    });
  }

  // Actualizar indicador de estado
  function updateSyncStatus() {
    const statusBadge = document.getElementById('sync-status');

    if (navigator.onLine) {
      statusBadge.textContent = '● Online';
      statusBadge.className = 'status-badge online';
    } else {
      statusBadge.textContent = '● Offline';
      statusBadge.className = 'status-badge offline';
    }
  }

  // Escuchar mensajes del Service Worker
  function setupSWMessages() {
    window.addEventListener('sw-message', function(event) {
      const data = event.detail;

      switch(data.type) {
        case 'SYNC_STARTED':
          showToast('Sincronizando órdenes...', 'info');
          break;
        case 'SYNC_COMPLETED':
          showToast(
            'Sincronización completada (' + (data.summary ? data.summary.sincronizados : 0) + ')',
            'success'
          );
          updateSyncStatus();
          // Recargar vista actual para mostrar datos actualizados
          loadView(currentView);
          break;
        case 'SYNC_ERROR':
          showToast('Error en sincronización: ' + (data.error || 'desconocido'), 'error');
          break;
      }
    });
  }

  // Registra Background Sync nativo. Integrante 4 debe llamarlo después de
  // guardar una orden/offline. El SW hará el envío real del outbox.
  function registrarSincronizacionBackground() {
    if (!('serviceWorker' in navigator) || !('SyncManager' in window)) {
      return Promise.resolve({ ok: false, reason: 'Background Sync no soportado' });
    }

    return navigator.serviceWorker.ready
      .then(function(registration) {
        if (!registration.sync || typeof registration.sync.register !== 'function') {
          return { ok: false, reason: 'SyncManager sin register' };
        }

        return registration.sync.register(SYNC_TAG).then(function() {
          return { ok: true, tag: SYNC_TAG };
        });
      })
      .catch(function(error) {
        return { ok: false, error: error && error.message ? error.message : String(error) };
      });
  }

  // Tras guardar una orden o cambiar un estatus: si hay conexión sincroniza de
  // inmediato (el evento 'sync' del navegador puede diferirse); si no, encola
  // Background Sync para cuando vuelva la red.
  function solicitarSincronizacionTrasGuardar() {
    if (navigator.onLine) {
      return triggerManualSync();
    }

    if ('SyncManager' in window) {
      return registrarSincronizacionBackground().catch(function(error) {
        console.error('[App] No se pudo registrar Background Sync tras guardar:', error);
      });
    }

    return Promise.resolve({ ok: false, skipped: true, reason: 'Sin conexión y sin Background Sync' });
  }

  // Fuerza el flujo del SW (útil para pruebas con Chrome DevTools).
  function dispararSyncDesdeSW() {
    if (!('serviceWorker' in navigator)) {
      return Promise.resolve({ ok: false, reason: 'Service Worker no soportado' });
    }

    return navigator.serviceWorker.ready
      .then(function(registration) {
        if (!registration.active) {
          return { ok: false, reason: 'SW activo no disponible' };
        }

        registration.active.postMessage({ type: 'TECHFIX_SYNC_NOW' });
        return { ok: true, tag: SYNC_TAG };
      })
      .catch(function(error) {
        console.error('[App] Error al disparar sync del SW:', error);
        return { ok: false, error: error && error.message ? error.message : String(error) };
      });
  }

  // Configura el servidor simulado en la página y en el Service Worker.
  // Ej.: App.configurarMockServidor({ latenciaMs: 400, rechazarFolios: ['TF-002'] })
  function configurarMockServidor(config) {
    if (window.TechFixMockServidor && typeof window.TechFixMockServidor.configurar === 'function') {
      window.TechFixMockServidor.configurar(config);
    }

    if (!('serviceWorker' in navigator)) {
      return Promise.resolve({ pagina: true, serviceWorker: false });
    }

    return navigator.serviceWorker.ready
      .then(function(registration) {
        if (registration.active) {
          registration.active.postMessage({ type: 'TECHFIX_CONFIG_MOCK', config: config });
        }

        return { pagina: true, serviceWorker: !!registration.active };
      })
      .catch(function(error) {
        console.error('[App] No se pudo configurar el mock del SW:', error);
        return { pagina: true, serviceWorker: false };
      });
  }

  // Trigger manual sync (fallback iOS). Contrato: promesas, sin async/await.
  function triggerManualSync() {
    if (!window.DBHelper || typeof window.DBHelper.syncOutbox !== 'function') {
      return Promise.resolve({ ok: false, skipped: true, reason: 'syncOutbox no registrado' });
    }

    return Promise.resolve()
      .then(function() {
        return window.DBHelper.syncOutbox();
      })
      .then(function(resumen) {
        if (!resumen || resumen.total === 0) {
          showToast('Sin órdenes pendientes de sincronizar', 'info');
        } else if (resumen.ok) {
          showToast('Sincronización completada (' + resumen.sincronizados + ')', 'success');
        } else {
          showToast(
            'Sincronización parcial: ' + resumen.rechazados + ' rechazadas, ' +
            resumen.pendientes + ' pendientes',
            'warning'
          );
        }

        return resumen;
      })
      .catch(function(error) {
        console.error('Error en sync manual:', error);
        showToast('Error en sincronización', 'error');
        return { ok: false, error: error && error.message ? error.message : String(error) };
      });
  }

  // Sistema de notificaciones toast
  function showToast(message, type) {
    type = type || 'info';
    const container = document.getElementById('toast-container');

    const toast = document.createElement('div');
    toast.className = 'toast ' + type;
    toast.textContent = message;

    container.appendChild(toast);

    // Remover después de 3 segundos
    delay(3000)
      .then(function() {
        toast.style.animation = 'slideIn 0.3s ease-out reverse';
        return delay(300);
      })
      .then(function() {
        toast.remove();
      })
      .catch(function(error) {
        console.error('Error en animación de notificación:', error);
        toast.remove();
      });
  }

  // Exponer funciones globales
  window.App = {
    showToast: showToast,
    loadView: loadView,
    updateSyncStatus: updateSyncStatus,
    triggerManualSync: triggerManualSync,
    registrarSincronizacionBackground: registrarSincronizacionBackground,
    dispararSyncDesdeSW: dispararSyncDesdeSW,
    configurarMockServidor: configurarMockServidor,
    sincronizarTrasGuardar: solicitarSincronizacionTrasGuardar
  };

  // Módulo 4: puntos de entrada de UI reutilizables por otros módulos.
  window.BusinessLogicUI = {
    renderCotizador: renderCotizador,
    renderPanelTaller: renderPanelTaller,
    renderMetricasTaller: renderMetricasTaller
  };

  // Iniciar cuando el DOM esté listo
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();