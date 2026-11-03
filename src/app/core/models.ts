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
