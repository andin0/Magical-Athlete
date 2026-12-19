import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Copy, Check, LogOut, AlertCircle, X } from 'lucide-react';
import { getBotThinkDelayMs, getNextBotAction } from './engine/bot';
import {
  addOrReconnectPlayer,
  applyIntent,
  createInitialState,
  sanitizeStateForClient,
} from './engine/engine';
import { ALL_RACER_IDS } from './engine/racers';
import type { ClientGameView, GameIntent, GameState } from './engine/types';
import {
  clearSavedHostState,
  GameClient,
  GameHost,
  loadSavedHostState,
} from './network/p2p';
import {
  clearActiveSession,
  generateRoomCode,
  getOrCreateClientToken,
  loadActiveSession,
  saveActiveSession,
  type IceServerConfig,
  type SavedSession,
} from './network/protocol';
import { ActionPanel } from './components/ActionPanel';
import { BlindPickModal } from './components/BlindPickModal';
import { DiceRollOverlay } from './components/DiceRollOverlay';
import { DraftBoard } from './components/DraftBoard';
import { Lobby } from './components/Lobby';
import { PlayerHud } from './components/PlayerHud';
import { PowerPopupOverlay } from './components/PowerPopupOverlay';
import { RaceLog } from './components/RaceLog';
import { RaceTrack } from './components/RaceTrack';
import { RacerCard } from './components/RacerCard';
import { useRacePlayback } from './hooks/useRacePlayback';

type AppMode = 'home' | 'host' | 'client' | 'local';

function getSmartLocalActor(view: ClientGameView, fallbackId: string): string {
  if (view.phase === 'DRAFT') {
    return view.draftSequence[view.draftStep] ?? fallbackId;
  }
  if (view.phase === 'BLIND_PICK') {
    const waiting = view.blindPickStatus.find((s) => !s.hasPicked);
    return waiting?.playerId ?? fallbackId;
  }
  if (view.pendingPrompts.length > 0) {
    return view.pendingPrompts[0].playerId;
  }
  if (view.phase === 'RACING' && view.turn) {
    const active = view.activeRacers.find((r) => r.entryId === view.turn!.activeEntryId);
    if (active) return active.playerId;
  }
  return fallbackId;
}

export function App() {
  const initialRoomFromUrl = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('room')?.toUpperCase() ?? '';
  }, []);

  const [mode, setMode] = useState<AppMode>('home');
  const [view, setView] = useState<ClientGameView | null>(null);
  const [localState, setLocalState] = useState<GameState | null>(null);
  const [localSeatId, setLocalSeatId] = useState<string>('p1');
  const [statusText, setStatusText] = useState<string>('');
  const [connStatus, setConnStatus] = useState<'connecting' | 'ready' | 'error'>('ready');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showCodex, setShowCodex] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [resumeCandidate, setResumeCandidate] = useState<SavedSession | null>(null);

  const hostRef = useRef<GameHost | null>(null);
  const clientRef = useRef<GameClient | null>(null);
  const autoResumedRef = useRef(false);
  const localBotBusyRef = useRef(false);
  const [localBotTick, setLocalBotTick] = useState(0);
  const clientToken = useMemo(() => getOrCreateClientToken(), []);

  useEffect(() => {
    return () => {
      hostRef.current?.destroy();
      clientRef.current?.destroy();
    };
  }, []);

  const syncRoomUrl = (roomCode: string | null) => {
    try {
      const url = new URL(window.location.href);
      if (roomCode) {
        url.searchParams.set('room', roomCode);
      } else {
        url.searchParams.delete('room');
      }
      window.history.replaceState(null, '', url.toString());
    } catch {
      // ignore
    }
  };

  const showError = (msg: string) => {
    setErrorMsg(msg);
    window.setTimeout(() => {
      setErrorMsg((cur) => (cur === msg ? null : cur));
    }, 4500);
  };

  const handleCreateHost = (
    name: string,
    turn?: IceServerConfig,
    resumeRoomCode?: string
  ) => {
    hostRef.current?.destroy();
    clientRef.current?.destroy();

    const roomCode = (resumeRoomCode ?? generateRoomCode()).toUpperCase();
    const saved = loadSavedHostState(roomCode);

    saveActiveSession({ mode: 'host', roomCode, playerName: name || '房主' });
    syncRoomUrl(roomCode);
    setResumeCandidate(null);

    const host = new GameHost(
      roomCode,
      name,
      clientToken,
      {
        onStateChange: (nextView) => setView(nextView),
        onStatusChange: (st, detail) => {
          setConnStatus(st);
          if (detail) setStatusText(detail);
        },
        onError: showError,
      },
      saved ?? undefined
    );

    hostRef.current = host;
    setMode('host');
    host.start(turn);
  };

  const handleJoinRoom = (roomCode: string, name: string, turn?: IceServerConfig) => {
    hostRef.current?.destroy();
    clientRef.current?.destroy();

    const normalized = roomCode.trim().toUpperCase();
    saveActiveSession({ mode: 'client', roomCode: normalized, playerName: name || '挑战者' });
    syncRoomUrl(normalized);
    setResumeCandidate(null);

    const client = new GameClient(clientToken, {
      onStateChange: (nextView) => setView(nextView),
      onStatusChange: (st, detail) => {
        setConnStatus(st);
        if (detail) setStatusText(detail);
      },
      onError: showError,
    });

    clientRef.current = client;
    setMode('client');
    client.connect(normalized, name, turn);
  };

  // Auto-reconnect on accidental page refresh!
  useEffect(() => {
    if (autoResumedRef.current) return;
    autoResumedRef.current = true;

    const saved = loadActiveSession();
    if (!saved) return;

    // If URL specifies a DIFFERENT room invite, show resume banner instead of overriding
    if (initialRoomFromUrl && initialRoomFromUrl !== saved.roomCode) {
      setResumeCandidate(saved);
      return;
    }

    if (saved.mode === 'host') {
      const savedHostState = loadSavedHostState(saved.roomCode);
      if (savedHostState) {
        handleCreateHost(saved.playerName, undefined, saved.roomCode);
      } else {
        clearActiveSession();
      }
    } else if (saved.mode === 'client') {
      handleJoinRoom(saved.roomCode, saved.playerName);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleStartLocalSandbox = (playerCount: number, botCount = 0) => {
    hostRef.current?.destroy();
    clientRef.current?.destroy();

    let st = createInitialState('LOCAL', {
      id: 'p1',
      name: botCount > 0 ? '我' : '玩家 1',
      clientToken: 'local_1',
    });
    const humanCount = Math.max(1, playerCount - botCount);
    for (let i = 2; i <= humanCount; i++) {
      st = addOrReconnectPlayer(st, {
        id: `p${i}`,
        name: `玩家 ${i}`,
        clientToken: `local_${i}`,
      }).state;
    }
    for (let b = 0; b < botCount; b++) {
      const added = applyIntent(st, 'p1', { type: 'ADD_BOT' });
      if (!added.error) st = added.state;
    }

    setLocalState(st);
    setLocalSeatId('p1');
    setView(sanitizeStateForClient(st, 'p1'));
    setStatusText(
      botCount > 0
        ? `本地人机模式 (${humanCount} 人类 + ${botCount} 人机)`
        : `本地同屏模式 (${playerCount} 人)`
    );
    setMode('local');
  };

  // Automatic bot turn scheduler for local mode (strictly waits until all popups/dice/hops finish!)
  useEffect(() => {
    if (mode !== 'local' || !localState) return;
    // Wait until current playback finishes so bots never interrupt dice/popups
    if (localBotBusyRef.current) return;
    const action = getNextBotAction(localState);
    if (!action) return;

    const timer = window.setTimeout(() => {
      if (localBotBusyRef.current) return;
      setLocalState((cur) => {
        if (!cur) return cur;
        const latest = getNextBotAction(cur);
        if (!latest) return cur;
        const res = applyIntent(cur, latest.playerId, latest.intent);
        if (res.error) return cur;
        const nextPreview = sanitizeStateForClient(res.state, 'p1');
        const nextActor = getSmartLocalActor(nextPreview, 'p1');
        setLocalSeatId(nextActor);
        setView(sanitizeStateForClient(res.state, nextActor));
        return res.state;
      });
    }, getBotThinkDelayMs(localState));

    return () => window.clearTimeout(timer);
  }, [mode, localState, localBotTick]);

  const handleLeave = () => {
    const activeRoom = view?.roomId;
    hostRef.current?.destroy();
    hostRef.current = null;
    clientRef.current?.destroy();
    clientRef.current = null;
    if (mode === 'host' && activeRoom) {
      clearSavedHostState(activeRoom);
    }
    clearActiveSession();
    syncRoomUrl(null);
    setResumeCandidate(null);
    setMode('home');
    setView(null);
    setLocalState(null);
    setStatusText('');
    setConnStatus('ready');
  };

  const handleSendIntent = (intent: GameIntent) => {
    if (mode === 'host') {
      hostRef.current?.sendHostIntent(intent);
    } else if (mode === 'client') {
      clientRef.current?.sendIntent(intent);
    } else if (mode === 'local' && localState) {
      const currentView = sanitizeStateForClient(localState, localSeatId);
      const actorId =
        intent.type === 'START_GAME' ||
        intent.type === 'ADD_BOT' ||
        intent.type === 'REMOVE_BOT' ||
        intent.type === 'NEXT_RACE' ||
        intent.type === 'RESTART_GAME' ||
        intent.type === 'FORCE_SKIP_PROMPT'
          ? 'p1'
          : getSmartLocalActor(currentView, localSeatId);

      const res = applyIntent(localState, actorId, intent);
      if (res.error) {
        showError(res.error);
        return;
      }
      setLocalState(res.state);
      const nextPreview = sanitizeStateForClient(res.state, actorId);
      const nextActor = getSmartLocalActor(nextPreview, 'p1');
      setLocalSeatId(nextActor);
      setView(sanitizeStateForClient(res.state, nextActor));
    }
  };

  // Keep local view synced to current human seat (never let human act during a bot's thinking delay!)
  const smartActor = mode === 'local' && view ? getSmartLocalActor(view, localSeatId) : null;
  const smartActorIsBot =
    mode === 'local' && view
      ? Boolean(view.players.find((p) => p.id === smartActor)?.isBot)
      : false;
  const activeControlPlayerId =
    mode === 'local' && view
      ? smartActorIsBot
        ? view.players.find((p) => !p.isBot)?.id ?? null
        : smartActor
      : view?.myPlayerId ?? null;

  const displayedView =
    mode === 'local' && localState
      ? sanitizeStateForClient(localState, activeControlPlayerId)
      : view;

  const playback = useRacePlayback(displayedView);

  // Inform GameHost (online) & local bot scheduler whether animations/popups are still playing
  useEffect(() => {
    localBotBusyRef.current = playback.isPlaying;
    hostRef.current?.setPlaybackBusy(playback.isPlaying);
    if (!playback.isPlaying && mode === 'local') {
      setLocalBotTick((t) => t + 1);
    }
  }, [playback.isPlaying, mode]);

  if (mode === 'home' || !displayedView || displayedView.phase === 'LOBBY') {
    return (
      <>
        <Lobby
          mode={mode}
          view={displayedView}
          statusText={statusText}
          initialRoomCode={initialRoomFromUrl}
          resumeSession={resumeCandidate}
          onResumeSession={(session) => {
            if (session.mode === 'host') {
              handleCreateHost(session.playerName, undefined, session.roomCode);
            } else {
              handleJoinRoom(session.roomCode, session.playerName);
            }
          }}
          onDismissResume={() => {
            if (resumeCandidate?.mode === 'host') {
              clearSavedHostState(resumeCandidate.roomCode);
            }
            clearActiveSession();
            setResumeCandidate(null);
          }}
          onCreateHost={handleCreateHost}
          onJoinRoom={handleJoinRoom}
          onStartLocalSandbox={handleStartLocalSandbox}
          onSendIntent={handleSendIntent}
          onLeave={handleLeave}
        />
        {errorMsg && (
          <div className="fixed bottom-4 right-4 z-50 bg-rose-600 text-white px-4 py-3 rounded-2xl shadow-lg flex items-center gap-2 text-xs font-bold">
            <AlertCircle className="w-4 h-4" />
            {errorMsg}
          </div>
        )}
      </>
    );
  }

  const isHostOrLocal = mode === 'host' || mode === 'local';
  const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${displayedView.roomId}`;

  return (
    <div className="min-h-screen bg-amber-50/70 pb-10">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b-2 border-amber-200 px-4 py-2.5">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <span className="font-black text-lg text-slate-900">🏆 胡闹运动会</span>
            <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 border border-amber-300">
              {mode === 'local' ? '本地试玩模式' : `房间 ${displayedView.roomId}`}
            </span>
            {mode === 'host' && (
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(inviteUrl);
                  setCopiedInvite(true);
                  setTimeout(() => setCopiedInvite(false), 1800);
                }}
                className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
              >
                {copiedInvite ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedInvite ? '已复制' : '邀请链接'}
              </button>
            )}
            {mode === 'local' && (
              <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                当前操作视角：{displayedView.players.find((p) => p.id === activeControlPlayerId)?.name}
              </span>
            )}
            {(mode === 'host' || mode === 'client') && connStatus !== 'ready' && (
              <span
                className={`text-xs font-bold px-2.5 py-1 rounded-lg border ${
                  connStatus === 'connecting'
                    ? 'bg-amber-50 text-amber-800 border-amber-300 animate-pulse'
                    : 'bg-rose-50 text-rose-700 border-rose-300'
                }`}
              >
                {statusText || (connStatus === 'connecting' ? '正在重连...' : '连接异常')}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCodex(true)}
              className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl bg-sky-100 hover:bg-sky-200 text-sky-900 cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" /> 36 位选手图鉴
            </button>
            <button
              type="button"
              onClick={handleLeave}
              className="inline-flex items-center gap-1 text-xs font-bold px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" /> 退出
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      {displayedView.phase === 'DRAFT' && (
        <DraftBoard
          view={displayedView}
          activeControlPlayerId={activeControlPlayerId}
          onSendIntent={handleSendIntent}
        />
      )}

      {displayedView.phase === 'BLIND_PICK' && (
        <BlindPickModal
          view={displayedView}
          activeControlPlayerId={activeControlPlayerId}
          onSendIntent={handleSendIntent}
        />
      )}

      {(displayedView.phase === 'BEFORE_RACE' ||
        displayedView.phase === 'RACING' ||
        displayedView.phase === 'RACE_END' ||
        displayedView.phase === 'GAME_OVER') && (
        <div className="max-w-[1440px] mx-auto px-3 sm:px-5 pt-4 space-y-4">
          <RaceTrack
            view={displayedView}
            displayPositions={playback.displayPositions}
            displayTripped={playback.displayTripped}
            displayEliminated={playback.displayEliminated}
            displayFinishedRank={playback.displayFinishedRank}
            displayActiveEntryId={playback.displayActiveEntryId}
            hoppingEntryId={playback.hoppingEntryId}
            hopTick={playback.hopTick}
          />
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-5">
              <ActionPanel
                view={displayedView}
                activeControlPlayerId={activeControlPlayerId}
                isHostOrLocal={isHostOrLocal}
                isPlaying={playback.isPlaying}
                onSendIntent={handleSendIntent}
              />
            </div>
            <div className="lg:col-span-3">
              <PlayerHud view={displayedView} displayPositions={playback.displayPositions} />
            </div>
            <div className="lg:col-span-4">
              <RaceLog logs={displayedView.logs} />
            </div>
          </div>
          {playback.activeOverlay &&
            (playback.activeOverlay.kind === 'power' ? (
              <PowerPopupOverlay
                event={playback.activeOverlay}
                stage={playback.overlayStage}
                onDismiss={playback.dismissCurrentOverlay}
              />
            ) : (
              <DiceRollOverlay
                event={playback.activeOverlay}
                stage={playback.overlayStage}
                displayValue={playback.diceDisplayValue}
                displayOpponentValue={playback.diceOpponentValue}
                onDismiss={playback.dismissCurrentOverlay}
              />
            ))}
        </div>
      )}

      {/* Codex Modal */}
      {showCodex && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-5xl w-full max-h-[85vh] flex flex-col shadow-2xl border-2 border-amber-200">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 className="text-lg font-black text-slate-900">📖 胡闹运动会全 36 位选手技能图鉴</h2>
              <button
                type="button"
                onClick={() => setShowCodex(false)}
                className="p-1.5 rounded-xl hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {ALL_RACER_IDS.map((rid) => (
                <RacerCard key={rid} racerId={rid} />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Error Toast */}
      {errorMsg && (
        <div className="fixed bottom-4 right-4 z-50 bg-rose-600 text-white px-4 py-3 rounded-2xl shadow-lg flex items-center gap-2 text-xs font-bold">
          <AlertCircle className="w-4 h-4" />
          {errorMsg}
        </div>
      )}
    </div>
  );
}

export default App;
