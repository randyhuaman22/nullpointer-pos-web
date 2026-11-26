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
      entrantes.forEach(p => {
        this.idsNotificadosCocina.add(p.idPedido);
        const resumen = p.lineas.map(l => `${l.cantidad}x ${l.nombre}`).join(', ') || 'Nueva comanda recibida';
        this.notifyBrowser(
          `Nuevo pedido en Cocina · Mesa ${p.codigoMesa}`,
          `${p.codigoPedido} (${p.codigoMozo || 'Mozo'}) · ${resumen}`,
          `cocina-${p.idPedido}`,
          onClickTarget
        );
      });
      const primero = entrantes[0];
      const detalle = primero.lineas.map(l => `${l.cantidad}x ${l.nombre}`).join(', ');
      this.playKitchenBell();
      this.showCocinaBanner({
        tipo: 'COCINA',
        pedido: primero,
        titulo: '¡NUEVA COMANDA RECIBIDA!',
        subtitulo: `Mesa ${primero.codigoMesa} (${primero.codigoPedido}) · ${primero.lineas.length} platos`,
        detalle
      });
    }
    this.idsCocina = nuevosIds;
    this.cocinaIniciada = true;
  }

  evaluarPedidosSalon(pedidosSalon: Pedido[], puedeMesas: boolean, onClickTarget?: () => void): void {
    const actuales = new Map<number, string>();
    pedidosSalon.forEach(p => actuales.set(p.idPedido, p.estado));
    if (this.salonIniciado && puedeMesas) {
      const recienListos = pedidosSalon.filter(
        p => p.estado === 'LISTO' && this.estadosSalonPrevios.get(p.idPedido) !== 'LISTO' && !this.idsListosNotificados.has(p.idPedido)
      );
      if (recienListos.length > 0) {
        recienListos.forEach(p => {
          this.idsListosNotificados.add(p.idPedido);
          const resumen = p.lineas.map(l => `${l.cantidad}x ${l.nombre}`).join(', ') || 'Platos listos para llevar';
          this.notifyBrowser(
            `Pedido LISTO · Mesa ${p.codigoMesa}`,
            `${p.codigoPedido} (${p.codigoMozo || 'Salón'}) · ${resumen}`,
            `listo-${p.idPedido}`,
            onClickTarget
          );
        });
        const primero = recienListos[0];
        const detalle = primero.lineas.map(l => `${l.cantidad}x ${l.nombre}`).join(', ');
        this.playReadyBell();
        this.showWaiterBanner({
          tipo: 'LISTO',
          pedido: primero,
          titulo: '¡PEDIDO LISTO PARA SERVIR!',
          subtitulo: `Mesa ${primero.codigoMesa} (${primero.codigoPedido}) · Ya puedes llevar los platos`,
          detalle
        });
      }
    }
    this.estadosSalonPrevios = actuales;
    this.salonIniciado = true;
  }

  testNotifications(): void {
    this.requestBrowserPermission();
    this.playReadyBell();
    this.notifyBrowser(
      "Wendy's Food POS · Prueba de Notificación",
      'Alertas sonoras y emergentes activas para Cocina y Mozo en tiempo real.',
      'test-pos'
    );
  }

  private showCocinaBanner(banner: BannerNotificacion): void {
    if (this.bannerCocinaTimer) clearTimeout(this.bannerCocinaTimer);
    this.cocinaBanner.set(banner);
    this.bannerCocinaTimer = window.setTimeout(() => this.cocinaBanner.set(null), 9000);
  }

  private showWaiterBanner(banner: BannerNotificacion): void {
    if (this.bannerWaiterTimer) clearTimeout(this.bannerWaiterTimer);
    this.waiterBanner.set(banner);
    this.bannerWaiterTimer = window.setTimeout(() => this.waiterBanner.set(null), 9000);
  }

  dismissCocinaBanner(): void {
    if (this.bannerCocinaTimer) clearTimeout(this.bannerCocinaTimer);
    this.cocinaBanner.set(null);
  }

  dismissWaiterBanner(): void {
    if (this.bannerWaiterTimer) clearTimeout(this.bannerWaiterTimer);
    this.waiterBanner.set(null);
  }

  private notifyBrowser(title: string, body: string, tag: string, onClick?: () => void): void {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    try {
      const notif = new Notification(title, { body, tag, silent: false });
      notif.onclick = () => {
        window.focus();
        onClick?.();
        notif.close();
      };
    } catch {
      // Browser notifications not permitted in insecure/headless context
    }
  }

  playKitchenBell(): void {
    if (!this.soundEnabled()) return;
    this.playNotes([
      { freq: 783.99, delay: 0, dur: 0.22, gain: 0.25 },
      { freq: 1046.5, delay: 0.16, dur: 0.38, gain: 0.3 }
    ]);
  }

  playReadyBell(): void {
    if (!this.soundEnabled()) return;
    this.playNotes([
      { freq: 659.25, delay: 0, dur: 0.2, gain: 0.22 },
      { freq: 783.99, delay: 0.12, dur: 0.22, gain: 0.26 },
      { freq: 1046.5, delay: 0.24, dur: 0.42, gain: 0.3 }
    ]);
  }

  private playNotes(notes: { freq: number; delay: number; dur: number; gain: number }[]): void {
    try {
      const AudioCtor = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtor) return;
      if (!this.audioCtx) this.audioCtx = new AudioCtor();
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume();
      }
      const now = this.audioCtx.currentTime;
      for (const n of notes) {
        const osc = this.audioCtx.createOscillator();
        const gainNode = this.audioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(n.freq, now + n.delay);
        gainNode.gain.setValueAtTime(0.001, now + n.delay);
        gainNode.gain.linearRampToValueAtTime(n.gain, now + n.delay + 0.015);
        gainNode.gain.exponentialRampToValueAtTime(0.001, now + n.delay + n.dur);
        osc.connect(gainNode);
        gainNode.connect(this.audioCtx.destination);
        osc.start(now + n.delay);
        osc.stop(now + n.delay + n.dur + 0.02);
      }
    } catch {
      // Autoplay policies may block sound before first interaction
    }
  }
}
