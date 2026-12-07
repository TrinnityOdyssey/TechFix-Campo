/**
 * TechFix Campo - Integrante 3
 * CÓDIGO DE EJEMPLO / IMPLEMENTACIÓN DE REFERENCIA.
 * Módulo de hardware: cámara iOS-safe con permiso dinámico, aviso ético,
 * preview local (frontal/trasera) y captura comprimida en canvas.
 *
 * ---------------------------------------------------------------------
 * EJEMPLO DE CÓDIGO (cómo consumir este módulo desde otros archivos):
 *
 *   // 1) Botón principal: cambia solo entre "Permitir acceso a camara"
 *   //    (sin permiso) y "encender camara" (permiso ya concedido):
 *   document.getElementById('btn-preparar-camara').click();
 *   // OJO: aceptar el aviso concede el permiso pero NO deja la cámara activa;
 *   //      sólo se enciende al pulsar "encender camara".
 *
 *   // 2) Encender directamente desde app.js u otro módulo:
 *   window.TechFixCamara.iniciar('user')          // 'user' = frontal
 *   window.TechFixCamara.iniciar('environment')   // 'environment' = trasera
 *     .then(function () { console.log('Preview listo'); })
 *     .catch(function (err) { console.error('Cámara:', err.message); });
 *
 *   // 3) Capturar evidencia y persistirla con el Integrante 2:
 *   window.TechFixCamara.capturar({ calidad: 0.7, anchoMax: 1280 })
 *     .then(function (foto) {
 *       return window.TechFixDB.guardarNuevaOrden({
 *         folioOrden: 'TF-001',
 *         equipo: { numeroSerie: 'ABC123', fotosEvidenciaBase64: [foto.base64] }
 *       });
 *     });
 *
 *   // 4) Apagar / liberar el stream:
 *   window.TechFixCamara.detener();
 *
 * NOTA: el visor es exactamente <video id="visor-camara" autoplay playsinline muted></video>.
 * playsinline es indispensable en iOS/Safari para NO abrir el reproductor a
 * pantalla completa. iniciarCamara() y detenerCamaraActiva() siguen globales.
 * ---------------------------------------------------------------------
 */
'use strict';

let streamActual = null;
let modoCamaraActual = 'environment'; // 'environment' = trasera | 'user' = frontal

// Estado del permiso: 'granted' | 'prompt' | 'denied' | 'unknown'.
// Safari/iOS no expone Permissions API para 'camera', por eso se complementa
// con un flag local que se activa tras el primer getUserMedia() exitoso.
let permisoEstado = 'unknown';
let permisoLocal = false;

try {
  permisoLocal = sessionStorage.getItem('techfix-camara-permiso') === '1';
} catch (ignore) { /* storage bloqueado: modo incógnito, etc. */ }

// --- Utilidades -------------------------------------------------------

/** Visor iOS-safe exigido por el App Shell: <video id="visor-camara">. */
function obtenerVisor() {
  return document.getElementById('visor-camara');
}

/**
 * Estado en pantalla + toast. Reemplaza al antiguo actualizarMensajeEstado()
 * que se llamaba pero no existía y causaba ReferenceError al pedir permiso.
 */
function actualizarMensajeEstado(mensaje, tipo) {
  tipo = tipo || 'info';

  const elemento = document.getElementById('camara-estado');
  if (elemento) {
    elemento.textContent = mensaje;
  }

  if (window.App && typeof window.App.showToast === 'function') {
    window.App.showToast(mensaje, tipo);
  } else {
    console.log('[Cámara] ' + mensaje);
  }
}

/** Registra listeners sólo si el elemento existe (App Shell dinámico). */
function on(id, evento, handler) {
  const elemento = document.getElementById(id);
  if (elemento) {
    elemento.addEventListener(evento, handler);
  }
}

function tienePermiso() {
  return permisoEstado === 'granted' || permisoLocal === true;
}

/** Texto exacto del botón principal según el estado del permiso. */
function actualizarBotonCamara() {
  const boton = document.getElementById('btn-preparar-camara');
  if (boton) {
    boton.textContent = tienePermiso() ? 'encender camara' : 'Permitir acceso a camara';
  }
}

function marcarPermisoConcedido() {
  permisoLocal = true;
  permisoEstado = 'granted';

  try {
    sessionStorage.setItem('techfix-camara-permiso', '1');
  } catch (ignore) { /* no afecta al flujo */ }

  actualizarBotonCamara();
}

/** Consulta Permissions API cuando está disponible; si no, usa el flag local. */
function consultarPermiso() {
  actualizarBotonCamara();

  if (!navigator.permissions || !navigator.permissions.query) {
    actualizarVisor(tienePermiso());
    return Promise.resolve(permisoEstado);
  }

  let consulta;
  try {
    // Firefox/Safari pueden lanzar en síncrono si no soportan el nombre.
    consulta = navigator.permissions.query({ name: 'camera' });
  } catch (ignore) {
    actualizarVisor(tienePermiso());
    return Promise.resolve(permisoEstado);
  }

  return Promise.resolve(consulta)
    .then(function (resultado) {
      permisoEstado = resultado.state;

      function alCambiar() {
        permisoEstado = resultado.state;
        actualizarBotonCamara();
        actualizarVisor();
      }

      if (typeof resultado.addEventListener === 'function') {
        resultado.addEventListener('change', alCambiar);
      } else {
        resultado.onchange = alCambiar; // Safari legacy
      }

      actualizarBotonCamara();
      // Si ya hay permiso, se muestra la preview anterior (último frame).
      actualizarVisor(tienePermiso());
      return permisoEstado;
    })
    .catch(function () {
      actualizarVisor(tienePermiso());
      return permisoEstado;
    });
}

// --- Visor y preview anterior -----------------------------------------

/**
 * Muestra: video activo, último frame guardado (preview anterior) o mensaje.
 * @param {boolean} forzarApertura true si el permiso ya existe y queremos
 *                                  mostrar el visor aunque esté apagado.
 */
function actualizarVisor(forzarApertura) {
  const contenedor = document.getElementById('camara-preview-container');
  const video = obtenerVisor();
  const poster = document.getElementById('camara-ultimo-frame');
  const sinSenal = document.getElementById('camara-sin-senal');
  const activo = !!streamActual;
  const hayPoster = !!(poster && poster.src);

  if (video) {
    video.hidden = !activo;
  }
  if (poster) {
    poster.hidden = activo || !hayPoster;
  }
  if (sinSenal) {
    sinSenal.hidden = activo || hayPoster;
    if (!activo && !hayPoster) {
      sinSenal.textContent = tienePermiso()
        ? 'Permiso concedido. Pulsa «encender camara» para iniciar la vista previa.'
        : 'Activando cámara…';
    }
  }
  if (contenedor) {
    contenedor.hidden = !activo && !hayPoster && !forzarApertura;
  }
}

/** Guarda el último frame como img para poder mostrar la preview anterior. */
function guardarUltimoFrame() {
  const video = obtenerVisor();
  const poster = document.getElementById('camara-ultimo-frame');

  if (!video || !poster || !video.videoWidth) {
    return;
  }

  try {
    const canvas = document.createElement('canvas');
    const escala = Math.min(1, 640 / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * escala);
    canvas.height = Math.round(video.videoHeight * escala);
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    poster.src = canvas.toDataURL('image/jpeg', 0.6);
  } catch (ignore) { /* frame no disponible: se muestra el placeholder */ }
}

function mostrarAviso(visible) {
  const aviso = document.getElementById('aviso-permiso');
  if (!aviso) {
    return;
  }

  aviso.hidden = !visible;

  if (visible) {
    const confirmar = document.getElementById('btn-confirmar-permiso');
    if (confirmar) {
      confirmar.focus(); // un alertdialog debe recibir el foco al abrirse
    }

    // El aviso está arriba de la página: lo hacemos visible aunque el
    // usuario haya pulsado el botón desde más abajo.
    try {
      aviso.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (ignore) {
      aviso.scrollIntoView(true); // navegadores antiguos
    }
  }
}

// --- Ciclo de vida del stream ----------------------------------------

/**
 * Apaga el stream y libera el hardware.
 * @param {object} opciones
 *   guardarFrame: false -> no guarda el frame (tras conceder permiso, donde
 *                          la cámara nunca debió quedar activa)
 *   forzarVisor:  true  -> deja visible el placeholder con el estado
 */
function detenerCamaraActiva(opciones) {
  opciones = opciones && typeof opciones === 'object' ? opciones : {};

  if (opciones.guardarFrame !== false) {
    guardarUltimoFrame(); // conserva la preview anterior antes de apagar
  }

  if (streamActual) {
    streamActual.getTracks().forEach(function (track) { track.stop(); });
    streamActual = null;
  }

  const visor = obtenerVisor();
  if (visor) {
    visor.srcObject = null;
  }

  actualizarVisor(opciones.forzarVisor === true || hayPosterGuardado());
  actualizarBotonCamara();
}

function hayPosterGuardado() {
  const poster = document.getElementById('camara-ultimo-frame');
  return !!(poster && poster.src);
}

/**
 * Pide permiso y muestra la vista previa en vivo.
 * @param {string} modo 'environment' (trasera) o 'user' (frontal)
 * @returns {Promise<boolean>} true si el preview quedó activo
 */
function iniciarCamara(modo) {
  detenerCamaraActiva();

  modo = modo === 'user' ? 'user' : 'environment';
  modoCamaraActual = modo;

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    const sinSoporte = new Error('La cámara requiere HTTPS o localhost (navigator.mediaDevices no disponible).');
    actualizarMensajeEstado(sinSoporte.message, 'error');
    return Promise.reject(sinSoporte);
  }

  // 'ideal' en vez de 'exact': si el equipo no tiene esa dirección, el
  // navegador usa la disponible en lugar de lanzar OverconstrainedError.
  const restricciones = {
    video: { facingMode: { ideal: modo } },
    audio: false
  };

  return navigator.mediaDevices.getUserMedia(restricciones)
    .then(function (stream) {
      streamActual = stream;
      marcarPermisoConcedido(); // el botón pasa a decir "encender camara"

      const visorVideo = obtenerVisor();
      if (!visorVideo) {
        throw new Error('No se encontró <video id="visor-camara"> en el App Shell.');
      }

      visorVideo.srcObject = stream;
      visorVideo.hidden = false;
      actualizarVisor();

      // autoplay + muted + playsinline suele bastar, pero play() explícito
      // garantiza el preview tras el gesto del usuario en iOS.
      const reproduccion = visorVideo.play();
      if (reproduccion && typeof reproduccion.catch === 'function') {
        reproduccion.catch(function () { /* autoplay bloqueado: ya hay frame */ });
      }

      actualizarMensajeEstado(
        'Cámara activa (' + (modo === 'environment' ? 'Trasera' : 'Frontal') + ')',
        'success'
      );
      return true;
    })
    .catch(function (error) {
      let mensaje;

      if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
        mensaje = 'Permiso denegado. Pulsa «Permitir acceso a camara» y habilítalo en el navegador.';
      } else if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
        mensaje = 'No se detectó el sensor de cámara solicitado en este dispositivo.';
      } else if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
        mensaje = 'La cámara está ocupada por otra aplicación.';
      } else if (error.name === 'OverconstrainedError') {
        mensaje = 'El dispositivo no cumple las restricciones solicitadas.';
      } else {
        mensaje = 'Error al acceder al hardware: ' + error.message;
      }

      actualizarMensajeEstado(mensaje, 'error');
      throw error; // los llamadores pueden reaccionar; ver EJEMPLO DE CÓDIGO
    });
}

function alternarCamara() {
  modoCamaraActual = modoCamaraActual === 'environment' ? 'user' : 'environment';
  return iniciarCamara(modoCamaraActual);
}

/**
 * Captura el frame actual, lo dibuja en #camera-canvas y devuelve un JPEG
 * comprimido como base64 SIN el prefijo 'data:image/jpeg;base64,'.
 * @returns {Promise<{base64:string, dataUrl:string, ancho:number, alto:number}>}
 */
function capturar(opciones) {
  opciones = opciones || {};
  const calidad = typeof opciones.calidad === 'number' ? opciones.calidad : 0.7;
  const anchoMax = opciones.anchoMax || 1280;

  const video = obtenerVisor();
  const canvas = document.getElementById('camera-canvas');

  if (!video || !video.videoWidth || !canvas) {
    return Promise.reject(new Error('No hay un frame de cámara listo para capturar.'));
  }

  const escala = Math.min(1, anchoMax / video.videoWidth);
  const ancho = Math.round(video.videoWidth * escala);
  const alto = Math.round(video.videoHeight * escala);

  canvas.width = ancho;
  canvas.height = alto;
  canvas.getContext('2d').drawImage(video, 0, 0, ancho, alto);

  const dataUrl = canvas.toDataURL('image/jpeg', calidad);
  const base64 = dataUrl.split(',')[1] || '';

  actualizarMensajeEstado('Foto capturada (' + ancho + 'x' + alto + ')', 'success');
  return Promise.resolve({ base64: base64, dataUrl: dataUrl, ancho: ancho, alto: alto });
}

// --- Cableado del App Shell (CÓDIGO DE EJEMPLO) -----------------------

// Botón principal con texto dinámico:
//   sin permiso -> "Permitir acceso a camara" (muestra el aviso ético)
//   con permiso  -> "encender camara" y muestra la preview anterior
on('btn-preparar-camara', 'click', function () {
  if (tienePermiso()) {
    iniciarCamara(modoCamaraActual).catch(function () { /* error ya mostrado */ });
  } else {
    mostrarAviso(true);
  }
});

on('btn-cancelar-permiso', 'click', function () {
  mostrarAviso(false);
  actualizarMensajeEstado('Acceso a cámara cancelado.');
});

on('btn-confirmar-permiso', 'click', function () {
  mostrarAviso(false);
  // getUserMedia se usa sólo para que el navegador pida/valide el permiso.
  // Al concederlo se apaga el stream: la cámara NO queda activa. El usuario
  // debe pulsar "encender camara" para volver a prenderla.
  iniciarCamara(modoCamaraActual)
    .then(function () {
      detenerCamaraActiva({ guardarFrame: false, forzarVisor: true });
      actualizarMensajeEstado(
        'Permiso concedido. Pulsa «encender camara» para activar la cámara.',
        'success'
      );
    })
    .catch(function () { /* error ya mostrado por iniciarCamara */ });
});

// BOTÓN DE PRUEBA: atajo de desarrollo que omite el aviso ético.
on('btn-prueba-camara', 'click', function () {
  iniciarCamara(modoCamaraActual).catch(function () { /* error ya mostrado */ });
});

// Cámara frontal y trasera explícitas.
on('btn-camara-trasera', 'click', function () {
  iniciarCamara('environment').catch(function () { /* error ya mostrado */ });
});

on('btn-camara-frontal', 'click', function () {
  iniciarCamara('user').catch(function () { /* error ya mostrado */ });
});

on('btn-apagar-camara', 'click', function () {
  detenerCamaraActiva();
  actualizarMensajeEstado('Cámara apagada. Se conserva la última vista previa.');
});

on('btn-capturar-foto', 'click', function () {
  capturar().catch(function (error) {
    actualizarMensajeEstado(error.message, 'error');
  });
});

// Privacidad/batería: soltar el stream al ocultar la app o salir de la página.
document.addEventListener('visibilitychange', function () {
  if (document.hidden) {
    detenerCamaraActiva();
  }
});
window.addEventListener('pagehide', detenerCamaraActiva);

// --- Arranque ---------------------------------------------------------
consultarPermiso(); // fija el texto del botón y recupera la preview anterior

// --- API pública (ejemplo de exposición global) ------------------------
window.TechFixCamara = {
  iniciar: iniciarCamara,
  detener: detenerCamaraActiva,
  alternar: alternarCamara,
  capturar: capturar,
  tienePermiso: tienePermiso,
  actualizarMensajeEstado: actualizarMensajeEstado,
  get modo() { return modoCamaraActual; }
};
