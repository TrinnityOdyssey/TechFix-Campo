// geo-helper.js - Módulo reutilizable de geolocalización en Vanilla JS
'use strict';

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

function obtenerUbicacionActual(opcionesPersonalizadas) {
  const opciones = Object.assign(
    {
      enableHighAccuracy: true,
      timeout: 8000,
      maximumAge: 30000 // Acepta una lectura reciente de hasta 30 segundos
    },
    opcionesPersonalizadas
  );

  return new Promise(function(resolve, reject) {
    if (!('geolocation' in navigator)) {
      reject(new Error('Este navegador no soporta la API de Geolocalización.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      function(posicion) {
        resolve({
          latitud: posicion.coords.latitude,
          longitud: posicion.coords.longitude,
          precisionMetros: Math.round(posicion.coords.accuracy),
          timestamp: posicion.timestamp
        });
      },
      function(error) {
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
      .then(function(resultado) { return resultado.state; }) // 'granted', 'denied' o 'prompt'
      .catch(function() { return 'prompt'; });
  } catch (ignore) {
    return Promise.resolve('prompt');
  }
}

// Punto de integración reutilizable para Integrante 3.
// No pide permisos por sí solo; el caller debe mostrar pre-permiso ético.
window.TechFixGeo = {
  obtenerUbicacionActual: obtenerUbicacionActual,
  consultarEstadoPermisoGeo: consultarEstadoPermisoGeo,
  traducirErrorGeolocalizacion: traducirErrorGeolocalizacion
};