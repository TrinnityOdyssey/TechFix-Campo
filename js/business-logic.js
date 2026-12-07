/**
 * TechFix Campo - Integrante 4
 * Lógica de negocio, cotizador y métricas del taller.
 *
 * Reglas implementadas:
 * - RN-01: evidencia fotográfica obligatoria (1 a 3 fotos en vivo) en recepción completa.
 * - RN-02: fotos JPEG comprimidas en canvas a 800 px y calidad 0.7.
 * - RN-03: validación de visita a domicilio (accuracy <= 50 m, distancia > 200 m,
 *          nota aclaratoria obligatoria o Plan B manual con calle/colonia).
 * - RN-04: detección automática de garantía por número de serie (< 30 días).
 * - RN-05: cotización exclusiva desde catalogo_servicios y anticipo mínimo del 30%
 *          cuando el total supera $1,500.00 y la orden no es garantía.
 * - RN-06: bloqueo de entrega con saldo pendiente o sin prueba funcional de salida.
 * - RN-07: bloqueo de edición de la recepción original en órdenes sincronizadas;
 *          los cambios de estatus se encolan con DBHelper.actualizarEstatusOrden.
 * - Métricas del panel de taller calculadas desde IndexedDB.
 *
 * Restricciones del proyecto:
 * - 100% JavaScript Vanilla.
 * - Cero librerías externas.
 * - Sin palabras clave de asincronía moderna: sólo new Promise(), .then(), .catch() y Promise.all().
 * - Rutas relativas para GitHub Pages.
 *
 * Este archivo no modifica los Object Stores ni las firmas de js/db-helper.js.
 */
(function (global) {
  'use strict';

  var MS_POR_DIA = 24 * 60 * 60 * 1000;
  var DIAS_GARANTIA = 30;
  var UMBRAL_ANTICIPO = 1500;
  var PORCENTAJE_ANTICIPO = 0.30;
  var TOLERANCIA = 0.005;

  // RN-01 / RN-02: evidencia fotográfica.
  var MIN_FOTOS_RECEPCION = 1;
  var MAX_FOTOS_RECEPCION = 3;
  var ANCHO_MAX_FOTO = 800;
  var CALIDAD_JPEG = 0.7;
  var ORIGEN_FOTO = 'TechFixCamara';

  // RN-03: servicio de recepción a domicilio.
  var CODIGO_SERVICIO_DOMICILIO = 'SRV-RECEPCION-DOMICILIO';
  var NOMBRE_SERVICIO_DOMICILIO = 'Recepción a Domicilio';

  var ESTATUS_REPARACION = [
    'recibido',
    'diagnóstico',
    'en reparación',
    'listo',
    'entregado'
  ];

  var ESTADOS_SYNC = {
    PENDIENTE: 'pendiente',
    SINCRONIZADO: 'sincronizado',
    RECHAZADO: 'rechazado'
  };

  /**
   * Alias tolerantes a acentos y variantes usadas por otros módulos.
   * Las claves están sin acentos y en minúsculas.
   */
  var ALIAS_ESTATUS = {
    'recibido': 'recibido',
    'recepcion': 'recibido',
    'recepcionado': 'recibido',
    'recepcionada': 'recibido',
    'recibida': 'recibido',
    'diagnostico': 'diagnóstico',
    'diagnosis': 'diagnóstico',
    'diagnosticado': 'diagnóstico',
    'en reparacion': 'en reparación',
    'reparacion': 'en reparación',
    'reparando': 'en reparación',
    'reparado': 'listo',
    'reparada': 'listo',
    'terminado': 'listo',
    'terminada': 'listo',
    'listo': 'listo',
    'lista': 'listo',
    'listo para entrega': 'listo',
    'entregado': 'entregado',
    'entregada': 'entregado'
  };

  var CAMPOS_RECEPCION_BLOQUEADOS = [
    'folioOrden',
    'fechaRegistroLocal',
    'numeroSerie',
    'equipo.numeroSerie',
    'fotosEvidenciaBase64',
    'equipo.fotosEvidenciaBase64',
    'coordenadasIngreso',
    'coordenadasAtencion',
    'recepcionOriginal'
  ];

  var CATALOGO_DEMO = [
    {
      codigoServicio: 'SRV-PANTALLA-OLED',
      nombre: 'Cambio de pantalla OLED',
      descripcion: 'Sustitución de panel OLED con prueba de táctil y calibración.',
      categoria: 'Refacción',
      costoManoObra: 650,
      costoRefaccionBase: 2100,
      activo: true
    },
    {
      codigoServicio: 'SRV-PANTALLA-LCD',
      nombre: 'Cambio de pantalla LCD',
      descripcion: 'Sustitución de panel LCD estándar.',
      categoria: 'Refacción',
      costoManoObra: 400,
      costoRefaccionBase: 950,
      activo: true
    },
    {
      codigoServicio: 'SRV-BATERIA',
      nombre: 'Sustitución de batería',
      descripcion: 'Batería nueva con prueba de carga y ciclos.',
      categoria: 'Refacción',
      costoManoObra: 180,
      costoRefaccionBase: 650,
      activo: true
    },
    {
      codigoServicio: 'SRV-PUERTO-CARGA',
      nombre: 'Reparación de puerto de carga',
      descripcion: 'Limpieza profunda o cambio de puerto de carga.',
      categoria: 'Reparación',
      costoManoObra: 300,
      costoRefaccionBase: 350,
      activo: true
    },
    {
      codigoServicio: 'SRV-DIAGNOSTICO',
      nombre: 'Diagnóstico técnico',
      descripcion: 'Revisión completa y dictamen técnico.',
      categoria: 'Servicio',
      costoManoObra: 250,
      costoRefaccionBase: 0,
      activo: true
    },
    {
      codigoServicio: 'SRV-LIMPIEZA',
      nombre: 'Limpieza y mantenimiento',
      descripcion: 'Limpieza interna, revisión de componentes y pruebas.',
      categoria: 'Servicio',
      costoManoObra: 150,
      costoRefaccionBase: 0,
      activo: true
    },
    {
      codigoServicio: CODIGO_SERVICIO_DOMICILIO,
      nombre: NOMBRE_SERVICIO_DOMICILIO,
      descripcion: 'Recepción y diagnóstico en sitio con validación de visita (RN-03).',
      categoria: 'Servicio',
      costoManoObra: 250,
      costoRefaccionBase: 0,
      activo: true
    }
  ];

  // =========================================================================
  // UTILIDADES GENERALES (sin dependencias externas)
  // =========================================================================

  function obtenerDB() {
    var api = global.DBHelper || global.TechFixDB;

    if (!api) {
      throw new Error('DBHelper no está disponible. Carga js/db-helper.js antes de business-logic.js.');
    }

    return api;
  }

  function nombreStoreOutbox() {
    var api = obtenerDB();
    return (api.STORES && api.STORES.OUTBOX) || 'outbox_ordenes';
  }

  function nombreStoreBitacora() {
    var api = obtenerDB();
    return (api.STORES && api.STORES.BITACORA) || 'bitacora_taller';
  }

  function texto(valor) {
    return valor === null || typeof valor === 'undefined' ? '' : String(valor).trim();
  }

  function aNumero(valor, defecto) {
    var numero = typeof valor === 'number' ? valor : parseFloat(valor);

    if (!isFinite(numero)) {
      return typeof defecto === 'number' ? defecto : 0;
    }

    return numero;
  }

  function redondear2(valor) {
    return Math.round((aNumero(valor, 0) + 1e-9) * 100) / 100;
  }

  function clonar(valor) {
    if (valor === null || typeof valor === 'undefined') {
      return valor;
    }

    try {
      return JSON.parse(JSON.stringify(valor));
    } catch (ignore) {
      return valor;
    }
  }

  function quitarAcentos(valor) {
    return texto(valor)
      .toLowerCase()
      .replace(/[áàäâ]/g, 'a')
      .replace(/[éèëê]/g, 'e')
      .replace(/[íìïî]/g, 'i')
      .replace(/[óòöô]/g, 'o')
      .replace(/[úùüû]/g, 'u')
      .replace(/ñ/g, 'n');
  }

  function normalizarEstatus(estatus) {
    var clave = quitarAcentos(estatus);

    if (ALIAS_ESTATUS[clave]) {
      return ALIAS_ESTATUS[clave];
    }

    return clave || 'recibido';
  }

  function getNumeroSerie(orden) {
    if (!orden || typeof orden !== 'object') {
      return '';
    }

    if (orden.equipo && orden.equipo.numeroSerie) {
      return texto(orden.equipo.numeroSerie);
    }

    return texto(orden.numeroSerie);
  }

  function getClienteNombre(orden) {
    if (!orden || typeof orden !== 'object') {
      return '';
    }

    if (orden.cliente && orden.cliente.nombre) {
      return texto(orden.cliente.nombre);
    }

    if (orden.cliente && orden.cliente.nombreCompleto) {
      return texto(orden.cliente.nombreCompleto);
    }

    return texto(orden.clienteNombre || orden.nombreCliente);
  }

  function getFalla(orden) {
    if (!orden || typeof orden !== 'object') {
      return '';
    }

    if (orden.fallaReportada) {
      return texto(orden.fallaReportada);
    }

    if (orden.falla) {
      return texto(orden.falla);
    }

    if (orden.tipoFalla) {
      return texto(orden.tipoFalla);
    }

    if (orden.descripcionFalla) {
      return texto(orden.descripcionFalla);
    }

    if (orden.equipo && orden.equipo.fallaReportada) {
      return texto(orden.equipo.fallaReportada);
    }

    return texto(orden.diagnostico);
  }

  function getCodigoServicio(orden) {
    if (!orden || typeof orden !== 'object') {
      return '';
    }

    if (orden.codigoServicio) {
      return texto(orden.codigoServicio);
    }

    if (orden.servicioCodigo) {
      return texto(orden.servicioCodigo);
    }

    if (orden.servicio && orden.servicio.codigoServicio) {
      return texto(orden.servicio.codigoServicio);
    }

    return '';
  }

  function getFotos(orden) {
    if (!orden || typeof orden !== 'object') {
      return [];
    }

    if (Array.isArray(orden.fotosEvidenciaBase64)) {
      return orden.fotosEvidenciaBase64.slice();
    }

    if (orden.equipo && Array.isArray(orden.equipo.fotosEvidenciaBase64)) {
      return orden.equipo.fotosEvidenciaBase64.slice();
    }

    return [];
  }

  function parseFecha(valor) {
    if (!valor) {
      return null;
    }

    var ms = Date.parse(valor);
    return isNaN(ms) ? null : ms;
  }

  function fechaRecepcionOrden(orden) {
    if (!orden || typeof orden !== 'object') {
      return null;
    }

    var candidatos = [
      orden.recepcionOriginal && orden.recepcionOriginal.fechaRegistroLocal,
      orden.fechaRegistroLocal,
      orden.fechaRecepcion,
      orden.fechaCreacion
    ];

    for (var i = 0; i < candidatos.length; i++) {
      var ms = parseFecha(candidatos[i]);
      if (ms !== null) {
        return ms;
      }
    }

    return null;
  }

  function estaSincronizada(orden) {
    if (!orden || typeof orden !== 'object') {
      return false;
    }

    var estado = orden.estadoSincronizacion || orden.estado || ESTADOS_SYNC.PENDIENTE;
    return estado === ESTADOS_SYNC.SINCRONIZADO || orden.originalReceptionLocked === true;
  }

  function tieneRuta(objeto, ruta) {
    var partes = String(ruta).split('.');
    var actual = objeto;

    for (var i = 0; i < partes.length; i++) {
      if (actual === null || typeof actual !== 'object' ||
          !Object.prototype.hasOwnProperty.call(actual, partes[i])) {
        return false;
      }

      actual = actual[partes[i]];
    }

    return true;
  }

  function invocarSeguro(api, nombre, argumentos, valorPorDefecto) {
    if (!api || typeof api[nombre] !== 'function') {
      return Promise.resolve(valorPorDefecto);
    }

    try {
      return Promise.resolve(api[nombre].apply(api, argumentos || []))
        .catch(function () {
          return valorPorDefecto;
        });
    } catch (ignore) {
      return Promise.resolve(valorPorDefecto);
    }
  }

  // =========================================================================
  // RN-04: GARANTÍA AUTOMÁTICA (< 30 DÍAS NATURALES)
  // =========================================================================

  /**
   * Busca la entrega más reciente de un número de serie en outbox_ordenes y
   * bitacora_taller. Devuelve esGarantia=true y costoManoObra=$0.00 cuando
   * la entrega ocurrió hace menos de 30 días naturales.
   *
   * @param {string} numeroSerie
   * @returns {Promise<{esGarantia:boolean,diasTranscurridos:number|null,costoManoObra:number|null,registroPrevio:object|null,folioPrevio:string|null,fechaEntregaPrevia:string|null}>}
   */
  function detectarGarantia(numeroSerie) {
    var serie = texto(numeroSerie);

    if (!serie) {
      return Promise.resolve({
        esGarantia: false,
        diasTranscurridos: null,
        costoManoObra: null,
        registroPrevio: null,
        folioPrevio: null,
        fechaEntregaPrevia: null
      });
    }

    var db = obtenerDB();
    var tareas = [
      invocarSeguro(db, 'verificarGarantiaPorSerie', [serie], {
        esGarantia: false,
        diasTranscurridos: null,
        registroPrevio: null
      }),
      invocarSeguro(db, 'obtenerTodasLasOrdenes', [], []),
      invocarSeguro(db, 'obtenerBitacoraPorSerie', [serie], [])
    ];

    return Promise.all(tareas).then(function (resultados) {
      var verificacion = resultados[0] || {};
      var ordenes = Array.isArray(resultados[1]) ? resultados[1] : [];
      var bitacora = Array.isArray(resultados[2]) ? resultados[2] : [];
      var ahora = Date.now();
      var mejorFecha = null;
      var mejorRegistro = null;
      var mejorFolio = null;

      // 1. Entregas registradas en outbox_ordenes.
      for (var i = 0; i < ordenes.length; i++) {
        var orden = ordenes[i];

        if (getNumeroSerie(orden) !== serie) {
          continue;
        }

        if (normalizarEstatus(orden.estatusReparacion) !== 'entregado') {
          continue;
        }

        var fechaOrden = parseFecha(orden.fechaEntrega) ||
          parseFecha(orden.fechaActualizacion) ||
          parseFecha(orden.fechaRegistroLocal);

        if (fechaOrden !== null && fechaOrden <= ahora &&
            (mejorFecha === null || fechaOrden > mejorFecha)) {
          mejorFecha = fechaOrden;
          mejorRegistro = orden;
          mejorFolio = texto(orden.folioOrden) || null;
        }
      }

      // 2. Entregas registradas en bitacora_taller.
      for (var j = 0; j < bitacora.length; j++) {
        var entrada = bitacora[j];

        if (normalizarEstatus(entrada.estatusReparacion) !== 'entregado') {
          continue;
        }

        var fechaBitacora = parseFecha(entrada.fechaRegistro);

        if (fechaBitacora !== null && fechaBitacora <= ahora &&
            (mejorFecha === null || fechaBitacora > mejorFecha)) {
          mejorFecha = fechaBitacora;
          mejorRegistro = entrada;
          mejorFolio = texto(entrada.folioOrden) || null;
        }
      }

      var dias = null;

      if (mejorFecha !== null) {
        dias = Math.floor((ahora - mejorFecha) / MS_POR_DIA);
      }

      // Respaldo: el helper de IndexedDB ya trae la verificación de bitácora.
      if (dias === null && verificacion.esGarantia === true) {
        dias = typeof verificacion.diasTranscurridos === 'number'
          ? verificacion.diasTranscurridos
          : null;
        mejorRegistro = verificacion.registroPrevio || null;
      }

      var esGarantia = dias !== null && dias >= 0 && dias < DIAS_GARANTIA;

      return {
        esGarantia: esGarantia,
        diasTranscurridos: dias,
        costoManoObra: esGarantia ? 0 : null,
        registroPrevio: mejorRegistro,
        folioPrevio: mejorFolio,
        fechaEntregaPrevia: mejorFecha !== null ? new Date(mejorFecha).toISOString() : null,
        limiteDias: DIAS_GARANTIA
      };
    });
  }

  // =========================================================================
  // RN-05: COTIZADOR DESDE catalogo_servicios
  // =========================================================================

  function buscarServicio(catalogo, codigoServicio) {
    var codigo = texto(codigoServicio).toLowerCase();

    if (!codigo) {
      return null;
    }

    for (var i = 0; i < catalogo.length; i++) {
      var servicio = catalogo[i];

      if (texto(servicio.codigoServicio).toLowerCase() === codigo) {
        return servicio;
      }
    }

    return null;
  }

  function valorCatalogo(servicio, llaves) {
    for (var i = 0; i < llaves.length; i++) {
      if (servicio && servicio[llaves[i]] !== undefined &&
          servicio[llaves[i]] !== null && servicio[llaves[i]] !== '') {
        return aNumero(servicio[llaves[i]], 0);
      }
    }

    return 0;
  }

  function construirCotizacion(entrada, servicio, esGarantia) {
    var tarifaManoObraBase = valorCatalogo(servicio, [
      'costoManoObra',
      'manoObra',
      'precioManoObra',
      'tarifaManoObra'
    ]);

    var costoRefaccionBase = valorCatalogo(servicio, [
      'costoRefaccionBase',
      'costoRefaccion',
      'precioRefaccion',
      'refaccionBase'
    ]);

    var costoManoObra = esGarantia ? 0 : tarifaManoObraBase;
    var costoTotal = redondear2(costoManoObra + costoRefaccionBase);
    var requiereAnticipo = !esGarantia && costoTotal > UMBRAL_ANTICIPO;
    var anticipoMinimo = requiereAnticipo ? redondear2(costoTotal * PORCENTAJE_ANTICIPO) : 0;
    var anticipoPagado = redondear2(Math.max(0, aNumero(entrada && entrada.anticipoPagado, 0)));
    var saldoPendiente = redondear2(Math.max(0, costoTotal - anticipoPagado));
    var anticipoValido = !requiereAnticipo ||
      (anticipoPagado + TOLERANCIA >= anticipoMinimo);
    var excedeTotal = anticipoPagado > costoTotal + TOLERANCIA;

    return {
      codigoServicio: texto(servicio.codigoServicio),
      nombreServicio: texto(servicio.nombre || servicio.descripcion || servicio.codigoServicio),
      categoria: texto(servicio.categoria),
      esGarantia: esGarantia === true,
      fuenteTarifas: 'catalogo_servicios',
      tarifaManoObraBase: redondear2(tarifaManoObraBase),
      costoRefaccionBase: redondear2(costoRefaccionBase),
      costoManoObra: redondear2(costoManoObra),
      costoTotal: costoTotal,
      umbralAnticipo: UMBRAL_ANTICIPO,
      porcentajeAnticipo: 30,
      requiereAnticipo: requiereAnticipo,
      anticipoMinimo: anticipoMinimo,
      anticipoPagado: anticipoPagado,
      saldoPendiente: saldoPendiente,
      anticipoValido: anticipoValido,
      excedeTotal: excedeTotal
    };
  }

  /**
   * Calcula la cotización leyendo exclusivamente catalogo_servicios.
   * Cualquier tarifa enviada en `entrada` se ignora: no se permite edición manual.
   *
   * @param {object} entrada {codigoServicio, numeroSerie?, esGarantia?, anticipoPagado?}
   * @returns {Promise<object>} cotización calculada
   */
  function calcularCotizacion(entrada) {
    entrada = entrada || {};

    var preparacionGarantia;

    if (typeof entrada.esGarantia === 'boolean') {
      preparacionGarantia = Promise.resolve(entrada.esGarantia);
    } else {
      preparacionGarantia = detectarGarantia(getNumeroSerie(entrada))
        .then(function (garantia) {
          return garantia.esGarantia;
        });
    }

    return preparacionGarantia.then(function (esGarantia) {
      var db = obtenerDB();

      return Promise.resolve(db.obtenerCatalogoServicios()).then(function (catalogo) {
        var servicio = buscarServicio(
          Array.isArray(catalogo) ? catalogo : [],
          entrada.codigoServicio || entrada.codigo || getCodigoServicio(entrada)
        );

        if (!servicio) {
          throw new Error(
            'Servicio no encontrado en catalogo_servicios. Selecciona un código válido del catálogo.'
          );
        }

        return construirCotizacion(entrada, servicio, esGarantia);
      });
    });
  }

  function validarAnticipo(cotizacion) {
    var errores = [];

    if (!cotizacion) {
      return errores;
    }

    if (cotizacion.excedeTotal) {
      errores.push(
        'RN-05: el anticipo pagado (' + cotizacion.anticipoPagado.toFixed(2) +
        ') no puede exceder el costo total (' + cotizacion.costoTotal.toFixed(2) + ').'
      );
    }

    if (cotizacion.requiereAnticipo &&
        cotizacion.anticipoPagado + TOLERANCIA < cotizacion.anticipoMinimo) {
      errores.push(
        'RN-05: el costo total supera $' + UMBRAL_ANTICIPO.toFixed(2) +
        '; se requiere un anticipo mínimo del 30% ($' +
        cotizacion.anticipoMinimo.toFixed(2) + '). Capturado: $' +
        cotizacion.anticipoPagado.toFixed(2) + '.'
      );
    }

    return errores;
  }

  // =========================================================================
  // VALIDACIÓN DE RECEPCIÓN + INTEGRACIÓN SEGURA CON MÓDULO 3
  // =========================================================================

  /** La recepción completa se distingue del registro rápido del Cotizador. */
  function esRecepcionCompleta(orden) {
    return !!(orden && (
      orden.origenRegistro === 'recepcion' ||
      orden.recepcionCompleta === true
    ));
  }

  /** Detecta "Recepción a Domicilio" por código, nombre o tipo de recepción. */
  function esServicioDomicilio(orden) {
    if (!orden || typeof orden !== 'object') {
      return false;
    }

    var codigo = quitarAcentos(getCodigoServicio(orden)).toLowerCase();
    var nombreServicio = orden.servicioNombre || (orden.servicio && orden.servicio.nombre);
    var nombre = quitarAcentos(texto(nombreServicio)).toLowerCase();
    var tipo = quitarAcentos(texto(orden.tipoRecepcion)).toLowerCase();

    return codigo.indexOf('domicilio') !== -1 ||
      nombre.indexOf('domicilio') !== -1 ||
      tipo.indexOf('domicilio') !== -1;
  }

  function revisarIntegraciones(orden, advertencias) {
    var cameraDisponible = !!(global.TechFixCamara || global.CameraHelper);
    var geoDisponible = !!(global.TechFixGeo || global.GeoHelper);
    var fotos = getFotos(orden);
    var coordenadas = orden && (orden.coordenadasIngreso || orden.coordenadasAtencion);

    if (!cameraDisponible) {
      advertencias.push(
        'TechFixCamara no está disponible; la evidencia fotográfica no se pudo verificar.'
      );
    } else if (fotos.length === 0 && !esRecepcionCompleta(orden)) {
      advertencias.push(
        'TechFixCamara está disponible, pero el registro rápido no incluye fotos de evidencia inicial.'
      );
    }

    if (!geoDisponible) {
      advertencias.push(
        'TechFixGeo no está disponible; la validación de coordenadas se omite sin bloquear la orden.'
      );
    } else if (!coordenadas && !esServicioDomicilio(orden)) {
      advertencias.push(
        'TechFixGeo está disponible, pero la orden no incluye coordenadas de ingreso.'
      );
    }

    return {
      cameraDisponible: cameraDisponible,
      geoDisponible: geoDisponible,
      fotos: fotos.length,
      coordenadas: coordenadas ? true : false
    };
  }

  /**
   * RN-01 / RN-02: en recepción completa exige 1..3 fotos capturadas en vivo
   * con TechFixCamara, JPEG a 800 px y calidad 0.7. El registro rápido del
   * Cotizador queda fuera de esta validación para no romper ese flujo.
   */
  function validarFotosRecepcion(orden) {
    var errores = [];

    if (!esRecepcionCompleta(orden)) {
      return errores;
    }

    var fotos = getFotos(orden);

    if (fotos.length < MIN_FOTOS_RECEPCION) {
      errores.push('RN-01: se requiere al menos 1 fotografía capturada en vivo.');
    }
    if (fotos.length > MAX_FOTOS_RECEPCION) {
      errores.push('RN-01: se permiten máximo 3 fotografías (frontal, trasera y detalle de daño).');
    }

    for (var i = 0; i < fotos.length; i += 1) {
      var foto = fotos[i];

      if (!foto || typeof foto !== 'object') {
        errores.push('RN-01: la foto ' + (i + 1) + ' no fue capturada con TechFixCamara.');
        continue;
      }

      if (texto(foto.origen) !== ORIGEN_FOTO) {
        errores.push('RN-01: la foto ' + (i + 1) + ' debe provenir de TechFixCamara.');
      }

      var base64 = texto(foto.base64);
      if (!base64 && typeof foto.dataUrl === 'string') {
        base64 = texto(foto.dataUrl.split(',')[1]);
      }
      if (!base64) {
        errores.push('RN-01: la foto ' + (i + 1) + ' no tiene contenido base64.');
      }

      if (foto.mimeType && foto.mimeType !== 'image/jpeg') {
        errores.push('RN-02: la foto ' + (i + 1) + ' debe ser image/jpeg.');
      }

      var ancho = aNumero(foto.ancho, NaN);
      if (isFinite(ancho) && ancho > ANCHO_MAX_FOTO) {
        errores.push('RN-02: la foto ' + (i + 1) + ' supera el ancho máximo de 800 px.');
      }

      var calidad = aNumero(foto.calidad, NaN);
      if (isFinite(calidad) && Math.abs(calidad - CALIDAD_JPEG) > TOLERANCIA) {
        errores.push('RN-02: la foto ' + (i + 1) + ' debe comprimirse con calidad 0.7.');
      }
    }

    return errores;
  }

  /**
   * RN-03: valida la visita cuando el servicio es "Recepción a Domicilio".
   * Recalcula con TechFixGeo cuando hay coordenadas crudas; respeta el
   * resultado de visita-helper.js y exige nota o Plan B según el caso.
   *
   * @returns {Promise<{errores:Array,validacion:object|null}>}
   */
  function validarVisitaRN03(orden) {
    if (!esServicioDomicilio(orden)) {
      return Promise.resolve({ errores: [], validacion: null });
    }

    var resultado = orden.validacionVisita || orden.visita || {};
    var errores = [];
    var precision = aNumero(resultado.precisionMetros, NaN);
    var planB = resultado.planB || null;
    var calle = texto(resultado.calle || (planB && planB.calle));
    var colonia = texto(resultado.colonia || (planB && planB.colonia));
    var referencia = texto(resultado.referencia || (planB && planB.referencia));
    var requierePlanB = !resultado.latitud || !resultado.longitud ||
      resultado.estatus === 'FALLO_GEOLOCALIZACION' ||
      resultado.requierePlanB === true ||
      resultado.modo === 'plan_b' ||
      (isFinite(precision) && precision > 50);

    var validacion = {
      esDomicilio: true,
      estatus: texto(resultado.estatus) || null,
      latitud: aNumero(resultado.latitud, null),
      longitud: aNumero(resultado.longitud, null),
      precisionMetros: isFinite(precision) ? precision : null,
      distanciaMetros: aNumero(resultado.distanciaMetros, null),
      ubicacion_discrepante: resultado.ubicacion_discrepante === true,
      requiereNotaAclaratoria: resultado.requiereNotaAclaratoria === true,
      notaAclaratoria: texto(resultado.notaAclaratoria) || null,
      planB: null,
      observacion: texto(resultado.observacion) || null
    };

    return Promise.resolve()
      .then(function () {
        if (requierePlanB) {
          if (!calle || !colonia) {
            errores.push(
              'RN-03: la visita a domicilio falló o no es confiable; captura el Plan B con calle y colonia.'
            );
          } else {
            validacion.planB = { calle: calle, colonia: colonia, referencia: referencia };
            validacion.estatus = 'REFERENCIA_MANUAL';
          }
          return null;
        }

        var posicion = {
          latitud: aNumero(resultado.latitud, NaN),
          longitud: aNumero(resultado.longitud, NaN),
          precisionMetros: precision,
          timestamp: resultado.timestamp || Date.now()
        };
        var cliente = {
          idCliente: (resultado.cliente && resultado.cliente.idCliente) || null,
          nombre: (resultado.cliente && resultado.cliente.nombre) || null,
          latitudDomicilio: aNumero(
            resultado.latitudDomicilio ||
            (orden.cliente && orden.cliente.latitudDomicilio), NaN),
          longitudDomicilio: aNumero(
            resultado.longitudDomicilio ||
            (orden.cliente && orden.cliente.longitudDomicilio), NaN)
        };

        if (!isFinite(posicion.latitud) || !isFinite(posicion.longitud) ||
            !isFinite(cliente.latitudDomicilio) || !isFinite(cliente.longitudDomicilio)) {
          errores.push('RN-03: faltan coordenadas de la visita o del domicilio del cliente.');
          return null;
        }

        return invocarSeguro(
          global.TechFixGeo,
          'validarVisitaDomiciliaria',
          [posicion, cliente],
          null
        );
      })
      .then(function (calculada) {
        if (calculada) {
          validacion.estatus = calculada.estatus;
          validacion.precisionMetros = calculada.precisionMetros;
          validacion.distanciaMetros = calculada.distanciaMetros;
          validacion.ubicacion_discrepante = calculada.ubicacion_discrepante === true;
          validacion.requiereNotaAclaratoria = calculada.requiereNotaAclaratoria === true;
          validacion.observacion = calculada.observacion || validacion.observacion;
          validacion.coordenadas = {
            latitud: calculada.latitud,
            longitud: calculada.longitud,
            precisionMetros: calculada.precisionMetros,
            timestamp: calculada.timestamp
          };
        }

        if (validacion.requiereNotaAclaratoria && !validacion.notaAclaratoria) {
          errores.push(
            'RN-03: ubicación discrepante (> 200 m con precisión <= 50 m). La nota aclaratoria es obligatoria.'
          );
        }

        return { errores: errores, validacion: validacion };
      })
      .catch(function (error) {
        errores.push('RN-03: no se pudo validar la visita (' +
          (error && error.message ? error.message : String(error)) + ').');
        return { errores: errores, validacion: validacion };
      });
  }

  function normalizarOrdenParaGuardar(orden, garantia, cotizacion, validacionVisita) {
    var copia = clonar(orden) || {};
    var numeroSerie = getNumeroSerie(orden);
    var cliente = getClienteNombre(orden);
    var falla = getFalla(orden);
    var ahora = new Date().toISOString();

    copia.folioOrden = texto(orden.folioOrden);
    copia.numeroSerie = numeroSerie;
    copia.equipo = Object.assign({}, orden.equipo || {}, {
      numeroSerie: numeroSerie,
      fotosEvidenciaBase64: getFotos(orden),
      accesoriosRecibidos: (orden.equipo && orden.equipo.accesoriosRecibidos) || [],
      condicionEstetica: (orden.equipo && orden.equipo.condicionEstetica) || ''
    });
    copia.cliente = Object.assign({}, orden.cliente || {}, {
      nombre: cliente
    });
    copia.clienteNombre = cliente;
    copia.fallaReportada = falla;
    copia.estatusReparacion = normalizarEstatus(orden.estatusReparacion || 'recibido');
    copia.fotosEvidenciaBase64 = getFotos(orden);
    copia.coordenadasIngreso = (validacionVisita && validacionVisita.coordenadas) ||
      orden.coordenadasIngreso || orden.coordenadasAtencion || null;
    copia.origenRegistro = texto(orden.origenRegistro) ||
      (esRecepcionCompleta(orden) ? 'recepcion' : 'rapido');
    copia.tipoRecepcion = esServicioDomicilio(orden) ? 'domicilio' : 'taller';
    copia.validacionVisita = validacionVisita || null;
    copia.accesoriosRecibidos = (orden.equipo && orden.equipo.accesoriosRecibidos) ||
      orden.accesoriosRecibidos || [];
    copia.condicionEstetica = (orden.equipo && orden.equipo.condicionEstetica) ||
      orden.condicionEstetica || '';
    copia.esGarantia = garantia && garantia.esGarantia === true;
    copia.garantia = clonar(garantia);
    copia.fechaRegistroLocal = orden.fechaRegistroLocal || ahora;
    copia.fechaActualizacion = ahora;
    copia.pruebaFuncionalSalida = orden.pruebaFuncionalSalida === true;

    if (cotizacion) {
      copia.codigoServicio = cotizacion.codigoServicio;
      copia.servicioNombre = cotizacion.nombreServicio;
      copia.tarifaManoObraBase = cotizacion.tarifaManoObraBase;
      copia.costoManoObra = cotizacion.costoManoObra;
      copia.costoRefaccionBase = cotizacion.costoRefaccionBase;
      copia.costoTotal = cotizacion.costoTotal;
      copia.requiereAnticipo = cotizacion.requiereAnticipo;
      copia.anticipoMinimo = cotizacion.anticipoMinimo;
      copia.anticipoPagado = cotizacion.anticipoPagado;
      copia.saldoPendiente = cotizacion.saldoPendiente;
      copia.cotizacion = clonar(cotizacion);
    }

    return copia;
  }

  /**
   * Valida la recepción: RN-01/RN-02 en recepción completa, RN-03 en domicilio,
   * RN-04/RN-05 en cotización y RN-06/RN-07 en el ciclo de estatus.
   *
   * @param {object} orden
   * @returns {Promise<{valida:boolean,errores:Array,advertencias:Array,garantia:object,cotizacion:object|null,integraciones:object,validacionVisita:object|null,orden:object}>}
   */
  function validarOrden(orden) {
    return Promise.resolve().then(function () {
      if (!orden || typeof orden !== 'object') {
        return {
          valida: false,
          errores: ['La orden es inválida o está vacía.'],
          advertencias: [],
          garantia: { esGarantia: false },
          cotizacion: null,
          integraciones: { cameraDisponible: false, geoDisponible: false, fotos: 0, coordenadas: false },
          orden: null
        };
      }

      var errores = [];
      var advertencias = [];
      var folio = texto(orden.folioOrden);
      var numeroSerie = getNumeroSerie(orden);
      var cliente = getClienteNombre(orden);
      var falla = getFalla(orden);
      var codigoServicio = getCodigoServicio(orden);

      if (!folio) {
        errores.push('El folioOrden es obligatorio.');
      }

      if (!numeroSerie) {
        errores.push('El número de serie del equipo es obligatorio.');
      }

      if (!cliente) {
        errores.push('El nombre del cliente es obligatorio.');
      }

      if (!falla) {
        errores.push('La falla reportada es obligatoria.');
      }

      if (!codigoServicio) {
        errores.push('Debes seleccionar un servicio de catalogo_servicios.');
      }

      var integraciones = revisarIntegraciones(orden, advertencias);
      errores = errores.concat(validarFotosRecepcion(orden));
      var garantia = {
        esGarantia: false,
        diasTranscurridos: null,
        costoManoObra: null,
        registroPrevio: null,
        folioPrevio: null,
        fechaEntregaPrevia: null
      };
      var cotizacion = null;
      var validacionVisita = null;

      return detectarGarantia(numeroSerie).then(function (resultadoGarantia) {
        garantia = resultadoGarantia;

        if (!codigoServicio) {
          return null;
        }

        return calcularCotizacion({
          numeroSerie: numeroSerie,
          codigoServicio: codigoServicio,
          esGarantia: garantia.esGarantia,
          anticipoPagado: orden.anticipoPagado
        }).catch(function (error) {
          errores.push(error.message || String(error));
          return null;
        });
      }).then(function (resultadoCotizacion) {
        cotizacion = resultadoCotizacion;

        if (cotizacion) {
          errores = errores.concat(validarAnticipo(cotizacion));
        }

        return validarVisitaRN03(orden);
      }).then(function (visita) {
        validacionVisita = visita.validacion;
        errores = errores.concat(visita.errores);

        return {
          valida: errores.length === 0,
          errores: errores,
          advertencias: advertencias,
          garantia: garantia,
          cotizacion: cotizacion,
          integraciones: integraciones,
          validacionVisita: validacionVisita,
          orden: normalizarOrdenParaGuardar(orden, garantia, cotizacion, validacionVisita)
        };
      });
    });
  }

  /**
   * Valida y persiste una orden nueva con DBHelper.guardarNuevaOrden.
   * Rechaza si RN-04/RN-05 o los campos obligatorios no se cumplen.
   */
  function registrarOrden(orden) {
    return validarOrden(orden).then(function (resultado) {
      if (!resultado.valida) {
        var error = new Error(
          'La orden no cumple las reglas de negocio: ' + resultado.errores.join(' | ')
        );
        error.detalle = resultado;
        throw error;
      }

      var db = obtenerDB();

      return Promise.resolve(db.guardarNuevaOrden(resultado.orden)).then(function (respuesta) {
        return {
          ok: true,
          folioOrden: (respuesta && respuesta.folioOrden) || resultado.orden.folioOrden,
          orden: resultado.orden,
          garantia: resultado.garantia,
          cotizacion: resultado.cotizacion,
          integraciones: resultado.integraciones,
          advertencias: resultado.advertencias
        };
      });
    });
  }

  // =========================================================================
  // RN-06: BLOQUEO DE ENTREGA Y PAGO DE LIQUIDACIÓN
  // =========================================================================

  function obtenerSaldoPendiente(orden) {
    if (!orden || typeof orden !== 'object') {
      return 0;
    }

    if (orden.saldoPendiente !== undefined && orden.saldoPendiente !== null &&
        orden.saldoPendiente !== '') {
      return redondear2(Math.max(0, aNumero(orden.saldoPendiente, 0)));
    }

    var total = aNumero(orden.costoTotal, 0);
    var anticipo = aNumero(orden.anticipoPagado, 0);

    return redondear2(Math.max(0, total - anticipo));
  }

  function pruebaFuncionalConfirmada(orden, opciones) {
    opciones = opciones || {};

    return opciones.pruebaFuncionalSalida === true ||
      opciones.pruebaFuncional === true ||
      opciones.confirmarPruebaFuncional === true ||
      (orden && orden.pruebaFuncionalSalida === true);
  }

  /**
   * Evalúa si una orden puede marcarse como entregada.
   * @returns {{permitido:boolean,motivos:Array<string>,saldoPendiente:number,saldoDespuesLiquidacion:number,pruebaFuncional:boolean,montoLiquidacion:number}}
   */
  function evaluarEntrega(orden, opciones) {
    opciones = opciones || {};

    var saldo = obtenerSaldoPendiente(orden);
    var monto = redondear2(Math.max(0, aNumero(opciones.montoLiquidacion, 0)));
    var saldoDespues = redondear2(Math.max(0, saldo - monto));
    var prueba = pruebaFuncionalConfirmada(orden, opciones);
    var motivos = [];

    if (monto > saldo + TOLERANCIA) {
      motivos.push(
        'RN-06: el pago de liquidación ($' + monto.toFixed(2) +
        ') excede el saldo pendiente ($' + saldo.toFixed(2) + ').'
      );
    }

    if (saldoDespues > TOLERANCIA) {
      motivos.push(
        'RN-06: no se puede entregar la orden con saldo pendiente de $' +
        saldoDespues.toFixed(2) + '. Registra el pago de liquidación.'
      );
    }

    if (!prueba) {
      motivos.push(
        'RN-06: debes confirmar la prueba funcional de salida antes de entregar el equipo.'
      );
    }

    return {
      permitido: motivos.length === 0,
      motivos: motivos,
      saldoPendiente: saldo,
      saldoDespuesLiquidacion: saldoDespues,
      pruebaFuncional: prueba,
      montoLiquidacion: monto
    };
  }

  function entradaBitacoraPago(orden, monto, metodoPago, referencia) {
    return {
      folioOrden: texto(orden.folioOrden),
      numeroSerie: getNumeroSerie(orden),
      estatusReparacion: normalizarEstatus(orden.estatusReparacion || 'recibido'),
      idTecnico: orden.idTecnicoAsignado || null,
      observacion: 'Pago de liquidación registrado: $' + monto.toFixed(2) +
        ' (' + texto(metodoPago || 'efectivo') + ')' +
        (referencia ? ' ref. ' + texto(referencia) : ''),
      fechaRegistro: new Date().toISOString()
    };
  }

  /**
   * Registra un pago de liquidación sin tocar la evidencia de recepción.
   * @returns {Promise<object>} orden actualizada
   */
  function registrarPagoLiquidacion(folioOrden, monto, metodoPago, referencia) {
    var db = obtenerDB();
    var folio = texto(folioOrden);
    var montoNumero = redondear2(aNumero(monto, 0));

    if (!folio) {
      return Promise.reject(new Error('folioOrden es obligatorio.'));
    }

    if (!(montoNumero > 0)) {
      return Promise.reject(new Error('El monto de liquidación debe ser mayor a cero.'));
    }

    return Promise.resolve(db.obtenerOrdenPorFolio(folio)).then(function (orden) {
      if (!orden) {
        throw new Error('No existe la orden ' + folio + '.');
      }

      var saldo = obtenerSaldoPendiente(orden);

      if (montoNumero > saldo + TOLERANCIA) {
        throw new Error(
          'El pago ($' + montoNumero.toFixed(2) +
          ') excede el saldo pendiente ($' + saldo.toFixed(2) + ').'
        );
      }

      var ahora = new Date().toISOString();
      var pagos = Array.isArray(orden.pagos) ? orden.pagos.slice() : [];
      var anticipoPagado = redondear2(aNumero(orden.anticipoPagado, 0) + montoNumero);

      pagos.push({
        tipo: 'liquidacion',
        monto: montoNumero,
        metodoPago: texto(metodoPago) || 'efectivo',
        referencia: referencia ? texto(referencia) : null,
        fecha: ahora
      });

      var actualizada = Object.assign({}, orden, {
        anticipoPagado: anticipoPagado,
        totalPagado: redondear2(aNumero(orden.totalPagado, 0) + montoNumero),
        saldoPendiente: redondear2(Math.max(0, saldo - montoNumero)),
        pagos: pagos,
        fechaActualizacion: ahora
      });

      // RN-07: los datos de recepción original se conservan intactos.
      if (orden.recepcionOriginal) {
        actualizada.recepcionOriginal = clonar(orden.recepcionOriginal);
      }

      return Promise.resolve(db.guardarRegistro(nombreStoreOutbox(), actualizada))
        .then(function () {
          return invocarSeguro(db, 'guardarEntradaBitacora', [
            entradaBitacoraPago(orden, montoNumero, metodoPago, referencia)
          ], null);
        })
        .then(function () {
          return actualizada;
        });
    });
  }

  function persistirPruebaFuncional(folioOrden, opciones) {
    var db = obtenerDB();
    opciones = opciones || {};

    return Promise.resolve(db.obtenerOrdenPorFolio(folioOrden)).then(function (orden) {
      if (!orden) {
        throw new Error('No existe la orden ' + folioOrden + '.');
      }

      var ahora = new Date().toISOString();
      var actualizada = Object.assign({}, orden, {
        pruebaFuncionalSalida: true,
        fechaPruebaFuncional: orden.fechaPruebaFuncional || ahora,
        fechaEntrega: orden.fechaEntrega || ahora,
        entregadoPor: texto(opciones.idTecnico) ||
          orden.entregadoPor || orden.idTecnicoAsignado || null,
        observacionEntrega: texto(opciones.observacion) ||
          orden.observacionEntrega || null,
        fechaActualizacion: ahora
      });

      // RN-07: se conserva el snapshot de recepción sin sobrescribirlo.
      if (orden.recepcionOriginal) {
        actualizada.recepcionOriginal = clonar(orden.recepcionOriginal);
      }

      return Promise.resolve(db.guardarRegistro(nombreStoreOutbox(), actualizada))
        .then(function () {
          return actualizada;
        });
    });
  }

  /**
   * Cambia el estatus de reparación aplicando RN-06 y RN-07.
   *
   * @param {string} folioOrden
   * @param {string} nuevoEstatus
   * @param {object} opciones {observacion,idTecnico,pruebaFuncionalSalida,montoLiquidacion,metodoPago,referenciaPago,datosRecepcion}
   */
  function cambiarEstatusOrden(folioOrden, nuevoEstatus, opciones) {
    var db = obtenerDB();
    var folio = texto(folioOrden);
    var estatus = normalizarEstatus(nuevoEstatus);
    opciones = opciones || {};

    if (!folio) {
      return Promise.reject(new Error('folioOrden es obligatorio.'));
    }

    if (ESTATUS_REPARACION.indexOf(estatus) === -1) {
      return Promise.reject(new Error('Estatus de reparación inválido: ' + nuevoEstatus));
    }

    return Promise.resolve(db.obtenerOrdenPorFolio(folio)).then(function (orden) {
      if (!orden) {
        throw new Error('No existe la orden ' + folio + '.');
      }

      if (opciones.datosRecepcion) {
        var edicion = verificarEdicionRecepcion(orden, opciones.datosRecepcion);

        if (!edicion.permitido) {
          throw new Error('RN-07: ' + edicion.mensaje);
        }
      }

      if (estatus !== 'entregado') {
        return Promise.resolve(db.actualizarEstatusOrden(
          folio,
          estatus,
          opciones.observacion,
          opciones.idTecnico
        )).then(function (respuesta) {
          return Object.assign({}, respuesta, {
            estatusReparacion: estatus,
            evaluacionEntrega: null
          });
        });
      }

      var evaluacion = evaluarEntrega(orden, opciones);

      if (!evaluacion.permitido) {
        throw new Error(evaluacion.motivos.join(' '));
      }

      var pasos = Promise.resolve();

      if (evaluacion.montoLiquidacion > 0) {
        pasos = pasos.then(function () {
          return registrarPagoLiquidacion(
            folio,
            evaluacion.montoLiquidacion,
            opciones.metodoPago,
            opciones.referenciaPago
          );
        });
      }

      return pasos.then(function () {
        return persistirPruebaFuncional(folio, opciones);
      }).then(function () {
        // RN-07: la transición se encola mediante DBHelper, sin tocar evidencia.
        return db.actualizarEstatusOrden(
          folio,
          estatus,
          opciones.observacion || 'Entrega registrada con prueba funcional de salida',
          opciones.idTecnico
        );
      }).then(function (respuesta) {
        return Object.assign({}, respuesta, {
          estatusReparacion: estatus,
          evaluacionEntrega: evaluacion
        });
      });
    });
  }

  // =========================================================================
  // RN-07: INTEGRIDAD DE ÓRDENES SINCRONIZADAS
  // =========================================================================

  function obtenerCamposRecepcionBloqueados(orden) {
    if (!estaSincronizada(orden)) {
      return [];
    }

    return CAMPOS_RECEPCION_BLOQUEADOS.slice();
  }

  /**
   * Verifica si un cambio intenta modificar evidencia original de una orden
   * ya sincronizada.
   */
  function verificarEdicionRecepcion(orden, cambios) {
    var bloqueados = obtenerCamposRecepcionBloqueados(orden);

    if (bloqueados.length === 0) {
      return {
        permitido: true,
        camposBloqueados: [],
        mensaje: ''
      };
    }

    if (!cambios || typeof cambios !== 'object') {
      return {
        permitido: true,
        camposBloqueados: bloqueados,
        mensaje: ''
      };
    }

    var intentos = [];

    for (var i = 0; i < CAMPOS_RECEPCION_BLOQUEADOS.length; i++) {
      if (tieneRuta(cambios, CAMPOS_RECEPCION_BLOQUEADOS[i])) {
        intentos.push(CAMPOS_RECEPCION_BLOQUEADOS[i]);
      }
    }

    return {
      permitido: intentos.length === 0,
      camposBloqueados: bloqueados,
      camposIntentados: intentos,
      mensaje: intentos.length === 0
        ? ''
        : 'la orden está sincronizada y los datos originales de recepción no pueden editarse. Campos bloqueados: ' +
          intentos.join(', ') + '.'
    };
  }

  /**
   * Edita datos de recepción sólo si la orden no está sincronizada.
   * Nunca sobrescribe `recepcionOriginal`.
   */
  function actualizarDatosRecepcion(folioOrden, cambios) {
    var db = obtenerDB();
    var folio = texto(folioOrden);

    if (!folio) {
      return Promise.reject(new Error('folioOrden es obligatorio.'));
    }

    return Promise.resolve(db.obtenerOrdenPorFolio(folio)).then(function (orden) {
      if (!orden) {
        throw new Error('No existe la orden ' + folio + '.');
      }

      var verificacion = verificarEdicionRecepcion(orden, cambios);

      if (!verificacion.permitido) {
        throw new Error('RN-07: ' + verificacion.mensaje);
      }

      var permitidos = clonar(cambios) || {};
      delete permitidos.recepcionOriginal;
      delete permitidos.estado;
      delete permitidos.estadoSincronizacion;
      delete permitidos.tipoOperacion;

      var actualizada = Object.assign({}, orden, permitidos);

      if (cambios && cambios.equipo) {
        actualizada.equipo = Object.assign({}, orden.equipo || {}, cambios.equipo);
      }

      if (orden.recepcionOriginal) {
        actualizada.recepcionOriginal = clonar(orden.recepcionOriginal);
      }

      actualizada.fechaActualizacion = new Date().toISOString();

      return Promise.resolve(db.guardarRegistro(nombreStoreOutbox(), actualizada))
        .then(function () {
          return actualizada;
        });
    });
  }

  // =========================================================================
  // MÉTRICAS DEL PANEL DE TALLER
  // =========================================================================

  function limpiarEtiquetaFalla(valor) {
    return texto(valor).replace(/\s+/g, ' ');
  }

  function calcularMetricas(ordenes, bitacora) {
    ordenes = Array.isArray(ordenes) ? ordenes : [];
    bitacora = Array.isArray(bitacora) ? bitacora : [];

    var porEstatus = {};
    var i;

    for (i = 0; i < ESTATUS_REPARACION.length; i++) {
      porEstatus[ESTATUS_REPARACION[i]] = 0;
    }

    var entregasBitacora = {};

    for (i = 0; i < bitacora.length; i++) {
      var entrada = bitacora[i];

      if (normalizarEstatus(entrada.estatusReparacion) !== 'entregado') {
        continue;
      }

      var fechaEntrada = parseFecha(entrada.fechaRegistro);
      var folioEntrada = texto(entrada.folioOrden);

      if (fechaEntrada !== null && folioEntrada) {
        if (!entregasBitacora[folioEntrada] || fechaEntrada > entregasBitacora[folioEntrada]) {
          entregasBitacora[folioEntrada] = fechaEntrada;
        }
      }
    }

    var pendientesSincronizar = 0;
    var sincronizadas = 0;
    var rechazadas = 0;
    var entregadas = 0;
    var garantias = 0;
    var totalCotizado = 0;
    var totalAnticipos = 0;
    var totalSaldoPendiente = 0;
    var tiemposHoras = [];
    var fallas = {};
    var totalFallas = 0;

    for (i = 0; i < ordenes.length; i++) {
      var orden = ordenes[i];
      var estatus = normalizarEstatus(orden.estatusReparacion || 'recibido');

      if (!Object.prototype.hasOwnProperty.call(porEstatus, estatus)) {
        porEstatus[estatus] = 0;
      }

      porEstatus[estatus] += 1;

      var estadoSync = orden.estadoSincronizacion || orden.estado || ESTADOS_SYNC.PENDIENTE;

      if (estadoSync === ESTADOS_SYNC.PENDIENTE) {
        pendientesSincronizar += 1;
      } else if (estadoSync === ESTADOS_SYNC.SINCRONIZADO) {
        sincronizadas += 1;
      } else if (estadoSync === ESTADOS_SYNC.RECHAZADO) {
        rechazadas += 1;
      }

      if (orden.esGarantia === true) {
        garantias += 1;
      }

      totalCotizado += aNumero(orden.costoTotal, 0);
      totalAnticipos += aNumero(orden.anticipoPagado, 0);
      totalSaldoPendiente += obtenerSaldoPendiente(orden);

      if (estatus === 'entregado') {
        entregadas += 1;

        var inicio = fechaRecepcionOrden(orden);
        var fin = parseFecha(orden.fechaEntrega);

        if (fin === null && orden.folioOrden && entregasBitacora[texto(orden.folioOrden)]) {
          fin = entregasBitacora[texto(orden.folioOrden)];
        }

        if (fin === null) {
          fin = parseFecha(orden.fechaActualizacion);
        }

        if (inicio !== null && fin !== null && fin >= inicio) {
          tiemposHoras.push((fin - inicio) / (60 * 60 * 1000));
        }
      }

      var falla = limpiarEtiquetaFalla(getFalla(orden));

      if (falla) {
        var claveFalla = falla.toLowerCase();

        if (!fallas[claveFalla]) {
          fallas[claveFalla] = {
            falla: falla,
            total: 0
          };
        }

        fallas[claveFalla].total += 1;
        totalFallas += 1;
      }
    }

    var rankingFallas = Object.keys(fallas).map(function (clave) {
      return fallas[clave];
    }).sort(function (a, b) {
      if (b.total !== a.total) {
        return b.total - a.total;
      }

      return a.falla.localeCompare(b.falla);
    });

    for (i = 0; i < rankingFallas.length; i++) {
      rankingFallas[i].porcentaje = totalFallas > 0
        ? redondear2((rankingFallas[i].total / totalFallas) * 100)
        : 0;
    }

    var sumaTiempos = 0;

    for (i = 0; i < tiemposHoras.length; i++) {
      sumaTiempos += tiemposHoras[i];
    }

    var promedioHoras = tiemposHoras.length > 0
      ? redondear2(sumaTiempos / tiemposHoras.length)
      : 0;

    return {
      totalOrdenes: ordenes.length,
      porEstatus: porEstatus,
      entregadas: entregadas,
      enTaller: ordenes.length - entregadas,
      pendientesSincronizar: pendientesSincronizar,
      sincronizadas: sincronizadas,
      rechazadas: rechazadas,
      garantias: garantias,
      tiempoPromedioAtencionHoras: promedioHoras,
      muestrasTiempo: tiemposHoras.length,
      rankingFallas: rankingFallas,
      totalFallas: totalFallas,
      totalCotizado: redondear2(totalCotizado),
      totalAnticipos: redondear2(totalAnticipos),
      totalSaldoPendiente: redondear2(totalSaldoPendiente),
      generadoEn: new Date().toISOString()
    };
  }

  function obtenerMetricasTaller() {
    var db = obtenerDB();

    if (typeof db.obtenerTodasLasOrdenes !== 'function') {
      return Promise.reject(new Error('DBHelper no expone obtenerTodasLasOrdenes.'));
    }

    var bitacoraPromise = invocarSeguro(
      db,
      'obtenerTodos',
      [nombreStoreBitacora()],
      []
    );

    return Promise.all([
      Promise.resolve(db.obtenerTodasLasOrdenes()),
      bitacoraPromise
    ]).then(function (resultados) {
      return calcularMetricas(resultados[0], resultados[1]);
    });
  }

  // =========================================================================
  // CATÁLOGO (LECTURA Y SEMILLA DEMO)
  // =========================================================================

  function obtenerCatalogo() {
    var db = obtenerDB();
    return Promise.resolve(db.obtenerCatalogoServicios());
  }

  function sembrarCatalogoDemo() {
    var db = obtenerDB();

    return obtenerCatalogo().then(function (catalogo) {
      var actuales = Array.isArray(catalogo) ? catalogo : [];
      var codigos = {};

      for (var i = 0; i < actuales.length; i++) {
        codigos[texto(actuales[i].codigoServicio).toLowerCase()] = true;
      }

      var nuevos = [];

      for (var j = 0; j < CATALOGO_DEMO.length; j++) {
        var codigo = texto(CATALOGO_DEMO[j].codigoServicio).toLowerCase();

        if (!codigos[codigo]) {
          nuevos.push(clonar(CATALOGO_DEMO[j]));
          codigos[codigo] = true;
        }
      }

      if (nuevos.length === 0) {
        return {
          insertados: 0,
          existentes: actuales.length,
          total: actuales.length,
          catalogo: actuales
        };
      }

      return Promise.resolve(db.guardarCatalogoServicios(nuevos)).then(function () {
        return {
          insertados: nuevos.length,
          existentes: actuales.length,
          total: actuales.length + nuevos.length,
          catalogo: actuales.concat(nuevos)
        };
      });
    });
  }

  // =========================================================================
  // EXPOSICIÓN GLOBAL
  // =========================================================================

  var api = {
    REGLAS: {
      DIAS_GARANTIA: DIAS_GARANTIA,
      UMBRAL_ANTICIPO: UMBRAL_ANTICIPO,
      PORCENTAJE_ANTICIPO: PORCENTAJE_ANTICIPO,
      TOLERANCIA: TOLERANCIA,
      MIN_FOTOS_RECEPCION: MIN_FOTOS_RECEPCION,
      MAX_FOTOS_RECEPCION: MAX_FOTOS_RECEPCION,
      ANCHO_MAX_FOTO: ANCHO_MAX_FOTO,
      CALIDAD_JPEG: CALIDAD_JPEG,
      CODIGO_SERVICIO_DOMICILIO: CODIGO_SERVICIO_DOMICILIO,
      NOMBRE_SERVICIO_DOMICILIO: NOMBRE_SERVICIO_DOMICILIO
    },

    ESTATUS_REPARACION: ESTATUS_REPARACION,
    ESTADOS_SYNC: ESTADOS_SYNC,

    normalizarEstatus: normalizarEstatus,
    getNumeroSerie: getNumeroSerie,
    getClienteNombre: getClienteNombre,
    getFalla: getFalla,
    getCodigoServicio: getCodigoServicio,

    detectarGarantia: detectarGarantia,
    calcularCotizacion: calcularCotizacion,
    validarAnticipo: validarAnticipo,
    esRecepcionCompleta: esRecepcionCompleta,
    esServicioDomicilio: esServicioDomicilio,
    validarFotosRecepcion: validarFotosRecepcion,
    validarVisitaRN03: validarVisitaRN03,
    validarOrden: validarOrden,
    registrarOrden: registrarOrden,

    estaSincronizada: estaSincronizada,
    obtenerCamposRecepcionBloqueados: obtenerCamposRecepcionBloqueados,
    verificarEdicionRecepcion: verificarEdicionRecepcion,
    actualizarDatosRecepcion: actualizarDatosRecepcion,

    obtenerSaldoPendiente: obtenerSaldoPendiente,
    evaluarEntrega: evaluarEntrega,
    registrarPagoLiquidacion: registrarPagoLiquidacion,
    cambiarEstatusOrden: cambiarEstatusOrden,
    entregarOrden: cambiarEstatusOrden,

    obtenerCatalogo: obtenerCatalogo,
    sembrarCatalogoDemo: sembrarCatalogoDemo,

    calcularMetricas: calcularMetricas,
    obtenerMetricasTaller: obtenerMetricasTaller
  };

  global.BusinessLogic = api;
  global.TechFixBusiness = api;
})(typeof self !== 'undefined' ? self : window);
