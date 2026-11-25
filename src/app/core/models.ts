export type Section =
  | 'dashboard'
  | 'mesas'
  | 'comanda'
  | 'grupos'
  | 'menu'
  | 'categorias'
  | 'estaciones'
  | 'cocina'
  | 'caja'
  | 'comprobantes'
  | 'inventario'
  | 'compras'
  | 'mermas'
  | 'recetas'
  | 'usuarios'
  | 'reportes'
  | 'auditoria'
  | 'perfil';

export interface Usuario {
  idUsuario: number;
  codigoTrabajador: string;
  nombreCompleto: string;
  rol: string;
  correo?: string | null;
  activo?: boolean;
}

export interface Sesion {
  token: string;
  usuario: Usuario;
}

export interface Mesa {
  idMesa: number;
  codigoMesa: string;
  nombreArea: string;
  capacidad: number;
  estado: string;
  activo?: boolean;
}

export interface Categoria {
  idCategoria: number;
  nombre: string;
  descripcion?: string | null;
  areaNegocio?: string | null;
  ordenVisualizacion?: number;
  activo?: boolean;
}

export interface Producto {
  idProducto: number;
  codigoProducto?: string | null;
  nombre: string;
  descripcion?: string | null;
  urlImagen?: string | null;
  precioUnitario: number;
  precioCentimos: number;
  categoria: string;
  idCategoria?: number;
  estacion?: string | null;
  idEstacionCocina?: number;
  tiempoPreparacionMinutos?: number;
  disponible: boolean;
  destacado?: boolean;
  activo?: boolean;
  ordenVisualizacion?: number;
}

export interface OpcionSeleccionada {
  idOpcion: number;
  cantidad: number;
  nombre?: string;
  precioAdicional?: number;
}

export interface LineaPedido {
  idDetalle?: number | null;
  idProducto: number;
  nombre: string;
  precioCentimos: number;
  cantidad: number;
  observaciones: string;
  estado: string;
  opciones?: OpcionSeleccionada[];
}

export interface Pedido {
  idPedido: number;
  codigoPedido: string;
  idMesa: number;
  codigoMesa: string;
  codigoMozo: string;
  estado: string;
  importeCentimos: number;
  importeTotal: number;
  observaciones?: string | null;
  fechaEnvio?: string | null;
  fechaCreacion?: string | null;
  minutosTranscurridos?: number | null;
  nivelDemora?: string | null;
  lineas: LineaPedido[];
}

export interface Borrador {
  idMesa: number;
  lineas: LineaPedido[];
  observaciones: string;
  idPedido?: number | null;
  creacionIncierta?: boolean;
  llaveIdempotencia?: string;
}

export type TipoAccionSync =
  | 'ENVIAR_PEDIDO_MOZO'
  | 'MARCAR_PLATO_LISTO'
  | 'MARCAR_PEDIDO_LISTO'
  | 'CAMBIAR_DISPONIBILIDAD'
  | 'COBRAR_PEDIDO';

export interface ParteCobroSync {
  metodo: string;
  importe: number;
  operacion?: string | null;
}

export interface AccionPendienteSync {
  idLocal: string;
  tipo: TipoAccionSync;
  llaveIdempotencia: string;
  descripcion: string;
  ultimoError?: string | null;
  /** Metadatos de reintento persistidos para no golpear el backend en bucle. */
  intentos?: number;
  proximoIntentoEpochMs?: number;
  creadaEnEpochMs?: number;
  idMesa?: number | null;
  codigoMesa?: string;
  idPedidoLocal?: number | null;
  idPedido?: number | null;
  idDetalle?: number | null;
  idProducto?: number | null;
  disponible?: boolean;
  observaciones?: string;
  lineas?: LineaPedido[];
  enviarACocina?: boolean;
  fechaRegistroOffline?: string | null;
  idTurnoCaja?: number | null;
  metodoPago?: string;
  recibidoEfectivo?: number;
  totalPedido?: number;
  operacionDigital?: string;
  ultimos4Digital?: string;
  partesMixto?: ParteCobroSync[];
  emitirSunat?: boolean;
  tipoComprobante?: string;
  tipoDoc?: string;
  numDoc?: string;
  razonSocial?: string;
  direccion?: string;
  correo?: string | null;
  telefonoWhatsapp?: string | null;
  enviarWhatsapp?: boolean;
}

export interface SolicitudEmitirComprobante {
  idPedido: number;
  idPago: number;
  modalidad: string;
  tipoComprobante: string;
  tipoDocumento?: string | null;
  numeroDocumento?: string | null;
  nombreCompleto?: string | null;
  direccion?: string | null;
  correo?: string | null;
  telefono?: string | null;
}

export interface SnapshotOffline {
  /** Versión del formato local; permite evolucionar la caché sin romper sesiones existentes. */
  version?: number;
  guardadoEnEpochMs?: number;
  sesion?: Sesion;
  mesas: Mesa[];
  categorias: Categoria[];
  productos: Producto[];
  productosTodos: Producto[];
  pedidosSalon: Pedido[];
  cocina: Pedido[];
  pendientesCobro: Pedido[];
  turnoCaja: any | null;
}

export function toNumber(val: unknown, fallback = 0): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = Number(val.trim());
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

export function centimos(raw: unknown): number {
  const num = toNumber(raw, 0);
  return Math.round(num * 100);
}

export function dinero(cents: number): string {
  const neg = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.round(cents));
  const soles = Math.floor(abs / 100);
  const rem = String(abs % 100).padStart(2, '0');
  return `${neg}S/ ${soles}.${rem}`;
}

export function dineroSoles(amount: unknown): string {
  return dinero(centimos(amount));
}

export function huellaOffline(codigo: string, pin: string): string {
  const raw = `${codigo.trim().toUpperCase()}|${pin.trim()}|wendys-offline`;
  let h1 = 0x811c9dc5 | 0;
  let h2 = 0x1a2b3c4d | 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = (Math.imul(h2, 31) + ch) | 0;
  }
  return `${h1}:${h2}:${raw.length}`;
}

export function formatearHoraLima(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  try {
    return new Intl.DateTimeFormat('es-PE', {
      timeZone: 'America/Lima',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(d);
  } catch {
    return d.toLocaleString('es-PE');
  }
}

export function extractErrorMessage(e: any, fallback = 'No se pudo completar la operación.'): string {
  return e?.error?.mensaje || e?.error?.message || e?.error?.error || e?.message || fallback;
}

export function esErrorConexion(e: any): boolean {
  if (!navigator.onLine) return true;
  const st = Number(e?.status ?? e?.codigo ?? -1);
  return st === 0 || st === 408 || st === 502 || st === 503 || st === 504;
}

export function normalizeProducto(raw: any): Producto {
  const precio = toNumber(raw?.precioUnitario ?? raw?.precio, 0);
  return {
    idProducto: Number(raw?.idProducto ?? raw?.id ?? 0),
    codigoProducto: raw?.codigoProducto ?? null,
    nombre: String(raw?.nombre ?? 'Producto'),
    descripcion: raw?.descripcion ?? null,
    urlImagen: raw?.urlImagen ?? null,
    precioUnitario: precio,
    precioCentimos: Math.round(precio * 100),
    categoria: String(raw?.nombreCategoria ?? raw?.categoria ?? raw?.areaNegocio ?? 'General'),
    idCategoria: raw?.idCategoria != null ? Number(raw.idCategoria) : undefined,
    estacion: raw?.nombreEstacion ?? raw?.estacionCocina ?? null,
    idEstacionCocina: raw?.idEstacionCocina != null ? Number(raw.idEstacionCocina) : undefined,
    tiempoPreparacionMinutos: raw?.tiempoPreparacionMinutos != null ? Number(raw.tiempoPreparacionMinutos) : undefined,
    disponible: raw?.disponible !== false,
    destacado: Boolean(raw?.destacado),
    activo: raw?.activo !== false,
    ordenVisualizacion: raw?.ordenVisualizacion != null ? Number(raw.ordenVisualizacion) : 0
  };
}

export function normalizePedido(raw: any): Pedido {
  const detallesRaw = Array.isArray(raw?.detalles) ? raw.detalles : Array.isArray(raw?.lineas) ? raw.lineas : [];
  const lineas: LineaPedido[] = detallesRaw.map((d: any) => {
    const pUnit = d?.precioCentimos != null ? toNumber(d.precioCentimos, 0) / 100 : toNumber(d?.precioUnitario ?? d?.precio, 0);
    return {
      idDetalle: d?.idDetallePedido ?? d?.idDetalle ?? null,
      idProducto: Number(d?.idProducto ?? 0),
      nombre: String(d?.nombreProducto ?? d?.nombre ?? 'Plato'),
      precioCentimos: Math.round(pUnit * 100),
      cantidad: Number(d?.cantidad ?? 1),
      observaciones: String(d?.observaciones ?? ''),
      estado: String(d?.estado ?? 'PENDIENTE'),
      opciones: Array.isArray(d?.opciones) ? d.opciones : []
    };
  });
  const totalRaw = toNumber(raw?.importeTotal ?? raw?.total ?? raw?.totalPedido, -1);
  const impCent = raw?.importeCentimos != null
    ? Number(raw.importeCentimos)
    : totalRaw >= 0
      ? Math.round(totalRaw * 100)
      : lineas.reduce((acc, l) => acc + l.precioCentimos * l.cantidad, 0);

  return {
    idPedido: Number(raw?.idPedido ?? raw?.id ?? 0),
    codigoPedido: String(raw?.codigoPedido ?? `PED-${raw?.idPedido ?? 0}`),
    idMesa: Number(raw?.idMesa ?? 0),
    codigoMesa: String(raw?.codigoMesa ?? raw?.mesa ?? `M${raw?.idMesa ?? 0}`),
    codigoMozo: String(raw?.codigoMozo ?? ''),
    estado: String(raw?.estado ?? 'BORRADOR'),
    importeCentimos: impCent,
    importeTotal: impCent / 100,
    observaciones: raw?.observaciones ?? null,
    fechaEnvio: raw?.fechaEnvio ?? null,
    fechaCreacion: raw?.fechaCreacion ?? null,
    minutosTranscurridos: raw?.minutosTranscurridos != null ? Number(raw.minutosTranscurridos) : null,
    nivelDemora: raw?.nivelDemora ?? null,
    lineas
  };
}

export function normalizeInsumo(raw: any): any {
  const idInsumo = Number(raw?.idInsumo ?? raw?.id_insumo ?? raw?.id ?? 0);
  const stockActual = toNumber(raw?.stockActual ?? raw?.stock_actual ?? raw?.stock, 0);
  const stockMinimo = toNumber(raw?.stockMinimo ?? raw?.stock_minimo, 0);
  const costoUnitario = toNumber(raw?.costoUnitario ?? raw?.costo_unitario, 0);
  return {
    ...raw,
    idInsumo,
    codigo: String(raw?.codigo ?? ''),
    nombre: String(raw?.nombre ?? raw?.nombreInsumo ?? 'Insumo'),
    unidad: String(raw?.unidad ?? raw?.unidadMedida ?? 'und'),
    stockActual,
    stockMinimo,
    costoUnitario,
    activo: raw?.activo !== false
  };
}

export function normalizeComprobante(raw: any): any {
  if (!raw) return null;
  const serie = String(raw.serie || '');
  const corr = raw.correlativo ?? raw.numero;
  const fallbackNum = [serie, corr ? String(corr) : ''].filter(Boolean).join('-');
  return {
    ...raw,
    idComprobante: Number(raw.idComprobante ?? 0),
    idPedido: Number(raw.idPedido ?? 0),
    idPago: Number(raw.idPago ?? 0),
    tipoComprobante: String(raw.tipoComprobante ?? 'BOLETA'),
    numeroFinal: String(raw.numeroCompleto || raw.numeroComprobante || fallbackNum || `CPE-${raw.idComprobante ?? ''}`),
    hashFinal: String(raw.hashCpe || raw.codigoHash || ''),
    qrFinal: String(raw.cadenaQr || raw.codigoQr || ''),
    descripcionFinal: String(raw.descripcionCdr || raw.descripcionSunat || 'Consulta el estado de emisión del comprobante.'),
    estadoFinal: String(raw.estadoSunat || raw.estado || 'PENDIENTE_FIRMA'),
    receptorFinal: raw.denominacionReceptor || raw.nombreReceptor || null,
    totalGravado: toNumber(raw.totalGravado, 0),
    totalIgv: toNumber(raw.totalIgv, 0),
    totalImporte: toNumber(raw.totalImporte, 0)
  };
}
