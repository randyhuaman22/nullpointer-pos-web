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

function tokenJwtVigente(token: string | null): boolean {
  if (!token) return false;
  try {
    const payload = token.split('.')[1];
    if (!payload) return true;
    const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    return !json.exp || Number(json.exp) * 1000 > Date.now() + 5000;
  } catch {
    // Un token opaco se deja al backend validar; no bloqueamos el acceso por su formato.
    return true;
  }
}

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
  logged = signal(tokenJwtVigente(localStorage.getItem('np_token')));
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

  // Login inputs
  code = '';
  pin = '';
  showPin = false;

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
  cajaTab = signal<'cobro' | 'ventas'>('cobro');
  reportesTab = signal<'horas' | 'caja'>('horas');
  cashShift = signal<any>(null);
  cierreInfo = signal<any>(null);
  resumenTurnoActual = signal<any>(null);
  turnosCaja = signal<any[]>([]);
  turnoExpandidoId = signal<number | null>(null);
  cerrarTurnoObjModal = signal<any>(null);
  arqueoObjReal = 0;
  arqueoObjMotivo = 'CIERRE NORMAL';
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
    if (!this.logged()) {
      localStorage.removeItem('np_token');
      localStorage.removeItem('np_user');
    }
    this.offline.migrarServidorAnterior(this.api.baseUrl());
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

  // --- LOGIN / LOGOUT ---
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
        if (esErrorConexion(e) && cached && this.offline.sesionOfflineVigente(this.api.baseUrl(), cod, p)) {
          localStorage.setItem('np_token', cached.token);
          localStorage.setItem('np_user', JSON.stringify(cached.usuario));
          this.user.set(cached.usuario);
          this.pin = '';
          this.logged.set(true);
          this.drawerOpen.set(false);
          this.offlineBanner.set(true);
          this.busy.set(false);
          this.restoreSessionState();
          this.startLiveInfrastructure();
          this.go(this.defaultSectionForRole(this.role));
          const avisoCache = this.offline.cacheEstaDesactualizada(this.api.baseUrl(), cod)
            ? ' La información guardada tiene más de 12 horas; sincroniza cuando vuelva la red.'
            : '';
          this.success.set(`Sin conexión · Modo Offline activo con datos guardados.${avisoCache}`);
          return;
        }
        this.busy.set(false);
        const tieneSesion = !!cached?.token;
        this.error.set(tieneSesion && esErrorConexion(e)
          ? 'No se pudo activar el modo offline: la sesión guardada expiró o el PIN no coincide. Conéctate al servidor para iniciar sesión nuevamente.'
          : extractErrorMessage(e, 'No se pudo iniciar sesión. Verifica el código, PIN y Gateway.'));
      }
    });
  }

  private defaultSectionForRole(rol: string): Section {
    switch (rol) {
      case 'MOZO': return 'mesas';
      case 'COCINERO': return 'cocina';
      case 'CAJERO': return 'caja';
      case 'ALMACENERO': return 'inventario';
      default: return 'dashboard';
    }
  }

  logout(): void {
    this.stopLiveInfrastructure();
    this.realtime.resetTracking();
    localStorage.removeItem('np_token');
    localStorage.removeItem('np_user');
    this.pin = '';
    this.drawerOpen.set(false);
    this.logged.set(false);
    this.user.set(null);
    this.rows.set([]);
    this.selectedMesa.set(null);
    this.selectedPedido.set(null);
    this.borrador.set(null);
    this.comprobanteEmitido.set(null);
    this.closePdfPreview();
  }

  // --- TIEMPO REAL + POLLING RESILIENTE AUTOMÁTICO + SINCRONIZACIÓN OFFLINE ---
  private startLiveInfrastructure(): void {
    this.realtime.unlockAudio();
    const token = localStorage.getItem('np_token') || '';
    if (!token) return;
    this.realtime.connect(
      this.api.baseUrl(),
      token,
      this.role,
      () => {
        this.offlineBanner.set(false);
        if (this.colaSync().length > 0) void this.sincronizarPendientes(true);
        this.recargarOperacionEnVivo(false);
      },
      live => {
        if (live) this.offlineBanner.set(false);
      }
    );

    if (!this.pollTimer) {
      this.pollTimer = window.setInterval(() => {
        if (!this.logged() || !navigator.onLine) return;
        if (this.colaSync().length > 0) {
          void this.sincronizarPendientes(true);
        } else {
          // Respaldo continuo cada 2.5s aun con WS activo: garantiza 100% actualizaciones y alertas automáticas sin presionar F5
          this.recargarOperacionEnVivo(false);
        }
      }, 2500);
    }
  }

  private stopLiveInfrastructure(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = undefined;
    }
    this.realtime.disconnect();
  }

  recargarOperacionEnVivo(_soloActivo = false): void {
    if (!this.logged()) return;
    if (this.puedeCocina) this.fetchCocinaSilencioso();
    if (this.puedeMesas) this.fetchSalonSilencioso();
    if (this.puedeCaja) this.fetchCajaSilencioso();
  }

  private fetchCocinaSilencioso(): void {
    if (this.inflightCocina) return;
    this.inflightCocina = true;
    this.api.get<any[]>('/api/v1/cocina/pedidos').subscribe({
      next: r => {
        this.inflightCocina = false;
        this.offlineBanner.set(false);
        const list = this.array(r).map(normalizePedido);
        this.realtime.evaluarPedidosCocina(list, this.puedeCocina, () => this.go('cocina'));
        this.applySnapshotWithQueue(
          {
            mesas: this.mesas(),
            pedidosSalon: this.pedidosSalon(),
            cocina: list,
            pendientesCobro: this.pendientesCobro(),
            productos: this.productos(),
            productosTodos: this.productosTodos()
          },
          this.colaSync()
        );
        if (this.role === 'COCINERO' && this.section() === 'dashboard') {
          const coc = this.cocinaPedidos();
          const details = coc.reduce((n, x) => n + x.lineas.length, 0);
          const delayed = coc.filter(x => /ROJO|CRITICO|AMARILLO|ALTO/i.test(String(x.nivelDemora || ''))).length;
          this.stats.set({ type: 'kitchen', count: coc.length, details, delayed });
        }
        if (this.section() === 'cocina') this.rows.set(this.cocinaPedidos());
        this.saveSnapshot();
      },
      error: e => {
        this.inflightCocina = false;
        if (esErrorConexion(e)) this.offlineBanner.set(true);
      }
    });
  }

  private fetchSalonSilencioso(): void {
    if (this.inflightSalon) return;
    this.inflightSalon = true;
    this.api.get<any[]>('/api/v1/mesas').subscribe({
      next: mRes => {
        this.offlineBanner.set(false);
        const mesasList: Mesa[] = this.array(mRes);
        this.api.get<any[]>('/api/v1/pedidos/salon-activos').subscribe({
          next: pRes => {
            this.inflightSalon = false;
            const salonList = this.array(pRes).map(normalizePedido);
            this.realtime.evaluarPedidosSalon(salonList, this.puedeMesas, () => this.go('mesas'));
            this.limpiarBorradoresObsoletos(salonList);
            this.applySnapshotWithQueue(
              {
                mesas: mesasList,
                pedidosSalon: salonList,
                cocina: this.cocinaPedidos(),
                pendientesCobro: this.pendientesCobro(),
                productos: this.productos(),
                productosTodos: this.productosTodos()
              },
              this.colaSync()
            );
            const curPed = this.selectedPedido();
            if (curPed && curPed.idPedido > 0) {
              const upd = salonList.find(p => p.idPedido === curPed.idPedido);
              if (upd) this.selectedPedido.set(upd);
            }
            this.saveSnapshot();
          },
          error: () => { this.inflightSalon = false; }
        });
      },
      error: e => {
        this.inflightSalon = false;
        if (esErrorConexion(e)) this.offlineBanner.set(true);
      }
    });
  }

  private fetchCajaSilencioso(): void {
    if (this.inflightCaja) return;
    this.inflightCaja = true;
    this.api.get<any>('/api/v1/caja/turno-abierto').subscribe({
      next: t => {
        this.cashShift.set(t?.estado === 'ABIERTO' ? t : null);
        this.saveSnapshot();
      },
      error: e => { if (e?.status === 404) this.cashShift.set(null); }
    });
    if (this.section() === 'caja' || this.section() === 'reportes') {
      this.loadTurnosResumen(true);
    }
    this.api.get<any[]>('/api/v1/pedidos/pendientes-cobro').subscribe({
      next: r => {
        this.inflightCaja = false;
        const list = this.array(r).map(normalizePedido);
        this.applySnapshotWithQueue(
          {
            mesas: this.mesas(),
            pedidosSalon: this.pedidosSalon(),
            cocina: this.cocinaPedidos(),
            pendientesCobro: list,
            productos: this.productos(),
            productosTodos: this.productosTodos()
          },
          this.colaSync()
        );
        const sel = this.cajaPedido();
        if (sel && sel.idPedido > 0) {
          this.cajaPedido.set(list.find(x => x.idPedido === sel.idPedido) ?? null);
        } else if (!sel && this.section() === 'caja' && list.length > 0) {
          this.seleccionarPedidoCaja(list[0]);
        }
        if (this.role === 'CAJERO' && this.section() === 'dashboard') {
          const pend = this.pendientesCobro();
          this.stats.set({ type: 'cash', count: pend.length, total: pend.reduce((n, x) => n + x.importeTotal, 0) });
        }
        this.saveSnapshot();
      },
      error: () => { this.inflightCaja = false; }
    });
  }

  // --- NAVEGACIÓN Y CARGA DE SECCIONES ---
  go(s: Section): void {
    this.realtime.unlockAudio();
    const item = this.menuItems.find(x => x.id === s);
    if (item && !item.roles.includes('*') && !item.roles.includes(this.role)) {
      this.error.set('Tu rol no tiene acceso a este módulo.');
      return;
    }
    if (item) {
      this.openGroups = { ...this.openGroups, [item.group]: true };
    }
    this.drawerOpen.set(false);
    this.section.set(s);
    this.search = '';
    this.clearAlerts();
    this.loadSection();
  }

  call<T = any>(obs: any, onSuccess: (r: T) => void = (r: any) => this.rows.set(this.array(r)), msg = 'Operación completada.'): void {
    this.busy.set(true);
    obs.subscribe({
      next: (r: T) => {
        this.offlineBanner.set(false);
        onSuccess(r);
        this.busy.set(false);
        if (msg) this.success.set(msg);
      },
      error: (e: any) => {
        this.busy.set(false);
        if (esErrorConexion(e)) this.offlineBanner.set(true);
        this.error.set(extractErrorMessage(e, 'Error en la solicitud. Revisa permisos y datos.'));
      }
    });
  }

  loadSection(): void {
    const s = this.section();
    switch (s) {
      case 'dashboard': this.loadDashboard(); break;
      case 'mesas': this.loadSalonYMesas(); break;
      case 'comanda': this.loadComandaCatalogo(); break;
      case 'grupos': this.loadSalonYMesas(false); break;
      case 'menu':
        if (this.isAdmin) {
          this.api.get<any[]>('/api/v1/menu/administracion/categorias', { area: this.area, incluirInactivas: false }).subscribe({
            next: c => this.categoriasAdmin.set(this.array(c)),
            error: () => {}
          });
          this.api.get<any[]>('/api/v1/menu/administracion/estaciones').subscribe({
            next: es => this.estacionesLista.set(this.array(es)),
            error: () => {}
          });
          this.loadProductosTodosSilencioso();
        }
        this.call(
          this.api.get(this.isAdmin ? '/api/v1/menu/administracion/productos' : '/api/v1/menu/productos', this.isAdmin ? { area: this.area, incluirInactivos: true } : { area: this.area }),
          r => {
            const list = this.array(r).map(normalizeProducto);
            this.rows.set(list);
          },
          ''
        );
        break;
      case 'categorias':
        this.call(this.api.get('/api/v1/menu/administracion/categorias', { area: this.area, incluirInactivas: true }), r => this.rows.set(this.array(r)), '');
        break;
      case 'estaciones':
        this.call(this.api.get('/api/v1/menu/administracion/estaciones'), r => this.rows.set(this.array(r)), '');
        break;
      case 'cocina': this.loadCocinaKds(); break;
      case 'caja': this.loadCash(); break;
      case 'comprobantes': this.loadCash(false); break;
      case 'inventario': this.loadInventario(); break;
      case 'compras':
        this.loadInsumosSilencioso();
        this.call(this.api.get('/api/v1/inventario/compras'), r => this.rows.set(this.array(r)), '');
        break;
      case 'mermas':
        this.loadInsumosSilencioso();
        this.call(this.api.get('/api/v1/inventario/movimientos'), r => this.rows.set(this.array(r)), '');
        break;
      case 'recetas':
        this.loadInsumosSilencioso();
        this.loadProductosTodosSilencioso();
        break;
      case 'usuarios':
        this.call(this.api.get('/api/v1/administracion/usuarios'), r => {
          const u = this.array(r);
          this.usuariosLista.set(u);
          this.rows.set(u);
        }, '');
        break;
      case 'reportes': this.loadReports(); break;
      case 'auditoria':
        this.api.get('/api/v1/administracion/usuarios').subscribe({ next: u => this.usuariosLista.set(this.array(u)), error: () => {} });
        this.loadAudit();
        break;
      case 'perfil': break;
    }
  }

  private loadDashboard(): void {
    this.busy.set(true);
    const role = this.role;
    const path =
      role === 'COCINERO' ? '/api/v1/cocina/pedidos'
        : role === 'CAJERO' ? '/api/v1/pedidos/pendientes-cobro'
          : role === 'ALMACENERO' ? '/api/v1/inventario/alertas'
            : '/api/v1/mesas';
    this.api.get(path).subscribe({
      next: r => {
        const data = this.array(r);
        this.rows.set(data);
        if (role === 'COCINERO') {
          const list = data.map(normalizePedido);
          this.realtime.evaluarPedidosCocina(list, this.puedeCocina, () => this.go('cocina'));
          this.cocinaPedidos.set(list);
          const details = list.reduce((n, x) => n + x.lineas.length, 0);
          const delayed = list.filter(x => /ROJO|CRITICO|AMARILLO|ALTO/i.test(String(x.nivelDemora || ''))).length;
          this.stats.set({ type: 'kitchen', count: list.length, details, delayed });
        } else if (role === 'CAJERO') {
          const list = data.map(normalizePedido);
          this.pendientesCobro.set(list);
          const total = list.reduce((n, x) => n + x.importeTotal, 0);
          this.stats.set({ type: 'cash', count: list.length, total });
        } else if (role === 'ALMACENERO') {
          const ins = data.map(normalizeInsumo);
          this.alertasStock.set(ins);
          this.stats.set({ type: 'inventory', count: ins.length });
        } else {
          this.mesas.set(data);
          this.fetchSalonSilencioso();
          this.stats.set({
            type: 'tables',
            tables: data.length,
            occupied: data.filter((x: any) => /OCUP|EN_USO/i.test(String(x.estado || ''))).length,
            free: data.filter((x: any) => /LIBRE/i.test(String(x.estado || ''))).length
          });
        }
        this.busy.set(false);
      },
      error: e => {
        this.busy.set(false);
        if (esErrorConexion(e)) this.offlineBanner.set(true);
        else this.error.set(extractErrorMessage(e, 'No se pudo cargar el resumen.'));
      }
    });
  }

  loadSalonYMesas(cargarPedidos = true): void {
    this.busy.set(true);
    const mesasPath = this.isAdmin && this.mesasTab === 'admin' ? '/api/v1/mesas/administracion' : '/api/v1/mesas';
    const mesasQuery = this.isAdmin && this.mesasTab === 'admin' ? { incluirInactivas: true } : {};
    this.api.get<any[]>(mesasPath, mesasQuery).subscribe({
      next: mRes => {
        const mesasList: Mesa[] = this.array(mRes);
        this.rows.set(mesasList);
        if (!cargarPedidos || !this.puedeMesas) {
          this.mesas.set(mesasList);
          this.busy.set(false);
          return;
        }
        this.api.get<any[]>('/api/v1/pedidos/salon-activos').subscribe({
          next: pRes => {
            const salonList = this.array(pRes).map(normalizePedido);
            this.realtime.evaluarPedidosSalon(salonList, this.puedeMesas, () => this.go('mesas'));
            this.limpiarBorradoresObsoletos(salonList);
            this.applySnapshotWithQueue(
              {
                mesas: mesasList,
                pedidosSalon: salonList,
                cocina: this.cocinaPedidos(),
                pendientesCobro: this.pendientesCobro(),
                productos: this.productos(),
                productosTodos: this.productosTodos()
              },
              this.colaSync()
            );
            this.busy.set(false);
            this.saveSnapshot();
          },
          error: () => {
            this.mesas.set(mesasList);
            this.busy.set(false);
          }
        });
      },
      error: e => {
        this.busy.set(false);
        if (esErrorConexion(e)) this.offlineBanner.set(true);
        else this.error.set(extractErrorMessage(e, 'No se pudieron cargar las mesas.'));
      }
    });
  }

  private loadComandaCatalogo(): void {
    this.loadSalonYMesas(true);
    this.api.get<any[]>('/api/v1/menu/categorias').subscribe({
      next: cats => this.categorias.set(this.array(cats)),
      error: () => {}
    });
    this.api.get<any[]>('/api/v1/menu/productos', { soloDisponibles: true }).subscribe({
      next: prods => {
        const norm = this.array(prods).map(normalizeProducto);
        this.productos.set(norm);
        this.saveSnapshot();
      },
      error: () => {}
    });
  }

  private loadCocinaKds(silencioso = false): void {
    if (!silencioso) this.busy.set(true);
    this.api.get<any[]>('/api/v1/cocina/pedidos').subscribe({
      next: r => {
        const list = this.array(r).map(normalizePedido);
        this.realtime.evaluarPedidosCocina(list, this.puedeCocina, () => this.go('cocina'));
        this.applySnapshotWithQueue(
          {
            mesas: this.mesas(),
            pedidosSalon: this.pedidosSalon(),
            cocina: list,
            pendientesCobro: this.pendientesCobro(),
            productos: this.productos(),
            productosTodos: this.productosTodos()
          },
          this.colaSync()
        );
        this.rows.set(this.cocinaPedidos());
        if (!silencioso) this.busy.set(false);
        this.saveSnapshot();
      },
      error: e => {
        if (!silencioso) this.busy.set(false);
        if (esErrorConexion(e)) this.offlineBanner.set(true);
        else if (!silencioso) this.error.set(extractErrorMessage(e, 'No se pudo consultar cocina.'));
      }
    });
    if (!silencioso) this.loadProductosTodosSilencioso();
  }

  private loadProductosTodosSilencioso(): void {
    this.api.get<any[]>('/api/v1/menu/productos', { soloDisponibles: false }).subscribe({
      next: r => {
        const norm = this.array(r).map(normalizeProducto);
        this.productosTodos.set(norm);
        if (this.recipeProductId === 0 && norm.length > 0) this.recipeProductId = norm[0].idProducto;
        if (this.optionsProductId === 0 && norm.length > 0) this.optionsProductId = norm[0].idProducto;
        this.saveSnapshot();
      },
      error: () => {}
    });
  }

  private loadTurnosResumen(silencioso = false): void {
    this.api.get<any>('/api/v1/caja/turnos/resumen-actual').subscribe({
      next: res => this.resumenTurnoActual.set(res || null),
      error: e => {
        if (e?.status === 404) this.resumenTurnoActual.set(null);
      }
    });
    this.api.get<any[]>('/api/v1/caja/turnos').subscribe({
      next: list => this.turnosCaja.set(this.array(list)),
      error: e => {
        if (!silencioso && !esErrorConexion(e)) {
          this.error.set(extractErrorMessage(e, 'No se pudo consultar el historial de turnos.'));
        }
      }
    });
  }

  private loadCash(conSuccess = false): void {
    this.loadTurnosResumen(true);
    this.api.get<any>('/api/v1/caja/turno-abierto').subscribe({
      next: r => {
        this.cashShift.set(r?.estado === 'ABIERTO' ? r : null);
        this.saveSnapshot();
      },
      error: e => {
        if (e?.status === 404) this.cashShift.set(null);
        else if (!esErrorConexion(e)) this.error.set(extractErrorMessage(e, 'No se pudo consultar el turno.'));
      }
    });
    this.call(
      this.api.get<any[]>('/api/v1/pedidos/pendientes-cobro'),
      r => {
        const list = this.array(r).map(normalizePedido);
        this.applySnapshotWithQueue(
          {
            mesas: this.mesas(),
            pedidosSalon: this.pedidosSalon(),
            cocina: this.cocinaPedidos(),
            pendientesCobro: list,
            productos: this.productos(),
            productosTodos: this.productosTodos()
          },
          this.colaSync()
        );
        const curCaja = this.cajaPedido();
        if (curCaja && list.some(x => x.idPedido === curCaja.idPedido)) {
          this.cajaPedido.set(list.find(x => x.idPedido === curCaja.idPedido) || null);
        } else if (!curCaja && list.length > 0) {
          this.seleccionarPedidoCaja(list[0]);
        }
        this.rows.set(this.pendientesCobro());
        this.saveSnapshot();
      },
      conSuccess ? 'Pedidos pendientes de cobro actualizados' : ''
    );
  }

  loadInventario(): void {
    this.api.get<any[]>('/api/v1/inventario/alertas').subscribe({
      next: a => this.alertasStock.set(this.array(a).map(normalizeInsumo)),
      error: () => {}
    });
    this.call(
      this.api.get<any[]>('/api/v1/inventario/insumos'),
      r => {
        const list = this.array(r).map(normalizeInsumo);
        this.insumos.set(list);
        this.rows.set(list);
      },
      ''
    );
  }

  private loadInsumosSilencioso(): void {
    this.api.get<any[]>('/api/v1/inventario/insumos').subscribe({
      next: r => {
        const list = this.array(r).map(normalizeInsumo);
        this.insumos.set(list);
        if (list.length > 0) {
          if (!this.compraAddInsumoId) {
            this.compraAddInsumoId = list[0].idInsumo;
            this.compraAddCosto = list[0].costoUnitario || 0;
          }
          if (!this.mermaInsumoId) this.mermaInsumoId = list[0].idInsumo;
          if (!this.recipeAddInsumoId) this.recipeAddInsumoId = list[0].idInsumo;
        }
      },
      error: () => {}
    });
  }

  // --- SALÓN & COMANDA POS INTERACTIVO ---
  get salonAreas(): string[] {
    const uniq = Array.from(new Set(this.mesas().map(m => m.nombreArea).filter(Boolean)));
    return ['Todo el Salón', ...uniq];
  }

  get mesasFiltradas(): Mesa[] {
    return this.mesas().filter(m => {
      const areaOk = this.salonArea === 'Todo el Salón' || m.nombreArea === this.salonArea;
      const ped = this.pedidoEnMesa(m);
      const st = this.estadoVisualMesa(m, ped);
      const estadoOk =
        this.salonEstado === 'Todas' ||
        (this.salonEstado === 'Libres' && st === 'LIBRE') ||
        (this.salonEstado === 'Listas' && (st === 'LISTO' || st === 'LISTO (SYNC)')) ||
        (this.salonEstado === 'Ocupadas' && st !== 'LIBRE');
      return areaOk && estadoOk;
    });
  }

  get salonLibresCount(): number { return this.mesas().filter(m => m.estado === 'LIBRE').length; }
  get salonOcupadasCount(): number { return this.mesas().filter(m => m.estado !== 'LIBRE').length; }
  get salonListasCount(): number {
    return this.mesas().filter(m => {
      const ped = this.pedidoEnMesa(m);
      return ped?.estado === 'LISTO' || ped?.estado === 'LISTO_POR_SINCRONIZAR';
    }).length;
  }

  pedidoEnMesa(m: Mesa): Pedido | undefined {
    return this.pedidosSalon().find(p => p.idMesa === m.idMesa) || this.cocinaPedidos().find(p => p.idMesa === m.idMesa);
  }

  estadoVisualMesa(m: Mesa, ped?: Pedido): string {
    if (ped?.estado === 'PEDIDO_POR_SINCRONIZAR') return 'PEDIDO (SYNC)';
    if (ped?.estado === 'LISTO_POR_SINCRONIZAR') return 'LISTO (SYNC)';
    if (ped?.estado === 'LISTO') return 'LISTO';
    if (m.estado !== 'LIBRE' || ped) return 'OCUPADA';
    const b = this.borradores().find(x => x.idMesa === m.idMesa);
    if (b && b.lineas.length > 0) return 'BORRADOR';
    return 'LIBRE';
  }

  montoVisualMesa(m: Mesa, ped?: Pedido): number {
    if (ped) return ped.importeCentimos;
    const b = this.borradores().find(x => x.idMesa === m.idMesa);
    return b ? b.lineas.reduce((acc, l) => acc + l.precioCentimos * l.cantidad, 0) : 0;
  }

  openMesa(m: Mesa): void {
    this.clearAlerts();
    const ped = this.pedidosSalon().find(p => p.idMesa === m.idMesa);
    const miCod = String(this.user()?.codigoTrabajador || '');
    const borradorLocal = this.borradores().find(b => b.idMesa === m.idMesa);

    if (ped) {
      const esOffline = ped.idPedido < 0 || ped.estado === 'PEDIDO_POR_SINCRONIZAR';
      const propio = this.isAdmin || ped.codigoMozo.toUpperCase() === miCod.toUpperCase();
      this.modoSoloLecturaAviso.set(
        esOffline
          ? 'Pedido tomado sin conexión · Estado: PEDIDO (POR SINCRONIZAR). Se enviará al volver la red.'
          : !propio
            ? `Mesa atendida por ${ped.codigoMozo} (${ped.estado.replace(/_/g, ' ')}). Vista de solo lectura.`
            : ''
      );
      this.selectedMesa.set(m);
      this.selectedPedido.set(ped);
      this.borrador.set({
        idMesa: m.idMesa,
        lineas: ped.lineas.filter(l => l.estado !== 'ANULADO'),
        observaciones: ped.observaciones || '',
        idPedido: ped.idPedido,
        creacionIncierta: false
      });
      this.comandaTab = 'ticket';
      this.section.set('comanda');
      this.loadComandaCatalogo();
      if (propio && !esOffline && this.offline.online()) {
        this.recuperarPedidoPorId(String(ped.idPedido), true);
      }
      return;
    }

    this.selectedMesa.set(m);
    this.selectedPedido.set(null);
    this.modoSoloLecturaAviso.set('');
    this.borrador.set(borradorLocal && !(m.estado === 'LIBRE' && borradorLocal.idPedido != null) ? borradorLocal : { idMesa: m.idMesa, lineas: [], observaciones: '' });
    this.comandaTab = 'menu';
    this.section.set('comanda');
    this.loadComandaCatalogo();
    if (borradorLocal?.idPedido) {
      this.recuperarPedidoPorId(String(borradorLocal.idPedido), true);
    }
  }

  recuperarPedidoPorId(rawId: string, silencioso = false): void {
    const id = Number(String(rawId || '').trim());
    if (!id || id <= 0) {
      if (!silencioso) this.error.set('Ingresa un ID de pedido válido.');
      return;
    }
    this.api.get<any>(`/api/v1/pedidos/${id}`).subscribe({
      next: res => {
        const p = normalizePedido(res);
        if (['PAGADO', 'ANULADO'].includes(p.estado)) {
          this.liberarMesaLocal(p.idPedido, p.idMesa);
          this.success.set(`El pedido ${p.codigoPedido} figura como ${p.estado.toLowerCase()}. Mesa liberada.`);
          this.loadSalonYMesas();
          return;
        }
        const previo = this.borrador();
        const miCod = String(this.user()?.codigoTrabajador || '');
        const propio = this.isAdmin || p.codigoMozo.toUpperCase() === miCod.toUpperCase();
        this.selectedPedido.set(p);
        this.selectedMesa.set(this.mesas().find(m => m.idMesa === p.idMesa) || this.selectedMesa());
        this.modoSoloLecturaAviso.set(propio ? '' : `Mesa atendida por ${p.codigoMozo} (${p.estado}). Vista de solo lectura.`);
        const conservar = !!previo && previo.idPedido === p.idPedido && !previo.creacionIncierta && p.estado === 'BORRADOR';
        this.persistirBorrador({
          idMesa: p.idMesa,
          lineas: conservar ? previo.lineas : p.lineas,
          observaciones: conservar ? previo.observaciones : (p.observaciones || ''),
          idPedido: p.idPedido
        });
        if (!silencioso) this.success.set(`Comanda ${p.codigoPedido} cargada.`);
      },
      error: e => { if (!silencioso) this.error.set(extractErrorMessage(e, 'No se pudo cargar el pedido.')); }
    });
  }

  get categoriasMenu(): string[] {
    const nombres = this.categorias().map(c => c.nombre).filter(Boolean);
    return ['Todo', ...(nombres.length > 0 ? nombres : Array.from(new Set(this.productos().map(p => p.categoria))))];
  }

  get productosMenuFiltrados(): Producto[] {
    const q = this.comandaSearch.toLowerCase().trim();
    return this.productos().filter(p => {
      const catOk = this.comandaCat === 'Todo' || p.categoria === this.comandaCat;
      const qOk = !q || p.nombre.toLowerCase().includes(q) || p.categoria.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }

  emojiPorCategoria(cat: string): string {
    const clean = String(cat || 'PL').trim().toUpperCase();
    return clean.slice(0, 2) || 'PL';
  }

  cantidadEnBorrador(idProducto: number): number {
    return (this.borrador()?.lineas || []).filter(l => l.idProducto === idProducto).reduce((a, l) => a + l.cantidad, 0);
  }

  private persistirBorrador(b: Borrador): void {
    const usr = String(this.user()?.codigoTrabajador || '');
    const lista = this.borradores().filter(x => x.idMesa !== b.idMesa).concat(b);
    this.borrador.set(b);
    this.borradores.set(lista);
    if (usr) this.offline.guardarBorradores(this.api.baseUrl(), usr, lista);
  }

  private limpiarBorradoresObsoletos(salonList: Pedido[]): void {
    const usr = String(this.user()?.codigoTrabajador || '');
    const idsActivos = new Set(salonList.map(p => p.idPedido));
    const mesasOcup = new Set(salonList.map(p => p.idMesa));
    const filtrados = this.borradores().filter(b =>
      b.idPedido != null ? idsActivos.has(b.idPedido) : !mesasOcup.has(b.idMesa)
    );
    if (filtrados.length !== this.borradores().length) {
      this.borradores.set(filtrados);
      if (usr) this.offline.guardarBorradores(this.api.baseUrl(), usr, filtrados);
    }
  }

  agregarProducto(p: Producto): void {
    if (!this.editableComanda || this.busy()) return;
    const cached = this.cacheOpciones.get(p.idProducto);
    if (cached !== undefined) {
      if (cached.length > 0) this.abrirModalOpciones(p, cached);
      else this.agregarDirecto(p);
      return;
    }
    this.api.get<any[]>(`/api/v1/menu/productos/${p.idProducto}/opciones`).subscribe({
      next: grupos => {
        const list = this.array(grupos);
        this.cacheOpciones.set(p.idProducto, list);
        if (list.length > 0) this.abrirModalOpciones(p, list);
        else this.agregarDirecto(p);
      },
      error: () => this.agregarDirecto(p)
    });
  }

  private abrirModalOpciones(producto: Producto, grupos: any[]): void {
    const seleccion: Record<number, number> = {};
    for (const g of grupos) {
      if (g.obligatorio && Array.isArray(g.opciones) && g.opciones.length > 0) {
        seleccion[Number(g.opciones[0].idOpcion)] = 1;
      }
    }
    this.opcionesModal.set({ producto, grupos, seleccion, notas: '' });
  }

  toggleOpcion(grupo: any, opcion: any): void {
    const m = this.opcionesModal();
    if (!m) return;
    const sel = { ...m.seleccion };
    const idOp = Number(opcion.idOpcion);
    const max = Number(grupo.seleccionMaxima || 1);
    if (max === 1) {
      for (const op of (grupo.opciones || [])) delete sel[Number(op.idOpcion)];
      sel[idOp] = 1;
    } else if (sel[idOp]) {
      delete sel[idOp];
    } else {
      const actuales = (grupo.opciones || []).filter((op: any) => sel[Number(op.idOpcion)]).length;
      if (actuales < max) sel[idOp] = 1;
    }
    this.opcionesModal.set({ ...m, seleccion: sel });
  }

  confirmarOpcionesProducto(): void {
    const m = this.opcionesModal();
    const b = this.borrador();
    if (!m || !b) return;
    const elegidas: { idOpcion: number; cantidad: number; nombre: string; precioAdicional: number }[] = [];
    for (const g of m.grupos) {
      let count = 0;
      for (const op of (g.opciones || [])) {
        const qty = m.seleccion[Number(op.idOpcion)] || 0;
        if (qty > 0) {
          count += qty;
          elegidas.push({
            idOpcion: Number(op.idOpcion),
            cantidad: qty,
            nombre: String(op.nombre),
            precioAdicional: toNumber(op.precioAdicional, 0)
          });
        }
      }
      const min = g.obligatorio ? Math.max(1, Number(g.seleccionMinima || 1)) : Number(g.seleccionMinima || 0);
      if (count < min) {
        this.error.set(`Selecciona al menos ${min} opción(es) en "${g.nombre}".`);
        return;
      }
    }
    const extraCent = Math.round(elegidas.reduce((a, o) => a + o.precioAdicional * o.cantidad, 0) * 100);
    const descOps = elegidas.map(o => o.nombre).join(', ');
    const obsFinal = [descOps ? `Opciones: ${descOps}` : '', m.notas.trim()].filter(Boolean).join(' | ');
    const nuevaLinea: LineaPedido = {
      idProducto: m.producto.idProducto,
      nombre: m.producto.nombre,
      precioCentimos: m.producto.precioCentimos + extraCent,
      cantidad: 1,
      observaciones: obsFinal,
      estado: 'PENDIENTE',
      opciones: elegidas.map(o => ({ idOpcion: o.idOpcion, cantidad: o.cantidad, nombre: o.nombre, precioAdicional: o.precioAdicional }))
    };
    this.persistirBorrador({ ...b, lineas: [...b.lineas, nuevaLinea] });
    this.opcionesModal.set(null);
  }

  private agregarDirecto(p: Producto): void {
    const b = this.borrador();
    if (!b || !this.editableComanda) return;
    const idx = b.lineas.findIndex(l => l.idProducto === p.idProducto && !l.observaciones && (!l.opciones || l.opciones.length === 0));
    const lineas = idx < 0
      ? [...b.lineas, { idProducto: p.idProducto, nombre: p.nombre, precioCentimos: p.precioCentimos, cantidad: 1, observaciones: '', estado: 'PENDIENTE' }]
      : b.lineas.map((l, i) => (i === idx ? { ...l, cantidad: Math.min(999, l.cantidad + 1) } : l));
    this.persistirBorrador({ ...b, lineas });
  }

  restarProductoCatalogo(idProducto: number): void {
    const b = this.borrador();
    if (!b || !this.editableComanda) return;
    const idx = b.lineas.findIndex(l => l.idProducto === idProducto);
    if (idx < 0) return;
    if (b.lineas[idx].cantidad > 1) this.cambiarCantidadLinea(idx, -1);
    else this.quitarLinea(idx);
  }

  cambiarCantidadLinea(index: number, delta: number): void {
    const b = this.borrador();
    if (!b || !this.editableComanda) return;
    this.persistirBorrador({
      ...b,
      lineas: b.lineas.map((l, i) => (i === index ? { ...l, cantidad: Math.max(1, Math.min(999, l.cantidad + delta)) } : l))
    });
  }

  quitarLinea(index: number): void {
    const b = this.borrador();
    if (!b || !this.editableComanda) return;
    this.persistirBorrador({ ...b, lineas: b.lineas.filter((_, i) => i !== index) });
  }

  guardarNotaLinea(): void {
    const n = this.notaModal();
    const b = this.borrador();
    if (!n || !b) return;
    this.persistirBorrador({
      ...b,
      lineas: b.lineas.map((l, i) => (i === n.index ? { ...l, observaciones: n.texto.trim().slice(0, 300) } : l))
    });
    this.notaModal.set(null);
  }

  actualizarObservacionesBorrador(texto: string): void {
    const b = this.borrador();
    if (!b || !this.editableComanda) return;
    this.persistirBorrador({ ...b, observaciones: texto.slice(0, 1000) });
  }

  descartarBorradorLocal(): void {
    const b = this.borrador();
    if (!b) return;
    const usr = String(this.user()?.codigoTrabajador || '');
    const limpia = this.borradores().filter(x => x.idMesa !== b.idMesa);
    this.borradores.set(limpia);
    if (usr) this.offline.guardarBorradores(this.api.baseUrl(), usr, limpia);
    this.borrador.set({ idMesa: b.idMesa, lineas: [], observaciones: '' });
    this.selectedPedido.set(null);
    this.success.set('Borrador local descartado.');
  }

  eliminarPedidoServidor(): void {
    const p = this.selectedPedido();
    if (!this.isAdmin || !p || p.idPedido <= 0) return;
    if (!window.confirm(`¿Eliminar el pedido ${p.codigoPedido || p.idPedido}? Esta acción quedará registrada.`)) return;
    this.busy.set(true);
    this.api.delete(`/api/v1/pedidos/${p.idPedido}`).subscribe({
      next: () => {
        this.liberarMesaLocal(p.idPedido, p.idMesa);
        this.borrador.set({ idMesa: p.idMesa, lineas: [], observaciones: '' });
        this.busy.set(false);
        this.success.set('Pedido eliminado correctamente.');
        this.loadSalonYMesas();
      },
      error: e => {
        this.busy.set(false);
        this.error.set(extractErrorMessage(e, 'No se pudo eliminar el pedido.'));
      }
    });
  }

  get lineasComandaVisibles(): LineaPedido[] {
    const ped = this.selectedPedido();
    const b = this.borrador();
    return ped && ped.lineas.length > 0 ? ped.lineas : (b?.lineas || []);
  }

  get totalComandaCentimos(): number {
    const ped = this.selectedPedido();
    if (ped) return ped.importeCentimos;
    return this.lineasComandaVisibles.reduce((a, l) => a + l.precioCentimos * l.cantidad, 0);
  }

  private toDetallePayload(l: LineaPedido): any {
    return {
      idProducto: l.idProducto,
      cantidad: l.cantidad,
      observaciones: l.observaciones || '',
      opciones: (l.opciones || []).map(o => ({ idOpcion: o.idOpcion, cantidad: o.cantidad }))
    };
  }

  guardarBorradorServidor(): void {
    const b = this.borrador();
    if (!b || b.lineas.length === 0) { this.error.set('Agrega al menos un plato a la comanda.'); return; }
    this.busy.set(true);
    const detalles = b.lineas.map(l => this.toDetallePayload(l));
    if (!b.idPedido) {
      const llave = b.llaveIdempotencia || this.idempotencyKey(`PED-${b.idMesa}`);
      this.persistirBorrador({ ...b, creacionIncierta: true, llaveIdempotencia: llave });
      this.api.post<any>('/api/v1/pedidos', { idMesa: b.idMesa, observaciones: b.observaciones, detalles, idempotencia: llave }).subscribe({
        next: res => {
          const p = normalizePedido(res);
          this.selectedPedido.set(p);
          this.persistirBorrador({ idMesa: b.idMesa, lineas: p.lineas, observaciones: p.observaciones || '', idPedido: p.idPedido, creacionIncierta: false, llaveIdempotencia: llave });
          this.busy.set(false);
          this.success.set(`Comanda ${p.codigoPedido} guardada en servidor.`);
          this.loadSalonYMesas();
        },
        error: e => {
          if (e?.status >= 400 && e?.status < 500) this.persistirBorrador({ ...b, creacionIncierta: false });
          this.busy.set(false);
          this.error.set(extractErrorMessage(e, 'No se pudo guardar el borrador.'));
        }
      });
    } else {
      this.api.put<any>(`/api/v1/pedidos/${b.idPedido}/detalles`, { detalles }).subscribe({
        next: res => {
          const p = normalizePedido(res);
          this.selectedPedido.set(p);
          this.persistirBorrador({ idMesa: b.idMesa, lineas: p.lineas, observaciones: p.observaciones || '', idPedido: p.idPedido, creacionIncierta: false });
          this.busy.set(false);
          this.success.set(`Comanda ${p.codigoPedido} actualizada.`);
          this.loadSalonYMesas();
        },
        error: e => {
          this.busy.set(false);
          this.error.set(extractErrorMessage(e, 'No se pudo actualizar el borrador.'));
        }
      });
    }
  }

  enviarComandaCocina(): void {
    this.confirmarEnvioModal.set(false);
    const b = this.borrador();
    if (!b || b.lineas.length === 0) { this.error.set('Agrega al menos un plato antes de enviar a cocina.'); return; }
    const llave = b.llaveIdempotencia || this.idempotencyKey(`PED-${b.idMesa}`);
    const ahoraIso = new Date().toISOString();

    if (b.idPedido && b.idPedido < 0) {
      const nuevaCola = this.colaSync().map(acc =>
        acc.tipo === 'ENVIAR_PEDIDO_MOZO' && acc.idPedidoLocal === b.idPedido
          ? { ...acc, lineas: b.lineas, observaciones: b.observaciones, fechaRegistroOffline: ahoraIso, ultimoError: null }
          : acc
      );
      this.actualizarColaSync(nuevaCola);
      this.success.set('Pedido local actualizado (POR SINCRONIZAR).');
      if (navigator.onLine) void this.sincronizarPendientes(false);
      return;
    }

    this.persistirBorrador({ ...b, llaveIdempotencia: llave });
    this.busy.set(true);
    const detalles = b.lineas.map(l => this.toDetallePayload(l));
    const obs = !b.idPedido
      ? this.api.post<any>('/api/v1/pedidos/sincronizar', {
          idMesa: b.idMesa,
          observaciones: b.observaciones,
          detalles,
          idempotencia: llave,
          enviarACocina: true,
          fechaRegistroOffline: ahoraIso
        })
      : this.api
          .put<any>(`/api/v1/pedidos/${b.idPedido}/detalles`, { detalles })
          .pipe(switchMap(() => this.api.post<any>(`/api/v1/pedidos/${b.idPedido}/enviar-cocina`, {})));

    obs.subscribe({
      next: res => {
        const p = normalizePedido(res?.pedido ?? res);
        const usr = String(this.user()?.codigoTrabajador || '');
        const limpios = this.borradores().filter(x => x.idMesa !== p.idMesa);
        this.borradores.set(limpios);
        if (usr) this.offline.guardarBorradores(this.api.baseUrl(), usr, limpios);
        this.offlineBanner.set(false);
        this.selectedPedido.set(p);
        this.borrador.set({ idMesa: p.idMesa, lineas: p.lineas, observaciones: p.observaciones || '', idPedido: p.idPedido, creacionIncierta: false, llaveIdempotencia: llave });
        this.modoSoloLecturaAviso.set('');
        this.busy.set(false);
        this.success.set('Comanda enviada a cocina exitosamente.');
        this.loadSalonYMesas();
      },
      error: e => {
        this.busy.set(false);
        if (esErrorConexion(e)) {
          this.encolarPedidoMozoOffline({ ...b, llaveIdempotencia: llave }, llave, ahoraIso);
        } else {
          this.error.set(extractErrorMessage(e, 'No se pudo enviar a cocina.'));
        }
      }
    });
  }

  private encolarPedidoMozoOffline(b: Borrador, llave: string, ahoraIso: string): void {
    const m = this.mesas().find(x => x.idMesa === b.idMesa) || this.selectedMesa();
    const codMesa = m?.codigoMesa || `M${b.idMesa}`;
    const idLocal = b.idPedido ?? -Math.max(1, Date.now());
    const acc: AccionPendienteSync = {
      idLocal: `sync-${llave}`,
      tipo: 'ENVIAR_PEDIDO_MOZO',
      llaveIdempotencia: llave,
      descripcion: `Pedido ${codMesa} (${b.lineas.reduce((a, l) => a + l.cantidad, 0)} platos)`,
      idMesa: b.idMesa,
      codigoMesa: codMesa,
      idPedidoLocal: idLocal < 0 ? idLocal : null,
      idPedido: idLocal > 0 ? idLocal : null,
      observaciones: b.observaciones,
      lineas: b.lineas,
      enviarACocina: true,
      fechaRegistroOffline: ahoraIso
    };
    const usr = String(this.user()?.codigoTrabajador || '');
    const limpios = this.borradores().filter(x => x.idMesa !== b.idMesa);
    this.borradores.set(limpios);
    if (usr) this.offline.guardarBorradores(this.api.baseUrl(), usr, limpios);
    this.offlineBanner.set(true);
    this.actualizarColaSync([...this.colaSync().filter(x => x.idLocal !== acc.idLocal), acc]);
    const pedLoc = this.pedidosSalon().find(p => p.idMesa === b.idMesa && p.estado === 'PEDIDO_POR_SINCRONIZAR');
    if (pedLoc) {
      this.selectedPedido.set(pedLoc);
      this.borrador.set({ idMesa: b.idMesa, lineas: pedLoc.lineas, observaciones: pedLoc.observaciones || '', idPedido: pedLoc.idPedido, llaveIdempotencia: llave });
    }
    this.modoSoloLecturaAviso.set('Pedido tomado sin conexión · Estado: PEDIDO (POR SINCRONIZAR).');
    this.success.set(`Sin conexión: ${codMesa} guardado en cola para sincronizar.`);
  }

  get mesasLibresTraslado(): Mesa[] {
    const act = this.selectedMesa()?.idMesa;
    return this.mesas().filter(m => m.estado === 'LIBRE' && m.idMesa !== act);
  }

  confirmarTrasladoMesa(): void {
    const p = this.selectedPedido();
    if (!p || p.idPedido <= 0 || !this.trasladoDestinoId) return;
    this.call(
      this.api.put('/api/v1/mesas/trasladar', { idPedido: p.idPedido, idMesaDestino: this.trasladoDestinoId, motivo: this.trasladoMotivo.trim() || 'Traslado desde panel web' }),
      () => {
        this.trasladoModal.set(false);
        this.trasladoDestinoId = null;
        this.descartarBorradorLocal();
        this.section.set('mesas');
        this.loadSalonYMesas();
      },
      'Comanda trasladada a nueva mesa.'
    );
  }

  // --- COCINA KDS ---
  get kdsPedidosFiltrados(): Pedido[] {
    const q = this.kdsSearch.toLowerCase().trim();
    return this.cocinaPedidos()
      .filter(p => {
        const listos = this.listosDePedido(p);
        const stOk =
          this.kdsFilter === 'Todos' ||
          (this.kdsFilter === 'Enviados' && p.estado === 'ENVIADO_COCINA') ||
          (this.kdsFilter === 'Listos' && p.estado === 'LISTO') ||
          (this.kdsFilter === 'En preparación' && (p.estado === 'EN_PREPARACION' || (p.estado === 'ENVIADO_COCINA' && listos > 0)));
        const qOk = !q || p.codigoMesa.toLowerCase().includes(q) || p.codigoPedido.toLowerCase().includes(q) || p.lineas.some(l => l.nombre.toLowerCase().includes(q));
        return stOk && qOk;
      })
      .sort((a, b) => {
        const aDone = a.estado === 'LISTO' ? 1 : 0;
        const bDone = b.estado === 'LISTO' ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        return String(a.fechaEnvio || a.fechaCreacion || '').localeCompare(String(b.fechaEnvio || b.fechaCreacion || ''));
      });
  }

  isKdsBusy(id?: number | null): boolean {
    return id != null && this.kdsBusyIds().includes(id);
  }

  minutosEspera(p: Pedido): number {
    if (p.minutosTranscurridos != null) return Math.max(0, p.minutosTranscurridos);
    const ref = p.fechaEnvio || p.fechaCreacion;
    if (!ref) return 0;
    const ms = this.ahoraMs() - new Date(ref).getTime();
    return Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 60000)) : 0;
  }

  semaforoKds(p: Pedido): 'verde' | 'amarillo' | 'rojo' {
    const n = String(p.nivelDemora || '').toUpperCase();
    if (n === 'ROJO' || n === 'CRITICO') return 'rojo';
    if (n === 'AMARILLO' || n === 'ALERTA') return 'amarillo';
    const min = this.minutosEspera(p);
    if (min >= 15) return 'rojo';
    if (min >= 10) return 'amarillo';
    return 'verde';
  }

  listosDePedido(p: Pedido): number {
    return p.lineas.filter(l => ['LISTO', 'LISTO_POR_SINCRONIZAR', 'ENTREGADO'].includes(l.estado)).length;
  }

  markPlatoReady(l: LineaPedido, ped?: Pedido): void {
    const id = l.idDetalle;
    if (!id) { this.error.set('No se encontró el ID del detalle de la comanda.'); return; }
    if (this.isKdsBusy(id)) return;
    this.clearAlerts();
    this.kdsBusyIds.set([...this.kdsBusyIds(), id]);
    this.api.patch(`/api/v1/pedidos/detalle/${id}`, null).subscribe({
      next: res => {
        this.kdsBusyIds.set(this.kdsBusyIds().filter(x => x !== id));
        const norm = res?.idPedido ? normalizePedido(res) : null;
        this.cocinaPedidos.set(
          this.cocinaPedidos().map(p => {
            if (norm && p.idPedido === norm.idPedido) return norm;
            if (!p.lineas.some(x => x.idDetalle === id)) return p;
            const lineasAct = p.lineas.map(x => (x.idDetalle === id ? { ...x, estado: 'LISTO' } : x));
            const todos = lineasAct.filter(x => x.estado !== 'ANULADO').every(x => ['LISTO', 'ENTREGADO'].includes(x.estado));
            return { ...p, lineas: lineasAct, estado: todos ? 'LISTO' : p.estado };
          })
        );
        this.success.set(`Plato "${l.nombre}" marcado como listo.`);
        this.loadCocinaKds(true);
        if (this.puedeMesas) this.fetchSalonSilencioso();
      },
      error: e => {
        this.kdsBusyIds.set(this.kdsBusyIds().filter(x => x !== id));
        if (esErrorConexion(e)) {
          const acc: AccionPendienteSync = {
            idLocal: `sync-PLATO-${id}`,
            tipo: 'MARCAR_PLATO_LISTO',
            llaveIdempotencia: `PLATO-${id}`,
            descripcion: `Listo: ${l.nombre} (${ped?.codigoMesa || ''})`,
            idPedido: ped?.idPedido ?? null,
            codigoMesa: ped?.codigoMesa || '',
            idDetalle: id
          };
          this.offlineBanner.set(true);
          this.actualizarColaSync([...this.colaSync().filter(x => x.idLocal !== acc.idLocal), acc]);
          this.success.set(`Sin conexión: '${l.nombre}' marcado LISTO (POR SINCRONIZAR).`);
        } else {
          this.error.set(extractErrorMessage(e, 'No se pudo marcar el plato listo.'));
        }
      }
    });
  }

  markPedidoReady(p: Pedido): void {
    if (p.idPedido <= 0) { this.error.set('El pedido aún espera sincronización.'); return; }
    if (this.isKdsBusy(p.idPedido)) return;
    this.clearAlerts();
    this.kdsBusyIds.set([...this.kdsBusyIds(), p.idPedido]);
    this.api.patch<any>(`/api/v1/pedidos/${p.idPedido}/listo-cocina`, null).subscribe({
      next: res => {
        this.kdsBusyIds.set(this.kdsBusyIds().filter(x => x !== p.idPedido));
        const norm = res?.idPedido ? normalizePedido(res) : null;
        this.cocinaPedidos.set(
          this.cocinaPedidos().map(item =>
            item.idPedido === p.idPedido
              ? (norm ?? { ...item, estado: 'LISTO', lineas: item.lineas.map(x => (x.estado === 'ANULADO' ? x : { ...x, estado: 'LISTO' })) })
              : item
          )
        );
        this.success.set(`Pedido ${p.codigoMesa} marcado completamente LISTO.`);
        this.loadCocinaKds(true);
        if (this.puedeMesas) this.fetchSalonSilencioso();
      },
      error: e => {
        this.kdsBusyIds.set(this.kdsBusyIds().filter(x => x !== p.idPedido));
        if (esErrorConexion(e)) {
          const acc: AccionPendienteSync = {
            idLocal: `sync-PEDIDO-LISTO-${p.idPedido}`,
            tipo: 'MARCAR_PEDIDO_LISTO',
            llaveIdempotencia: `PEDIDO-LISTO-${p.idPedido}`,
            descripcion: `Todo Listo ${p.codigoMesa}`,
            idPedido: p.idPedido,
            codigoMesa: p.codigoMesa
          };
          this.offlineBanner.set(true);
          this.actualizarColaSync([...this.colaSync().filter(x => x.idLocal !== acc.idLocal), acc]);
          this.success.set('Sin conexión: pedido marcado LISTO (POR SINCRONIZAR).');
        } else {
          this.error.set(extractErrorMessage(e, 'No se pudo marcar el pedido listo.'));
        }
      }
    });
  }

  toggleDisponibilidadProducto(p: Producto): void {
    const nuevo = !p.disponible;
    this.api.patch('/api/v1/menu/disponibilidad', { idProducto: p.idProducto, disponible: nuevo, motivo: 'Actualización desde Web POS' }).subscribe({
      next: () => {
        this.success.set(nuevo ? `Plato "${p.nombre}" habilitado.` : `Plato "${p.nombre}" marcado agotado.`);
        this.loadProductosTodosSilencioso();
        if (this.section() === 'menu') this.loadSection();
      },
      error: e => {
        if (esErrorConexion(e)) {
          const acc: AccionPendienteSync = {
            idLocal: `sync-DISP-${p.idProducto}`,
            tipo: 'CAMBIAR_DISPONIBILIDAD',
            llaveIdempotencia: `DISP-${p.idProducto}-${Date.now()}`,
            descripcion: `${nuevo ? 'Habilitar' : 'Agotar'} ${p.nombre}`,
            idProducto: p.idProducto,
            disponible: nuevo
          };
          this.offlineBanner.set(true);
          this.actualizarColaSync([...this.colaSync().filter(x => x.idLocal !== acc.idLocal), acc]);
        } else {
          this.error.set(extractErrorMessage(e, 'No se pudo cambiar disponibilidad.'));
        }
      }
    });
  }

  // --- CAJA, CLIENTES SUNAT, SIMULADOR, PAGOS Y COMPROBANTES ---
  openCash(): void {
    const monto = Number(this.initialCash);
    if (monto < 0) { this.error.set('El fondo inicial no puede ser negativo.'); return; }
    this.call(
      this.api.post('/api/v1/caja/apertura', { montoInicial: monto }),
      r => {
        this.cashShift.set(r);
        this.cierreInfo.set(null);
        this.loadCash();
      },
      `Turno de caja abierto con S/ ${monto.toFixed(2)}.`
    );
  }

  closeCashModalOpen(): void {
    this.arqueoReal = Number(this.cashShift()?.montoInicial || 0);
    this.arqueoMotivo = 'CIERRE NORMAL';
    this.cerrarCajaModal.set(true);
  }

  confirmCloseCash(): void {
    this.call(
      this.api.post('/api/v1/caja/cierre', { importeReal: Number(this.arqueoReal), motivo: this.arqueoMotivo || 'CIERRE NORMAL' }),
      r => {
        this.cashShift.set(null);
        this.cierreInfo.set(r);
        this.cerrarCajaModal.set(false);
        this.loadCash();
      },
      'Turno de caja cerrado exitosamente con arqueo.'
    );
  }

  openCloseTurnoObjModal(turno: any): void {
    this.arqueoObjReal = Number(turno?.efectivoEsperadoEnCaja ?? turno?.montoInicial ?? 0);
    this.arqueoObjMotivo = 'CIERRE NORMAL';
    this.cerrarTurnoObjModal.set(turno);
  }

  confirmCloseTurnoObj(): void {
    const t = this.cerrarTurnoObjModal();
    if (!t?.idTurno) return;
    this.call(
      this.api.post(`/api/v1/caja/turnos/${t.idTurno}/cierre`, {
        importeReal: Number(this.arqueoObjReal),
        motivo: this.arqueoObjMotivo || 'CIERRE NORMAL'
      }),
      r => {
        if (this.cashShift()?.idTurno === t.idTurno) this.cashShift.set(null);
        this.cierreInfo.set(r);
        this.cerrarTurnoObjModal.set(null);
        this.loadTurnosResumen();
      },
      `Turno #${t.idTurno} cerrado exitosamente con arqueo.`
    );
  }

  toggleExpandTurno(idTurno: number): void {
    this.turnoExpandidoId.set(this.turnoExpandidoId() === idTurno ? null : idTurno);
  }

  cargarPedidoCajaPorId(): void {
    const id = Number(String(this.buscarPedidoCajaId || '').trim());
    if (!id || id <= 0) { this.error.set('Ingresa un ID de pedido válido.'); return; }
    this.call(
      this.api.get<any>(`/api/v1/pedidos/pendientes-cobro/${id}`),
      r => this.seleccionarPedidoCaja(normalizePedido(r)),
      'Cuenta cargada para cobro.'
    );
  }

  seleccionarPedidoCaja(p: Pedido): void {
    this.cajaPedido.set(p);
    this.buscarPedidoCajaId = String(p.idPedido);
    this.transaccionTarjeta.set(null);
    this.efectivoRecibido = p.importeTotal.toFixed(2);
    this.numOperacionDigital = '';
    const halfCent = Math.floor(p.importeCentimos / 2);
    this.mixtoEfectivo = (halfCent / 100).toFixed(2);
    this.mixtoDigital = ((p.importeCentimos - halfCent) / 100).toFixed(2);
    this.mixtoNumOp = '';
    this.enviarWhatsAppCheck = false;
    this.telefonoWhatsApp = '';
    this.limpiarClienteCaja();
  }

  cambiarTipoDocCaja(tipo: 'DNI' | 'RUC' | 'Sin Doc'): void {
    this.tipoDocCaja = tipo;
    this.numDocCaja = '';
    this.razonSocialCaja = '';
    this.direccionCaja = '';
    this.correoCaja = '';
    this.limpiarClienteCaja();
  }

  limpiarClienteCaja(): void {
    if (this.lookupDebounce) clearTimeout(this.lookupDebounce);
    this.clienteEncontrado.set(null);
    this.clienteAviso.set('');
    this.buscandoCliente.set(false);
  }

  onNumDocCajaInput(val: string): void {
    const maxLen = this.tipoDocCaja === 'DNI' ? 8 : 11;
    const clean = val.replace(/\D/g, '').slice(0, maxLen);
    if (clean !== this.numDocCaja && this.clienteEncontrado()) {
      this.razonSocialCaja = '';
      this.direccionCaja = '';
    }
    this.numDocCaja = clean;
    this.limpiarClienteCaja();
    if (this.tipoDocCaja !== 'Sin Doc' && clean.length === maxLen) {
      this.lookupDebounce = window.setTimeout(() => this.buscarClienteSunatCaja(), 260);
    }
  }

  buscarClienteSunatCaja(): void {
    if (this.tipoDocCaja === 'Sin Doc') return;
    const reqLen = this.tipoDocCaja === 'DNI' ? 8 : 11;
    if (this.numDocCaja.length !== reqLen) { this.error.set(`El ${this.tipoDocCaja} debe tener ${reqLen} dígitos.`); return; }
    this.buscandoCliente.set(true);
    this.clienteAviso.set('');
    this.api.get<any>(`/api/v1/clientes/${this.tipoDocCaja}/${this.numDocCaja}`).subscribe({
      next: cli => {
        this.buscandoCliente.set(false);
        this.clienteEncontrado.set(cli);
        const nom = cli?.razonSocial || cli?.nombreCompleto || '';
        if (nom) this.razonSocialCaja = nom;
        if (cli?.direccion) this.direccionCaja = cli.direccion;
        if (cli?.correo) this.correoCaja = cli.correo;
        this.success.set(`Cliente encontrado (${cli?.origenDatos || 'SUNAT'}): ${nom}`);
      },
      error: e => {
        this.buscandoCliente.set(false);
        this.clienteEncontrado.set(null);
        this.clienteAviso.set(e?.status === 404 ? 'No registrado en padrón. Ingresa los datos manualmente.' : extractErrorMessage(e, 'No se pudo consultar el documento.'));
      }
    });
  }

  guardarClienteCajaSilencioso(): void {
    if (this.tipoDocCaja === 'Sin Doc' || !this.numDocCaja || !this.razonSocialCaja.trim()) return;
    this.call(
      this.api.put('/api/v1/clientes', {
        tipoDocumento: this.tipoDocCaja,
        numeroDocumento: this.numDocCaja,
        nombreCompleto: this.razonSocialCaja.trim(),
        razonSocial: this.razonSocialCaja.trim(),
        direccion: this.direccionCaja.trim(),
        correo: this.correoCaja.trim()
      }),
      () => {},
      'Cliente guardado en BD local.'
    );
  }

  get vueltoEfectivo(): number {
    const ped = this.cajaPedido();
    if (!ped) return 0;
    return Math.max(0, toNumber(this.efectivoRecibido, 0) - ped.importeTotal);
  }

  setPresetEfectivo(preset: string): void {
    const ped = this.cajaPedido();
    if (!ped) return;
    this.efectivoRecibido = preset === 'Exacto' ? ped.importeTotal.toFixed(2) : preset;
  }

  generarRefUnica(destino: 'digital' | 'mixto'): void {
    const ref = String((Date.now() % 90000000) + 10000000);
    if (destino === 'digital') this.numOperacionDigital = ref;
    else this.mixtoNumOp = ref;
  }

  setPresetTarjeta(tipo: 'visa' | 'mc'): void {
    if (tipo === 'visa') {
      this.cardTest.numeroTarjeta = '4532 0151 1283 0366';
      this.cardTest.titular = 'RANDY HUAMAN';
    } else {
      this.cardTest.numeroTarjeta = '5412 7512 3412 3456';
      this.cardTest.titular = 'EMANUEL JANAMPA';
    }
    this.transaccionTarjeta.set(null);
  }

  simulateCard(): void {
    const payload = {
      numeroTarjeta: String(this.cardTest.numeroTarjeta || '').replace(/[\s-]/g, ''),
      mesVencimiento: Number(this.cardTest.mesVencimiento),
      anioVencimiento: Number(this.cardTest.anioVencimiento),
      cvv: String(this.cardTest.cvv || '').trim(),
      titular: String(this.cardTest.titular || '').trim().toUpperCase()
    };
    this.call(
      this.api.post<any>('/api/v1/caja/simulador-tarjeta', payload),
      r => {
        if (!r?.aprobado && !r?.aprobada) {
          this.transaccionTarjeta.set(null);
          this.error.set(r?.mensaje || 'Transacción rechazada.');
          return;
        }
        this.transaccionTarjeta.set(r);
        this.numOperacionDigital = r.numeroOperacion || '';
      },
      'Tarjeta aprobada en Simulador POS.'
    );
  }

  dividirMixto5050(): void {
    const ped = this.cajaPedido();
    if (!ped) return;
    const halfCent = Math.floor(ped.importeCentimos / 2);
    const restCent = ped.importeCentimos - halfCent;
    this.mixtoEfectivo = (halfCent / 100).toFixed(2);
    this.mixtoDigital = (restCent / 100).toFixed(2);
    if (!this.mixtoNumOp) this.generarRefUnica('mixto');
  }

  onMixtoEfectivoChange(val: string): void {
    this.mixtoEfectivo = val;
    const ped = this.cajaPedido();
    const d = toNumber(val, -1);
    if (ped && d >= 0 && d <= ped.importeTotal) {
      this.mixtoDigital = (ped.importeTotal - d).toFixed(2);
    }
  }

  get diferenciaMixto(): number {
    const ped = this.cajaPedido();
    if (!ped) return 0;
    return ped.importeTotal - (toNumber(this.mixtoEfectivo, 0) + toNumber(this.mixtoDigital, 0));
  }

  get mixtoCuadreOk(): boolean {
    const ped = this.cajaPedido();
    if (!ped) return false;
    return Math.abs(this.diferenciaMixto) < 0.05;
  }

  get docCajaValido(): boolean {
    if (this.tipoDocCaja === 'RUC') {
      return this.numDocCaja.length === 11 && !!this.razonSocialCaja.trim() && !!this.direccionCaja.trim();
    }
    if (this.tipoDocCaja === 'DNI') {
      return this.numDocCaja.length === 8 && !!this.razonSocialCaja.trim();
    }
    return true;
  }

  get pagoCajaValido(): boolean {
    const ped = this.cajaPedido();
    if (!ped) return false;
    if (this.metodoPago === 'Efectivo') return toNumber(this.efectivoRecibido, 0) >= ped.importeTotal;
    if (this.metodoPago === 'Yape' || this.metodoPago === 'Plin') return !!this.numOperacionDigital.trim();
    if (this.metodoPago === 'Tarjeta') return !!(this.transaccionTarjeta()?.aprobado || this.transaccionTarjeta()?.aprobada);
    return this.mixtoCuadreOk && (toNumber(this.mixtoDigital, 0) <= 0 || !!this.mixtoNumOp.trim());
  }

  get faltanteCobroCaja(): string {
    const ped = this.cajaPedido();
    if (!ped) return 'Selecciona una cuenta pendiente.';
    if (this.tipoDocCaja === 'RUC' && (this.numDocCaja.length !== 11 || !this.razonSocialCaja.trim() || !this.direccionCaja.trim())) {
      return 'Completa RUC (11 dígitos), Razón Social y Dirección Fiscal.';
    }
    if (this.tipoDocCaja === 'DNI' && (this.numDocCaja.length !== 8 || !this.razonSocialCaja.trim())) {
      return 'Completa los 8 dígitos del DNI y el Nombre Completo (o elige Boleta Sin Doc).';
    }
    if (this.metodoPago === 'Efectivo' && toNumber(this.efectivoRecibido, 0) < ped.importeTotal) {
      return `El efectivo recibido debe ser al menos ${dinero(ped.importeCentimos)}.`;
    }
    if ((this.metodoPago === 'Yape' || this.metodoPago === 'Plin') && !this.numOperacionDigital.trim()) {
      return `Ingresa o genera el N° de operación ${this.metodoPago}.`;
    }
    if (this.metodoPago === 'Tarjeta' && !(this.transaccionTarjeta()?.aprobado || this.transaccionTarjeta()?.aprobada)) {
      return 'Primero valida la tarjeta en el terminal POS.';
    }
    if (this.metodoPago === 'Mixto') {
      if (!this.mixtoCuadreOk) return 'Ajusta los montos de Efectivo y Digital para cubrir el 100%.';
      if (toNumber(this.mixtoDigital, 0) > 0 && !this.mixtoNumOp.trim()) return `Ingresa el N° de operación ${this.mixtoMetodo}.`;
    }
    return '';
  }

  private ultimosCuatroParaMetodo(op: string, isTarjeta = false): string {
    if (isTarjeta) {
      const fromCard = String(this.transaccionTarjeta()?.ultimosCuatroDigitos || '').replace(/\D/g, '');
      if (fromCard.length === 4) return fromCard;
    }
    const digits = String(op || '').replace(/\D/g, '');
    return (digits.slice(-4) || '0000').padStart(4, '0');
  }

  cobrarYEmitir(): void {
    this.clearAlerts();
    const turno = this.cashShift();
    const ped = this.cajaPedido();
    if (!turno) { this.error.set('Debes abrir un turno de caja primero.'); return; }
    if (!ped || ped.idPedido <= 0) { this.error.set('Selecciona una comanda sincronizada antes de cobrar.'); return; }
    const falta = this.faltanteCobroCaja;
    if (falta) { this.error.set(falta); return; }

    const metParam = this.metodoPago.toUpperCase();
    const key = `WEB-PAGO-${ped.idPedido}-${turno.idTurno}`;
    const efecRec = toNumber(this.efectivoRecibido, ped.importeTotal);
    const opDig = this.metodoPago === 'Tarjeta' ? String(this.transaccionTarjeta()?.numeroOperacion || '') : this.numOperacionDigital.trim();
    const ult4 = this.ultimosCuatroParaMetodo(opDig, this.metodoPago === 'Tarjeta');
    const ult4Mix = this.ultimosCuatroParaMetodo(this.mixtoNumOp, false);
    const partesMix = [
      ...(toNumber(this.mixtoEfectivo, 0) > 0 ? [{ metodo: 'EFECTIVO', importe: toNumber(this.mixtoEfectivo, 0) }] : []),
      ...(toNumber(this.mixtoDigital, 0) > 0
        ? [{
            metodo: this.mixtoMetodo.toUpperCase(),
            importe: toNumber(this.mixtoDigital, 0),
            numeroOperacion: this.mixtoNumOp.trim(),
            ultimosCuatroDigitos: ult4Mix
          }]
        : [])
    ];

    const payReq =
      metParam === 'EFECTIVO'
        ? this.api.post<any>('/api/v1/caja/cobrar', { idPedido: ped.idPedido, importeRecibido: efecRec, idempotencia: key, idTurnoCaja: turno.idTurno, importeTotal: ped.importeTotal })
        : metParam === 'MIXTO'
          ? this.api.post<any>('/api/v1/caja/cobrar-mixto', { idPedido: ped.idPedido, idempotencia: key, idTurnoCaja: turno.idTurno, partes: partesMix })
          : this.api.post<any>('/api/v1/caja/cobrar-digital', { idPedido: ped.idPedido, metodo: metParam, numeroOperacion: opDig, ultimosCuatroDigitos: ult4, idempotencia: key, idTurnoCaja: turno.idTurno, importeTotal: ped.importeTotal });

    this.busy.set(true);
    payReq.subscribe({
      next: pago => {
        this.liberarMesaLocal(ped.idPedido, ped.idMesa);
        const tipoComp = this.tipoDocCaja === 'RUC' ? 'FACTURA' : 'BOLETA';
        const nomClean = this.razonSocialCaja.trim();
        const numClean = this.numDocCaja.trim();
        const modalidad =
          tipoComp === 'FACTURA' && nomClean ? 'MANUAL'
            : tipoComp === 'FACTURA' ? 'RUC'
              : this.tipoDocCaja === 'Sin Doc' || (!numClean && !nomClean) ? 'SIN_DATOS'
                : nomClean ? 'MANUAL'
                  : this.tipoDocCaja;

        const reqComp: SolicitudEmitirComprobante = {
          idPedido: ped.idPedido,
          idPago: Number(pago.idPago),
          modalidad,
          tipoComprobante: tipoComp,
          tipoDocumento: modalidad === 'SIN_DATOS' || !numClean ? null : this.tipoDocCaja,
          numeroDocumento: numClean || null,
          nombreCompleto: nomClean || null,
          direccion: this.direccionCaja.trim() || null,
          correo: this.correoCaja.trim() || null,
          telefono: this.telefonoWhatsApp.trim() || null
        };
        this.guardarEmisionPendiente(reqComp);
        this.api.post<any>('/api/v1/comprobantes/emitir', reqComp).subscribe({
          next: cpe => {
            const norm = normalizeComprobante(cpe);
            this.actualizarEmisionPendiente(reqComp, norm);
            this.comprobanteEmitido.set(norm);
            this.busy.set(false);
            this.success.set(`Cobro #${pago.idPago} y comprobante ${norm.numeroFinal} emitidos.`);
            if (this.enviarWhatsAppCheck && this.telefonoWhatsApp.trim()) {
              this.enviarWhatsAppTicket(ped.idPedido, this.telefonoWhatsApp.trim());
            }
            this.loadCash();
          },
          error: eCpe => {
            this.busy.set(false);
            this.success.set(`Pago #${pago.idPago} registrado. Comprobante pendiente: ${extractErrorMessage(eCpe, '')}`);
            this.loadCash();
          }
        });
      },
      error: e => {
        this.busy.set(false);
        if (esErrorConexion(e)) {
          const acc: AccionPendienteSync = {
            idLocal: `sync-${key}`,
            tipo: 'COBRAR_PEDIDO',
            llaveIdempotencia: key,
            descripcion: `Cobro ${ped.codigoMesa} (${metParam} S/ ${ped.importeTotal.toFixed(2)})`,
            idMesa: ped.idMesa,
            codigoMesa: ped.codigoMesa,
            idPedido: ped.idPedido,
            idTurnoCaja: turno.idTurno,
            metodoPago: metParam,
            recibidoEfectivo: efecRec,
            totalPedido: ped.importeTotal,
            operacionDigital: opDig,
            ultimos4Digital: ult4,
            partesMixto: partesMix.map(x => ({ metodo: x.metodo, importe: x.importe, operacion: (x as any).numeroOperacion || null })),
            emitirSunat: true,
            tipoComprobante: this.tipoDocCaja === 'RUC' ? 'FACTURA' : 'BOLETA',
            tipoDoc: this.tipoDocCaja,
            numDoc: this.numDocCaja,
            razonSocial: this.razonSocialCaja,
            direccion: this.direccionCaja,
            correo: this.correoCaja,
            telefonoWhatsapp: this.telefonoWhatsApp,
            enviarWhatsapp: this.enviarWhatsAppCheck
          };
          this.liberarMesaLocal(ped.idPedido, ped.idMesa);
          this.offlineBanner.set(true);
          this.actualizarColaSync([...this.colaSync().filter(x => x.idLocal !== acc.idLocal), acc]);
          this.success.set('Sin conexión: cobro guardado en cola para sincronizar.');
        } else {
          this.error.set(extractErrorMessage(e, 'No se pudo procesar el cobro.'));
        }
      }
    });
  }

  cerrarComprobanteModal(): void {
    this.comprobanteEmitido.set(null);
    this.whatsappResultado.set(null);
  }

  recuperarComprobantePendiente(sol: SolicitudEmitirComprobante): void {
    this.call(
      this.api.post<any>('/api/v1/comprobantes/emitir', sol),
      r => {
        const norm = normalizeComprobante(r);
        this.actualizarEmisionPendiente(sol, norm);
        this.comprobanteEmitido.set(norm);
      },
      'Comprobante recuperado.'
    );
  }

  reenviarSunatModal(idComprobante: number): void {
    this.call(
      this.api.post<any>(`/api/v1/comprobantes/${idComprobante}/reenviar`, {}),
      r => this.comprobanteEmitido.set(normalizeComprobante(r)),
      'Reenvío a SUNAT Beta procesado.'
    );
  }

  enviarWhatsAppTicket(idPedido?: number | string | null, telRaw?: string | null): void {
    const id = Number(idPedido);
    if (!Number.isFinite(id) || id <= 0) { this.error.set('Ingresa un ID de pedido válido para WhatsApp.'); return; }
    const tel = String(telRaw || '').replace(/[^\d+]/g, '');
    if (tel.replace(/\D/g, '').length < 9) { this.error.set('Ingresa un número de WhatsApp válido (9-15 dígitos).'); return; }
    this.api.post<any>('/api/v1/tickets/whatsapp', { idPedido: id, telefono: tel }).subscribe({
      next: res => {
        this.whatsappResultado.set(res);
        if (res?.estado === 'ENVIADO') this.success.set(`PDF ${res.archivoPdf || ''} enviado por WhatsApp.`);
        else this.error.set(res?.detalle || res?.mensaje || 'Revisa la configuración WhatsApp en servidor.');
      },
      error: e => this.error.set(extractErrorMessage(e, 'No se pudo enviar por WhatsApp.'))
    });
  }

  abrirPdfComprobante(idComprobante: number, numero: string, soloDescargar = false): void {
    this.busy.set(true);
    this.api.download(`/api/v1/comprobantes/${idComprobante}/pdf`, 'application/pdf').subscribe({
      next: blob => {
        this.busy.set(false);
        const filename = `${numero || 'comprobante-' + idComprobante}.pdf`;
        if (soloDescargar) {
          this.saveBlob(blob, filename);
        } else {
          this.closePdfPreview();
          const rawUrl = URL.createObjectURL(blob);
          this.pdfPreview.set({
            nombre: filename,
            rawUrl,
            url: this.sanitizer.bypassSecurityTrustResourceUrl(rawUrl),
            blob
          });
        }
      },
      error: e => {
        this.busy.set(false);
        this.error.set(extractErrorMessage(e, 'No se pudo descargar el PDF 80mm.'));
      }
    });
  }

  closePdfPreview(): void {
    const prev = this.pdfPreview();
    if (prev) {
      URL.revokeObjectURL(prev.rawUrl);
      this.pdfPreview.set(null);
    }
  }

  printPdfPreview(): void {
    const iframe = document.getElementById('pdf-preview-frame') as HTMLIFrameElement | null;
    iframe?.contentWindow?.focus();
    iframe?.contentWindow?.print();
  }

  // --- SINCRONIZACIÓN DE COLA OFFLINE ---
  private actualizarColaSync(nueva: AccionPendienteSync[]): void {
    const usr = String(this.user()?.codigoTrabajador || '');
    this.colaSync.set(nueva);
    if (usr) this.offline.guardarColaSync(this.api.baseUrl(), usr, nueva);
    this.applySnapshotWithQueue(
      {
        mesas: this.mesas(),
        pedidosSalon: this.pedidosSalon(),
        cocina: this.cocinaPedidos(),
        pendientesCobro: this.pendientesCobro(),
        productos: this.productos(),
        productosTodos: this.productosTodos()
      },
      nueva
    );
  }

  descartarAccionSync(idLocal: string): void {
    this.actualizarColaSync(this.colaSync().filter(x => x.idLocal !== idLocal));
    this.success.set('Operación pendiente descartada.');
  }

  async sincronizarPendientes(silencioso = false, forzar = false): Promise<void> {
    if (this.syncLock || this.colaSync().length === 0) return;
    this.syncLock = true;
    this.offline.syncing.set(true);
    const ahora = Date.now();
    const colaCompleta = [...this.colaSync()];
    const items = colaCompleta.filter(acc => forzar || !acc.proximoIntentoEpochMs || acc.proximoIntentoEpochMs <= ahora);
    let pendientes = [...colaCompleta];
    let ok = 0;

    if (items.length === 0) {
      this.offline.syncing.set(false);
      this.syncLock = false;
      return;
    }

    for (const acc of items) {
      try {
        if (acc.tipo === 'ENVIAR_PEDIDO_MOZO') {
          await lastValueFrom(this.api.post('/api/v1/pedidos/sincronizar', {
            idMesa: acc.idMesa,
            observaciones: acc.observaciones || '',
            detalles: (acc.lineas || []).map(l => this.toDetallePayload(l)),
            idempotencia: acc.llaveIdempotencia,
            enviarACocina: true,
            fechaRegistroOffline: acc.fechaRegistroOffline
          }));
        } else if (acc.tipo === 'MARCAR_PLATO_LISTO') {
          await lastValueFrom(this.api.patch(`/api/v1/pedidos/detalle/${acc.idDetalle}`, null));
        } else if (acc.tipo === 'MARCAR_PEDIDO_LISTO') {
          await lastValueFrom(this.api.patch(`/api/v1/pedidos/${acc.idPedido}/listo-cocina`, null));
        } else if (acc.tipo === 'CAMBIAR_DISPONIBILIDAD') {
          await lastValueFrom(this.api.patch('/api/v1/menu/disponibilidad', { idProducto: acc.idProducto, disponible: acc.disponible }));
        } else if (acc.tipo === 'COBRAR_PEDIDO') {
          if (acc.metodoPago === 'EFECTIVO') {
            await lastValueFrom(this.api.post('/api/v1/caja/cobrar', { idPedido: acc.idPedido, importeRecibido: acc.recibidoEfectivo, idempotencia: acc.llaveIdempotencia, idTurnoCaja: acc.idTurnoCaja, importeTotal: acc.totalPedido }));
          } else if (acc.metodoPago === 'MIXTO') {
            await lastValueFrom(
              this.api.post('/api/v1/caja/cobrar-mixto', {
                idPedido: acc.idPedido,
                idempotencia: acc.llaveIdempotencia,
                idTurnoCaja: acc.idTurnoCaja,
                partes: (acc.partesMixto || []).map(x =>
                  x.metodo === 'EFECTIVO'
                    ? { metodo: x.metodo, importe: x.importe }
                    : {
                        metodo: x.metodo,
                        importe: x.importe,
                        numeroOperacion: x.operacion || '',
                        ultimosCuatroDigitos: this.ultimosCuatroParaMetodo(x.operacion || '', false)
                      }
                )
              })
            );
          } else {
            await lastValueFrom(
              this.api.post('/api/v1/caja/cobrar-digital', {
                idPedido: acc.idPedido,
                metodo: acc.metodoPago,
                numeroOperacion: acc.operacionDigital,
                ultimosCuatroDigitos: acc.ultimos4Digital || this.ultimosCuatroParaMetodo(acc.operacionDigital || '', false),
                idempotencia: acc.llaveIdempotencia,
                idTurnoCaja: acc.idTurnoCaja,
                importeTotal: acc.totalPedido
              })
            );
          }
        }
        pendientes = pendientes.filter(x => x.idLocal !== acc.idLocal);
        ok++;
      } catch (e: any) {
        const intentos = Number(acc.intentos || 0) + 1;
        const esperaMs = Math.min(15 * 60 * 1000, 30 * 1000 * Math.pow(2, Math.min(intentos - 1, 5)));
        const actualizado = {
          ...acc,
          intentos,
          proximoIntentoEpochMs: Date.now() + esperaMs,
          ultimoError: this.mensajeSyncSeguro(extractErrorMessage(e))
        };
        pendientes = pendientes.map(x => (x.idLocal === acc.idLocal ? actualizado : x));
        if (esErrorConexion(e)) {
          this.offlineBanner.set(true);
          break;
        }
      }
    }

    this.actualizarColaSync(pendientes);
    this.offline.syncing.set(false);
    this.syncLock = false;
    if (ok > 0) {
      this.offlineBanner.set(false);
      this.recargarOperacionEnVivo(false);
      if (!silencioso || pendientes.length === 0) this.success.set(`Sincronizado: ${ok} operación(es) aplicadas al servidor.`);
    } else if (!silencioso && pendientes.length === 0) {
      this.success.set('Todo está sincronizado al día.');
    }
  }

  mensajeSyncSeguro(texto?: string | null): string {
    const raw = String(texto || '').trim();
    if (!raw) return '';
    if (/timeout|timed out|expired/i.test(raw)) return 'El servidor tardó demasiado. Se reintentará automáticamente.';
    if (/https?:\/\/|\[?url\s*=|gateway|socket/i.test(raw)) return 'No se pudo conectar con el servidor. Se reintentará automáticamente.';
    return raw.length > 160 ? `${raw.slice(0, 157)}...` : raw;
  }

  private liberarMesaLocal(idPedido: number, idMesa?: number): void {
    const mesaId = idMesa ?? this.cajaPedido()?.idMesa ?? this.selectedPedido()?.idMesa;
    if (mesaId) {
      this.mesas.set(this.mesas().map(m => (m.idMesa === mesaId ? { ...m, estado: 'LIBRE' } : m)));
      const usr = String(this.user()?.codigoTrabajador || '');
      const cleanB = this.borradores().filter(b => b.idMesa !== mesaId && b.idPedido !== idPedido);
      this.borradores.set(cleanB);
      if (usr) this.offline.guardarBorradores(this.api.baseUrl(), usr, cleanB);
    }
    this.pedidosSalon.set(this.pedidosSalon().filter(p => p.idPedido !== idPedido));
    this.cocinaPedidos.set(this.cocinaPedidos().filter(p => p.idPedido !== idPedido));
    this.pendientesCobro.set(this.pendientesCobro().filter(p => p.idPedido !== idPedido));
    if (this.cajaPedido()?.idPedido === idPedido) this.cajaPedido.set(null);
    if (this.selectedPedido()?.idPedido === idPedido) this.selectedPedido.set(null);
  }

  private guardarEmisionPendiente(sol: SolicitudEmitirComprobante): void {
    const usr = String(this.user()?.codigoTrabajador || '');
    const list = [...this.pendientesEmision().filter(x => x.idPago !== sol.idPago), sol];
    this.pendientesEmision.set(list);
    if (usr) this.offline.guardarEmisiones(this.api.baseUrl(), usr, list);
  }

  private actualizarEmisionPendiente(sol: SolicitudEmitirComprobante, cpe: any): void {
    if (String(cpe?.estadoFinal || '').startsWith('PENDIENTE')) return;
    const usr = String(this.user()?.codigoTrabajador || '');
    const list = this.pendientesEmision().filter(x => x.idPago !== sol.idPago);
    this.pendientesEmision.set(list);
    if (usr) this.offline.guardarEmisiones(this.api.baseUrl(), usr, list);
  }

  // --- DESCUENTOS & ANULACIÓN ---
  confirmarDescuentoModal(): void {
    const p = this.descuentoModal();
    if (!p) return;
    if (!this.descuentoMotivo.trim()) { this.error.set('El motivo es obligatorio.'); return; }
    this.call(
      this.api.patch(`/api/v1/pedidos/${p.idPedido}/descuento`, { porcentaje: Number(this.descuentoPct), motivo: this.descuentoMotivo.trim() }),
      res => {
        const norm = normalizePedido(res);
        if (this.cajaPedido()?.idPedido === p.idPedido) this.cajaPedido.set(norm);
        if (this.selectedPedido()?.idPedido === p.idPedido) this.selectedPedido.set(norm);
        this.descuentoModal.set(null);
        if (this.section() === 'caja') this.loadCash();
        else this.loadSalonYMesas();
      },
      'Descuento aplicado.'
    );
  }

  confirmarAnularModal(): void {
    const p = this.anularModal();
    if (!p || !this.anularMotivo.trim()) return;
    this.call(
      this.api.post(`/api/v1/pedidos/${p.idPedido}/anular`, { motivo: this.anularMotivo.trim() }),
      () => {
        this.liberarMesaLocal(p.idPedido, p.idMesa);
        this.anularModal.set(null);
        this.anularMotivo = '';
        if (this.section() === 'caja') this.loadCash();
        else this.section.set('mesas');
      },
      'Pedido anulado correctamente.'
    );
  }

  // --- GRUPOS DE MESAS ---
  toggleGrupoMesa(idMesa: number): void {
    this.groupSelectedIds = this.groupSelectedIds.includes(idMesa)
      ? this.groupSelectedIds.filter(x => x !== idMesa)
      : [...this.groupSelectedIds, idMesa];
    if (this.groupSelectedIds.length > 0 && !this.groupSelectedIds.includes(Number(this.groupMainId))) {
      this.groupMainId = this.groupSelectedIds[0];
    }
  }

  createGroup(): void {
    const ids =
      this.groupSelectedIds.length >= 2
        ? this.groupSelectedIds
        : this.groupIds.split(',').map(x => Number(x.trim())).filter(x => Number.isInteger(x) && x > 0);
    const main = this.groupMainId ?? Number(this.mainTableId);
    if (ids.length < 2 || !main) {
      this.error.set('Selecciona al menos dos mesas libres y la mesa principal.');
      return;
    }
    this.call(this.api.post('/api/v1/mesas/grupos', { idsMesas: ids, idMesaPrincipal: main }), r => {
      this.groupResult.set(r);
      this.groupSelectedIds = [];
      const gid = r?.idGrupoMesas ?? r?.idGrupo;
      if (gid) this.groupId = String(gid);
      this.loadSalonYMesas(false);
    }, 'Mesas unidas correctamente.');
  }

  queryGroup(): void {
    if (!Number(this.groupId)) { this.error.set('Ingresa el ID del grupo.'); return; }
    this.call(this.api.get(`/api/v1/mesas/grupos/${Number(this.groupId)}`), r => this.groupResult.set(r), 'Grupo consultado.');
  }

  finishGroup(): void {
    const gid = Number(this.groupId || this.groupResult()?.idGrupoMesas || this.groupResult()?.idGrupo);
    if (!gid) { this.error.set('Ingresa o selecciona un grupo de mesas primero.'); return; }
    this.call(this.api.patch(`/api/v1/mesas/grupos/${gid}/finalizar`, {}), r => {
      this.groupResult.set(r);
      this.loadSalonYMesas(false);
    }, 'Unión de mesas finalizada.');
  }

  // --- ADMIN CRUD (MESAS, MENÚ, CATEGORÍAS, ESTACIONES, USUARIOS, INVENTARIO) ---
  openCreate(): void {
    this.editing.set(null);
    const firstCatId = Number(this.categoriasAdmin()[0]?.idCategoria ?? 1);
    const firstEstId = Number(this.estacionesLista()[0]?.idEstacion ?? 1);
    switch (this.section()) {
      case 'mesas': this.form = { codigoMesa: '', nombreArea: 'SALON', capacidad: 4 }; break;
      case 'menu': this.form = { codigoProducto: '', nombre: '', descripcion: '', urlImagen: '', precioUnitario: 0, idCategoria: firstCatId, idEstacionCocina: firstEstId, tiempoPreparacionMinutos: 10, disponible: true, destacado: false, ordenVisualizacion: 0 }; break;
      case 'categorias': this.form = { nombre: '', descripcion: '', areaNegocio: this.area, idCategoriaPadre: null, ordenVisualizacion: 0 }; break;
      case 'estaciones': this.form = { nombre: '' }; break;
      case 'usuarios': this.form = { codigoTrabajador: '', nombreCompleto: '', correo: '', clave: '', rol: 'MOZO' }; break;
      case 'inventario': this.form = { codigo: '', nombre: '', unidad: 'kg', stockInicial: 10, stockMinimo: 2, costoUnitario: 5 }; break;
      default: this.form = {};
    }
    this.modal.set(true);
  }

  openEdit(row: any): void {
    this.editing.set(row);
    this.form = { ...row };
    if (this.section() === 'usuarios') this.form.nuevaClave = '';
    this.modal.set(true);
  }

  saveEntity(): void {
    const s = this.section();
    const f = this.form;
    const row = this.editing();
    let req: any;
    if (s === 'mesas') {
      const p = { codigoMesa: f.codigoMesa, nombreArea: f.nombreArea, capacidad: Number(f.capacidad) };
      req = row ? this.api.put(`/api/v1/mesas/administracion/${this.rowId(row, 'idMesa')}`, p) : this.api.post('/api/v1/mesas/administracion', p);
    } else if (s === 'menu') {
      const p = { codigoProducto: f.codigoProducto || null, nombre: f.nombre, descripcion: f.descripcion || null, urlImagen: f.urlImagen || null, precioUnitario: Number(f.precioUnitario), idCategoria: Number(f.idCategoria), idEstacionCocina: Number(f.idEstacionCocina), tiempoPreparacionMinutos: Number(f.tiempoPreparacionMinutos || 0), disponible: !!f.disponible, destacado: !!f.destacado, ordenVisualizacion: Number(f.ordenVisualizacion || 0) };
      req = row ? this.api.put(`/api/v1/menu/administracion/productos/${this.rowId(row, 'idProducto')}`, p) : this.api.post('/api/v1/menu/administracion/productos', p);
    } else if (s === 'categorias') {
      const p = { nombre: f.nombre, descripcion: f.descripcion || '', areaNegocio: f.areaNegocio || this.area, idCategoriaPadre: f.idCategoriaPadre ? Number(f.idCategoriaPadre) : null, ordenVisualizacion: Number(f.ordenVisualizacion || 0) };
      req = row ? this.api.put(`/api/v1/menu/administracion/categorias/${this.rowId(row, 'idCategoria')}`, p) : this.api.post('/api/v1/menu/administracion/categorias', p);
    } else if (s === 'estaciones') {
      req = row ? this.api.put(`/api/v1/menu/administracion/estaciones/${this.rowId(row, 'idEstacion')}`, { nombre: f.nombre }) : this.api.post('/api/v1/menu/administracion/estaciones', { nombre: f.nombre });
    } else if (s === 'usuarios') {
      req = row
        ? this.api.put(`/api/v1/administracion/usuarios/${this.rowId(row, 'idUsuario')}`, { nombreCompleto: f.nombreCompleto, correo: f.correo || '', rol: f.rol, nuevaClave: f.nuevaClave || null })
        : this.api.post('/api/v1/administracion/usuarios', { codigoTrabajador: String(f.codigoTrabajador || '').toUpperCase(), nombreCompleto: f.nombreCompleto, correo: f.correo || null, clave: f.clave, rol: f.rol });
    } else if (s === 'inventario') {
      const p = row ? { codigo: f.codigo || '', nombre: f.nombre, unidad: f.unidad, stockMinimo: Number(f.stockMinimo), costoUnitario: Number(f.costoUnitario) } : { codigo: f.codigo || '', nombre: f.nombre, unidad: f.unidad, stockInicial: Number(f.stockInicial), stockMinimo: Number(f.stockMinimo), costoUnitario: Number(f.costoUnitario) };
      req = row ? this.api.put(`/api/v1/inventario/insumos/${this.rowId(row, 'idInsumo')}`, p) : this.api.post('/api/v1/inventario/insumos', p);
    }
    if (!req) return;
    this.call(req, () => { this.modal.set(false); this.loadSection(); }, row ? 'Cambios guardados.' : 'Registro creado.');
  }

  private rowId(row: any, key: string): any {
    return row?.[key] ?? row?.id ?? row?.idMesa ?? row?.idProducto ?? row?.idCategoria ?? row?.idUsuario ?? row?.idInsumo;
  }

  toggleActive(row: any): void {
    const s = this.section();
    const active = row.activo !== false;
    const id = this.rowId(row, s === 'mesas' ? 'idMesa' : s === 'menu' ? 'idProducto' : s === 'categorias' ? 'idCategoria' : s === 'estaciones' ? 'idEstacion' : s === 'usuarios' ? 'idUsuario' : 'idInsumo');
    let req: any;
    if (s === 'usuarios') req = this.api.patch(`/api/v1/administracion/usuarios/${id}/${active ? 'desactivar' : 'activar'}`, {});
    else if (s === 'mesas') req = active ? this.api.delete(`/api/v1/mesas/administracion/${id}`) : this.api.patch(`/api/v1/mesas/administracion/${id}/restaurar`, {});
    else if (s === 'menu') req = active ? this.api.delete(`/api/v1/menu/administracion/productos/${id}`) : this.api.patch(`/api/v1/menu/administracion/productos/${id}/restaurar`, {});
    else if (s === 'categorias') req = active ? this.api.delete(`/api/v1/menu/administracion/categorias/${id}`) : this.api.patch(`/api/v1/menu/administracion/categorias/${id}/restaurar`, {});
    else if (s === 'estaciones') req = active ? this.api.delete(`/api/v1/menu/administracion/estaciones/${id}`) : this.api.patch(`/api/v1/menu/administracion/estaciones/${id}/restaurar`, {});
    else if (s === 'inventario') req = this.api.patch(`/api/v1/inventario/insumos/${id}/${active ? 'desactivar' : 'activar'}`, {});
    if (req) this.call(req, () => this.loadSection(), active ? 'Registro desactivado lógicamente.' : 'Registro reactivado.');
  }

  tableMaintenance(row: any, action: 'fuera-servicio' | 'habilitar'): void {
    this.call(this.api.patch(`/api/v1/mesas/administracion/${this.rowId(row, 'idMesa')}/${action}`, {}), () => this.loadSection(), 'Estado de mantenimiento actualizado.');
  }

  deleteUser(row: any): void {
    if (!window.confirm(`¿Dar de baja lógicamente al usuario ${row.codigoTrabajador}?`)) return;
    this.call(this.api.delete(`/api/v1/administracion/usuarios/${this.rowId(row, 'idUsuario')}`), () => this.loadSection(), 'Usuario dado de baja.');
  }

  private normalizeOptionGroups(raw: any): {
    nombre: string;
    obligatorio: boolean;
    seleccionMinima: number;
    seleccionMaxima: number;
    ordenVisualizacion: number;
    opciones: { nombre: string; precioAdicional: number; ordenVisualizacion: number }[];
  }[] {
    return this.array(raw).map((g, gi) => ({
      nombre: String(g?.nombre ?? `Grupo ${gi + 1}`),
      obligatorio: Boolean(g?.obligatorio),
      seleccionMinima: Number(g?.seleccionMinima ?? (g?.obligatorio ? 1 : 0)),
      seleccionMaxima: Math.max(1, Number(g?.seleccionMaxima ?? 1)),
      ordenVisualizacion: Number(g?.ordenVisualizacion ?? gi + 1),
      opciones: this.array(g?.opciones).map((o, oi) => ({
        nombre: String(o?.nombre ?? ''),
        precioAdicional: toNumber(o?.precioAdicional, 0),
        ordenVisualizacion: Number(o?.ordenVisualizacion ?? oi + 1)
      }))
    }));
  }

  loadOptions(): void {
    if (!Number(this.optionsProductId)) { this.error.set('Selecciona un producto del catálogo.'); return; }
    this.call(
      this.api.get(`/api/v1/menu/administracion/productos/${Number(this.optionsProductId)}/opciones`),
      r => (this.optionGroups = this.normalizeOptionGroups(r)),
      'Opciones del plato cargadas.'
    );
  }

  addOptionGroup(): void {
    this.optionGroups = [
      ...this.optionGroups,
      {
        nombre: 'Nuevo grupo (ej. Presa o Guarnición)',
        obligatorio: false,
        seleccionMinima: 0,
        seleccionMaxima: 1,
        ordenVisualizacion: this.optionGroups.length + 1,
        opciones: [{ nombre: 'Opción 1', precioAdicional: 0, ordenVisualizacion: 1 }]
      }
    ];
  }

  removeOptionGroup(index: number): void {
    this.optionGroups = this.optionGroups.filter((_, i) => i !== index);
  }

  addOptionChoice(groupIndex: number): void {
    this.optionGroups = this.optionGroups.map((g, i) =>
      i !== groupIndex
        ? g
        : {
            ...g,
            opciones: [...g.opciones, { nombre: '', precioAdicional: 0, ordenVisualizacion: g.opciones.length + 1 }]
          }
    );
  }

  removeOptionChoice(groupIndex: number, choiceIndex: number): void {
    this.optionGroups = this.optionGroups.map((g, i) =>
      i !== groupIndex ? g : { ...g, opciones: g.opciones.filter((_, oi) => oi !== choiceIndex) }
    );
  }

  saveOptions(): void {
    if (!Number(this.optionsProductId)) { this.error.set('Selecciona un producto primero.'); return; }
    const grupos = this.optionGroups
      .filter(g => g.nombre.trim())
      .map((g, gi) => ({
        nombre: g.nombre.trim(),
        obligatorio: Boolean(g.obligatorio),
        seleccionMinima: g.obligatorio ? Math.max(1, Number(g.seleccionMinima || 1)) : Number(g.seleccionMinima || 0),
        seleccionMaxima: Math.max(1, Number(g.seleccionMaxima || 1)),
        ordenVisualizacion: gi + 1,
        opciones: g.opciones
          .filter(o => o.nombre.trim())
          .map((o, oi) => ({
            nombre: o.nombre.trim(),
            precioAdicional: Math.max(0, toNumber(o.precioAdicional, 0)),
            ordenVisualizacion: oi + 1
          }))
      }));
    this.call(
      this.api.put(`/api/v1/menu/administracion/productos/${Number(this.optionsProductId)}/opciones`, { grupos }),
      r => (this.optionGroups = this.normalizeOptionGroups(r)),
      'Opciones del plato guardadas.'
    );
  }

  // --- INVENTARIO VISUAL (COMPRAS, MERMAS, RECETAS) ---
  onSelectCompraInsumo(): void {
    const ins = this.insumos().find(x => x.idInsumo === Number(this.compraAddInsumoId));
    if (ins) this.compraAddCosto = ins.costoUnitario || 0;
  }

  agregarItemCompra(): void {
    const id = Number(this.compraAddInsumoId);
    if (!id || this.compraAddCant <= 0) return;
    this.compraItems = [...this.compraItems, { idInsumo: id, cantidad: Number(this.compraAddCant), costoUnitario: Number(this.compraAddCosto) }];
  }

  quitarItemCompra(index: number): void {
    this.compraItems = this.compraItems.filter((_, i) => i !== index);
  }

  nombreInsumo(id: number): string {
    const found = this.insumos().find(x => x.idInsumo === id);
    return found ? `${found.nombre} (${found.unidad})` : `Insumo #${id}`;
  }

  createPurchase(): void {
    if (!this.compraProveedor.trim() || this.compraItems.length === 0) {
      this.error.set('Ingresa el proveedor y agrega al menos un insumo.');
      return;
    }
    this.call(
      this.api.post('/api/v1/inventario/compras', {
        proveedor: this.compraProveedor.trim(),
        documento: this.compraDocumento.trim(),
        observacion: this.compraObservacion.trim(),
        items: this.compraItems
      }),
      () => {
        this.compraItems = [];
        this.compraProveedor = '';
        this.compraDocumento = '';
        this.compraObservacion = '';
        this.loadSection();
      },
      'Compra de insumos ingresada.'
    );
  }

  createWaste(): void {
    if (!this.mermaInsumoId || this.mermaCantidad <= 0 || !this.mermaMotivo.trim()) {
      this.error.set('Selecciona un insumo, cantidad válida y motivo.');
      return;
    }
    this.call(
      this.api.post('/api/v1/inventario/mermas', { idInsumo: Number(this.mermaInsumoId), cantidad: Number(this.mermaCantidad), motivo: this.mermaMotivo.trim() }),
      () => { this.mermaMotivo = ''; this.loadSection(); },
      'Merma registrada y stock descontado.'
    );
  }

  loadRecipe(): void {
    if (!Number(this.recipeProductId)) { this.error.set('Selecciona un producto.'); return; }
    this.call(
      this.api.get<any[]>(`/api/v1/inventario/recetas/${Number(this.recipeProductId)}`),
      r => {
        this.recipeIngredients = this.array(r).map(x => ({ idInsumo: Number(x.idInsumo), cantidadPorPlato: toNumber(x.cantidadPorPlato, 0) }));
      },
      'Receta consultada.'
    );
  }

  addRecipeIngredient(): void {
    if (!this.recipeAddInsumoId || this.recipeAddCant <= 0) {
      this.error.set('Selecciona un insumo válido y una cantidad mayor a 0.');
      return;
    }
    this.recipeIngredients = [...this.recipeIngredients.filter(x => x.idInsumo !== Number(this.recipeAddInsumoId)), { idInsumo: Number(this.recipeAddInsumoId), cantidadPorPlato: Number(this.recipeAddCant) }];
  }

  removeRecipeIngredient(idInsumo: number): void {
    this.recipeIngredients = this.recipeIngredients.filter(x => x.idInsumo !== idInsumo);
  }

  saveRecipe(): void {
    if (!Number(this.recipeProductId)) { this.error.set('Selecciona un producto.'); return; }
    this.call(this.api.put(`/api/v1/inventario/recetas/${Number(this.recipeProductId)}`, this.recipeIngredients), r => {
      this.recipeIngredients = this.array(r).map(x => ({ idInsumo: Number(x.idInsumo), cantidadPorPlato: toNumber(x.cantidadPorPlato, 0) }));
    }, 'Receta guardada.');
  }

  requestStockAdjustment(row: any): void {
    const stock = window.prompt('Nuevo stock contado:', String(row.stockActual ?? 0));
    if (stock === null || stock.trim() === '' || Number(stock) < 0) return;
    const reason = window.prompt('Motivo del ajuste:', 'Conteo físico en almacén');
    if (!reason?.trim()) return;
    this.call(this.api.post(`/api/v1/inventario/insumos/${row.idInsumo}/ajustes`, { nuevoStock: Number(stock), motivo: reason.trim() }), () => this.loadInventario(), 'Ajuste de stock registrado.');
  }

  loadInventoryAlerts(): void { this.call(this.api.get('/api/v1/inventario/alertas'), r => this.rows.set(this.array(r).map(normalizeInsumo)), 'Alertas consultadas.'); }
  loadStockMovements(): void { this.call(this.api.get('/api/v1/inventario/movimientos'), r => this.rows.set(this.array(r)), 'Movimientos consultados.'); }
  loadMissingSales(): void { this.call(this.api.get('/api/v1/inventario/faltantes-venta'), r => this.rows.set(this.array(r)), 'Faltantes de venta consultados.'); }

  // --- REPORTES, CURVA POR HORA & AUDITORÍA ---
  loadReports(): void {
    if (this.puedeCaja) this.loadTurnosResumen(true);
    this.call(
      this.api.get('/api/v1/reportes/ventas-por-hora', { desde: this.from, hasta: this.to }),
      r => this.rows.set(this.array(r)),
      ''
    );
    this.api.get('/api/v1/reportes/platos-populares', { desde: this.from, hasta: this.to }).subscribe({
      next: p => this.popularRows.set(this.array(p)),
      error: () => {}
    });
  }

  get chartHorasData(): { hora: number; pedidos: number; total: number; heightPct: number; peak: boolean }[] {
    const byHour = new Map<number, { pedidos: number; total: number }>();
    let maxTotal = 1;
    let peakHour = -1;
    let maxHourTotal = 0;
    for (const r of this.rows()) {
      const h = Number(r?.hora ?? 0);
      const tot = toNumber(r?.total ?? r?.totalVendido ?? r?.importeTotal, 0);
      const ped = Number(r?.pedidos ?? r?.cantidadPedidos ?? 0);
      byHour.set(h, { pedidos: ped, total: tot });
      if (tot > maxTotal) maxTotal = tot;
      if (tot > maxHourTotal) { maxHourTotal = tot; peakHour = h; }
    }
    const hours = Array.from(new Set([...byHour.keys(), 12, 13, 14, 18, 19, 20, 21])).sort((a, b) => a - b);
    return hours.map(h => {
      const item = byHour.get(h) || { pedidos: 0, total: 0 };
      return {
        hora: h,
        pedidos: item.pedidos,
        total: item.total,
        heightPct: item.total > 0 ? Math.max(18, Math.round((item.total / maxTotal) * 100)) : 6,
        peak: h === peakHour && item.total > 0
      };
    });
  }

  get totalFacturadoDia(): number {
    return this.rows().reduce((acc, r) => acc + toNumber(r?.total ?? r?.totalVendido ?? r?.importeTotal, 0), 0);
  }

  get totalPedidosDia(): number {
    return this.rows().reduce((acc, r) => acc + Number(r?.pedidos ?? r?.cantidadPedidos ?? 0), 0);
  }

  get maxPopularUnidades(): number {
    return Math.max(1, ...this.popularRows().map(p => Number(p?.unidades ?? p?.unidadesVendidas ?? p?.cantidad ?? p?.totalVendido ?? 0)));
  }

  exportExcel(): void {
    const path = `/api/v1/reportes/ventas/exportar.xlsx?desde=${encodeURIComponent(this.from)}&hasta=${encodeURIComponent(this.to)}`;
    this.api.download(path).subscribe({
      next: b => this.saveBlob(b, 'NullPointer_POS_ventas.xlsx'),
      error: e => this.error.set(extractErrorMessage(e, 'No se pudo exportar el reporte.'))
    });
  }

  loadAudit(): void {
    const routes: Record<string, string> = {
      PEDIDOS: '/api/v1/auditoria/pedidos',
      USUARIOS: '/api/v1/administracion/usuarios/auditoria',
      CATALOGO: '/api/v1/menu/administracion/auditoria',
      INVENTARIO: '/api/v1/inventario/auditoria-insumos'
    };
    this.call(this.api.get(routes[this.auditType] || routes['PEDIDOS']), r => this.rows.set(this.array(r)), '');
  }

  resolveActor(val: unknown): string {
    const raw = String(val ?? 'Sistema');
    const u = this.usuariosLista().find(x => String(x.idUsuario) === raw);
    return u ? `${u.codigoTrabajador} · ${u.nombreCompleto}` : raw;
  }

  // --- COMPROBANTES STANDALONE TAB ---
  searchLocalClient(): void {
    const type = String(this.comprobante.tipoDocumento || '').toUpperCase();
    const number = String(this.comprobante.numeroDocumento || '').trim();
    this.call(this.api.get(`/api/v1/clientes/${type}/${encodeURIComponent(number)}`), r => {
      this.comprobante.nombreCompleto = r?.nombreCompleto || r?.razonSocial || this.comprobante.nombreCompleto;
      this.comprobante.direccion = r?.direccion || this.comprobante.direccion;
      this.comprobante.telefono = r?.telefono || this.comprobante.telefono;
      this.comprobante.correo = r?.correo || this.comprobante.correo;
      this.invoiceResult.set(r);
    }, 'Consulta de cliente completada.');
  }

  saveLocalClient(): void {
    this.call(this.api.put('/api/v1/clientes', this.comprobante), r => this.invoiceResult.set(r), 'Cliente guardado en registro local.');
  }

  validateCustomer(): void {
    this.call(this.api.post('/api/v1/comprobantes/datos-cliente/validar', {
      tipoComprobante: this.comprobante.tipoComprobante,
      modalidad: this.comprobante.modalidad,
      tipoDocumento: this.comprobante.tipoDocumento,
      numeroDocumento: this.comprobante.numeroDocumento,
      nombreCompleto: this.comprobante.nombreCompleto,
      direccion: this.comprobante.direccion,
      telefono: this.comprobante.telefono,
      correo: this.comprobante.correo
    }), r => this.invoiceResult.set(r), 'Datos validados.');
  }

  demoInvoicePdf(): void {
    this.api.downloadPost('/api/v1/comprobantes/demostracion/pdf', {
      idPedido: Number(this.comprobante.idPedido),
      tipoComprobante: this.comprobante.tipoComprobante,
      modalidad: this.comprobante.modalidad,
      tipoDocumento: this.comprobante.tipoDocumento,
      numeroDocumento: this.comprobante.numeroDocumento,
      nombreCompleto: this.comprobante.nombreCompleto,
      direccion: this.comprobante.direccion,
      telefono: this.comprobante.telefono,
      correo: this.comprobante.correo
    }, 'application/pdf').subscribe({
      next: b => this.saveBlob(b, 'comprobante-demostracion.pdf'),
      error: e => this.error.set(extractErrorMessage(e, 'No se pudo generar el PDF demostrativo.'))
    });
  }

  emitInvoice(): void {
    const payload = { ...this.comprobante, idPedido: Number(this.comprobante.idPedido), idPago: Number(this.comprobante.idPago) };
    this.call(this.api.post('/api/v1/comprobantes/emitir', payload), r => {
      const norm = normalizeComprobante(r);
      this.invoiceResult.set(norm);
      this.comprobanteEmitido.set(norm);
    }, 'Emisión procesada por el backend.');
  }

  findInvoiceByPayment(): void {
    if (!Number(this.comprobante.idPago)) { this.error.set('Ingresa el ID del pago.'); return; }
    this.call(this.api.get(`/api/v1/comprobantes/por-pago/${Number(this.comprobante.idPago)}`), r => {
      const norm = normalizeComprobante(r);
      this.invoiceResult.set(norm);
      this.comprobanteEmitido.set(norm);
    }, 'Comprobante encontrado.');
  }

  downloadInvoiceXml(idParam?: number, numero?: string): void {
    const id = idParam ?? this.invoiceResult()?.idComprobante ?? this.comprobanteEmitido()?.idComprobante;
    if (!id) { this.error.set('Primero consulta o emite un comprobante.'); return; }
    this.api.download(`/api/v1/comprobantes/${id}/xml`, 'application/xml').subscribe({
      next: b => this.saveBlob(b, `${numero || 'comprobante-' + id}.xml`),
      error: e => this.error.set(extractErrorMessage(e, 'No se pudo descargar el XML.'))
    });
  }

  retryWhatsAppTicket(): void {
    const id = this.invoiceResult()?.idTicket;
    if (!id) { this.error.set('Primero envía un ticket para obtener su ID.'); return; }
    this.call(this.api.post(`/api/v1/tickets/${id}/reintentar`, {}), r => this.invoiceResult.set(r), 'Reintento WhatsApp solicitado.');
  }

  private saveBlob(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    this.success.set(`Archivo ${filename} descargado.`);
  }

  // --- HELPERS DE VISUALIZACIÓN ---
  readonly menuGroups = ['OPERACIÓN', 'CATÁLOGO', 'ALMACÉN', 'ADMINISTRACIÓN', 'SISTEMA'];
  menuByGroup(group: string) { return this.visibleMenu().filter(x => x.group === group); }
  formatCentimos(cents: number): string { return dinero(cents); }
  formatSoles(amount: unknown): string { return dineroSoles(amount); }
  toNum(v: unknown): number {
    const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  }
  get subtotalComandaCentimos(): number { return Math.round(this.totalComandaCentimos / 1.18); }
  get igvComandaCentimos(): number { return this.totalComandaCentimos - this.subtotalComandaCentimos; }
  nombreMesaPorId(id: number): string { return this.mesas().find(m => m.idMesa === id)?.codigoMesa || String(id); }
  stockPct(ins: any): number {
    const min = this.toNum(ins?.stockMinimo);
    const act = this.toNum(ins?.stockActual);
    return min > 0 ? Math.max(0, Math.min(100, Math.round((act / (min * 2)) * 100))) : 100;
  }
  horaLima(iso?: string | null): string { return formatearHoraLima(iso); }
  keys(row: any): string[] { return Object.keys(row || {}).filter(k => !['opciones', 'detalles', 'ingredientes', 'xmlFirmado'].includes(k)).slice(0, 9); }
  value(row: any, ...keys: string[]): any { for (const k of keys) if (row?.[k] !== undefined && row?.[k] !== null) return row[k]; return '—'; }
  asText(v: any): string { return typeof v === 'object' ? JSON.stringify(v) : String(v ?? '—'); }
}
