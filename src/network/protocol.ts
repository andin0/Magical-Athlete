import type { ClientGameView, GameIntent } from '../engine/types';

export type ClientToHostMessage =
  | {
      type: 'JOIN';
      name: string;
      clientToken: string;
    }
  | {
      type: 'INTENT';
      clientToken: string;
      intent: GameIntent;
    }
  | {
      type: 'PING';
    };

export type HostToClientMessage =
  | {
      type: 'WELCOME';
      playerId: string;
      state: ClientGameView;
    }
  | {
      type: 'STATE_SYNC';
      state: ClientGameView;
    }
  | {
      type: 'ERROR';
      message: string;
    }
  | {
      type: 'PONG';
    };

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export const DEFAULT_ICE_SERVERS: IceServerConfig[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.miwifi.com:3478' },
  { urls: 'stun:stun.qq.com:3478' },
];

export function roomCodeToPeerId(roomCode: string): string {
  const clean = roomCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  return `magical-athlete-v1-${clean}`;
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `MA-${suffix}`;
}

export function getOrCreateClientToken(): string {
  const key = 'magical_athlete_client_token';
  const existing = localStorage.getItem(key);
  if (existing) return existing;
  const fresh = `tok_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
  localStorage.setItem(key, fresh);
  return fresh;
}
