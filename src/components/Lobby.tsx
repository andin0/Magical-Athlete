import React, { useState } from 'react';
import { Copy, Check, Play, Users, Wifi, MonitorSmartphone, Settings2 } from 'lucide-react';
import type { ClientGameView, GameIntent } from '../engine/types';
import type { IceServerConfig, SavedSession } from '../network/protocol';

interface LobbyProps {
  mode: 'home' | 'host' | 'client' | 'local';
  view: ClientGameView | null;
  statusText: string;
  initialRoomCode: string;
  resumeSession?: SavedSession | null;
  onResumeSession?: (session: SavedSession) => void;
  onDismissResume?: () => void;
  onCreateHost: (name: string, turn?: IceServerConfig) => void;
  onJoinRoom: (roomCode: string, name: string, turn?: IceServerConfig) => void;
  onStartLocalSandbox: (playerCount: number, botCount?: number) => void;
  onSendIntent: (intent: GameIntent) => void;
  onLeave: () => void;
}

export const Lobby: React.FC<LobbyProps> = ({
  mode,
  view,
  statusText,
  initialRoomCode,
  resumeSession,
  onResumeSession,
  onDismissResume,
  onCreateHost,
  onJoinRoom,
  onStartLocalSandbox,
  onSendIntent,
  onLeave,
}) => {
  const [name, setName] = useState(() => localStorage.getItem('ma_player_name') || '');
  const [roomInput, setRoomInput] = useState(initialRoomCode);
  const [localCount, setLocalCount] = useState(4);
  const [copied, setCopied] = useState(false);
  const [progressiveScoring, setProgressiveScoring] = useState(true);
  const [showTurn, setShowTurn] = useState(false);
  const [turnUrl, setTurnUrl] = useState('');
  const [turnUser, setTurnUser] = useState('');
  const [turnPass, setTurnPass] = useState('');

  const buildTurnConfig = (): IceServerConfig | undefined => {
    if (!turnUrl.trim()) return undefined;
    return {
      urls: turnUrl.trim(),
      username: turnUser.trim() || undefined,
      credential: turnPass.trim() || undefined,
    };
  };

  const saveName = (val: string) => {
    setName(val);
    localStorage.setItem('ma_player_name', val);
  };

  if ((mode === 'client' || mode === 'host') && !view) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-amber-100 via-orange-50 to-sky-100">
        <div className="w-full max-w-md bg-white/95 backdrop-blur rounded-3xl shadow-xl border-2 border-amber-200 p-8 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-100 border-2 border-amber-300 flex items-center justify-center text-2xl animate-bounce-subtle">
            🔄
          </div>
          <h2 className="text-lg font-black text-slate-900">
            {mode === 'host' ? '正在恢复房间...' : '正在连接 / 重连房间...'}
          </h2>
          <p className="text-xs font-semibold text-slate-600 leading-relaxed">
            {statusText || '正在建立 P2P 连接，请稍候...'}
          </p>
          <button
            type="button"
            onClick={onLeave}
            className="mt-2 px-5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
          >
            取消并返回大厅
          </button>
        </div>
      </div>
    );
  }

  if (mode === 'home' || !view) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-amber-100 via-orange-50 to-sky-100">
        <div className="w-full max-w-4xl bg-white/95 backdrop-blur rounded-3xl shadow-xl border-2 border-amber-200 p-6 md:p-8">
          <div className="text-center mb-8">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-bold mb-3 border border-amber-300">
              <span>🏆</span> CMYK 版 · 36 位全角色 · WebRTC P2P 纯浏览器联机
            </div>
            <h1 className="text-3xl md:text-4xl font-black text-slate-900 tracking-tight">
              胡闹运动会 <span className="text-amber-600">Magical Athlete</span>
            </h1>
            <p className="text-slate-600 text-sm mt-2">
              无需搭服务器！房主创建房间后把邀请链接发给朋友，即可远程开跑 4 场双面赛道混战。
            </p>
          </div>

          {resumeSession && onResumeSession && (
            <div className="mb-6 rounded-2xl border-2 border-emerald-400 bg-emerald-50 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs sm:text-sm text-emerald-950 font-bold">
                🔄 检测到未完成的对局：房间{' '}
                <span className="font-mono bg-white px-2 py-0.5 rounded border border-emerald-300">
                  {resumeSession.roomCode}
                </span>
                （{resumeSession.mode === 'host' ? '房主' : resumeSession.playerName}）
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onResumeSession(resumeSession)}
                  className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  一键重连回到对局
                </button>
                {onDismissResume && (
                  <button
                    type="button"
                    onClick={onDismissResume}
                    className="px-3 py-1.5 rounded-xl bg-white border border-emerald-200 hover:bg-emerald-100 text-emerald-900 text-xs font-bold cursor-pointer"
                  >
                    忽略
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="mb-6">
            <label className="block text-xs font-bold text-slate-700 mb-1.5">你的玩家昵称</label>
            <input
              type="text"
              value={name}
              onChange={(e) => saveName(e.target.value)}
              placeholder="例如：阿伟 / 小明（留空则自动命名）"
              maxLength={16}
              className="w-full px-4 py-2.5 rounded-xl border-2 border-slate-200 focus:border-amber-500 focus:outline-none text-sm font-medium"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Create P2P Room */}
            <div className="rounded-2xl border-2 border-amber-200 bg-amber-50/70 p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 text-amber-800 font-bold mb-2">
                  <Wifi className="w-5 h-5" /> 创建联机房间
                </div>
                <p className="text-xs text-slate-600 leading-relaxed mb-4">
                  作为房主运行裁判引擎并生成房间号，把链接发给最多 5 位朋友加入。
                </p>
              </div>
              <button
                type="button"
                onClick={() => onCreateHost(name.trim() || '房主', buildTurnConfig())}
                className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-sm shadow transition cursor-pointer"
              >
                创建房间并开房
              </button>
            </div>

            {/* Join P2P Room */}
            <div className="rounded-2xl border-2 border-sky-200 bg-sky-50/70 p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 text-sky-800 font-bold mb-2">
                  <Users className="w-5 h-5" /> 加入好友房间
                </div>
                <input
                  type="text"
                  value={roomInput}
                  onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
                  placeholder="输入房间号，如 MA-ABCD"
                  className="w-full px-3 py-2 rounded-xl border-2 border-sky-200 bg-white text-sm font-mono font-bold uppercase focus:border-sky-500 focus:outline-none mb-3"
                />
              </div>
              <button
                type="button"
                disabled={!roomInput.trim()}
                onClick={() => onJoinRoom(roomInput.trim(), name.trim() || '挑战者', buildTurnConfig())}
                className="w-full py-2.5 px-4 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-45 text-white font-bold text-sm shadow transition cursor-pointer"
              >
                连接房间
              </button>
            </div>

            {/* Local Pass & Play */}
            <div className="rounded-2xl border-2 border-emerald-200 bg-emerald-50/70 p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 text-emerald-800 font-bold mb-2">
                  <MonitorSmartphone className="w-5 h-5" /> 本地单机 / 试玩
                </div>
                <p className="text-xs text-slate-600 leading-relaxed mb-2">
                  同屏多控模式，无需联网即可单人体验全流程或线下聚会轮流传手机游玩。
                </p>
                <div className="flex items-center gap-2 mb-3">
                  <span className="text-xs font-semibold text-slate-700">人数：</span>
                  {[2, 3, 4, 5, 6].map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setLocalCount(cnt)}
                      className={`w-7 h-7 rounded-lg text-xs font-bold border transition cursor-pointer ${
                        localCount === cnt
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-slate-700 border-emerald-200'
                      }`}
                    >
                      {cnt}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => onStartLocalSandbox(localCount, localCount - 1)}
                  className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow transition cursor-pointer"
                >
                  🤖 单人打人机 ({localCount - 1} AI)
                </button>
                <button
                  type="button"
                  onClick={() => onStartLocalSandbox(localCount, 0)}
                  className="w-full py-2 px-4 rounded-xl bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold text-xs transition cursor-pointer"
                >
                  本地同屏试玩 ({localCount}人)
                </button>
              </div>
            </div>
          </div>

          {/* Optional TURN server drawer */}
          <div className="mt-6 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setShowTurn((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              <Settings2 className="w-3.5 h-3.5" />
              {showTurn ? '收起高级 NAT / TURN 中继配置' : '高级设置：自定义 TURN 中继服务器（复杂内网穿透失败时使用）'}
            </button>
            {showTurn && (
              <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-2.5 bg-slate-50 p-3 rounded-xl border border-slate-200">
                <input
                  type="text"
                  value={turnUrl}
                  onChange={(e) => setTurnUrl(e.target.value)}
                  placeholder="turn:relay.example.com:3478"
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
                />
                <input
                  type="text"
                  value={turnUser}
                  onChange={(e) => setTurnUser(e.target.value)}
                  placeholder="TURN 用户名（可选）"
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
                />
                <input
                  type="password"
                  value={turnPass}
                  onChange={(e) => setTurnPass(e.target.value)}
                  placeholder="TURN 密码（可选）"
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
                />
              </div>
            )}
          </div>

          {statusText && (
            <div className="mt-4 text-center text-xs font-semibold text-amber-700 bg-amber-50 py-2 px-4 rounded-xl border border-amber-200">
              {statusText}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Waiting Room inside Lobby Phase
  const isHost = mode === 'host' || mode === 'local';
  const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${view.roomId}`;

  const copyInvite = () => {
    navigator.clipboard.writeText(inviteUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-amber-100 via-orange-50 to-sky-100">
      <div className="w-full max-w-2xl bg-white rounded-3xl shadow-xl border-2 border-amber-200 p-6 md:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div>
            <div className="text-xs font-bold text-amber-700">等待大厅</div>
            <h2 className="text-2xl font-black text-slate-900 flex items-center gap-2">
              房间号：<span className="font-mono text-amber-600">{view.roomId}</span>
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {mode === 'host' && (
              <button
                type="button"
                onClick={copyInvite}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold transition cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                {copied ? '已复制邀请链接' : '复制邀请链接'}
              </button>
            )}
            <button
              type="button"
              onClick={onLeave}
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
            >
              退出房间
            </button>
          </div>
        </div>

        <div className="text-xs text-slate-500 mb-4">{statusText}</div>

        {/* Players List */}
        <div className="mb-6">
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="text-xs font-bold text-slate-700">
              已加入玩家 ({view.players.length} / 6)
            </div>
            {isHost && view.players.length < 6 && (
              <button
                type="button"
                onClick={() => onSendIntent({ type: 'ADD_BOT' })}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 border border-emerald-300 text-xs font-bold transition cursor-pointer"
              >
                + 添加人机
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {view.players.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between p-3 rounded-xl border-2 border-slate-100 bg-slate-50"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-4 h-4 rounded-full shrink-0 border border-black/15"
                    style={{ backgroundColor: p.color }}
                  />
                  <span className="font-bold text-sm text-slate-900 truncate">{p.name}</span>
                  {p.isHost && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-200 text-amber-900 font-bold shrink-0">
                      房主
                    </span>
                  )}
                  {p.isBot && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold shrink-0">
                      AI
                    </span>
                  )}
                  {p.id === view.myPlayerId && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-200 text-sky-900 font-bold shrink-0">
                      我
                    </span>
                  )}
                </div>
                {isHost && p.isBot && (
                  <button
                    type="button"
                    onClick={() => onSendIntent({ type: 'REMOVE_BOT', playerId: p.id })}
                    className="text-xs px-2 py-0.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold cursor-pointer shrink-0"
                  >
                    移除
                  </button>
                )}
                <span className={`text-xs font-semibold ${p.connected ? 'text-emerald-600' : 'text-rose-500'}`}>
                  {p.connected ? '● 在线' : '○ 离线'}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Settings */}
        {isHost && (
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 mb-6 flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-bold text-slate-800">赛程积分递增模式</div>
              <div className="text-xs text-slate-500">
                {progressiveScoring
                  ? '第 1~4 场金/银牌分值递增：3/1 → 4/2 → 5/3 → 6/4（推荐）'
                  : '固定分值：每场金牌 3 分、银牌 1 分'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setProgressiveScoring((v) => !v)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                progressiveScoring
                  ? 'bg-amber-500 text-white border-amber-500'
                  : 'bg-white text-slate-700 border-slate-300'
              }`}
            >
              {progressiveScoring ? '已开启递增' : '固定分值'}
            </button>
          </div>
        )}

        {isHost ? (
          <button
            type="button"
            disabled={view.players.length < 2}
            onClick={() =>
              onSendIntent({
                type: 'START_GAME',
                settings: { progressiveScoring },
              })
            }
            className="w-full py-3.5 px-6 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 disabled:opacity-45 text-white font-black text-base shadow-lg flex items-center justify-center gap-2 cursor-pointer"
          >
            <Play className="w-5 h-5 fill-current" />
            {view.players.length < 2 ? '至少需要 2 位玩家才能开始' : '开始蛇形选秀！'}
          </button>
        ) : (
          <div className="text-center py-3 rounded-2xl bg-amber-50 text-amber-800 text-sm font-bold border border-amber-200">
            等待房主点击开始游戏...
          </div>
        )}
      </div>
    </div>
  );
};
