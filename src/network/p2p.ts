import Peer, { type DataConnection } from 'peerjs';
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
        p.connected = p.id === this.hostPlayerId;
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

  start(customTurn?: IceServerConfig) {
    this.callbacks.onStatusChange('connecting', '正在连接 PeerJS 信令服务器...');
    const iceServers = customTurn ? [...DEFAULT_ICE_SERVERS, customTurn] : DEFAULT_ICE_SERVERS;
    const peerId = roomCodeToPeerId(this.state.roomId);

    this.peer = new Peer(peerId, {
      config: { iceServers },
    });

    this.peer.on('open', () => {
      this.callbacks.onStatusChange('ready', `房间已就绪：${this.state.roomId}`);
      this.emitHostView();
    });

    this.peer.on('connection', (conn) => {
      this.handleIncomingConnection(conn);
    });

    this.peer.on('error', (err) => {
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
      if (entry) {
        this.connections.delete(conn.peer);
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
    for (const { conn } of this.connections.values()) {
      conn.close();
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
  private callbacks: ClientCallbacks;
  private clientToken: string;

  constructor(clientToken: string, callbacks: ClientCallbacks) {
    this.clientToken = clientToken;
    this.callbacks = callbacks;
  }

  connect(roomCode: string, playerName: string, customTurn?: IceServerConfig) {
    this.callbacks.onStatusChange('connecting', `正在加入房间 ${roomCode}...`);
    const iceServers = customTurn ? [...DEFAULT_ICE_SERVERS, customTurn] : DEFAULT_ICE_SERVERS;

    this.peer = new Peer({
      config: { iceServers },
    });

    this.peer.on('open', () => {
      const hostPeerId = roomCodeToPeerId(roomCode);
      const conn = this.peer!.connect(hostPeerId, { reliable: true });
      this.conn = conn;

      conn.on('open', () => {
        conn.send({
          type: 'JOIN',
          name: playerName,
          clientToken: this.clientToken,
        } satisfies ClientToHostMessage);

        this.pingTimer = window.setInterval(() => {
          if (conn.open) {
            conn.send({ type: 'PING' } satisfies ClientToHostMessage);
          }
        }, 15000);
      });

      conn.on('data', (raw) => {
        const msg = raw as HostToClientMessage;
        if (msg.type === 'WELCOME') {
          this.myPlayerId = msg.playerId;
          this.callbacks.onStatusChange('ready', `已连接到房间 ${roomCode}`);
          this.callbacks.onStateChange(msg.state, msg.playerId);
        } else if (msg.type === 'STATE_SYNC') {
          const pid = this.myPlayerId ?? msg.state.myPlayerId ?? '';
          this.callbacks.onStateChange(msg.state, pid);
        } else if (msg.type === 'ERROR') {
          this.callbacks.onError(msg.message);
        }
      });

      conn.on('close', () => {
        this.callbacks.onStatusChange('error', '与房主的连接已断开，可刷新重连。');
      });

      conn.on('error', (err) => {
        this.callbacks.onStatusChange('error', `数据通道错误：${err.message}`);
      });
    });

    this.peer.on('error', (err) => {
      this.callbacks.onStatusChange('error', `无法连接房间：${err.message}`);
      this.callbacks.onError(`连接失败：${err.message}`);
    });
  }

  sendIntent(intent: GameIntent) {
    if (!this.conn || !this.conn.open) {
      this.callbacks.onError('尚未连接到房主。');
      return;
    }
    this.conn.send({
      type: 'INTENT',
      clientToken: this.clientToken,
      intent,
    } satisfies ClientToHostMessage);
  }

  destroy() {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    this.conn?.close();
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
