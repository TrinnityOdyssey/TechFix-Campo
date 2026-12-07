/**
 * TechFix Campo - Servidor simulado (Integrante 3)
 *
 * No existe backend real. Este módulo resuelve TODAS las peticiones de red
 * necesarias para probar el flujo offline -> online de extremo a extremo.
 *
 * Se carga en dos contextos:
 *   - Página:  <script src="./js/mock-server.js"></script>
 *   - Service Worker: importScripts('./js/mock-server.js')
 *
 * Cada contexto tiene su propia configuración (no comparten memoria). Para
 * configurar el SW, app.js envía el mensaje 'TECHFIX_CONFIG_MOCK'.
 *
 * Configuración (configurar/opciones):
 *   latenciaMs       number  Retardo simulado en ms (default 600).
 *   modo             string  'exito' | 'fallo_red' | 'rechazo' (default 'exito').
 *   tasaFallo        number  0..1; si modo='exito', fuerza 'fallo_red' al azar.
 *   rechazarFolios   array   Folios que el servidor rechaza (429/4xx simulado).
 *   rechazarTipos    array   Tipos de operación rechazados (CREAR_ORDEN, ...).
 *
 * Contrato de enviarOperacion(operacion) -> Promise:
 *   resolve -> { ok: true, idServidor, folioOrden, tipoOperacion, timestamp, simulado: true }
 *   reject  -> Error con `codigo`:
 *                'FALLO_RED'          -> DBHelper mantiene la orden 'pendiente' (reintento).
 *                'RECHAZADO_SERVIDOR' -> DBHelper marca la orden como 'rechazado'.
 */
(function (global) {
  'use strict';

  var CONFIGURACION_PREDETERMINADA = {
    latenciaMs: 600,
    modo: 'exito',
    tasaFallo: 0,
    rechazarFolios: [],
    rechazarTipos: []
  };

  function copiarConfig(config) {
    return {
      latenciaMs: config.latenciaMs,
      modo: config.modo,
      tasaFallo: config.tasaFallo,
      rechazarFolios: config.rechazarFolios.slice(),
      rechazarTipos: config.rechazarTipos.slice()
    };
  }

  var configuracion = copiarConfig(CONFIGURACION_PREDETERMINADA);
  var contadores = { envios: 0, exitos: 0, rechazos: 0, fallosRed: 0 };

  function crearError(codigo, mensaje, datos) {
    var error = new Error(mensaje);
    error.codigo = codigo;
    error.datos = datos || {};
    return error;
  }

  function configurar(opciones) {
    opciones = opciones || {};

    if (typeof opciones.latenciaMs === 'number' && isFinite(opciones.latenciaMs)) {
      configuracion.latenciaMs = Math.max(0, opciones.latenciaMs);
    }
    if (typeof opciones.modo === 'string' &&
        ['exito', 'fallo_red', 'rechazo'].indexOf(opciones.modo) !== -1) {
      configuracion.modo = opciones.modo;
    }
    if (typeof opciones.tasaFallo === 'number' && isFinite(opciones.tasaFallo)) {
      configuracion.tasaFallo = Math.min(1, Math.max(0, opciones.tasaFallo));
    }
    if (Array.isArray(opciones.rechazarFolios)) {
      configuracion.rechazarFolios = opciones.rechazarFolios.map(String);
    }
    if (Array.isArray(opciones.rechazarTipos)) {
      configuracion.rechazarTipos = opciones.rechazarTipos.map(String);
    }

    return copiarConfig(configuracion);
  }

  function obtenerConfiguracion() {
    return copiarConfig(configuracion);
  }

  function reiniciar() {
    configuracion = copiarConfig(CONFIGURACION_PREDETERMINADA);
    contadores = { envios: 0, exitos: 0, rechazos: 0, fallosRed: 0 };
    return copiarConfig(configuracion);
  }

  function estadisticas() {
    return {
      envios: contadores.envios,
      exitos: contadores.exitos,
      rechazos: contadores.rechazos,
      fallosRed: contadores.fallosRed
    };
  }

  function resolverModo(folioOrden, tipoOperacion) {
    var modo = configuracion.modo;

    if (modo === 'exito' &&
        configuracion.tasaFallo > 0 &&
        Math.random() < configuracion.tasaFallo) {
      modo = 'fallo_red';
    }
    if (configuracion.rechazarFolios.indexOf(String(folioOrden)) !== -1 ||
        configuracion.rechazarTipos.indexOf(String(tipoOperacion)) !== -1) {
      modo = 'rechazo';
    }

    return modo;
  }

  function enviarOperacion(operacion) {
    if (!operacion || typeof operacion !== 'object') {
      return Promise.reject(crearError('FALLO_RED', 'Operación inválida para el servidor simulado.'));
    }

    var folioOrden = operacion.folioOrden;
    var tipoOperacion = operacion.tipoOperacion || 'CREAR_ORDEN';

    if (!folioOrden) {
      return Promise.reject(crearError('RECHAZADO_SERVIDOR', 'folioOrden es obligatorio.'));
    }

    contadores.envios += 1;

    return new Promise(function (resolve, reject) {
      setTimeout(function () {
        var modo = resolverModo(folioOrden, tipoOperacion);

        if (modo === 'fallo_red') {
          contadores.fallosRed += 1;
          reject(crearError(
            'FALLO_RED',
            'Servidor simulado no disponible (latencia ' + configuracion.latenciaMs + ' ms).',
            { folioOrden: folioOrden, tipoOperacion: tipoOperacion }
          ));
          return;
        }

        if (modo === 'rechazo') {
          contadores.rechazos += 1;
          reject(crearError(
            'RECHAZADO_SERVIDOR',
            'El servidor simulado rechazó la operación ' + tipoOperacion + ' de ' + folioOrden + '.',
            { folioOrden: folioOrden, tipoOperacion: tipoOperacion, estatusHttpSimulado: 422 }
          ));
          return;
        }

        contadores.exitos += 1;
        resolve({
          ok: true,
          idServidor: 'SIM-' + Date.now() + '-' + contadores.exitos,
          folioOrden: folioOrden,
          tipoOperacion: tipoOperacion,
          timestamp: new Date().toISOString(),
          simulado: true
        });
      }, configuracion.latenciaMs);
    });
  }

  global.TechFixMockServidor = {
    configurar: configurar,
    obtenerConfiguracion: obtenerConfiguracion,
    reiniciar: reiniciar,
    estadisticas: estadisticas,
    enviarOperacion: enviarOperacion
  };
})(typeof self !== 'undefined' ? self : window);
