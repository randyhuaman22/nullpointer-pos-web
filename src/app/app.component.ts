import { Component, OnDestroy, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { lastValueFrom, switchMap } from 'rxjs';
import { ApiService } from './core/api.service';
import { OfflineSyncService } from './core/offline-sync.service';
import { RealtimeNotificationsService } from './core/realtime-notifications.service';
import {
  AccionPendienteSync,
  Borrador,
  Categoria,
  LineaPedido,
  Mesa,
  Pedido,
  Producto,
  Section,
  Sesion,
  SolicitudEmitirComprobante,
  dinero,
  dineroSoles,
  esErrorConexion,
  extractErrorMessage,
  formatearHoraLima,
  normalizeComprobante,
  normalizeInsumo,
  normalizePedido,
  normalizeProducto,
  toNumber
} from './core/models';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './app.component.html'
})
export class AppComponent implements OnDestroy {
  readonly now = Date.now();
  readonly ahoraMs = signal(Date.now());
  readonly areas = [
    { code: 'POLLERIA', label: 'Pollería' },
    { code: 'MENU', label: 'Menú' },
    { code: 'HELADERIA', label: 'Heladería' },
    { code: 'JUGUERIA', label: 'Juguería' }
  ];

  // Autenticación, menú desplegable y tema
  logged = signal(!!localStorage.getItem('np_token'));
  user = signal<any>(this.readStoredUser());
  darkMode = signal(localStorage.getItem('np_dark_mode') === 'true');
  drawerOpen = signal(false);
  openGroups: Record<string, boolean> = {
    'OPERACIÓN': true,
    'CATÁLOGO': false,
    'ALMACÉN': false,
    'ADMINISTRACIÓN': false,
    'SISTEMA': false
  };
  section = signal<Section>('dashboard');
  busy = signal(false);
  error = signal('');
  success = signal('');
  offlineBanner = signal(false);

  // Login inputs & modal de servidor
  code = '';
  pin = '';
  apiUrl = '';
  showPin = false;
  serverModal = signal(false);
  serverTemp = '';

  // Datos operativos compartidos (paridad completa App Android + Web)
  mesas = signal<Mesa[]>([]);
  categorias = signal<Categoria[]>([]);
  categoriasAdmin = signal<any[]>([]);
  estacionesLista = signal<any[]>([]);
  productos = signal<Producto[]>([]);
  productosTodos = signal<Producto[]>([]);
  pedidosSalon = signal<Pedido[]>([]);
  cocinaPedidos = signal<Pedido[]>([]);
  pendientesCobro = signal<Pedido[]>([]);
  insumos = signal<any[]>([]);
  alertasStock = signal<any[]>([]);
  usuariosLista = signal<any[]>([]);
  rows = signal<any[]>([]);
  popularRows = signal<any[]>([]);
  stats = signal<any>({});

  // Salón & Comanda POS
  mesasTab: 'salon' | 'admin' = 'salon';
  salonArea = 'Todo el Salón';
  salonEstado = 'Todas';
  selectedMesa = signal<Mesa | null>(null);
  selectedPedido = signal<Pedido | null>(null);
  borrador = signal<Borrador | null>(null);
  borradores = signal<Borrador[]>([]);
  modoSoloLecturaAviso = signal('');
  comandaTab: 'menu' | 'ticket' = 'menu';
  comandaCat = 'Todo';
  comandaSearch = '';
  recuperarPedidoId = '';

  // Modales Salón / Comanda / KDS
  notaModal = signal<{ index: number; texto: string } | null>(null);
  trasladoModal = signal(false);
  trasladoDestinoId: number | null = null;
  trasladoMotivo = 'Reubicación solicitada por el cliente';
  confirmarEnvioModal = signal(false);
  agotadosModal = signal(false);
  opcionesModal = signal<{ producto: Producto; grupos: any[]; seleccion: Record<number, number>; notas: string } | null>(null);
  private cacheOpciones = new Map<number, any[]>();

  // Cocina KDS
  kdsFilter = 'Todos';
  kdsSearch = '';
  kdsBusyIds = signal<number[]>([]);

  // Caja & SUNAT & Pagos multicanal
  cashShift = signal<any>(null);
  cierreInfo = signal<any>(null);
  cerrarCajaModal = signal(false);
  arqueoReal = 0;
  arqueoMotivo = 'CIERRE NORMAL';
  initialCash = 150;
  buscarPedidoCajaId = '';
  cajaPedido = signal<Pedido | null>(null);
  metodoPago: 'Efectivo' | 'Yape' | 'Plin' | 'Tarjeta' | 'Mixto' = 'Efectivo';
  efectivoRecibido = '';
  numOperacionDigital = '';
  mixtoMetodo: 'Yape' | 'Plin' = 'Yape';
  mixtoEfectivo = '';
  mixtoDigital = '';
  mixtoNumOp = '';
  cardTest: any = {
    numeroTarjeta: '4532 0151 1283 0366',
    mesVencimiento: 12,
    anioVencimiento: 2028,
    cvv: '123',
    titular: 'RANDY HUAMAN'
  };
  transaccionTarjeta = signal<any>(null);

  // Cliente SUNAT auto-lookup + Comprobante Modal + PDF Viewer Modal
  tipoDocCaja: 'DNI' | 'RUC' | 'Sin Doc' = 'Sin Doc';
  numDocCaja = '';
  razonSocialCaja = '';
  direccionCaja = '';
  correoCaja = '';
  clienteEncontrado = signal<any>(null);
  clienteAviso = signal('');
  buscandoCliente = signal(false);
  private lookupDebounce?: number;

  enviarWhatsAppCheck = false;
  telefonoWhatsApp = '';
  whatsappResultado = signal<any>(null);
  comprobanteEmitido = signal<any>(null);
  pdfPreview = signal<{ nombre: string; url: SafeResourceUrl; rawUrl: string; blob: Blob } | null>(null);
  pendientesEmision = signal<SolicitudEmitirComprobante[]>([]);
  colaSync = signal<AccionPendienteSync[]>([]);

  // Descuento & Anulación modales
  descuentoModal = signal<Pedido | null>(null);
  descuentoPct = 10;
  descuentoMotivo = 'Promoción / Cliente frecuente';
  anularModal = signal<Pedido | null>(null);
  anularMotivo = '';

  // Web Admin & Inventario & Reportes & Auditoría
  search = '';
  area = 'POLLERIA';
  auditType = 'PEDIDOS';
  from = new Date().toISOString().slice(0, 10);
  to = this.from;
  modal = signal(false);
  editing = signal<any>(null);
  form: any = {};
  groupResult = signal<any>(null);
  groupSelectedIds: number[] = [];
  groupMainId: number | null = null;
  groupId = '';
  groupIds = '';
  mainTableId = '';

  // Compras / Mermas / Recetas / Opciones visuales (sin JSON técnico)
  compraProveedor = '';
  compraDocumento = '';
  compraObservacion = '';
  compraItems: { idInsumo: number; cantidad: number; costoUnitario: number }[] = [];
  compraAddInsumoId = 0;
  compraAddCant = 5;
  compraAddCosto = 0;
  mermaInsumoId = 0;
  mermaCantidad = 1;
  mermaMotivo = '';
  recipeProductId = 0;
  recipeIngredients: { idInsumo: number; cantidadPorPlato: number }[] = [];
  recipeAddInsumoId = 0;
  recipeAddCant = 0.25;
  optionsProductId = 0;
  optionGroups: {
    nombre: string;
    obligatorio: boolean;
    seleccionMinima: number;
    seleccionMaxima: number;
    ordenVisualizacion: number;
    opciones: { nombre: string; precioAdicional: number; ordenVisualizacion: number }[];
  }[] = [];

  // Comprobantes tab standalone
  invoiceResult = signal<any>(null);
  comprobante: any = {
    idPedido: '',
    idPago: '',
    tipoComprobante: 'BOLETA',
    modalidad: 'MANUAL',
    tipoDocumento: 'DNI',
    numeroDocumento: '',
    nombreCompleto: '',
    direccion: '',
    telefono: '',
    correo: ''
  };
  whatsapp: any = { idPedido: '', telefono: '' };

  readonly menuItems: { id: Section; label: string; icon: string; roles: string[]; group: string }[] = [
    { id: 'dashboard', label: 'Resumen', icon: 'dashboard', roles: ['*'], group: 'OPERACIÓN' },
    { id: 'mesas', label: 'Salón y mesas', icon: 'mesas', roles: ['ADMINISTRADOR', 'MOZO'], group: 'OPERACIÓN' },
    { id: 'comanda', label: 'Comandas POS', icon: 'comanda', roles: ['ADMINISTRADOR', 'MOZO'], group: 'OPERACIÓN' },
    { id: 'grupos', label: 'Unión de mesas', icon: 'grupos', roles: ['ADMINISTRADOR', 'MOZO'], group: 'OPERACIÓN' },
    { id: 'cocina', label: 'Cocina KDS', icon: 'cocina', roles: ['ADMINISTRADOR', 'COCINERO'], group: 'OPERACIÓN' },
    { id: 'caja', label: 'Caja y cobros', icon: 'caja', roles: ['ADMINISTRADOR', 'CAJERO'], group: 'OPERACIÓN' },
    { id: 'comprobantes', label: 'Comprobantes', icon: 'comprobantes', roles: ['ADMINISTRADOR', 'CAJERO'], group: 'OPERACIÓN' },
    { id: 'menu', label: 'Productos', icon: 'menu', roles: ['ADMINISTRADOR', 'MOZO', 'COCINERO'], group: 'CATÁLOGO' },
    { id: 'categorias', label: 'Categorías', icon: 'categorias', roles: ['ADMINISTRADOR'], group: 'CATÁLOGO' },
    { id: 'estaciones', label: 'Estaciones', icon: 'estaciones', roles: ['ADMINISTRADOR'], group: 'CATÁLOGO' },
    { id: 'inventario', label: 'Insumos', icon: 'inventario', roles: ['ADMINISTRADOR', 'ALMACENERO'], group: 'ALMACÉN' },
    { id: 'compras', label: 'Compras', icon: 'compras', roles: ['ADMINISTRADOR', 'ALMACENERO'], group: 'ALMACÉN' },
    { id: 'mermas', label: 'Mermas y mov.', icon: 'mermas', roles: ['ADMINISTRADOR', 'ALMACENERO'], group: 'ALMACÉN' },
    { id: 'recetas', label: 'Recetas', icon: 'recetas', roles: ['ADMINISTRADOR', 'ALMACENERO'], group: 'ALMACÉN' },
    { id: 'usuarios', label: 'Personal', icon: 'usuarios', roles: ['ADMINISTRADOR'], group: 'ADMINISTRACIÓN' },
    { id: 'reportes', label: 'Reportes', icon: 'reportes', roles: ['ADMINISTRADOR'], group: 'ADMINISTRACIÓN' },
    { id: 'auditoria', label: 'Auditoría', icon: 'auditoria', roles: ['ADMINISTRADOR'], group: 'ADMINISTRACIÓN' },
    { id: 'perfil', label: 'Mi Perfil', icon: 'perfil', roles: ['*'], group: 'SISTEMA' }
  ];

  title = computed(() => this.menuItems.find(x => x.id === this.section())?.label || 'Resumen');
  visibleMenu = computed(() => this.menuItems.filter(x => x.roles.includes('*') || x.roles.includes(this.role)));

  private pollTimer?: number;
  private clockTimer?: number;
  private syncLock = false;
  private inflightCocina = false;
  private inflightSalon = false;
  private inflightCaja = false;

  constructor(
    public api: ApiService,
    public offline: OfflineSyncService,
    public realtime: RealtimeNotificationsService,
    private sanitizer: DomSanitizer
  ) {
    this.apiUrl = this.api.baseUrl();
    this.applyTheme();
    this.clockTimer = window.setInterval(() => this.ahoraMs.set(Date.now()), 1000);
    if (this.logged()) {
      this.restoreSessionState();
      this.startLiveInfrastructure();
      this.loadSection();
    }
  }

  ngOnDestroy(): void {
    this.stopLiveInfrastructure();
    if (this.clockTimer) clearInterval(this.clockTimer);
    this.closePdfPreview();
  }

  get role(): string { return String(this.user()?.rol || '').toUpperCase(); }
  get isAdmin(): boolean { return this.role === 'ADMINISTRADOR'; }
  get puedeMesas(): boolean { return this.role === 'MOZO' || this.isAdmin; }
  get puedeCocina(): boolean { return this.role === 'COCINERO' || this.isAdmin; }
  get puedeCaja(): boolean { return this.role === 'CAJERO' || this.isAdmin; }
  get puedeAlmacen(): boolean { return this.role === 'ALMACENERO' || this.isAdmin; }
  get editableComanda(): boolean {
    const b = this.borrador();
    const ped = this.selectedPedido();
    const m = this.selectedMesa();
    if (!b || b.creacionIncierta) return false;
    if (ped && ped.estado !== 'BORRADOR') return false;
    const cod = String(this.user()?.codigoTrabajador || '');
    if (ped && !this.isAdmin && ped.codigoMozo.toUpperCase() !== cod.toUpperCase()) return false;
    return !m || m.estado === 'LIBRE' || b.idPedido != null;
  }

  get filtered(): any[] {
    const q = this.search.toLowerCase().trim();
    return this.rows().filter(r => !q || JSON.stringify(r).toLowerCase().includes(q));
  }

  private readStoredUser(): any {
    try { return JSON.parse(localStorage.getItem('np_user') || 'null'); } catch { return null; }
  }

  private idempotencyKey(prefix = 'WEB'): string {
    return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  }

  private array(data: any): any[] {
    return Array.isArray(data) ? data : data == null ? [] : [data];
  }

  private clearAlerts(): void { this.error.set(''); this.success.set(''); }

  toggleDarkMode(): void {
    const next = !this.darkMode();
    this.darkMode.set(next);
    localStorage.setItem('np_dark_mode', String(next));
    this.applyTheme();
  }

  private applyTheme(): void {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', this.darkMode() ? 'dark' : 'light');
    }
  }

  private restoreSessionState(): void {
    const usr = String(this.user()?.codigoTrabajador || '');
    if (!usr) return;
    const srv = this.api.baseUrl();
    const snap = this.offline.cache(srv, usr);
    const cola = this.offline.colaSync(srv, usr);
    this.borradores.set(this.offline.borradores(srv, usr));
    this.pendientesEmision.set(this.offline.emisiones(srv, usr));
    this.colaSync.set(cola);
    this.applySnapshotWithQueue(snap, cola);
  }

  private saveSnapshot(): void {
    const usr = String(this.user()?.codigoTrabajador || '');
    if (!usr) return;
    this.offline.guardarCache(this.api.baseUrl(), usr, {
      sesion: { token: localStorage.getItem('np_token') || '', usuario: this.user() },
      mesas: this.mesas(),
      categorias: this.categorias(),
      productos: this.productos(),
      productosTodos: this.productosTodos(),
      pedidosSalon: this.pedidosSalon().filter(p => p.idPedido > 0),
      cocina: this.cocinaPedidos(),
      pendientesCobro: this.pendientesCobro(),
      turnoCaja: this.cashShift()
    });
  }

  private applySnapshotWithQueue(
    base: { mesas: Mesa[]; pedidosSalon: Pedido[]; cocina: Pedido[]; pendientesCobro: Pedido[]; productos: Producto[]; productosTodos: Producto[]; turnoCaja?: any },
    cola: AccionPendienteSync[]
  ): void {
    const cod = String(this.user()?.codigoTrabajador || '');
    const merged = this.offline.aplicarColaSobreEstado(
      {
        mesas: base.mesas,
        pedidosSalon: base.pedidosSalon,
        cocina: base.cocina,
        pendientesCobro: base.pendientesCobro,
        productos: base.productos,
        productosTodos: base.productosTodos
      },
      cola,
      cod
    );
    this.mesas.set(merged.mesas);
    this.pedidosSalon.set(merged.pedidosSalon);
    this.cocinaPedidos.set(merged.cocina);
    this.pendientesCobro.set(merged.pendientesCobro);
    this.productos.set(merged.productos);
    this.productosTodos.set(merged.productosTodos);
    if (base.turnoCaja !== undefined) this.cashShift.set(base.turnoCaja);
  }

  // --- LOGIN / SERVIDOR / LOGOUT ---
  openServerModal(): void {
    this.serverTemp = this.apiUrl || this.api.baseUrl();
    this.serverModal.set(true);
  }

  saveServerModal(): void {
    this.api.setBaseUrl(this.serverTemp);
    this.apiUrl = this.api.baseUrl();
    this.serverModal.set(false);
    this.success.set(`Servidor actualizado a ${this.apiUrl}`);
  }

  toggleMenuGroup(group: string): void {
    this.openGroups = { ...this.openGroups, [group]: !this.openGroups[group] };
  }

  login(): void {
    this.clearAlerts();
    const cod = this.code.trim().toUpperCase();
    const p = this.pin.trim();
    if (!cod || p.length < 4) {
      this.error.set('Ingresa tu código de trabajador y PIN de 4 dígitos.');
      return;
    }
    this.api.setBaseUrl(this.apiUrl || this.api.baseUrl());
    this.busy.set(true);
    this.api.post<any>('/api/v1/autenticacion/iniciar-sesion', { codigoTrabajador: cod, clave: p }).subscribe({
      next: r => {
        if (!r?.token) {
          this.error.set('El backend no devolvió un token de acceso.');
          this.busy.set(false);
          return;
        }
        const sesion: Sesion = { token: r.token, usuario: r.usuario };
        localStorage.setItem('np_token', r.token);
        localStorage.setItem('np_user', JSON.stringify(r.usuario || {}));
        this.offline.guardarSesionOffline(this.api.baseUrl(), sesion, cod, p);
        this.user.set(r.usuario || {});
        this.pin = '';
        this.logged.set(true);
        this.drawerOpen.set(false);
        this.offlineBanner.set(false);
        this.busy.set(false);
        this.restoreSessionState();
        void this.realtime.requestBrowserPermission();
        this.startLiveInfrastructure();
        this.go(this.defaultSectionForRole(this.role));
        if (this.colaSync().length > 0) void this.sincronizarPendientes(false);
      },
      error: e => {
        const cached = this.offline.ultimaSesion(this.api.baseUrl());
        if (esErrorConexion(e) && cached && cached.usuario?.codigoTrabajador?.toUpperCase() === cod &&
            this.offline.verificarPinOffline(this.api.baseUrl(), cod, p)) {
          localStorage.setItem('np_token', cached.token);
          localStorage.setItem('np_user', JSON.stringify(cached.usuario));
          this.user.set(cached.usuario);
          this.pin = '';
          this.logged.set(true);
          this.drawerOpen.set(false);
