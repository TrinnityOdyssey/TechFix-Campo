/**
 * TechFix Campo - Validación de visita domiciliaria (Integrante 3)
 *
 * UI lista para ser consumida por la vista de Recepción del Integrante 4.
 * NO implementa reglas de negocio RN-01..RN-07; sólo valida la visita GPS
 * con TechFixGeo y entrega un resultado:
 *
 *   window.TechFixVisita.montar(elemento)              -> construye la tarjeta
 *   window.TechFixVisita.solicitarValidacion()         -> muestra pre-permiso ético
 *   window.TechFixVisita.confirmarValidacion(opciones) -> ubicación -> validación (llamado por el botón Aceptar)
 *   window.TechFixVisita.confirmarNotaAclaratoria(nota)
 *   window.TechFixVisita.activarPlanB()                -> formulario calle/colonia/referencia
 *   window.TechFixVisita.guardarPlanB()
 *   window.TechFixVisita.obtenerUltimoResultado()
 *
 * Flujo ético: este módulo NUNCA llama a getCurrentPosition() al cargar;
 * sólo lo hace dentro de confirmarValidacion(), después de que el usuario
 * aceptó la tarjeta de pre-permiso.
 */
(function (window) {
  'use strict';

  var document = window.document;
  var ultimoResultado = null;
  var pendienteValidacion = null;
  var clientesCache = [];

  function obtener(id) {
    return document.getElementById(id);
  }

  function valor(id) {
    var elemento = obtener(id);
    return elemento ? String(elemento.value || '').trim() : '';
  }

  /** Notifica a la vista Recepción cada cambio de resultado de la visita. */
  function establecerResultado(resultado) {
    ultimoResultado = resultado;

    try {
      window.dispatchEvent(new CustomEvent('techfix-visita', { detail: resultado }));
    } catch (ignore) { /* la vista puede no estar suscrita */ }

    return resultado;
  }

  function crear(tag, opciones) {
    var elemento = document.createElement(tag);
    var config = opciones || {};

    if (config.id) { elemento.id = config.id; }
    if (config.clase) { elemento.className = config.clase; }
    if (config.texto) { elemento.textContent = config.texto; }
    if (config.tipo) { elemento.type = config.tipo; }
    if (config.attrs) {
      Object.keys(config.attrs).forEach(function (nombre) {
        elemento.setAttribute(nombre, config.attrs[nombre]);
      });
    }

    return elemento;
  }

  function etiquetar(texto, control) {
    var label = crear('label', { clase: 'visita-label' });
    label.appendChild(crear('span', { texto: texto }));
    label.appendChild(control);
    return label;
  }

  function mostrarEstado(mensaje, tipo) {
    var elemento = obtener('visita-estado');

    if (elemento) {
      elemento.textContent = mensaje;
      elemento.className = 'visita-estado' + (tipo ? ' ' + tipo : '');
    }
  }

  function mostrarAviso(visible) {
    var aviso = obtener('aviso-permiso-geo');

    if (aviso) {
      aviso.hidden = !visible;
    }
  }

  /** Persiste el resultado en bitácora; nunca bloquea la UI si falla. */
  function persistirResultado(resultado) {
    if (!window.TechFixDB || typeof window.TechFixDB.guardarEntradaBitacora !== 'function') {
      return Promise.resolve(null);
    }

    var observacion = resultado.estatus + ' | ' + resultado.observacion;
    if (resultado.notaAclaratoria) {
      observacion += ' | Nota: ' + resultado.notaAclaratoria;
    }
    if (resultado.calle) {
      observacion += ' | Calle: ' + resultado.calle + ' | Colonia: ' + resultado.colonia;
    }

    return Promise.resolve()
      .then(function () {
        return window.TechFixDB.guardarEntradaBitacora({
          folioOrden: '(validacion-visita)',
          numeroSerie: '',
          estatusReparacion: 'recibido',
          idTecnico: null,
          observacion: observacion,
          tipoEvento: resultado.estatus || 'VALIDACION_VISITA',
          fechaRegistro: new Date().toISOString()
        });
      })
      .catch(function (error) {
        console.warn('[Visita] No se pudo registrar el resultado en bitácora:', error);
        return null;
      });
  }

  function renderResultado(resultado) {
    var panel = obtener('visita-resultado');
    var texto = obtener('visita-resultado-texto');
    var detalle = obtener('visita-resultado-detalle');
    var bloqueNota = obtener('visita-nota-bloque');
    var nota = obtener('visita-nota-texto');
    var botonNota = obtener('visita-guardar-nota');

    if (!panel) {
      return;
    }

    panel.hidden = false;
    panel.className = 'visita-resultado' +
      (resultado.ubicacion_discrepante ? ' discrepante' : '');

    if (texto) { texto.textContent = resultado.estatus || 'RESULTADO'; }
    if (detalle) { detalle.textContent = resultado.observacion || ''; }

    if (bloqueNota) {
      bloqueNota.hidden = !resultado.requiereNotaAclaratoria;
    }
    if (nota && resultado.notaAclaratoria) {
      nota.value = resultado.notaAclaratoria;
    }
    if (botonNota) {
      botonNota.disabled = !resultado.notaAclaratoria || !String(resultado.notaAclaratoria).trim();
    }
  }

  function cargarClientes() {
    if (!window.TechFixDB || typeof window.TechFixDB.obtenerClientes !== 'function') {
      return Promise.resolve([]);
    }

    return Promise.resolve()
      .then(function () { return window.TechFixDB.obtenerClientes(); })
      .then(function (clientes) {
        clientesCache = clientes || [];
        return clientesCache;
      })
      .catch(function () {
        clientesCache = [];
        return clientesCache;
      });
  }

  function clientePorId(idCliente) {
    for (var i = 0; i < clientesCache.length; i += 1) {
      if (String(clientesCache[i].idCliente) === String(idCliente)) {
        return clientesCache[i];
      }
    }
    return null;
  }

  /**
   * Paso 1: construye la solicitud y muestra la tarjeta de pre-permiso.
   * No invoca a la API de geolocalización.
   */
  function solicitarValidacion() {
    if (!window.TechFixGeo) {
      mostrarEstado('TechFixGeo no está disponible.', 'error');
      return Promise.resolve(null);
    }

    var seleccion = obtener('visita-cliente');
    var idCliente = seleccion ? seleccion.value : '';
    var clienteGuardado = idCliente ? clientePorId(idCliente) : null;
    var cliente = {
      idCliente: idCliente || null,
      nombre: clienteGuardado && clienteGuardado.nombre ? clienteGuardado.nombre : null,
      latitudDomicilio: valor('visita-lat-dom'),
      longitudDomicilio: valor('visita-lon-dom')
    };

    if (!cliente.latitudDomicilio || !cliente.longitudDomicilio) {
      mostrarEstado('Captura la latitud y longitud del domicilio antes de validar.', 'error');
      return Promise.resolve(null);
    }

    pendienteValidacion = { cliente: cliente };
    establecerResultado(null);
    mostrarAviso(true);
    mostrarEstado('Revisa el aviso de privacidad y confirma para usar tu ubicación.', 'info');

    return Promise.resolve(pendienteValidacion);
  }

  /**
   * Paso 2 (sólo tras confirmar el aviso): obtiene la ubicación y valida.
   * En fallo de GPS/permiso activa automáticamente el Plan B manual.
   */
  function confirmarValidacion(opciones) {
    mostrarAviso(false);

    if (!pendienteValidacion) {
      mostrarEstado('Primero solicita la validación y acepta el aviso de permiso.', 'error');
      return Promise.resolve(null);
    }

    if (!window.TechFixGeo) {
      mostrarEstado('TechFixGeo no está disponible.', 'error');
      return Promise.resolve(null);
    }

    var solicitud = pendienteValidacion;
    pendienteValidacion = null;

    return window.TechFixGeo.obtenerUbicacionActual({
      enableHighAccuracy: true,
      timeout: 8000,
      maximumAge: 30000
    })
      .then(function (posicion) {
        var resultado = window.TechFixGeo.validarVisitaDomiciliaria(
          posicion,
          solicitud.cliente,
          opciones
        );

        resultado.notaAclaratoria = null;
        establecerResultado(resultado);
        renderResultado(resultado);
        mostrarEstado(resultado.observacion, resultado.ubicacion_discrepante ? 'warning' : 'success');

        return persistirResultado(resultado).then(function () { return resultado; });
      })
      .catch(function (error) {
        var mensaje = error && error.message ? error.message : String(error);
        var resultadoFallo = {
          estatus: 'FALLO_GEOLOCALIZACION',
          modo: 'plan_b',
          observacion: mensaje,
          ubicacion_discrepante: false,
          requierePlanB: true,
          requiereNotaAclaratoria: false,
          timestamp: Date.now()
        };

        establecerResultado(resultadoFallo);
        mostrarEstado(mensaje + ' Activa el Plan B para capturar la referencia.', 'error');
        activarPlanB();

        return resultadoFallo;
      });
  }

  /** Exige nota no vacía cuando hay ubicación_discrepante. */
  function confirmarNotaAclaratoria(nota) {
    if (!ultimoResultado || !ultimoResultado.requiereNotaAclaratoria) {
      return Promise.resolve(null);
    }

    var texto = typeof nota === 'string' && nota.trim()
      ? nota.trim()
      : valor('visita-nota-texto');

    if (!texto) {
      mostrarEstado('La nota aclaratoria es obligatoria cuando la ubicación es discrepante.', 'error');
      return Promise.resolve(null);
    }

    ultimoResultado.notaAclaratoria = texto;
    ultimoResultado.notaAclaratoriaFecha = new Date().toISOString();
    establecerResultado(ultimoResultado);
    renderResultado(ultimoResultado);
    mostrarEstado('Nota aclaratoria registrada. Puedes continuar con la recepción.', 'success');

    return persistirResultado(ultimoResultado).then(function () {
      return ultimoResultado;
    });
  }

  function activarPlanB() {
    var panel = obtener('visita-planb');
    var resultado = obtener('visita-resultado');

    if (panel) { panel.hidden = false; }
    if (resultado) { resultado.hidden = true; }

    mostrarAviso(false);
    mostrarEstado('Plan B: captura calle, colonia y una referencia visible.', 'warning');

    var calle = obtener('visita-plancalle');
    if (calle && typeof calle.focus === 'function') { calle.focus(); }

    return Promise.resolve(true);
  }

  function guardarPlanB() {
    var calle = valor('visita-plancalle');
    var colonia = valor('visita-plancolonia');
    var referencia = valor('visita-planreferencia');

    if (!calle || !colonia) {
      mostrarEstado('Calle y colonia son obligatorios en el Plan B.', 'error');
      return Promise.resolve(null);
    }

    var resultado = {
      estatus: 'REFERENCIA_MANUAL',
      modo: 'manual',
      calle: calle,
      colonia: colonia,
      referencia: referencia,
      ubicacion_discrepante: false,
      requiereNotaAclaratoria: false,
      observacion: 'Referencia manual capturada: ' + calle + ', ' + colonia +
        (referencia ? ' (' + referencia + ')' : '') + '. Sin coordenadas verificadas.',
      timestamp: Date.now()
    };

    establecerResultado(resultado);
    renderResultado(resultado);
    mostrarEstado('Referencia manual registrada.', 'success');

    return persistirResultado(resultado).then(function () { return resultado; });
  }

  function obtenerUltimoResultado() {
    return ultimoResultado ? Object.assign({}, ultimoResultado) : null;
  }

  /** Reinicia la validación al cambiar de servicio o de vista. */
  function reiniciar() {
    pendienteValidacion = null;
    establecerResultado(null);
    return Promise.resolve(true);
  }

  /** Construye la tarjeta dentro del contenedor de la vista Recepción. */
  function montar(destino) {
    if (!destino) {
      return Promise.resolve(null);
    }

    destino.textContent = '';
    pendienteValidacion = null;

    var tarjeta = crear('div', { clase: 'visita-card' });
    tarjeta.appendChild(crear('h3', { texto: '📍 Validación de visita a domicilio' }));
    tarjeta.appendChild(crear('p', {
      clase: 'visita-hint',
      texto: 'La ubicación se compara con el domicilio del cliente. Si hay discrepancia se requiere una nota aclaratoria.'
    }));

    var selector = crear('select', { id: 'visita-cliente' });
    var opcionVacia = crear('option', { texto: 'Selecciona un cliente (o captura coordenadas)' });
    opcionVacia.value = '';
    selector.appendChild(opcionVacia);
    tarjeta.appendChild(etiquetar('Cliente frecuente', selector));

    var latDom = crear('input', { id: 'visita-lat-dom', tipo: 'number' });
    latDom.step = 'any';
    latDom.placeholder = '19.4326';
    tarjeta.appendChild(etiquetar('Latitud del domicilio', latDom));

    var lonDom = crear('input', { id: 'visita-lon-dom', tipo: 'number' });
    lonDom.step = 'any';
    lonDom.placeholder = '-99.1332';
    tarjeta.appendChild(etiquetar('Longitud del domicilio', lonDom));

    var acciones = crear('div', { clase: 'visita-acciones' });
    var botonValidar = crear('button', {
      id: 'visita-validar',
      clase: 'btn btn-primary',
      texto: 'Validar visita con GPS'
    });
    var botonPlanB = crear('button', {
      id: 'visita-planb',
      clase: 'btn btn-secondary',
      texto: 'Plan B: referencia manual'
    });
    acciones.appendChild(botonValidar);
    acciones.appendChild(botonPlanB);
    tarjeta.appendChild(acciones);

    // Aviso de pre-permiso: se muestra ANTES de llamar a getCurrentPosition().
    var aviso = crear('div', {
      id: 'aviso-permiso-geo',
      clase: 'aviso-etico-card visita-aviso',
      attrs: { role: 'alertdialog', 'aria-labelledby': 'aviso-permiso-geo-titulo',
        'aria-describedby': 'aviso-permiso-geo-descripcion' }
    });
    aviso.hidden = true;
    aviso.appendChild(crear('h4', { id: 'aviso-permiso-geo-titulo', texto: '🔒 Privacidad y uso de ubicación' }));
    aviso.appendChild(crear('p', {
      id: 'aviso-permiso-geo-descripcion',
      texto: 'Usaremos tu ubicación SOLAMENTE para verificar que la visita coincide con el domicilio del cliente. ' +
        'Las coordenadas se comparan en este dispositivo y no se envían a servidores externos.'
    }));
    var accionesAviso = crear('div', { clase: 'aviso-etico-acciones' });
    var botonCancelar = crear('button', {
      id: 'visita-cancelar-permiso',
      clase: 'btn btn-secondary',
      texto: 'Ahora no'
    });
    var botonConfirmar = crear('button', {
      id: 'visita-confirmar-permiso',
      clase: 'btn btn-primary',
      texto: 'Usar mi ubicación'
    });
    accionesAviso.appendChild(botonCancelar);
    accionesAviso.appendChild(botonConfirmar);
    aviso.appendChild(accionesAviso);
    tarjeta.appendChild(aviso);

    var resultado = crear('div', { id: 'visita-resultado', clase: 'visita-resultado' });
    resultado.hidden = true;
    var textoResultado = crear('p', { id: 'visita-resultado-texto', clase: 'visita-resultado-titulo' });
    var detalleResultado = crear('p', { id: 'visita-resultado-detalle', clase: 'visita-detalle' });
    resultado.appendChild(textoResultado);
    resultado.appendChild(detalleResultado);

    var bloqueNota = crear('div', { id: 'visita-nota-bloque', clase: 'visita-nota' });
    bloqueNota.hidden = true;
    var notaTexto = crear('textarea', {
      id: 'visita-nota-texto',
      attrs: { rows: '3', placeholder: 'Explica por qué estás fuera del domicilio…' }
    });
    var botonNota = crear('button', {
      id: 'visita-guardar-nota',
      clase: 'btn btn-primary',
      texto: 'Guardar nota y continuar'
    });
    botonNota.disabled = true;
    bloqueNota.appendChild(etiquetar('Nota aclaratoria (obligatoria)', notaTexto));
    bloqueNota.appendChild(botonNota);
    resultado.appendChild(bloqueNota);
    tarjeta.appendChild(resultado);

    var panelPlanB = crear('div', { id: 'visita-planb', clase: 'visita-planb' });
    panelPlanB.hidden = true;
    panelPlanB.appendChild(crear('h4', { texto: 'Plan B — referencia manual' }));
    var calle = crear('input', { id: 'visita-plancalle', attrs: { placeholder: 'Calle y número' } });
    var colonia = crear('input', { id: 'visita-plancolonia', attrs: { placeholder: 'Colonia' } });
    var referencia = crear('input', { id: 'visita-planreferencia', attrs: { placeholder: 'Referencia visible (opcional)' } });
    panelPlanB.appendChild(etiquetar('Calle', calle));
    panelPlanB.appendChild(etiquetar('Colonia', colonia));
    panelPlanB.appendChild(etiquetar('Referencia', referencia));
    var botonGuardarPlanB = crear('button', {
      id: 'visita-guardar-planb',
      clase: 'btn btn-primary',
      texto: 'Guardar referencia'
    });
    panelPlanB.appendChild(botonGuardarPlanB);
    tarjeta.appendChild(panelPlanB);

    var estado = crear('p', {
      id: 'visita-estado',
      clase: 'visita-estado',
      attrs: { role: 'status', 'aria-live': 'polite' }
    });
    tarjeta.appendChild(estado);

    destino.appendChild(tarjeta);

    selector.addEventListener('change', function () {
      var cliente = selector.value ? clientePorId(selector.value) : null;

      if (cliente && cliente.latitudDomicilio && cliente.longitudDomicilio) {
        latDom.value = cliente.latitudDomicilio;
        lonDom.value = cliente.longitudDomicilio;
        mostrarEstado('Domicilio cargado: ' + (cliente.nombre || cliente.idCliente) + '.', 'info');
      } else {
        latDom.value = '';
        lonDom.value = '';
      }
    });

    botonValidar.addEventListener('click', function () {
      solicitarValidacion().catch(function (error) {
        mostrarEstado(error && error.message ? error.message : String(error), 'error');
      });
    });

    botonCancelar.addEventListener('click', function () {
      pendienteValidacion = null;
      mostrarAviso(false);
      mostrarEstado('Validación cancelada. No se consultó tu ubicación.', 'info');
    });

    botonConfirmar.addEventListener('click', function () {
      confirmarValidacion().catch(function (error) {
        mostrarEstado(error && error.message ? error.message : String(error), 'error');
      });
    });

    notaTexto.addEventListener('input', function () {
      botonNota.disabled = !String(notaTexto.value || '').trim();
    });

    botonNota.addEventListener('click', function () {
      confirmarNotaAclaratoria().catch(function (error) {
        mostrarEstado(error && error.message ? error.message : String(error), 'error');
      });
    });

    botonPlanB.addEventListener('click', function () {
      activarPlanB();
    });

    botonGuardarPlanB.addEventListener('click', function () {
      guardarPlanB().catch(function (error) {
        mostrarEstado(error && error.message ? error.message : String(error), 'error');
      });
    });

    cargarClientes().then(function (clientes) {
      clientes.forEach(function (cliente) {
        var opcion = crear('option', {
          texto: (cliente.nombre || cliente.idCliente) +
            (cliente.telefono ? ' · ' + cliente.telefono : '')
        });
        opcion.value = cliente.idCliente;
        selector.appendChild(opcion);
      });
    });

    return Promise.resolve(destino);
  }

  window.TechFixVisita = {
    montar: montar,
    solicitarValidacion: solicitarValidacion,
    confirmarValidacion: confirmarValidacion,
    confirmarNotaAclaratoria: confirmarNotaAclaratoria,
    activarPlanB: activarPlanB,
    guardarPlanB: guardarPlanB,
    obtenerUltimoResultado: obtenerUltimoResultado,
    reiniciar: reiniciar
  };
})(window);
