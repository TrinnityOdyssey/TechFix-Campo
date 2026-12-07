/**
 * TechFix Campo - Integrante 2
 * Motor de persistencia offline-first con IndexedDB + patrón Outbox Multi-Store.
 *
 * Restricciones:
 * - 100% JavaScript Vanilla.
 * - Sin librerías externas (idb, Dexie, PouchDB, etc.).
 * - Asincronía con new Promise, .then(), .catch() y Promise.all().
 * - Transacciones resuelven únicamente en tx.oncomplete y rechazan en tx.onerror/tx.onabort.
 *
 * Object Stores obligatorios:
 * - catalogo_servicios
 * - clientes_frecuentes
 * - outbox_ordenes
 * - bitacora_taller
 */
(function (global) {
  'use strict';

  const DB_NAME = 'techfix_campo_db';
  // Versión 2 agrega alias/índices de sincronización sin borrar datos existentes.
  const DB_VERSION = 2;

  const STORES = {
    CATALOGO: 'catalogo_servicios',
    CLIENTES: 'clientes_frecuentes',
    OUTBOX: 'outbox_ordenes',
    BITACORA: 'bitacora_taller'
  };

  const ESTADOS_SYNC = {
    PENDIENTE: 'pendiente',
    SINCRONIZADO: 'sincronizado',
    RECHAZADO: 'rechazado'
  };

  const ESTATUS_REPARACION = [
    'recibido',
    'diagnóstico',
    'en reparación',
    'listo',
    'entregado'
  ];

  const TIPOS_OPERACION = {
    CREAR_ORDEN: 'CREAR_ORDEN',
    ACTUALIZAR_ESTATUS: 'ACTUALIZAR_ESTATUS'
  };

  let dbInstance = null;
  let openPromise = null;

  // =========================================================================
  // UTILIDADES
  // =========================================================================

  function isNonEmptyString(value) {
    return typeof value === 'string' && value.trim().length > 0;
  }

  function cloneJSON(value) {
    if (value === null || typeof value === 'undefined') {
      return value === null ? null : undefined;
    }

    try {
      return JSON.parse(JSON.stringify(value));
    } catch (ignore) {
      return value;
    }
  }

  function normalizeSyncEstado(orden) {
    return orden.estadoSincronizacion || orden.estado || ESTADOS_SYNC.PENDIENTE;
  }

  function isSynced(orden) {
    return normalizeSyncEstado(orden) === ESTADOS_SYNC.SINCRONIZADO || orden.originalReceptionLocked === true;
  }

  function getNumeroSerie(orden) {
    if (orden && orden.equipo && orden.equipo.numeroSerie) {
      return String(orden.equipo.numeroSerie).trim();
    }

    if (orden && orden.numeroSerie) {
      return String(orden.numeroSerie).trim();
    }

    return '';
  }

  function originalReceptionSnapshot(orden, equipo) {
    return {
      folioOrden: orden.folioOrden,
      numeroSerie: equipo.numeroSerie ? String(equipo.numeroSerie).trim() : '',
      fotosEvidenciaBase64: cloneJSON(equipo.fotosEvidenciaBase64 || orden.fotosEvidenciaBase64 || []),
      coordenadasIngreso: cloneJSON(orden.coordenadasIngreso || orden.coordenadasAtencion || null),
      condicionEstetica: equipo.condicionEstetica || '',
      accesoriosRecibidos: cloneJSON(equipo.accesoriosRecibidos || []),
      fechaRegistroLocal: orden.fechaRegistroLocal || new Date().toISOString()
    };
  }

  // =========================================================================
  // APERTURA DE IndexedDB + onupgradeneeded
  // =========================================================================

  function ensureStore(db, tx, storeName, options, indexes) {
    let store;

    if (!db.objectStoreNames.contains(storeName)) {
      store = db.createObjectStore(storeName, options);
    } else {
      store = tx.objectStore(storeName);
    }

    for (let i = 0; i < indexes.length; i++) {
      const index = indexes[i];
      if (!store.indexNames.contains(index.name)) {
        store.createIndex(index.name, index.keyPath, { unique: index.unique === true });
      }
    }
  }

  /**
   * Abre (o reutiliza) la conexión a IndexedDB y crea los 4 Object Stores e índices.
   * @returns {Promise<IDBDatabase>}
   */
  function abrirDB() {
    if (dbInstance) {
      return Promise.resolve(dbInstance);
    }

    if (openPromise) {
      return openPromise;
    }

    openPromise = new Promise(function (resolve, reject) {
      if (!('indexedDB' in global)) {
        openPromise = null;
        reject(new Error('IndexedDB no está soportado en este navegador.'));
        return;
      }

      let request;

      try {
        request = global.indexedDB.open(DB_NAME, DB_VERSION);
      } catch (error) {
        openPromise = null;
        reject(error);
        return;
      }

      request.onupgradeneeded = function (event) {
        const db = event.target.result;
        const tx = event.target.transaction;

        // 1. Catálogo de servicios / tarifas / refacciones.
        ensureStore(db, tx, STORES.CATALOGO, { keyPath: 'codigoServicio' }, []);

        // 2. Clientes frecuentes.
        ensureStore(db, tx, STORES.CLIENTES, { keyPath: 'idCliente' }, [
          { name: 'idx_frecuente', keyPath: 'clienteFrecuente', unique: false }
        ]);

        // 3. Cola Outbox de órdenes.
        // Campo principal del MD: estado ('pendiente'/'sincronizado'/'rechazado').
        // Alias usado por la versión previa: estadoSincronizacion.
        ensureStore(db, tx, STORES.OUTBOX, { keyPath: 'folioOrden' }, [
          { name: 'idx_estado', keyPath: 'estado', unique: false },
          { name: 'idx_estadoSync', keyPath: 'estadoSincronizacion', unique: false },
          { name: 'idx_numeroSerie', keyPath: 'equipo.numeroSerie', unique: false },
          { name: 'idx_estatusReparacion', keyPath: 'estatusReparacion', unique: false }
        ]);

        // 4. Bitácora del taller (historial + base RN-04).
        ensureStore(db, tx, STORES.BITACORA, { keyPath: 'idBitacora', autoIncrement: true }, [
          { name: 'idx_folioOrden', keyPath: 'folioOrden', unique: false },
          { name: 'idx_numeroSerie', keyPath: 'numeroSerie', unique: false },
          { name: 'idx_estatus', keyPath: 'estatusReparacion', unique: false }
        ]);
      };

      request.onsuccess = function (event) {
        dbInstance = event.target.result;

        dbInstance.onversionchange = function () {
          try {
            dbInstance.close();
          } catch (ignore) { /* noop */ }

          dbInstance = null;
          openPromise = null;
        };

        dbInstance.onclose = function () {
          dbInstance = null;
          openPromise = null;
        };

        openPromise = null;
        resolve(dbInstance);
      };

      request.onerror = function (event) {
        openPromise = null;
        reject((event.target && event.target.error) || new Error('Error al abrir IndexedDB.'));
      };

      request.onblocked = function () {
        openPromise = null;
        reject(new Error('La base de datos está bloqueada por otra pestaña abierta.'));
      };
    });

    return openPromise;
  }

  // =========================================================================
  // PROMESAS EXPLÍCITAS + TRANSACCIONES ATÓMICAS
  // =========================================================================

  function requestPromise(request) {
    return new Promise(function (resolve, reject) {
      request.onsuccess = function () {
        resolve(request.result);
      };

      request.onerror = function () {
        reject(request.error || new Error('Error en request de IndexedDB.'));
      };
    });
  }

  /**
   * Ejecuta una transacción y resuelve únicamente cuando tx.oncomplete garantiza persistencia.
   * Rechaza en tx.onerror, tx.onabort o si el worker lanza error.
   */
  function runTransaction(storeNames, mode, worker) {
    return abrirDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        let tx;
        let settled = false;

        try {
          tx = db.transaction(storeNames, mode);
        } catch (error) {
          reject(error);
          return;
        }

        function rejectOnce(error) {
          if (settled) {
            return;
          }

          settled = true;
          reject(error);
        }

        tx.oncomplete = function () {
          if (settled) {
            return;
          }

          settled = true;
          resolve();
        };

        tx.onerror = function (event) {
          rejectOnce(tx.error || (event.target && event.target.error) || new Error('Error en transacción IndexedDB.'));
        };

        tx.onabort = function () {
          rejectOnce(tx.error || new Error('Transacción IndexedDB abortada.'));
        };

        try {
          worker(tx);
        } catch (error) {
          try {
            tx.abort();
          } catch (ignore) { /* noop */ }

          rejectOnce(error);
        }
      });
    });
  }

  // =========================================================================
  // CRUD GENÉRICO
  // =========================================================================

  /**
   * Helper genérico para leer todos los registros de un Object Store.
   */
  function obtenerTodos(storeName) {
    return abrirDB().then(function (db) {
      const tx = db.transaction([storeName], 'readonly');
      const request = tx.objectStore(storeName).getAll();
      return requestPromise(request).then(function (result) {
        return result || [];
      });
    });
  }

  /**
   * Lee un registro por clave primaria.
   */
  function obtenerPorClave(storeName, key) {
    return abrirDB().then(function (db) {
      const tx = db.transaction([storeName], 'readonly');
      const request = tx.objectStore(storeName).get(key);
      return requestPromise(request).then(function (result) {
        return result || null;
      });
    });
  }

  /**
   * Inserta/actualiza un registro en una transacción promisificada.
   */
  function guardarRegistro(storeName, registro) {
    return runTransaction([storeName], 'readwrite', function (tx) {
      tx.objectStore(storeName).put(registro);
    });
  }

  /**
   * Helper genérico para insertar/actualizar un arreglo completo en una sola transacción.
   * Resuelve únicamente cuando tx.oncomplete garantiza persistencia en disco.
   */
  function guardarLote(storeName, items) {
    if (!Array.isArray(items)) {
      return Promise.reject(new Error('Se esperaba un arreglo para guardar en ' + storeName));
    }

    return runTransaction([storeName], 'readwrite', function (tx) {
      const store = tx.objectStore(storeName);

      for (let i = 0; i < items.length; i++) {
        store.put(items[i]);
      }
    }).then(function () {
      return { store: storeName, total: items.length };
    });
  }

  /**
   * Borra un registro por clave primaria.
   */
  function eliminarRegistro(storeName, key) {
    return runTransaction([storeName], 'readwrite', function (tx) {
      tx.objectStore(storeName).delete(key);
    });
  }

  // =========================================================================
  // CATÁLOGO DE SERVICIOS Y CLIENTES FRECUENTES
  // =========================================================================

  function guardarCatalogoServicios(servicios) {
    return guardarLote(STORES.CATALOGO, servicios);
  }

  function obtenerCatalogoServicios() {
    return obtenerTodos(STORES.CATALOGO);
  }

  function obtenerCatalogoPorCodigo(codigoServicio) {
    return obtenerPorClave(STORES.CATALOGO, codigoServicio);
  }

  function guardarClientes(clientes) {
    return guardarLote(STORES.CLIENTES, clientes);
  }

  function obtenerClientes() {
    return obtenerTodos(STORES.CLIENTES);
  }

  function obtenerClientePorId(idCliente) {
    return obtenerPorClave(STORES.CLIENTES, idCliente);
  }

  // =========================================================================
  // PATRÓN OUTBOX MULTI-STORE (outbox_ordenes + bitacora_taller)
  // =========================================================================

  /**
   * Guarda una nueva orden en outbox_ordenes y registra su ingreso en bitacora_taller
   * dentro de una única transacción atómica multi-store.
   *
   * Estados de sincronización iniciales:
   * estado = 'pendiente'
   * estadoSincronizacion = 'pendiente' (alias para compatibilidad con versión previa)
   *
   * RN-07:
   * - impide sobrescribir una orden ya sincronizada;
   * - guarda snapshot `recepcionOriginal`;
   * - no edita fotos iniciales, número de serie ni coordenadas de ingreso si la orden ya existe sincronizada.
   */
  function guardarNuevaOrden(orden) {
    if (!orden || typeof orden !== 'object') {
      return Promise.reject(new Error('Orden inválida.'));
    }

    if (!isNonEmptyString(orden.folioOrden)) {
      return Promise.reject(new Error('folioOrden es obligatorio.'));
    }

    const equipo = orden.equipo || {};
    const numeroSerie = equipo.numeroSerie || orden.numeroSerie || '';

    if (!isNonEmptyString(String(numeroSerie))) {
      return Promise.reject(new Error('equipo.numeroSerie es obligatorio.'));
    }

    return abrirDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        let tx;
        let settled = false;

        try {
          tx = db.transaction([STORES.OUTBOX, STORES.BITACORA], 'readwrite');
        } catch (error) {
          reject(error);
          return;
        }

        const outboxStore = tx.objectStore(STORES.OUTBOX);
        const bitacoraStore = tx.objectStore(STORES.BITACORA);

        function rejectOnce(error) {
          if (settled) {
            return;
          }

          settled = true;
          reject(error);
        }

        function abortWith(error) {
          try {
            tx.abort();
          } catch (ignore) { /* noop */ }

          rejectOnce(error);
        }

        const checkReq = outboxStore.get(orden.folioOrden);

        checkReq.onsuccess = function () {
          const existente = checkReq.result;

          // RN-07: integridad de órdenes ya sincronizadas.
          if (existente && isSynced(existente)) {
            abortWith(new Error('RN-07: La orden ' + orden.folioOrden + ' ya está sincronizada y bloqueada contra edición.'));
            return;
          }

          const equipoNormalizado = Object.assign({}, equipo, {
            numeroSerie: String(numeroSerie).trim(),
            accesoriosRecibidos: equipo.accesoriosRecibidos || [],
            fotosEvidenciaBase64: equipo.fotosEvidenciaBase64 || orden.fotosEvidenciaBase64 || []
          });

          const ahora = new Date().toISOString();
          const registroOutbox = Object.assign({}, orden, {
            equipo: equipoNormalizado,
            estatusReparacion: orden.estatusReparacion || 'recibido',
            estado: ESTADOS_SYNC.PENDIENTE,
            estadoSincronizacion: ESTADOS_SYNC.PENDIENTE,
            tipoOperacion: TIPOS_OPERACION.CREAR_ORDEN,
            fechaRegistroLocal: orden.fechaRegistroLocal || ahora,
            fechaActualizacion: orden.fechaActualizacion || ahora,
            recepcionOriginal: originalReceptionSnapshot(orden, equipoNormalizado),
            originalReceptionLocked: orden.originalReceptionLocked === true
          });

          const entradaBitacora = {
            folioOrden: registroOutbox.folioOrden,
            numeroSerie: equipoNormalizado.numeroSerie,
            estatusReparacion: registroOutbox.estatusReparacion || 'recibido',
            idTecnico: registroOutbox.idTecnicoAsignado || null,
            observacion: 'Recepción registrada en campo',
            fechaRegistro: ahora
          };

          try {
            outboxStore.put(registroOutbox);
            bitacoraStore.add(entradaBitacora);
          } catch (error) {
            abortWith(error);
          }
        };

        checkReq.onerror = function () {
          abortWith(checkReq.error || new Error('Error verificando folioOrden existente.'));
        };

        tx.oncomplete = function () {
          if (settled) {
            return;
          }

          settled = true;
          resolve({
            ok: true,
            folioOrden: orden.folioOrden,
            estado: ESTADOS_SYNC.PENDIENTE,
            estadoSincronizacion: ESTADOS_SYNC.PENDIENTE
          });
        };

        tx.onerror = function (event) {
          rejectOnce(tx.error || (event.target && event.target.error) || new Error('Error al guardar la orden en Outbox.'));
        };

        tx.onabort = function () {
          rejectOnce(tx.error || new Error('Transacción Outbox abortada.'));
        };
      });
    });
  }

  /**
   * Obtiene órdenes filtradas por estado de sincronización.
   * @param {string} estado pendiente | sincronizado | rechazado
   */
  function obtenerOrdenesPorEstadoSync(estado) {
    return abrirDB().then(function (db) {
      const tx = db.transaction([STORES.OUTBOX], 'readonly');
      const index = tx.objectStore(STORES.OUTBOX).index('idx_estadoSync');
      const request = index.getAll(estado);
      return requestPromise(request).then(function (result) {
        return result || [];
      });
    });
  }

  /**
   * Alias para consumidores que usan el nombre de campo `estado` del MD.
   */
  function obtenerOrdenesPorEstado(estado) {
    return abrirDB().then(function (db) {
      const tx = db.transaction([STORES.OUTBOX], 'readonly');
      const index = tx.objectStore(STORES.OUTBOX).index('idx_estado');
      const request = index.getAll(estado);
      return requestPromise(request).then(function (result) {
        return result || [];
      });
    });
  }

  function obtenerOrdenesPendientes() {
    return obtenerOrdenesPorEstadoSync(ESTADOS_SYNC.PENDIENTE);
  }

  function obtenerTodasLasOrdenes() {
    return obtenerTodos(STORES.OUTBOX);
  }

  function obtenerOrdenPorFolio(folioOrden) {
    return obtenerPorClave(STORES.OUTBOX, folioOrden);
  }

  /**
   * Actualiza el ciclo de vida de sincronización de una orden en Outbox.
   * NO modifica datos de recepción original. RN-07.
   * Cuando pasa a 'sincronizado', marca originalReceptionLocked=true.
   */
  function actualizarEstadoSync(folioOrden, nuevoEstado, detalleError) {
    const estadosValidos = [ESTADOS_SYNC.PENDIENTE, ESTADOS_SYNC.SINCRONIZADO, ESTADOS_SYNC.RECHAZADO];

    if (estadosValidos.indexOf(nuevoEstado) === -1) {
      return Promise.reject(new Error('Estado de sincronización inválido: ' + nuevoEstado));
    }

    return abrirDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        let tx;
        let settled = false;

        try {
          tx = db.transaction([STORES.OUTBOX], 'readwrite');
        } catch (error) {
          reject(error);
          return;
        }

        const store = tx.objectStore(STORES.OUTBOX);
        const req = store.get(folioOrden);

        function rejectOnce(error) {
          if (settled) {
            return;
          }

          settled = true;
          reject(error);
        }

        function abortWith(error) {
          try {
            tx.abort();
          } catch (ignore) { /* noop */ }

          rejectOnce(error);
        }

        req.onsuccess = function () {
          const orden = req.result;

          if (!orden) {
            abortWith(new Error('Orden no encontrada: ' + folioOrden));
            return;
          }

          // RN-07: sólo se tocan campos de sincronización, no recepción original.
          orden.estado = nuevoEstado;
          orden.estadoSincronizacion = nuevoEstado;
          orden.fechaUltimaSync = new Date().toISOString();

          if (nuevoEstado === ESTADOS_SYNC.SINCRONIZADO) {
            orden.originalReceptionLocked = true;
          }

          if (detalleError) {
            orden.ultimoErrorSync = detalleError;
          } else {
            delete orden.ultimoErrorSync;
          }

          try {
            store.put(orden);
          } catch (error) {
            abortWith(error);
          }
        };

        req.onerror = function () {
          abortWith(req.error || new Error('Error leyendo orden para actualizar sync.'));
        };

        tx.oncomplete = function () {
          if (settled) {
            return;
          }

          settled = true;
          resolve({ folioOrden: folioOrden, estado: nuevoEstado, estadoSincronizacion: nuevoEstado });
        };

        tx.onerror = function (event) {
          rejectOnce(tx.error || (event.target && event.target.error) || new Error('Error al actualizar estado de sincronización.'));
        };

        tx.onabort = function () {
          rejectOnce(tx.error || new Error('Transacción de sincronización abortada.'));
        };
      });
    });
  }

  /**
   * RN-07: Única mutación permitida sobre orden sincronizada es cambiar estatusReparacion.
   * Encola la operación en outbox_ordenes y registra el movimiento en bitacora_taller.
   * NO altera fotos iniciales, número de serie, coordenadas de ingreso ni recepcionOriginal.
   *
   * Nota: validaciones de negocio RN-01..RN-06 pertenecen al Integrante 4;
   * esta función sólo persiste el cambio de estatus de forma atómica.
   */
  function actualizarEstatusOrden(folioOrden, nuevoEstatus, observacion, idTecnico) {
    if (ESTATUS_REPARACION.indexOf(nuevoEstatus) === -1) {
      return Promise.reject(new Error('estatusReparacion inválido: ' + nuevoEstatus));
    }

    return abrirDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        let tx;
        let settled = false;

        try {
          tx = db.transaction([STORES.OUTBOX, STORES.BITACORA], 'readwrite');
        } catch (error) {
          reject(error);
          return;
        }

        const outboxStore = tx.objectStore(STORES.OUTBOX);
        const bitacoraStore = tx.objectStore(STORES.BITACORA);
        const req = outboxStore.get(folioOrden);

        function rejectOnce(error) {
          if (settled) {
            return;
          }

          settled = true;
          reject(error);
        }

        function abortWith(error) {
          try {
            tx.abort();
          } catch (ignore) { /* noop */ }

          rejectOnce(error);
        }

        req.onsuccess = function () {
          const orden = req.result;

          if (!orden) {
            abortWith(new Error('No existe la orden ' + folioOrden));
            return;
          }

          // RN-07: no se modifican fotos, numeroSerie, coordenadas ni recepcionOriginal.
          orden.estatusReparacion = nuevoEstatus;
          orden.estado = ESTADOS_SYNC.PENDIENTE;
          orden.estadoSincronizacion = ESTADOS_SYNC.PENDIENTE;
          orden.tipoOperacion = TIPOS_OPERACION.ACTUALIZAR_ESTATUS;
          orden.fechaActualizacion = new Date().toISOString();

          try {
            outboxStore.put(orden);
            bitacoraStore.add({
              folioOrden: folioOrden,
              numeroSerie: getNumeroSerie(orden),
              estatusReparacion: nuevoEstatus,
              idTecnico: idTecnico || orden.idTecnicoAsignado || null,
              observacion: observacion || 'Cambio de estatus a ' + nuevoEstatus,
              fechaRegistro: new Date().toISOString()
            });
          } catch (error) {
            abortWith(error);
          }
        };

        req.onerror = function () {
          abortWith(req.error || new Error('Error leyendo orden para actualizar estatus.'));
        };

        tx.oncomplete = function () {
          if (settled) {
            return;
          }

          settled = true;
          resolve({ ok: true, folioOrden: folioOrden, estatusReparacion: nuevoEstatus, estado: ESTADOS_SYNC.PENDIENTE, estadoSincronizacion: ESTADOS_SYNC.PENDIENTE });
        };

        tx.onerror = function (event) {
          rejectOnce(tx.error || (event.target && event.target.error) || new Error('Error al actualizar estatus de la orden.'));
        };

        tx.onabort = function () {
          rejectOnce(tx.error || new Error('Transacción de estatus abortada.'));
        };
      });
    });
  }

  // =========================================================================
  // BITÁCORA + RN-04 (REINGRESO POR GARANTÍA < 30 DÍAS)
  // =========================================================================

  function obtenerBitacoraPorFolio(folioOrden) {
    return abrirDB().then(function (db) {
      const tx = db.transaction([STORES.BITACORA], 'readonly');
      const index = tx.objectStore(STORES.BITACORA).index('idx_folioOrden');
      const request = index.getAll(folioOrden);
      return requestPromise(request).then(function (result) {
        return result || [];
      });
    });
  }

  function obtenerBitacoraPorSerie(numeroSerie) {
    return abrirDB().then(function (db) {
      const tx = db.transaction([STORES.BITACORA], 'readonly');
      const index = tx.objectStore(STORES.BITACORA).index('idx_numeroSerie');
      const request = index.getAll(String(numeroSerie || '').trim());
      return requestPromise(request).then(function (result) {
        return result || [];
      });
    });
  }

  /**
   * RN-04:
   * Consulta bitacora_taller por numeroSerie.
   * Si existe orden previa con estatus 'entregado' para mismo número de serie
   * con menos de 30 días naturales, devuelve esGarantia=true.
   *
   * La aplicación de mano de obra $0.00 / esGarantia en cotización corresponde al Integrante 4;
   * aquí se entrega el dato persistido verificable.
   *
   * @returns {Promise<{esGarantia:boolean,diasTranscurridos:number|null,registroPrevio:object|null}>}
   */
  function verificarGarantiaPorSerie(numeroSerie) {
    const serie = numeroSerie ? String(numeroSerie).trim() : '';

    if (!serie) {
      return Promise.resolve({ esGarantia: false, diasTranscurridos: null, registroPrevio: null });
    }

    return obtenerBitacoraPorSerie(serie).then(function (registros) {
      const ahoraMs = Date.now();
      const MS_POR_DIA = 1000 * 60 * 60 * 24;
      let mejorCoincidencia = null;
      let menorDias = null;

      for (let i = 0; i < registros.length; i++) {
        const reg = registros[i];

        if (reg.estatusReparacion === 'entregado' && reg.fechaRegistro) {
          const fechaMs = Date.parse(reg.fechaRegistro);

          if (!isNaN(fechaMs)) {
            const dias = Math.floor((ahoraMs - fechaMs) / MS_POR_DIA);

            if (dias >= 0 && dias < 30) {
              if (menorDias === null || dias < menorDias) {
                menorDias = dias;
                mejorCoincidencia = reg;
              }
            }
          }
        }
      }

      return {
        esGarantia: mejorCoincidencia !== null,
        diasTranscurridos: menorDias,
        registroPrevio: mejorCoincidencia
      };
    });
  }

  function guardarEntradaBitacora(entrada) {
    return guardarRegistro(STORES.BITACORA, entrada);
  }

  // =========================================================================
  // SINCRONIZACIÓN DEL OUTBOX (Integrante 3)
  // Todas las peticiones se resuelven con TechFixMockServidor: no hay backend.
  // =========================================================================

  // Evita dos sincronizaciones simultáneas (manual + Background Sync).
  let syncEnCurso = null;

  function obtenerServidorSimulado() {
    const servidor = global.TechFixMockServidor;

    if (!servidor || typeof servidor.enviarOperacion !== 'function') {
      return Promise.reject(new Error(
        'TechFixMockServidor no disponible: la sincronización requiere el servidor simulado.'
      ));
    }

    return Promise.resolve(servidor);
  }

  function construirOperacionRemota(orden) {
    const tipoOperacion = orden.tipoOperacion === TIPOS_OPERACION.ACTUALIZAR_ESTATUS
      ? TIPOS_OPERACION.ACTUALIZAR_ESTATUS
      : TIPOS_OPERACION.CREAR_ORDEN;

    return {
      folioOrden: orden.folioOrden,
      tipoOperacion: tipoOperacion,
      numeroSerie: (orden.equipo && orden.equipo.numeroSerie) || orden.numeroSerie || '',
      estatusReparacion: orden.estatusReparacion || null,
      orden: Object.assign({}, orden)
    };
  }

  /**
   * FALLO_RED / errores desconocidos => el folio sigue 'pendiente' (reintento).
   * RECHAZADO_SERVIDOR (4xx simulado) => el folio pasa a 'rechazado'.
   */
  function clasificarErrorSync(error) {
    const codigo = error && error.codigo ? String(error.codigo) : '';
    const mensaje = error && error.message ? error.message : 'Error desconocido de sincronización.';

    if (codigo === 'RECHAZADO_SERVIDOR') {
      return { estado: ESTADOS_SYNC.RECHAZADO, detalle: 'RECHAZADO_SERVIDOR: ' + mensaje };
    }

    return {
      estado: ESTADOS_SYNC.PENDIENTE,
      detalle: (codigo || 'FALLO_RED') + ': ' + mensaje
    };
  }

  /** Envía una operación al servidor simulado; NUNCA rechaza: devuelve un resultado. */
  function enviarUnaOperacion(orden) {
    const tipoOperacion = orden.tipoOperacion || TIPOS_OPERACION.CREAR_ORDEN;

    return obtenerServidorSimulado()
      .then(function (servidor) {
        return servidor.enviarOperacion(construirOperacionRemota(orden));
      })
      .then(function (respuesta) {
        return {
          folioOrden: orden.folioOrden,
          tipoOperacion: tipoOperacion,
          estado: ESTADOS_SYNC.SINCRONIZADO,
          detalle: null,
          respuesta: respuesta || null
        };
      })
      .catch(function (error) {
        const clasificacion = clasificarErrorSync(error);

        return {
          folioOrden: orden.folioOrden,
          tipoOperacion: tipoOperacion,
          estado: clasificacion.estado,
          detalle: clasificacion.detalle,
          respuesta: null
        };
      });
  }

  /**
   * Aplica todos los resultados en UNA transacción readwrite.
   * Resuelve en tx.oncomplete; rechaza en tx.onerror / tx.onabort.
   * No altera recepcionOriginal; sólo marca originalReceptionLocked en éxito (RN-07).
   */
  function aplicarResultadosSync(resultados) {
    if (!resultados.length) {
      return Promise.resolve([]);
    }

    return abrirDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        let tx;
        let settled = false;
        const actualizados = [];

        try {
          tx = db.transaction([STORES.OUTBOX], 'readwrite');
        } catch (error) {
          reject(error);
          return;
        }

        const store = tx.objectStore(STORES.OUTBOX);

        function rejectOnce(error) {
          if (settled) {
            return;
          }

          settled = true;
          reject(error);
        }

        function abortWith(error) {
          try {
            tx.abort();
          } catch (ignore) { /* noop */ }

          rejectOnce(error);
        }

        resultados.forEach(function (resultado) {
          const req = store.get(resultado.folioOrden);

          req.onsuccess = function () {
            const orden = req.result;

            if (!orden) {
              actualizados.push({ folioOrden: resultado.folioOrden, estado: 'no_encontrado' });
              return;
            }

            orden.estado = resultado.estado;
            orden.estadoSincronizacion = resultado.estado;
            orden.fechaUltimaSync = new Date().toISOString();

            if (resultado.estado === ESTADOS_SYNC.SINCRONIZADO) {
              orden.originalReceptionLocked = true;
              delete orden.ultimoErrorSync;

              if (resultado.respuesta && resultado.respuesta.idServidor) {
                orden.idServidor = resultado.respuesta.idServidor;
              }
            } else {
              orden.ultimoErrorSync = resultado.detalle || 'Error de sincronización sin detalle.';
            }

            try {
              store.put(orden);
              actualizados.push({ folioOrden: resultado.folioOrden, estado: resultado.estado });
            } catch (error) {
              abortWith(error);
            }
          };

          req.onerror = function () {
            abortWith(req.error || new Error('Error leyendo orden para aplicar resultado de sync.'));
          };
        });

        tx.oncomplete = function () {
          if (settled) {
            return;
          }

          settled = true;
          resolve(actualizados);
        };

        tx.onerror = function (event) {
          rejectOnce(tx.error || (event.target && event.target.error) ||
            new Error('Error al persistir los resultados de sincronización.'));
        };

        tx.onabort = function () {
          rejectOnce(tx.error || new Error('Transacción de sincronización abortada.'));
        };
      });
    });
  }

  /**
   * Sincroniza TODAS las órdenes 'pendiente' del outbox contra el servidor simulado.
   *
   * @returns {Promise<{ok:boolean,total:number,sincronizados:number,rechazados:number,
   *                    pendientes:number,duracionMs:number,folios:object,actualizados:array}>}
   */
  function syncOutbox() {
    if (syncEnCurso) {
      return syncEnCurso;
    }

    const inicio = Date.now();

    syncEnCurso = obtenerOrdenesPendientes()
      .then(function (ordenes) {
        return Promise.all(ordenes.map(enviarUnaOperacion));
      })
      .then(function (resultados) {
        return aplicarResultadosSync(resultados).then(function (actualizados) {
          const sincronizados = resultados.filter(function (r) { return r.estado === ESTADOS_SYNC.SINCRONIZADO; });
          const rechazados = resultados.filter(function (r) { return r.estado === ESTADOS_SYNC.RECHAZADO; });
          const pendientes = resultados.filter(function (r) { return r.estado === ESTADOS_SYNC.PENDIENTE; });

          return {
            ok: rechazados.length === 0 && pendientes.length === 0,
            total: resultados.length,
            sincronizados: sincronizados.length,
            rechazados: rechazados.length,
            pendientes: pendientes.length,
            duracionMs: Date.now() - inicio,
            folios: {
              sincronizados: sincronizados.map(function (r) { return r.folioOrden; }),
              rechazados: rechazados.map(function (r) { return r.folioOrden; }),
              pendientes: pendientes.map(function (r) { return r.folioOrden; })
            },
            actualizados: actualizados
          };
        });
      })
      .then(
        function (resumen) {
          syncEnCurso = null;
          return resumen;
        },
        function (error) {
          syncEnCurso = null;
          throw error;
        }
      );

    return syncEnCurso;
  }

  // =========================================================================
  // EXPOSICIÓN GLOBAL SEGURA (window + Service Worker)
  // =========================================================================

  const api = {
    DB_NAME: DB_NAME,
    DB_VERSION: DB_VERSION,
    STORES: STORES,
    ESTADOS_SYNC: ESTADOS_SYNC,
    ESTATUS_REPARACION: ESTATUS_REPARACION,
    TIPOS_OPERACION: TIPOS_OPERACION,

    abrirDB: abrirDB,

    obtenerTodos: obtenerTodos,
    obtenerPorClave: obtenerPorClave,
    guardarRegistro: guardarRegistro,
    guardarLote: guardarLote,
    eliminarRegistro: eliminarRegistro,

    guardarCatalogoServicios: guardarCatalogoServicios,
    obtenerCatalogoServicios: obtenerCatalogoServicios,
    obtenerCatalogoPorCodigo: obtenerCatalogoPorCodigo,

    guardarClientes: guardarClientes,
    obtenerClientes: obtenerClientes,
    obtenerClientePorId: obtenerClientePorId,

    guardarNuevaOrden: guardarNuevaOrden,
    obtenerOrdenesPorEstadoSync: obtenerOrdenesPorEstadoSync,
    obtenerOrdenesPorEstado: obtenerOrdenesPorEstado,
    obtenerOrdenesPendientes: obtenerOrdenesPendientes,
    obtenerTodasLasOrdenes: obtenerTodasLasOrdenes,
    obtenerOrdenPorFolio: obtenerOrdenPorFolio,
    actualizarEstadoSync: actualizarEstadoSync,
    actualizarEstatusOrden: actualizarEstatusOrden,
    syncOutbox: syncOutbox,

    obtenerBitacoraPorFolio: obtenerBitacoraPorFolio,
    obtenerBitacoraPorSerie: obtenerBitacoraPorSerie,
    verificarGarantiaPorSerie: verificarGarantiaPorSerie,
    guardarEntradaBitacora: guardarEntradaBitacora
  };

  // Nombre principal usado por este módulo.
  global.TechFixDB = api;
  // Alias para app.js / member3 sin modificar archivos del Integrante 3.
  global.DBHelper = api;
})(typeof self !== 'undefined' ? self : window);
