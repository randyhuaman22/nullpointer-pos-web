import { Injectable, signal } from '@angular/core';
import { Pedido } from './models';

export interface BannerNotificacion {
  tipo: 'COCINA' | 'LISTO';
  pedido: Pedido;
  titulo: string;
  subtitulo: string;
  detalle: string;
}

@Injectable({ providedIn: 'root' })
export class RealtimeNotificationsService {
  readonly socketState = signal<string>('Desconectado');
  readonly soundEnabled = signal<boolean>(localStorage.getItem('np_sound') !== 'false');
  readonly permissionState = signal<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'denied'
  );
  readonly cocinaBanner = signal<BannerNotificacion | null>(null);
  readonly waiterBanner = signal<BannerNotificacion | null>(null);

  private socket?: WebSocket;
  private reconnectTimer?: number;
  private bannerCocinaTimer?: number;
  private bannerWaiterTimer?: number;
  private cocinaIniciada = false;
  private idsCocina = new Set<number>();
  private idsNotificadosCocina = new Set<number>();
  private salonIniciado = false;
  private estadosSalonPrevios = new Map<number, string>();
  private idsListosNotificados = new Set<number>();
  private audioCtx?: AudioContext;

  unlockAudio(): void {
    try {
      const AudioCtor = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtor) return;
      if (!this.audioCtx) this.audioCtx = new AudioCtor();
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume();
      }
    } catch {
      // ignore autoplay block
    }
  }

  toggleSound(): void {
    this.unlockAudio();
    const next = !this.soundEnabled();
    this.soundEnabled.set(next);
    localStorage.setItem('np_sound', String(next));
    if (next) this.playReadyBell();
  }

  async requestBrowserPermission(): Promise<NotificationPermission> {
    if (typeof Notification === 'undefined') return 'denied';
    if (Notification.permission === 'default') {
      try {
        const res = await Notification.requestPermission();
        this.permissionState.set(res);
        return res;
      } catch {
        return Notification.permission;
      }
    }
    this.permissionState.set(Notification.permission);
    return Notification.permission;
  }

  connect(
    baseUrl: string,
    token: string,
    role: string,
    onEvent: () => void,
    onSocketStatus?: (live: boolean) => void
  ): void {
    if (!token || !['COCINERO', 'ADMINISTRADOR', 'MOZO', 'CAJERO'].includes(role.toUpperCase())) return;
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.clearReconnect();
    const wsBase = baseUrl.replace(/^http/, 'ws').replace(/\/$/, '');
    try {
      this.socketState.set('Conectando');
      const ws = new WebSocket(`${wsBase}/ws/cocina?token=${encodeURIComponent(token)}`, ['v12.stomp']);
      this.socket = ws;

      ws.onopen = () => {
        ws.send('CONNECT\naccept-version:1.2\nhost:nullpointer\nheart-beat:0,0\n\n\u0000');
      };

      ws.onmessage = ev => {
        const raw = String(ev.data || '');
        if (raw.includes('CONNECTED')) {
          this.socketState.set('En vivo');
          onSocketStatus?.(true);
          ws.send('SUBSCRIBE\nid:np-kitchen\ndestination:/topic/cocina\nack:auto\n\n\u0000');
          ws.send('SUBSCRIBE\nid:np-availability\ndestination:/topic/cocina/disponibilidad\nack:auto\n\n\u0000');
          onEvent();
        } else if (raw.includes('MESSAGE')) {
          onEvent();
        }
      };

      ws.onerror = () => {
        this.socketState.set('Sin conexión');
        onSocketStatus?.(false);
      };

      ws.onclose = () => {
        this.socket = undefined;
        this.socketState.set('Desconectado');
        onSocketStatus?.(false);
        if (localStorage.getItem('np_token')) {
          this.reconnectTimer = window.setTimeout(() => {
            const tk = localStorage.getItem('np_token') || '';
            if (tk) this.connect(baseUrl, tk, role, onEvent, onSocketStatus);
          }, 5000);
        }
      };
    } catch {
      this.socketState.set('No disponible');
      this.socket = undefined;
    }
  }

  disconnect(): void {
    this.clearReconnect();
    if (this.socket) {
      try {
        this.socket.close();
      } catch {
        // ignore close errors
      }
      this.socket = undefined;
    }
    this.socketState.set('Desconectado');
  }

  resetTracking(): void {
    this.disconnect();
    this.cocinaIniciada = false;
    this.idsCocina.clear();
    this.idsNotificadosCocina.clear();
    this.salonIniciado = false;
    this.estadosSalonPrevios.clear();
    this.idsListosNotificados.clear();
    this.cocinaBanner.set(null);
    this.waiterBanner.set(null);
  }

  private clearReconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
  }

  evaluarPedidosCocina(pedidos: Pedido[], puedeCocina: boolean, onClickTarget?: () => void): void {
    const nuevosIds = new Set(pedidos.map(p => p.idPedido));
    const entrantes = pedidos.filter(p => !this.idsCocina.has(p.idPedido) && !this.idsNotificadosCocina.has(p.idPedido));
    if (this.cocinaIniciada && puedeCocina && entrantes.length > 0) {
