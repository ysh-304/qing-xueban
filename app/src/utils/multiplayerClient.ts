import type { ConnectionState, WsServerMessage } from '../types/multiplayer';
import { toWebSocketUrl } from './multiplayerApi';

const RECONNECT_DELAYS_MS = [1500, 3000, 6000, 15000];
const HEARTBEAT_INTERVAL_MS = 25000;

export interface MultiplayerWsCallbacks {
  onMessage: (msg: WsServerMessage) => void;
  onStateChange: (state: ConnectionState) => void;
}

/** 管理共学 WebSocket 长连接、心跳与指数退避重连 */
export class MultiplayerWsClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private attempt = 0;
  private manualClosed = true;
  private currentUrl = '';
  private callbacks: MultiplayerWsCallbacks;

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
    this.currentUrl = wsUrl;
    this.attempt = 0;
    this.openSocket('connecting');
  }

  reconnectNow(): void {
    if (this.manualClosed || !this.currentUrl) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.clearReconnectTimer();
    this.openSocket('reconnecting');
  }

  disconnect(): void {
    this.manualClosed = true;
    this.clearReconnectTimer();
    this.clearHeartbeatTimer();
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
    if (this.manualClosed || !this.currentUrl) return;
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
      this.callbacks.onStateChange('connected');
      this.startHeartbeat();
    };

    sock.onmessage = (evt) => {
      if (this.ws !== sock) return;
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
      if (this.manualClosed) {
        this.callbacks.onStateChange('disconnected');
        return;
      }
      this.scheduleReconnect();
    };
  }

  private startHeartbeat(): void {
    this.clearHeartbeatTimer();
    this.heartbeatTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({ type: 'ping' }));
        } catch {
          // 发送失败等待关闭事件重连
        }
      }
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
