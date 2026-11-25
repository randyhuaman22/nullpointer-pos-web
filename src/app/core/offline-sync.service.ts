import { Injectable, signal } from '@angular/core';
import {
  AccionPendienteSync,
  Borrador,
  Mesa,
  Pedido,
  Producto,
  Sesion,
  SnapshotOffline,
  SolicitudEmitirComprobante,
  huellaOffline
} from './models';

@Injectable({ providedIn: 'root' })
export class OfflineSyncService {
  private readonly SNAPSHOT_VERSION = 2;
  private readonly SESION_MAX_MS = 24 * 60 * 60 * 1000;
  private readonly CACHE_STALE_MS = 12 * 60 * 60 * 1000;
  readonly online = signal<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  readonly syncing = signal<boolean>(false);

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => this.online.set(true));
      window.addEventListener('offline', () => this.online.set(false));
    }
  }

  migrarServidorAnterior(servidorActual: string): void {
    try {
      const anterior = localStorage.getItem('np_api_url')?.trim();
      if (!anterior || !servidorActual || anterior === servidorActual) return;
      const prefijos = ['np_sesion:', 'np_pinhash:', 'np_sesion_guardada:'];
      for (const prefijo of prefijos) {
        const origen = `${prefijo}${anterior}`;
        const destino = `${prefijo}${servidorActual}`;
        const valor = localStorage.getItem(origen);
        if (valor != null && localStorage.getItem(destino) == null) localStorage.setItem(destino, valor);
      }
      // Las colas y cachés incluyen usuario al final de la clave.
      for (let i = 0; i < localStorage.length; i++) {
        const clave = localStorage.key(i);
        if (!clave || !clave.includes(`:${anterior}:`)) continue;
        const destino = clave.replace(`:${anterior}:`, `:${servidorActual}:`);
        if (localStorage.getItem(destino) == null) {
          const valor = localStorage.getItem(clave);
          if (valor != null) localStorage.setItem(destino, valor);
        }
      }
      localStorage.removeItem('np_api_url');
    } catch {
      // La migración es opcional; nunca debe impedir el inicio de sesión.
    }
  }

  private readJson<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  }

  private writeJson(key: string, value: unknown): void {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage quota ignored cleanly
    }
  }

  guardarSesionOffline(servidor: string, sesion: Sesion, codigo: string, pin: string): void {
    this.writeJson(`np_sesion:${servidor}`, sesion);
    localStorage.setItem(`np_pinhash:${servidor}`, huellaOffline(codigo, pin));
    localStorage.setItem(`np_sesion_guardada:${servidor}`, String(Date.now()));
  }

  ultimaSesion(servidor: string): Sesion | null {
    return this.readJson<Sesion | null>(`np_sesion:${servidor}`, null);
  }

  verificarPinOffline(servidor: string, codigo: string, pin: string): boolean {
    const saved = localStorage.getItem(`np_pinhash:${servidor}`) || '';
    return saved.length > 0 && saved === huellaOffline(codigo, pin);
  }

  sesionOfflineVigente(servidor: string, codigo: string, pin: string, ahora = Date.now()): boolean {
    const sesion = this.ultimaSesion(servidor);
    const guardada = Number(localStorage.getItem(`np_sesion_guardada:${servidor}`) || 0);
    if (!sesion?.token || !sesion.usuario || !guardada) return false;
    const edad = ahora - guardada;
    return edad >= 0 && edad <= this.SESION_MAX_MS &&
      String(sesion.usuario.codigoTrabajador || '').toUpperCase() === codigo.trim().toUpperCase() &&
      this.verificarPinOffline(servidor, codigo, pin);
  }

  edadCacheMs(servidor: string, usuario: string, ahora = Date.now()): number | null {
    const snapshot = this.cache(servidor, usuario);
    const guardado = Number(snapshot.guardadoEnEpochMs || 0);
    if (!guardado) return null;
    return Math.max(0, ahora - guardado);
  }

  cacheEstaDesactualizada(servidor: string, usuario: string, ahora = Date.now()): boolean {
    const edad = this.edadCacheMs(servidor, usuario, ahora);
    return edad == null || edad > this.CACHE_STALE_MS;
  }

  borradores(servidor: string, usuario: string): Borrador[] {
    return this.readJson<Borrador[]>(`np_borradores:${servidor}:${usuario}`, []);
  }

  guardarBorradores(servidor: string, usuario: string, datos: Borrador[]): void {
    this.writeJson(`np_borradores:${servidor}:${usuario}`, datos);
  }

  colaSync(servidor: string, usuario: string): AccionPendienteSync[] {
    const cola = this.readJson<AccionPendienteSync[]>(`np_colasync:${servidor}:${usuario}`, []);
    return cola.map(item => ({ ...item, creadaEnEpochMs: item.creadaEnEpochMs || Date.now(), intentos: item.intentos || 0 }));
  }

  guardarColaSync(servidor: string, usuario: string, cola: AccionPendienteSync[]): void {
    this.writeJson(`np_colasync:${servidor}:${usuario}`, cola.map(item => ({
      ...item,
      creadaEnEpochMs: item.creadaEnEpochMs || Date.now(),
      intentos: item.intentos || 0
    })));
  }

  emisiones(servidor: string, usuario: string): SolicitudEmitirComprobante[] {
    return this.readJson<SolicitudEmitirComprobante[]>(`np_emisiones:${servidor}:${usuario}`, []);
  }

  guardarEmisiones(servidor: string, usuario: string, datos: SolicitudEmitirComprobante[]): void {
    this.writeJson(`np_emisiones:${servidor}:${usuario}`, datos);
  }

  cache(servidor: string, usuario: string): SnapshotOffline {
    const defecto: SnapshotOffline = {
      version: this.SNAPSHOT_VERSION,
      guardadoEnEpochMs: 0,
      mesas: [],
      categorias: [],
      productos: [],
      productosTodos: [],
      pedidosSalon: [],
      cocina: [],
      pendientesCobro: [],
      turnoCaja: null
    };
    const guardada = this.readJson<Partial<SnapshotOffline>>(`np_cache:${servidor}:${usuario}`, {});
    return {
      ...defecto,
      ...guardada,
      mesas: Array.isArray(guardada.mesas) ? guardada.mesas : [],
      categorias: Array.isArray(guardada.categorias) ? guardada.categorias : [],
      productos: Array.isArray(guardada.productos) ? guardada.productos : [],
      productosTodos: Array.isArray(guardada.productosTodos) ? guardada.productosTodos : [],
      pedidosSalon: Array.isArray(guardada.pedidosSalon) ? guardada.pedidosSalon : [],
      cocina: Array.isArray(guardada.cocina) ? guardada.cocina : [],
      pendientesCobro: Array.isArray(guardada.pendientesCobro) ? guardada.pendientesCobro : []
    };
  }

  guardarCache(servidor: string, usuario: string, snapshot: SnapshotOffline): void {
    this.writeJson(`np_cache:${servidor}:${usuario}`, {
      ...snapshot,
      version: this.SNAPSHOT_VERSION,
      guardadoEnEpochMs: Date.now()
    });
  }

  aplicarColaSobreEstado(
    base: {
      mesas: Mesa[];
      pedidosSalon: Pedido[];
      cocina: Pedido[];
      pendientesCobro: Pedido[];
      productos: Producto[];
      productosTodos: Producto[];
    },
    cola: AccionPendienteSync[],
    codigoMozo: string
  ) {
    let mesas = [...base.mesas];
    let salon = base.pedidosSalon.filter(p => p.idPedido > 0);
    let cocina = [...base.cocina];
    let cobro = [...base.pendientesCobro];
    let prods = [...base.productos];
    let prodsTodos = [...base.productosTodos];

    for (const accion of cola) {
      if (accion.tipo === 'ENVIAR_PEDIDO_MOZO') {
        const idLoc = Number(accion.idPedidoLocal ?? accion.idPedido ?? -1);
        const codLocal = 'LOCAL-' + String(Math.abs(idLoc)).slice(-4);
        const mesaCod = accion.codigoMesa || mesas.find(m => m.idMesa === accion.idMesa)?.codigoMesa || `M${accion.idMesa ?? 0}`;
        const lineas = (accion.lineas || []).map(l => ({ ...l, estado: 'PENDIENTE' }));
        const impCent = lineas.reduce((acc, l) => acc + l.precioCentimos * l.cantidad, 0);
        const pedidoOffline: Pedido = {
          idPedido: idLoc,
          codigoPedido: codLocal,
          idMesa: Number(accion.idMesa ?? 0),
          codigoMesa: mesaCod,
          codigoMozo,
          estado: 'PEDIDO_POR_SINCRONIZAR',
          importeCentimos: impCent,
          importeTotal: impCent / 100,
          observaciones: accion.observaciones || null,
          fechaEnvio: accion.fechaRegistroOffline || null,
          fechaCreacion: accion.fechaRegistroOffline || null,
          lineas
        };
        salon = salon.filter(p => p.idPedido !== idLoc && !(accion.idMesa != null && p.idMesa === accion.idMesa && p.idPedido < 0));
        salon.push(pedidoOffline);
        if (accion.idMesa != null) {
          mesas = mesas.map(m => (m.idMesa === accion.idMesa ? { ...m, estado: 'OCUPADA' } : m));
        }
      } else if (accion.tipo === 'MARCAR_PLATO_LISTO') {
        const idDet = accion.idDetalle;
        if (!idDet) continue;
        const marcar = (lista: Pedido[]): Pedido[] =>
          lista.map(p => {
            if (!p.lineas.some(l => l.idDetalle === idDet)) return p;
            const lineasAct = p.lineas.map(l => (l.idDetalle === idDet ? { ...l, estado: 'LISTO_POR_SINCRONIZAR' } : l));
            const todas = lineasAct
              .filter(l => l.estado !== 'ANULADO')
              .every(l => ['LISTO', 'LISTO_POR_SINCRONIZAR', 'ENTREGADO'].includes(l.estado));
            return { ...p, lineas: lineasAct, estado: todas ? 'LISTO_POR_SINCRONIZAR' : p.estado };
          });
        cocina = marcar(cocina);
        salon = marcar(salon);
        cobro = marcar(cobro);
      } else if (accion.tipo === 'MARCAR_PEDIDO_LISTO') {
        const idPed = accion.idPedido;
        if (!idPed) continue;
        const marcarTodo = (lista: Pedido[]): Pedido[] =>
          lista.map(p =>
            p.idPedido !== idPed
              ? p
              : {
                  ...p,
                  estado: 'LISTO_POR_SINCRONIZAR',
                  lineas: p.lineas.map(l => (l.estado === 'ANULADO' ? l : { ...l, estado: 'LISTO_POR_SINCRONIZAR' }))
                }
          );
        cocina = marcarTodo(cocina);
        salon = marcarTodo(salon);
        cobro = marcarTodo(cobro);
      } else if (accion.tipo === 'CAMBIAR_DISPONIBILIDAD') {
        const idProd = accion.idProducto;
        const disp = accion.disponible !== false;
        if (!idProd) continue;
        prodsTodos = prodsTodos.map(p => (p.idProducto === idProd ? { ...p, disponible: disp } : p));
        if (disp) {
          const found = prodsTodos.find(p => p.idProducto === idProd);
          if (found && !prods.some(p => p.idProducto === idProd)) prods.push(found);
        } else {
          prods = prods.filter(p => p.idProducto !== idProd);
        }
      } else if (accion.tipo === 'COBRAR_PEDIDO') {
        const idPed = accion.idPedido;
        if (!idPed) continue;
        cobro = cobro.filter(p => p.idPedido !== idPed);
        salon = salon.filter(p => p.idPedido !== idPed);
        cocina = cocina.filter(p => p.idPedido !== idPed);
        if (accion.idMesa != null) {
          mesas = mesas.map(m => (m.idMesa === accion.idMesa ? { ...m, estado: 'LIBRE' } : m));
        }
      }
    }

    return { mesas, pedidosSalon: salon, cocina, pendientesCobro: cobro, productos: prods, productosTodos: prodsTodos };
  }
}
