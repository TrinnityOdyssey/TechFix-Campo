/**
 * TechFix Campo - Integrante 3
 * Módulo de hardware: cámara iOS-safe con permiso dinámico, aviso ético,
 * preview local (frontal/trasera) y captura comprimida en canvas (RN-02).
 *
 * La sección #camara-section NO vive permanentemente en el App Shell: se
 * monta dentro del apartado de evidencia que la solicite y se desmonta al
 * cambiar de vista. Así el visor nunca queda visible en Órdenes, Cotizador
 * ni Taller.
 *
 * API pública (window.TechFixCamara):
 *   iniciar(modo)        -> Promise<boolean>
 *   detener()            -> libera tracks y limpia referencias
 *   alternar()           -> alterna frontal/trasera
 *   capturar(opciones)   -> Promise<foto> JPEG 800px / calidad 0.7 (RN-02)
 *   tienePermiso()       -> boolean
 *   actualizarMensajeEstado(mensaje, tipo)
 *   montar(contenedor)   -> coloca la sección dentro del apartado de evidencia
 *   ocultar()            -> desmonta, oculta y detiene TODO (tracks/temporizadores)
 *
 * Al capturar se emite `techfix-foto` con la foto; la vista de Recepción la
 * recoge para construir la evidencia RN-01.
 */
'use strict';

let streamActual = null;
let modoCamaraActual = 'environment'; // 'environment' = trasera | 'user' = frontal

// Estado del permiso: 'granted' | 'prompt' | 'denied' | 'unknown'.
let permisoEstado = 'unknown';
let permisoLocal = false;

// Control de ciclo de vida: la cámara sólo existe mientras un apartado de
// evidencia esté montado. `generacion` invalida stream asíncronos tardíos.
let contextoActivo = false;
let generacion = 0;
let temporizadorMontaje = null;

// Referencias en caché: la sección se desmonta del DOM, por lo que no se
// pueden usar document.getElementById() después de ocultarla.
const refs = {
  aviso: document.getElementById('aviso-permiso'),
  confirmar: document.getElementById('btn-confirmar-permiso'),
  seccion: document.getElementById('camara-section'),
  botonPreparar: document.getElementById('btn-preparar-camara'),
  preview: document.getElementById('camara-preview-container'),
  visor: document.getElementById('visor-camara'),
  poster: document.getElementById('camara-ultimo-frame'),
  sinSenal: document.getElementById('camara-sin-senal'),
  btnTrasera: document.getElementById('btn-camara-trasera'),
  btnFrontal: document.getElementById('btn-camara-frontal'),
  btnCapturar: document.getElementById('btn-capturar-foto'),
  btnApagar: document.getElementById('btn-apagar-camara'),
  estado: document.getElementById('camara-estado'),
  canvas: document.getElementById('camera-canvas')
};

const seccionCamara = refs.seccion;

try {
  permisoLocal = sessionStorage.getItem('techfix-camara-permiso') === '1';
} catch (ignore) { /* storage bloqueado: modo incógnito, etc. */ }

// --- Utilidades -------------------------------------------------------

function limpiarTemporizadores() {
  if (temporizadorMontaje !== null) {
    clearTimeout(temporizadorMontaje);
    temporizadorMontaje = null;
  }
}

function actualizarMensajeEstado(mensaje, tipo) {
  tipo = tipo || 'info';

  if (refs.estado) {
    refs.estado.textContent = mensaje;
  }

  if (window.App && typeof window.App.showToast === 'function') {
    window.App.showToast(mensaje, tipo);
  } else {
    console.log('[Cámara] ' + mensaje);
  }
}

function tienePermiso() {
  return permisoEstado === 'granted' || permisoLocal === true;
}

function actualizarBotonCamara() {
  if (refs.botonPreparar) {
    refs.botonPreparar.textContent = tienePermiso()
      ? 'encender camara'
      : 'Permitir acceso a camara';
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

function consultarPermiso() {
  actualizarBotonCamara();

  if (!navigator.permissions || !navigator.permissions.query) {
    actualizarVisor(tienePermiso());
    return Promise.resolve(permisoEstado);
  }

  let consulta;
  try {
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
 * Muestra video activo, último frame o mensaje. Si no hay apartado de
 * evidencia montado, TODO queda oculto.
 */
function actualizarVisor(forzarApertura) {
  const activo = !!streamActual;
  const hayPoster = !!(refs.poster && refs.poster.src);

  if (!contextoActivo) {
    if (refs.preview) { refs.preview.hidden = true; }
    if (refs.visor) { refs.visor.hidden = true; }
    return;
  }

  if (refs.visor) {
    refs.visor.hidden = !activo;
  }
  if (refs.poster) {
    refs.poster.hidden = activo || !hayPoster;
  }
  if (refs.sinSenal) {
    refs.sinSenal.hidden = activo || hayPoster;
    if (!activo && !hayPoster) {
      refs.sinSenal.textContent = tienePermiso()
        ? 'Permiso concedido. Pulsa «encender camara» para iniciar la vista previa.'
        : 'Activando cámara…';
    }
  }
  if (refs.preview) {
    refs.preview.hidden = !activo && !hayPoster && !forzarApertura;
  }
}

function guardarUltimoFrame() {
  if (!refs.visor || !refs.poster || !refs.visor.videoWidth) {
    return;
  }

  try {
    const canvas = document.createElement('canvas');
    const escala = Math.min(1, 640 / refs.visor.videoWidth);
    canvas.width = Math.round(refs.visor.videoWidth * escala);
    canvas.height = Math.round(refs.visor.videoHeight * escala);
    canvas.getContext('2d').drawImage(refs.visor, 0, 0, canvas.width, canvas.height);
    refs.poster.src = canvas.toDataURL('image/jpeg', 0.6);
  } catch (ignore) { /* frame no disponible: se muestra el placeholder */ }
}

function hayPosterGuardado() {
  return !!(refs.poster && refs.poster.src);
}

function mostrarAviso(visible) {
  if (!refs.aviso || (!contextoActivo && visible)) {
    return;
  }

  refs.aviso.hidden = !visible;

  if (visible && refs.confirmar) {
    refs.confirmar.focus();
    try {
      refs.aviso.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (ignore) {
      refs.aviso.scrollIntoView(true);
    }
  }
}

// --- Ciclo de vida del stream ----------------------------------------

/**
 * Apaga el stream y libera el hardware. Siempre detiene TODOS los tracks.
 * @param {object} opciones {guardarFrame:false, forzarVisor:boolean}
 */
function detenerCamaraActiva(opciones) {
  opciones = opciones && typeof opciones === 'object' ? opciones : {};

  limpiarTemporizadores();

  if (opciones.guardarFrame !== false && contextoActivo) {
    guardarUltimoFrame();
  }

  if (streamActual) {
    streamActual.getTracks().forEach(function (track) { track.stop(); });
    streamActual = null;
  }

  if (refs.visor) {
    refs.visor.srcObject = null;
  }

  actualizarVisor(opciones.forzarVisor === true || hayPosterGuardado());
  actualizarBotonCamara();
}

/**
 * Pide permiso y muestra la vista previa en vivo.
 * @returns {Promise<boolean>} true si el preview quedó activo
 */
function iniciarCamara(modo) {
  if (!contextoActivo || !seccionCamara) {
    return Promise.reject(new Error(
      'La cámara sólo puede activarse desde un apartado de evidencia.'
    ));
  }

  detenerCamaraActiva({ guardarFrame: false });
  generacion += 1;
  const token = generacion;

  modo = modo === 'user' ? 'user' : 'environment';
  modoCamaraActual = modo;

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    const sinSoporte = new Error('La cámara requiere HTTPS o localhost (navigator.mediaDevices no disponible).');
    actualizarMensajeEstado(sinSoporte.message, 'error');
    return Promise.reject(sinSoporte);
  }

  const restricciones = {
    video: { facingMode: { ideal: modo } },
    audio: false
  };

  return navigator.mediaDevices.getUserMedia(restricciones)
    .then(function (stream) {
      // Si el usuario cambió de vista mientras pedía permiso, el stream
      // llega tarde: se detiene aquí mismo y nunca queda colgado.
      if (token !== generacion || !contextoActivo) {
        stream.getTracks().forEach(function (track) { track.stop(); });
        throw new Error('La cámara se cerró al cambiar de vista.');
      }

      streamActual = stream;
      marcarPermisoConcedido();

      if (!refs.visor) {
        throw new Error('No se encontró <video id="visor-camara"> en el App Shell.');
      }

      refs.visor.srcObject = stream;
      refs.visor.hidden = false;
      actualizarVisor();

      const reproduccion = refs.visor.play();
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
      if (streamActual) {
        streamActual.getTracks().forEach(function (track) { track.stop(); });
        streamActual = null;
      }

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
        mensaje = error.message || 'Error al acceder al hardware.';
      }

      actualizarMensajeEstado(mensaje, 'error');
      throw error;
    });
}

function alternarCamara() {
  modoCamaraActual = modoCamaraActual === 'environment' ? 'user' : 'environment';
  return iniciarCamara(modoCamaraActual);
}

/**
 * RN-02: captura el frame, lo dibuja en #camera-canvas y devuelve un JPEG
 * comprimido a 800 px de ancho máximo con calidad 0.7.
 * @returns {Promise<{base64:string,dataUrl:string,ancho:number,alto:number,
 *                    origen:string,modo:string,mimeType:string,calidad:number,fechaCaptura:string}>}
 */
function capturar(opciones) {
  opciones = opciones || {};

  const calidad = 0.7;
  const anchoSolicitado = Number(opciones.anchoMax);
  const anchoMax = Math.min(800, isFinite(anchoSolicitado) && anchoSolicitado > 0
    ? anchoSolicitado
    : 800);

  if (!contextoActivo || !refs.visor || !refs.visor.videoWidth || !refs.canvas) {
    return Promise.reject(new Error('No hay un frame de cámara listo para capturar.'));
  }

  const escala = Math.min(1, anchoMax / refs.visor.videoWidth);
  const ancho = Math.round(refs.visor.videoWidth * escala);
  const alto = Math.round(refs.visor.videoHeight * escala);

  refs.canvas.width = ancho;
  refs.canvas.height = alto;
  refs.canvas.getContext('2d').drawImage(refs.visor, 0, 0, ancho, alto);

  const dataUrl = refs.canvas.toDataURL('image/jpeg', calidad);
  const foto = {
    base64: dataUrl.split(',')[1] || '',
    dataUrl: dataUrl,
    ancho: ancho,
    alto: alto,
    origen: 'TechFixCamara',
    modo: modoCamaraActual,
    mimeType: 'image/jpeg',
    calidad: calidad,
    fechaCaptura: new Date().toISOString()
  };

  actualizarMensajeEstado('Foto capturada (' + ancho + 'x' + alto + ')', 'success');

  try {
    window.dispatchEvent(new CustomEvent('techfix-foto', { detail: foto }));
  } catch (ignore) { /* la vista puede no estar suscrita */ }

  return Promise.resolve(foto);
}

// --- Montaje / desmontaje ---------------------------------------------

/** Coloca la sección de evidencia dentro del contenedor indicado. */
function montar(contenedor) {
  if (!contenedor || !seccionCamara) {
    return Promise.resolve(false);
  }

  limpiarTemporizadores();

  if (seccionCamara.parentNode !== contenedor) {
    if (seccionCamara.parentNode) {
      seccionCamara.parentNode.removeChild(seccionCamara);
    }
    contenedor.appendChild(seccionCamara);
  }

  seccionCamara.hidden = false;
  contextoActivo = true;
  generacion += 1;

  mostrarAviso(false);
  consultarPermiso();
  actualizarBotonCamara();
  actualizarVisor(tienePermiso());

  temporizadorMontaje = setTimeout(function () {
    temporizadorMontaje = null;
    if (contextoActivo) {
      actualizarVisor(tienePermiso());
    }
  }, 0);

  return Promise.resolve(true);
}

/**
 * Oculta y desmonta la cámara: detiene todos los tracks, limpia referencias
 * del visor, borra la preview anterior y cancela temporizadores pendientes.
 */
function ocultar() {
  contextoActivo = false;
  generacion += 1;
  limpiarTemporizadores();
  detenerCamaraActiva({ guardarFrame: false, forzarVisor: false });
  mostrarAviso(false);

  if (refs.visor) {
    refs.visor.srcObject = null;
    refs.visor.hidden = true;
  }
  if (refs.poster && refs.poster.src) {
    refs.poster.removeAttribute('src');
  }
  if (refs.sinSenal) {
    refs.sinSenal.hidden = true;
  }
  if (refs.preview) {
    refs.preview.hidden = true;
  }
  if (refs.estado) {
    refs.estado.textContent = '';
  }
  if (seccionCamara) {
    seccionCamara.hidden = true;
    if (seccionCamara.parentNode) {
      seccionCamara.parentNode.removeChild(seccionCamara);
    }
  }

  return Promise.resolve(true);
}

// --- Cableado del App Shell ------------------------------------------

function on(elemento, evento, handler) {
  if (elemento) {
    elemento.addEventListener(evento, handler);
  }
}

on(refs.botonPreparar, 'click', function () {
  if (tienePermiso()) {
    iniciarCamara(modoCamaraActual).catch(function () { /* error ya mostrado */ });
  } else {
    mostrarAviso(true);
  }
});

on(refs.cancelar, 'click', function () {
  mostrarAviso(false);
  if (refs.estado) {
    refs.estado.textContent = 'Acceso a cámara cancelado.';
  }
});

on(refs.confirmar, 'click', function () {
  mostrarAviso(false);
  // getUserMedia valida el permiso; se apaga enseguida para no dejar la
  // cámara encendida sin una acción explícita del usuario.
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

on(refs.btnTrasera, 'click', function () {
  iniciarCamara('environment').catch(function () { /* error ya mostrado */ });
});

on(refs.btnFrontal, 'click', function () {
  iniciarCamara('user').catch(function () { /* error ya mostrado */ });
});

on(refs.btnApagar, 'click', function () {
  detenerCamaraActiva();
  actualizarMensajeEstado('Cámara apagada. Se conserva la última vista previa.');
});

on(refs.btnCapturar, 'click', function () {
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
consultarPermiso();
ocultar(); // estado inicial: fuera de la pantalla hasta que se monte evidencia

// --- API pública -------------------------------------------------------
window.TechFixCamara = {
  iniciar: iniciarCamara,
  detener: detenerCamaraActiva,
  alternar: alternarCamara,
  capturar: capturar,
  tienePermiso: tienePermiso,
  actualizarMensajeEstado: actualizarMensajeEstado,
  montar: montar,
  ocultar: ocultar,
  get modo() { return modoCamaraActual; },
  get montada() { return contextoActivo; }
};
