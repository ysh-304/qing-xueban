import type { ConnectionState, WsServerMessage } from '../types/multiplayer';
import { toWebSocketUrl } from './multiplayerApi';

const RECONNECT_DELAYS_MS = [1500, 3000, 6000, 15000, 30000];
const HEARTBEAT_INTERVAL_MS = 25_000;
const PONG_TIMEOUT_MS = 8_000;
const STALE_PROBE_AGE_MS = 20_000;

export interface MultiplayerWsCallbacks {
  onMessage: (msg: WsServerMessage) => void;
  onStateChange: (state: ConnectionState) => void;
}

/** 管理共学 WebSocket 长连接、pong 超时探测、半开自愈与指数退避重连 */
export class MultiplayerWsClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private pongTimeoutTimer: number | null = null;
  private attempt = 0;
  private manualClosed = true;
  private authRejected = false;
  private lastMessageAt = 0;
  private currentUrl = '';
  private callbacks: MultiplayerWsCallbacks;
  private onOnlineBound = () => this.reconnectNow();

  constructor(callbacks: MultiplayerWsCallbacks) {
    this.callbacks = callbacks;
  }

  connect(serverUrl: string, token: string): void {
    let wsUrl: string;
    try {
      wsUrl = toWebSocketUrl(serverUrl, token);
    } catch {
      this.callbacks.onStateChange('disconnected');
      return;
    }
    this.disconnect();
    this.manualClosed = false;
    this.authRejected = false;
    this.currentUrl = wsUrl;
    this.attempt = 0;
    window.addEventListener('online', this.onOnlineBound);
    this.openSocket('connecting');
  }

  stopReconnect(): void {
    this.authRejected = true;
    this.clearReconnectTimer();
    this.clearHeartbeatTimer();
    this.clearPongTimeout();
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      try {
        sock.onopen = null;
        sock.onmessage = null;
        sock.onerror = null;
        sock.onclose = null;
        sock.close(1000, 'auth_invalid');
      } catch {
        // 忽略关闭异常
      }
    }
    this.callbacks.onStateChange('disconnected');
  }

  reconnectNow(): void {
    if (this.manualClosed || this.authRejected || !this.currentUrl) return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      // 若超过 20 秒未收到任何帧，主动发送 ping 探测是否半开僵尸连接
      if (Date.now() - this.lastMessageAt > STALE_PROBE_AGE_MS) {
        this.sendPingProbe(4000);
      }
      return;
    }
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      return;
    }
    this.clearReconnectTimer();
    this.openSocket('reconnecting');
  }

  disconnect(): void {
    this.manualClosed = true;
    this.authRejected = false;
    window.removeEventListener('online', this.onOnlineBound);
    this.clearReconnectTimer();
    this.clearHeartbeatTimer();
    this.clearPongTimeout();
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      try {
        sock.onopen = null;
        sock.onmessage = null;
        sock.onerror = null;
        sock.onclose = null;
        sock.close(1000, 'client_disconnect');
      } catch {
        // 忽略关闭异常
      }
    }
    this.callbacks.onStateChange('disconnected');
  }

  private openSocket(initialState: ConnectionState): void {
    if (this.manualClosed || this.authRejected || !this.currentUrl) return;
    this.callbacks.onStateChange(initialState);
    let sock: WebSocket;
    try {
      sock = new WebSocket(this.currentUrl);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = sock;

    sock.onopen = () => {
      if (this.ws !== sock) return;
      this.attempt = 0;
      this.lastMessageAt = Date.now();
      this.callbacks.onStateChange('connected');
      this.startHeartbeat();
    };

    sock.onmessage = (evt) => {
      if (this.ws !== sock) return;
      this.lastMessageAt = Date.now();
      this.clearPongTimeout();
      try {
        const msg = JSON.parse(String(evt.data)) as WsServerMessage;
        this.callbacks.onMessage(msg);
      } catch {
        // 忽略非法帧
      }
    };

    sock.onerror = () => {
      // 由 onclose 统一触发退避重连
    };

    sock.onclose = () => {
      if (this.ws !== sock) return;
      this.ws = null;
      this.clearHeartbeatTimer();
      this.clearPongTimeout();
      if (this.manualClosed || this.authRejected) {
        this.callbacks.onStateChange('disconnected');
        return;
      }
      this.scheduleReconnect();
    };
  }

  private sendPingProbe(timeoutMs: number): void {
    const sock = this.ws;
    if (!sock || sock.readyState !== WebSocket.OPEN) return;
    try {
      sock.send(JSON.stringify({ type: 'ping' }));
      this.clearPongTimeout();
      this.pongTimeoutTimer = window.setTimeout(() => {
        if (this.ws === sock) {
          try {
            sock.close(4001, 'pong_timeout');
          } catch {
            // 忽略关闭异常
          }
        }
      }, timeoutMs);
    } catch {
      try {
        sock.close(4001, 'ping_send_failed');
      } catch {
        // 忽略关闭异常
      }
    }
  }

  private startHeartbeat(): void {
    this.clearHeartbeatTimer();
    this.heartbeatTimer = window.setInterval(() => {
      this.sendPingProbe(PONG_TIMEOUT_MS);
    }, HEARTBEAT_INTERVAL_MS);
  }

  private scheduleReconnect(): void {
    this.clearReconnectTimer();
    this.callbacks.onStateChange('reconnecting');
    const delay = RECONNECT_DELAYS_MS[Math.min(this.attempt, RECONNECT_DELAYS_MS.length - 1)];
    this.attempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket('reconnecting');
    }, delay);
  }

  private clearPongTimeout(): void {
    if (this.pongTimeoutTimer !== null) {
      window.clearTimeout(this.pongTimeoutTimer);
      this.pongTimeoutTimer = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearHeartbeatTimer(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }
}
