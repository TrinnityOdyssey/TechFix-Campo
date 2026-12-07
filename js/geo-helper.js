/**
 * geo-helper.js - Módulo reutilizable de geolocalización en Vanilla JS (Integrante 3)
 *
 * Expone:
 *   - obtenerUbicacionActual(opciones)                 -> Promise<{latitud,longitud,precisionMetros,timestamp}>
 *   - consultarEstadoPermisoGeo()                       -> Promise<'granted'|'denied'|'prompt'>
 *   - traducirErrorGeolocalizacion(error)               -> string
 *   - calcularDistanciaMetros(lat1,lon1,lat2,lon2)      -> number
 *   - validarVisitaDomiciliaria(posicion, cliente, opciones) -> object (sin async)
 *   - configurarPrueba(config|null)                      -> activa/desactiva GPS simulado (SOLO pruebas)
 *
 * Reglas de visita domiciliaria:
 *   1. Se exige pre-permiso ético en la UI antes de invocar getCurrentPosition().
 *      Este módulo NUNCA pide permiso por sí solo.
 *   2. Distancia Haversine entre la posición obtenida y las coordenadas del
 *      domicilio del cliente (`latitudDomicilio`, `longitudDomicilio`).
 *   3. Si precisionMetros <= 50 Y distancia > 200 => ubicacion_discrepante = true
 *      y se exige nota aclaratoria antes de continuar.
 *   4. Si falla la geolocalización o se deniega el permiso, el caller activa
 *      el Plan B manual (calle / colonia / referencia).
 */
'use strict';

var RADIO_TIERRA_METROS = 6371000;
var RADIANES_POR_GRADO = Math.PI / 180;
var PRECISION_MAXIMA_PREDETERMINADA = 50;
var DISTANCIA_MAXIMA_PREDETERMINADA = 200;

// Configuración de pruebas: cuando está activa, obtenerUbicacionActual NO
// llama a navigator.geolocation. Se activa explícitamente desde la consola
// o desde un test; nunca se activa al cargar la app.
var configuracionPrueba = null;

function aNumero(valor) {
  var numero = Number(valor);
  return isFinite(numero) ? numero : NaN;
}

function esCoordenaValida(latitud, longitud) {
  return isFinite(latitud) && isFinite(longitud) &&
    latitud >= -90 && latitud <= 90 &&
    longitud >= -180 && longitud <= 180;
}

function traducirErrorGeolocalizacion(error) {
  switch (error.code) {
    case 1: // error.PERMISSION_DENIED
      return 'Permiso de ubicación denegado. Puedes ingresar tu zona manualmente.';
    case 2: // error.POSITION_UNAVAILABLE
      return 'No fue posible determinar tu ubicación (señal GPS o Wi-Fi no disponible).';
    case 3: // error.TIMEOUT
      return 'Se agotó el tiempo de espera intentando obtener las coordenadas.';
    default:
      return 'Ocurrió un error inesperado al consultar la ubicación.';
  }
}

/**
 * Configura una posición/error simulado para pruebas deterministas.
 * @param {object|null} config
 *   { posicion: {latitud,longitud,precisionMetros,timestamp}, latenciaMs, error: {code,message} }
 * @returns {object|null} estado de la simulación
 */
function configurarPrueba(config) {
  configuracionPrueba = null;

  if (!config || typeof config !== 'object') {
    return null;
  }

  var error = config.error || null;
  var posicion = null;

  if (!error) {
    var latitud = aNumero(config.posicion && config.posicion.latitud);
    var longitud = aNumero(config.posicion && config.posicion.longitud);
    var precision = aNumero(config.posicion && config.posicion.precisionMetros);

    if (!esCoordenaValida(latitud, longitud) || !isFinite(precision)) {
      throw new Error('configurarPrueba: la posición simulada requiere latitud, longitud y precisionMetros válidos.');
    }

    posicion = {
      latitud: latitud,
      longitud: longitud,
      precisionMetros: precision,
      timestamp: (config.posicion && config.posicion.timestamp) || Date.now()
    };
  }

  configuracionPrueba = {
    posicion: posicion,
    error: error ? { code: Number(error.code) || 2, message: error.message || '' } : null,
    latenciaMs: typeof config.latenciaMs === 'number' ? Math.max(0, config.latenciaMs) : 0
  };

  return { activo: true, modo: error ? 'error' : 'posicion' };
}

/**
 * Obtiene la ubicación actual. Respeta el contrato original (promesa, sin
 * async/await) y sólo invoca getCurrentPosition() cuando el caller ya mostró
 * el aviso de pre-permiso. En modo prueba devuelve la posición simulada.
 *
 * @returns {Promise<{latitud:number,longitud:number,precisionMetros:number,timestamp:number}>}
 */
function obtenerUbicacionActual(opcionesPersonalizadas) {
  var opciones = Object.assign(
    {
      enableHighAccuracy: true,
      timeout: 8000,
      maximumAge: 30000 // Acepta una lectura reciente de hasta 30 segundos
    },
    opcionesPersonalizadas
  );

  if (configuracionPrueba) {
    return new Promise(function (resolve, reject) {
      setTimeout(function () {
        if (configuracionPrueba.error) {
          var simulado = configuracionPrueba.error;
          reject(new Error(
            simulado.message || traducirErrorGeolocalizacion({ code: simulado.code })
          ));
          return;
        }

        resolve(Object.assign({}, configuracionPrueba.posicion));
      }, configuracionPrueba.latenciaMs);
    });
  }

  return new Promise(function (resolve, reject) {
    if (!('geolocation' in navigator)) {
      reject(new Error('Este navegador no soporta la API de Geolocalización.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      function (posicion) {
        resolve({
          latitud: posicion.coords.latitude,
          longitud: posicion.coords.longitude,
          precisionMetros: Math.round(posicion.coords.accuracy),
          timestamp: posicion.timestamp
        });
      },
      function (error) {
        reject(new Error(traducirErrorGeolocalizacion(error)));
      },
      opciones
    );
  });
}

function consultarEstadoPermisoGeo() {
  if (!navigator.permissions || !navigator.permissions.query) {
    return Promise.resolve('prompt');
  }

  try {
    return navigator.permissions.query({ name: 'geolocation' })
      .then(function (resultado) { return resultado.state; }) // 'granted', 'denied' o 'prompt'
      .catch(function () { return 'prompt'; });
  } catch (ignore) {
    return Promise.resolve('prompt');
  }
}

/**
 * Distancia en metros entre dos coordenadas (fórmula de Haversine).
 * @returns {number} metros redondeados a 2 decimales
 */
function calcularDistanciaMetros(latitudOrigen, longitudOrigen, latitudDestino, longitudDestino) {
  var lat1 = aNumero(latitudOrigen);
  var lon1 = aNumero(longitudOrigen);
  var lat2 = aNumero(latitudDestino);
  var lon2 = aNumero(longitudDestino);

  if (!esCoordenaValida(lat1, lon1) || !esCoordenaValida(lat2, lon2)) {
    throw new Error('Coordenadas inválidas para calcular la distancia.');
  }

  var latRad1 = lat1 * RADIANES_POR_GRADO;
  var latRad2 = lat2 * RADIANES_POR_GRADO;
  var deltaLat = (lat2 - lat1) * RADIANES_POR_GRADO;
  var deltaLon = (lon2 - lon1) * RADIANES_POR_GRADO;

  var senoLat = Math.sin(deltaLat / 2);
  var senoLon = Math.sin(deltaLon / 2);
  var a = senoLat * senoLat +
    Math.cos(latRad1) * Math.cos(latRad2) * senoLon * senoLon;
  var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return Math.round(RADIO_TIERRA_METROS * c * 100) / 100;
}

/**
 * Valida una visita domiciliaria contra las coordenadas del cliente.
 * Función síncrona y pura (lista para ser consumida desde la vista Recepción).
 *
 * @param {object} posicion  {latitud, longitud, precisionMetros, timestamp}
 * @param {object} cliente   {idCliente, nombre, latitudDomicilio, longitudDomicilio}
 * @param {object} [opciones] {precisionMaximaMetros=50, distanciaMaximaMetros=200}
 * @returns {object} resultado con `ubicacion_discrepante` y `requiereNotaAclaratoria`
 */
function validarVisitaDomiciliaria(posicion, cliente, opciones) {
  opciones = opciones || {};

  var precisionMaxima = typeof opciones.precisionMaximaMetros === 'number'
    ? opciones.precisionMaximaMetros : PRECISION_MAXIMA_PREDETERMINADA;
  var distanciaMaxima = typeof opciones.distanciaMaximaMetros === 'number'
    ? opciones.distanciaMaximaMetros : DISTANCIA_MAXIMA_PREDETERMINADA;

  var latitud = aNumero(posicion && posicion.latitud);
  var longitud = aNumero(posicion && posicion.longitud);
  var precision = aNumero(posicion && posicion.precisionMetros);
  var latitudDomicilio = aNumero(cliente && cliente.latitudDomicilio);
  var longitudDomicilio = aNumero(cliente && cliente.longitudDomicilio);

  if (!esCoordenaValida(latitud, longitud) ||
      !esCoordenaValida(latitudDomicilio, longitudDomicilio) ||
      !isFinite(precision)) {
    throw new Error('Faltan coordenadas válidas del domicilio o de la posición obtenida.');
  }

  var distanciaMetros = calcularDistanciaMetros(latitud, longitud, latitudDomicilio, longitudDomicilio);
  var precisionSuficiente = precision <= precisionMaxima;
  var dentroDelRadio = distanciaMetros <= distanciaMaxima;
  var discrepante = precisionSuficiente && !dentroDelRadio;

  var estatus;
  var observacion;

  if (!precisionSuficiente) {
    estatus = 'PRECISION_INSUFICIENTE';
    observacion = 'La precisión (' + precision + ' m) supera el umbral; no se puede confirmar la visita. Usa Plan B.';
  } else if (discrepante) {
    estatus = 'UBICACION_DISCREPANTE';
    observacion = 'Ubicación a ' + distanciaMetros + ' m del domicilio (límite ' + distanciaMaxima + ' m). Requiere nota aclaratoria.';
  } else {
    estatus = 'VISITA_CONFORME';
    observacion = 'Ubicación dentro del radio permitido (' + distanciaMetros + ' m).';
  }

  return {
    latitud: latitud,
    longitud: longitud,
    precisionMetros: precision,
    timestamp: (posicion && posicion.timestamp) || Date.now(),
    latitudDomicilio: latitudDomicilio,
    longitudDomicilio: longitudDomicilio,
    distanciaMetros: distanciaMetros,
    precisionSuficiente: precisionSuficiente,
    dentroDelRadio: dentroDelRadio,
    ubicacion_discrepante: discrepante,
    requiereNotaAclaratoria: discrepante,
    umbralPrecisionMetros: precisionMaxima,
    umbralDistanciaMetros: distanciaMaxima,
    estatus: estatus,
    observacion: observacion,
    cliente: {
      idCliente: (cliente && cliente.idCliente) || null,
      nombre: (cliente && cliente.nombre) || null
    }
  };
}

// API pública. Se conservan las firmas existentes y se añaden los helpers.
window.TechFixGeo = {
  obtenerUbicacionActual: obtenerUbicacionActual,
  consultarEstadoPermisoGeo: consultarEstadoPermisoGeo,
  traducirErrorGeolocalizacion: traducirErrorGeolocalizacion,
  calcularDistanciaMetros: calcularDistanciaMetros,
  validarVisitaDomiciliaria: validarVisitaDomiciliaria,
  configurarPrueba: configurarPrueba
};
