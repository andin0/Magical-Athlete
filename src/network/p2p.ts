import Peer, { type DataConnection } from 'peerjs';
import { getBotThinkDelayMs, getNextBotAction } from '../engine/bot';
import {
  addOrReconnectPlayer,
  applyIntent,
  createInitialState,
  markPlayerDisconnected,
  sanitizeStateForClient,
} from '../engine/engine';
import type { ClientGameView, GameIntent, GameState } from '../engine/types';
import {
  DEFAULT_ICE_SERVERS,
  roomCodeToPeerId,
  type ClientToHostMessage,
  type HostToClientMessage,
  type IceServerConfig,
} from './protocol';

export interface HostCallbacks {
  onStateChange: (view: ClientGameView) => void;
  onStatusChange: (status: 'connecting' | 'ready' | 'error', detail?: string) => void;
  onError: (msg: string) => void;
}

export class GameHost {
  private peer: Peer | null = null;
  private state: GameState;
  private hostPlayerId: string;
  private connections = new Map<string, { conn: DataConnection; playerId: string; clientToken: string }>();
  private callbacks: HostCallbacks;
  private storageKey: string;
  private destroyed = false;
  private idRetryCount = 0;
  private retryTimer: number | null = null;
  private botTimer: number | null = null;
  private playbackBusy = false;
  private customTurn?: IceServerConfig;

  constructor(
    roomCode: string,
    hostName: string,
    clientToken: string,
    callbacks: HostCallbacks,
    restoredState?: GameState
  ) {
    this.callbacks = callbacks;
    this.storageKey = `ma_host_state_${roomCode}`;
    if (restoredState) {
      this.state = restoredState;
      this.hostPlayerId = restoredState.players[0]?.id ?? 'p_host';
      for (const p of this.state.players) {
        p.connected = p.id === this.hostPlayerId || Boolean(p.isBot);
      }
    } else {
      this.hostPlayerId = 'p_host';
      this.state = createInitialState(roomCode, {
        id: this.hostPlayerId,
        name: hostName || '房主',
        clientToken,
      });
    }
  }

  getRoomCode(): string {
    return this.state.roomId;
  }

  start(customTurn?: IceServerConfig) {
    this.customTurn = customTurn;
    this.destroyed = false;
    this.idRetryCount = 0;
    // Emit & persist immediately so refreshing right away keeps the room intact
    this.persist();
    this.emitHostView();
    this.connectPeer();
  }

  private connectPeer() {
    if (this.destroyed) return;
    this.callbacks.onStatusChange('connecting', '正在连接 PeerJS 信令服务器...');
    const iceServers = this.customTurn
      ? [...DEFAULT_ICE_SERVERS, this.customTurn]
      : DEFAULT_ICE_SERVERS;
    const peerId = roomCodeToPeerId(this.state.roomId);

    this.peer?.destroy();
    const peer = new Peer(peerId, {
      config: { iceServers },
    });
    this.peer = peer;

    peer.on('open', () => {
      if (this.destroyed) return;
      this.idRetryCount = 0;
      this.callbacks.onStatusChange('ready', `房间已就绪：${this.state.roomId}`);
      this.persist();
      this.emitHostView();
      this.scheduleBotAction();
    });

    peer.on('connection', (conn) => {
      this.handleIncomingConnection(conn);
    });

    peer.on('disconnected', () => {
      if (this.destroyed) return;
      // Try reconnecting to signaling server without losing existing WebRTC channels
      try {
        peer.reconnect();
      } catch {
        // ignore
      }
    });

    peer.on('error', (err: { type?: string; message: string }) => {
      if (this.destroyed) return;
      // When host refreshes quickly, PeerJS cloud may hold the old room peer ID briefly
      if (err.type === 'unavailable-id' && this.idRetryCount < 6) {
        this.idRetryCount += 1;
        this.callbacks.onStatusChange(
          'connecting',
          `正在恢复房主频道（${this.idRetryCount}/6）...`
        );
        if (this.retryTimer !== null) clearTimeout(this.retryTimer);
        this.retryTimer = window.setTimeout(() => this.connectPeer(), 1600);
        return;
      }
      this.callbacks.onStatusChange('error', `PeerJS 错误：${err.message}`);
      this.callbacks.onError(`连接异常：${err.message}`);
    });
  }

  private handleIncomingConnection(conn: DataConnection) {
    conn.on('data', (raw) => {
      const msg = raw as ClientToHostMessage;
      if (msg.type === 'JOIN') {
        const res = addOrReconnectPlayer(this.state, {
          name: msg.name,
          clientToken: msg.clientToken,
        });
        if (res.error) {
          conn.send({ type: 'ERROR', message: res.error } satisfies HostToClientMessage);
          return;
        }

        // Remove & close any old ghost connection entries belonging to the same playerId
        for (const [peerKey, existingEntry] of Array.from(this.connections.entries())) {
          if (existingEntry.playerId === res.playerId && peerKey !== conn.peer) {
            this.connections.delete(peerKey);
            try {
              existingEntry.conn.close();
            } catch {
              // ignore
            }
          }
        }

        this.state = res.state;
        this.connections.set(conn.peer, {
          conn,
          playerId: res.playerId,
          clientToken: msg.clientToken,
        });
        this.persist();
        conn.send({
          type: 'WELCOME',
          playerId: res.playerId,
          state: sanitizeStateForClient(this.state, res.playerId),
        } satisfies HostToClientMessage);
        this.broadcastState();
      } else if (msg.type === 'INTENT') {
        const entry = this.connections.get(conn.peer);
        if (!entry || entry.clientToken !== msg.clientToken) {
          conn.send({ type: 'ERROR', message: '未授权的操作请求。' } satisfies HostToClientMessage);
          return;
        }
        this.dispatchIntent(entry.playerId, msg.intent, conn);
      } else if (msg.type === 'PING') {
        conn.send({ type: 'PONG' } satisfies HostToClientMessage);
      }
    });

    conn.on('close', () => {
      const entry = this.connections.get(conn.peer);
      // Only act if this exact connection is still the registered one
      if (!entry || entry.conn !== conn) return;
      this.connections.delete(conn.peer);

      // Don't mark player disconnected if they already reconnected on a newer connection!
      const stillConnected = Array.from(this.connections.values()).some(
        (item) => item.playerId === entry.playerId
      );
      if (!stillConnected) {
        this.state = markPlayerDisconnected(this.state, entry.playerId);
        this.persist();
        this.broadcastState();
      }
    });
  }

  sendHostIntent(intent: GameIntent) {
    this.dispatchIntent(this.hostPlayerId, intent);
  }

  private dispatchIntent(playerId: string, intent: GameIntent, replyConn?: DataConnection) {
    const res = applyIntent(this.state, playerId, intent);
    if (res.error) {
      if (replyConn) {
        replyConn.send({ type: 'ERROR', message: res.error } satisfies HostToClientMessage);
      } else {
        this.callbacks.onError(res.error);
      }
      return;
    }
    this.state = res.state;
    this.persist();
    this.broadcastState();
    this.scheduleBotAction();
  }

  setPlaybackBusy(busy: boolean) {
    if (this.playbackBusy === busy) return;
    this.playbackBusy = busy;
    if (busy) {
      if (this.botTimer !== null) {
        clearTimeout(this.botTimer);
        this.botTimer = null;
      }
    } else {
      this.scheduleBotAction();
    }
  }

  private scheduleBotAction() {
    if (this.destroyed || this.playbackBusy) return;
    if (this.botTimer !== null) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
    const action = getNextBotAction(this.state);
    if (!action) return;

    const delay = getBotThinkDelayMs(this.state);
    this.botTimer = window.setTimeout(() => {
      this.botTimer = null;
      if (this.destroyed || this.playbackBusy) return;
      const latest = getNextBotAction(this.state);
      if (!latest) return;
      this.dispatchIntent(latest.playerId, latest.intent);
    }, delay);
  }

  private emitHostView() {
    this.callbacks.onStateChange(sanitizeStateForClient(this.state, this.hostPlayerId));
  }

  private broadcastState() {
    this.emitHostView();
    for (const { conn, playerId } of this.connections.values()) {
      if (conn.open) {
        conn.send({
          type: 'STATE_SYNC',
          state: sanitizeStateForClient(this.state, playerId),
        } satisfies HostToClientMessage);
      }
    }
  }

  private persist() {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.state));
    } catch {
      // ignore storage quota errors
    }
  }

  destroy() {
    this.destroyed = true;
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.botTimer !== null) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
    for (const { conn } of this.connections.values()) {
      try {
        conn.close();
      } catch {
        // ignore
      }
    }
    this.connections.clear();
    this.peer?.destroy();
    this.peer = null;
  }
}

export interface ClientCallbacks {
  onStateChange: (view: ClientGameView, myPlayerId: string) => void;
  onStatusChange: (status: 'connecting' | 'ready' | 'error', detail?: string) => void;
  onError: (msg: string) => void;
}

export class GameClient {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private myPlayerId: string | null = null;
  private pingTimer: number | null = null;
  private retryTimer: number | null = null;
  private retryCount = 0;
  private destroyed = false;
  private roomCode = '';
  private playerName = '';
  private customTurn?: IceServerConfig;
  private callbacks: ClientCallbacks;
  private clientToken: string;

  constructor(clientToken: string, callbacks: ClientCallbacks) {
    this.clientToken = clientToken;
    this.callbacks = callbacks;
  }

  connect(roomCode: string, playerName: string, customTurn?: IceServerConfig) {
    this.roomCode = roomCode.trim().toUpperCase();
    this.playerName = playerName;
    this.customTurn = customTurn;
    this.destroyed = false;
    this.retryCount = 0;
    this.openConnection();
  }

  private openConnection() {
    if (this.destroyed) return;
    this.clearTimers();
    this.callbacks.onStatusChange(
      'connecting',
      this.retryCount > 0
        ? `正在尝试重连房间 ${this.roomCode}（${this.retryCount}/5）...`
        : `正在加入房间 ${this.roomCode}...`
    );

    const iceServers = this.customTurn
      ? [...DEFAULT_ICE_SERVERS, this.customTurn]
      : DEFAULT_ICE_SERVERS;

    this.peer?.destroy();
    const peer = new Peer({
      config: { iceServers },
    });
    this.peer = peer;

    peer.on('open', () => {
      if (this.destroyed) return;
      const hostPeerId = roomCodeToPeerId(this.roomCode);
      const conn = peer.connect(hostPeerId, { reliable: true });
      this.conn = conn;

      conn.on('open', () => {
        if (this.destroyed) return;
        this.retryCount = 0;
        conn.send({
          type: 'JOIN',
          name: this.playerName,
          clientToken: this.clientToken,
        } satisfies ClientToHostMessage);

        this.pingTimer = window.setInterval(() => {
          if (conn.open) {
            conn.send({ type: 'PING' } satisfies ClientToHostMessage);
          }
        }, 12000);
      });

      conn.on('data', (raw) => {
        const msg = raw as HostToClientMessage;
        if (msg.type === 'WELCOME') {
          this.myPlayerId = msg.playerId;
          this.retryCount = 0;
          this.callbacks.onStatusChange('ready', `已连接到房间 ${this.roomCode}`);
          this.callbacks.onStateChange(msg.state, msg.playerId);
        } else if (msg.type === 'STATE_SYNC') {
          const pid = this.myPlayerId ?? msg.state.myPlayerId ?? '';
          this.callbacks.onStateChange(msg.state, pid);
        } else if (msg.type === 'ERROR') {
          this.callbacks.onError(msg.message);
        }
      });

      conn.on('close', () => {
        if (this.destroyed || this.conn !== conn) return;
        this.scheduleReconnect('与房主的连接已断开，正在自动重连...');
      });

      conn.on('error', (err) => {
        if (this.destroyed) return;
        this.callbacks.onStatusChange('error', `数据通道错误：${err.message}`);
      });
    });

    peer.on('error', (err: { type?: string; message: string }) => {
      if (this.destroyed) return;
      // Retry when host is temporarily refreshing or signaling hiccups
      if (
        (err.type === 'peer-unavailable' ||
          err.type === 'network' ||
          err.type === 'server-error' ||
          err.type === 'socket-error') &&
        this.retryCount < 5
      ) {
        this.scheduleReconnect(`暂未连上房主，正在重试...`);
        return;
      }
      this.callbacks.onStatusChange('error', `无法连接房间：${err.message}`);
      this.callbacks.onError(`连接失败：${err.message}`);
    });
  }

  private scheduleReconnect(reason: string) {
    if (this.destroyed) return;
    if (this.retryCount >= 5) {
      this.callbacks.onStatusChange('error', '与房主的连接已断开，可点击重连或刷新页面重试。');
      return;
    }
    this.retryCount += 1;
    this.callbacks.onStatusChange('connecting', `${reason}（${this.retryCount}/5）`);
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => {
      this.openConnection();
    }, 2000);
  }

  sendIntent(intent: GameIntent) {
    if (!this.conn || !this.conn.open) {
      this.callbacks.onError('尚未连接到房主，正在重连中...');
      return;
    }
    this.conn.send({
      type: 'INTENT',
      clientToken: this.clientToken,
      intent,
    } satisfies ClientToHostMessage);
  }

  private clearTimers() {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  destroy() {
    this.destroyed = true;
    this.clearTimers();
    try {
      this.conn?.close();
    } catch {
      // ignore
    }
    this.conn = null;
    this.peer?.destroy();
    this.peer = null;
  }
}

export function loadSavedHostState(roomCode: string): GameState | null {
  try {
    const raw = localStorage.getItem(`ma_host_state_${roomCode}`);
    if (!raw) return null;
    return JSON.parse(raw) as GameState;
  } catch {
    return null;
  }
}

export function clearSavedHostState(roomCode: string) {
  try {
    localStorage.removeItem(`ma_host_state_${roomCode}`);
  } catch {
    // ignore
  }
}
