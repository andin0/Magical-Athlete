import React, { useMemo, useState } from 'react';
import { RACERS } from '../engine/racers';
import { TRACKS } from '../engine/tracks';
import type { ActiveRacer, ClientGameView, TrackSpace } from '../engine/types';

interface RaceTrackProps {
  view: ClientGameView;
  displayPositions?: Record<string, number>;
  displayTripped?: Record<string, boolean>;
  displayEliminated?: Record<string, boolean>;
  displayFinishedRank?: Record<string, number | null>;
  displayActiveEntryId?: string | null;
  hoppingEntryId?: string | null;
  hopTick?: number;
}

interface GridPlacement {
  row: number; // 1..5
  col: number; // 1..13
  rowSpan?: number;
}

/**
 * 13 cols x 5 rows perimeter = 32 cells.
 * Space #0 (START) sits at top-left (1,1).
 * Track flows clockwise:
 *   Top straight:    #0..#12  (row 1, col 1..13)
 *   Right bend:      #13..#15 (col 13, row 2..4)
 *   Bottom straight: #16..#28 (row 5, col 13..1)
 *   Left bend:       #29      (col 1, row 4)
 *   Finish podium:   #30      (col 1, row 2..3, spans 2 rows for 1st/2nd like the physical board)
 */
const SPACE_PLACEMENTS: Record<number, GridPlacement> = (() => {
  const map: Record<number, GridPlacement> = {};
  for (let i = 0; i <= 12; i++) {
    map[i] = { row: 1, col: i + 1 };
  }
  map[13] = { row: 2, col: 13 };
  map[14] = { row: 3, col: 13 };
  map[15] = { row: 4, col: 13 };
  for (let i = 16; i <= 28; i++) {
    map[i] = { row: 5, col: 13 - (i - 16) };
  }
  map[29] = { row: 4, col: 1 };
  map[30] = { row: 2, col: 1, rowSpan: 2 };
  return map;
})();

const WILD_PALETTE = [
  '#e03c28', // red
  '#3466d6', // blue
  '#f07c1f', // orange
  '#238748', // green
  '#8c52b5', // purple
];

const MILD_PALETTE = [
  '#f59e0b', // amber
  '#3b82f6', // sky blue
  '#10b981', // emerald
  '#f97316', // coral orange
  '#8b5cf6', // soft violet
];

type ArrowDir = 'right' | 'left' | 'down' | 'up';

function getArrowDir(spaceIndex: number, delta: number): ArrowDir {
  const forward = delta >= 0;
  if (spaceIndex <= 11) return forward ? 'right' : 'left';
  if (spaceIndex === 12) return forward ? 'down' : 'left';
  if (spaceIndex <= 15) return forward ? 'down' : 'up';
  if (spaceIndex === 16) return forward ? 'left' : 'up';
  if (spaceIndex <= 27) return forward ? 'left' : 'right';
  if (spaceIndex === 28) return forward ? 'up' : 'right';
  return forward ? 'up' : 'down';
}

const ARROW_ROTATION: Record<ArrowDir, number> = {
  right: 0,
  down: 90,
  left: 180,
  up: -90,
};

const DirectionalArrowBadge: React.FC<{
  delta: number;
  dir: ArrowDir;
}> = ({ delta, dir }) => {
  const isPositive = delta > 0;
  const fill = isPositive ? '#22c55e' : '#ef4444';
  const backFill = isPositive ? '#166534' : '#7f1d1d';
  const label = isPositive ? `+${delta}` : `${delta}`;

  return (
    <div
      className="relative flex items-center justify-center w-full h-full"
      title={`强制移动 ${label} 格`}
    >
      <svg
        viewBox="0 0 64 48"
        className="w-[54px] h-[38px] drop-shadow-[0_2px_0_rgba(0,0,0,0.45)]"
        style={{ transform: `rotate(${ARROW_ROTATION[dir]}deg)` }}
      >
        <polygon
          points="4,15 34,15 34,4 60,24 34,44 34,33 4,33"
          fill={fill}
          stroke="#14151a"
          strokeWidth="3.5"
          strokeLinejoin="round"
        />
        <polygon
          points="8,18 35,18 35,11 53,24 35,37 35,30 8,30"
          fill="none"
          stroke={backFill}
          strokeWidth="1.5"
          opacity="0.45"
        />
      </svg>
      <span
        className="absolute text-[12px] font-black text-white leading-none"
        style={{
          textShadow: '0 1.5px 0 #0f172a, 0 -1px 0 #0f172a, 1px 0 0 #0f172a, -1px 0 0 #0f172a',
          transform:
            dir === 'down'
              ? 'translateY(-4px)'
              : dir === 'up'
              ? 'translateY(4px)'
              : dir === 'right'
              ? 'translateX(-4px)'
              : 'translateX(4px)',
        }}
      >
        {label}
      </span>
    </div>
  );
};

const StarTileBadge: React.FC = () => (
  <div className="relative flex items-center justify-center w-full h-full">
    <svg
      viewBox="0 0 64 64"
      className="w-[46px] h-[46px] drop-shadow-[0_2px_0_rgba(0,0,0,0.4)]"
    >
      <polygon
        points="32,4 40,22 60,24 45,38 49,58 32,48 15,58 19,38 4,24 24,22"
        fill="#facc15"
        stroke="#14151a"
        strokeWidth="3.5"
        strokeLinejoin="round"
      />
      <polygon
        points="32,12 37.5,24.5 51,26 41,35.5 43.5,49 32,42 20.5,49 23,35.5 13,26 26.5,24.5"
        fill="#fb923c"
        opacity="0.45"
      />
    </svg>
    <span
      className="absolute text-[13px] font-black text-slate-950 leading-none"
      style={{ top: '41%' }}
    >
      +1
    </span>
  </div>
);

const TripTileBadge: React.FC = () => (
  <div className="relative flex flex-col items-center justify-center w-full h-full">
    <div className="relative px-1.5 py-0.5 rounded-md bg-amber-300 border-2 border-slate-900 -rotate-6 shadow-[0_2px_0_#0f172a]">
      <span className="block text-[10px] font-black tracking-tight text-rose-700 leading-none">
        TRIP!
      </span>
    </div>
    <span className="text-[11px] leading-none mt-0.5">🪨</span>
  </div>
);

const TrackCornerDecor: React.FC<{ isWild: boolean }> = ({ isWild }) => {
  if (isWild) {
    return (
      <svg
        viewBox="0 0 900 120"
        preserveAspectRatio="xMidYMax slice"
        className="pointer-events-none absolute inset-x-0 bottom-0 w-full h-[76px] opacity-65"
        aria-hidden="true"
      >
        {/* Distant purple ground strip */}
        <path d="M0,98 Q180,82 360,96 T720,90 T900,98 L900,120 L0,120 Z" fill="#4c1d95" />
        {/* Pine trees left */}
        <polygon points="58,100 78,42 98,100" fill="#15803d" stroke="#0b0c10" strokeWidth="2.5" />
        <polygon points="88,102 106,54 124,102" fill="#166534" stroke="#0b0c10" strokeWidth="2.5" />
        {/* Little mushroom */}
        <rect x="136" y="88" width="6" height="12" fill="#fef3c7" stroke="#0b0c10" strokeWidth="1.5" />
        <path d="M128,89 C128,74 150,74 150,89 Z" fill="#ef4444" stroke="#0b0c10" strokeWidth="2" />
        <circle cx="135" cy="83" r="2" fill="#fff" />
        <circle cx="143" cy="81" r="2" fill="#fff" />
        {/* Pine trees right */}
        <polygon points="758,102 778,46 798,102" fill="#166534" stroke="#0b0c10" strokeWidth="2.5" />
        <polygon points="790,100 812,38 834,100" fill="#15803d" stroke="#0b0c10" strokeWidth="2.5" />
        {/* Little mushroom right */}
        <rect x="734" y="89" width="6" height="11" fill="#fef3c7" stroke="#0b0c10" strokeWidth="1.5" />
        <path d="M726,90 C726,76 748,76 748,90 Z" fill="#ef4444" stroke="#0b0c10" strokeWidth="2" />
        <circle cx="733" cy="83" r="2" fill="#fff" />
        {/* Twinkling stars */}
        <circle cx="240" cy="24" r="2" fill="#fde68a" />
        <circle cx="420" cy="18" r="1.8" fill="#ffffff" />
        <circle cx="620" cy="28" r="2.2" fill="#fde68a" />
        <circle cx="710" cy="20" r="1.5" fill="#ffffff" />
        <circle cx="170" cy="30" r="1.6" fill="#ffffff" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 900 120"
      preserveAspectRatio="xMidYMax slice"
      className="pointer-events-none absolute inset-x-0 bottom-0 w-full h-[76px] opacity-60"
      aria-hidden="true"
    >
      <path d="M0,96 Q200,72 450,94 T900,88 L900,120 L0,120 Z" fill="#15803d" />
      <path d="M0,104 Q250,86 520,104 T900,98 L900,120 L0,120 Z" fill="#166534" />
      <circle cx="96" cy="26" r="14" fill="#fde047" opacity="0.7" />
      <path d="M680,30 Q692,16 708,26 Q722,18 732,30 Z" fill="#e0f2fe" opacity="0.7" />
    </svg>
  );
};

export const RaceTrack: React.FC<RaceTrackProps> = ({
  view,
  displayPositions,
  displayTripped,
  displayEliminated,
  displayFinishedRank,
  displayActiveEntryId,
  hoppingEntryId,
  hopTick = 0,
}) => {
  const track = TRACKS[view.trackSide];
  const isWild = view.trackSide === 'wild';
  const palette = isWild ? WILD_PALETTE : MILD_PALETTE;
  const activeEntryId = displayActiveEntryId ?? view.turn?.activeEntryId;
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);

  const isRacerTripped = (r: ActiveRacer) =>
    displayTripped && r.entryId in displayTripped ? displayTripped[r.entryId] : r.tripped;
  const isRacerEliminated = (r: ActiveRacer) =>
    displayEliminated && r.entryId in displayEliminated
      ? displayEliminated[r.entryId]
      : r.eliminated;
  const getRacerRank = (r: ActiveRacer) =>
    displayFinishedRank && r.entryId in displayFinishedRank
      ? displayFinishedRank[r.entryId]
      : r.finishedRank;

  const inspectedEntry = useMemo(
    () => view.activeRacers.find((r) => r.entryId === selectedEntryId) ?? null,
    [view.activeRacers, selectedEntryId]
  );

  const getShownPos = (r: ActiveRacer): number =>
    displayPositions?.[r.entryId] ?? r.position;

  const eliminatedRacers = view.activeRacers.filter((r) => isRacerEliminated(r));
  const racersBySpace = useMemo(() => {
    const map: Record<number, ActiveRacer[]> = {};
    for (const r of view.activeRacers) {
      const elim =
        displayEliminated && r.entryId in displayEliminated
          ? displayEliminated[r.entryId]
          : r.eliminated;
      if (elim) continue;
      const shown = displayPositions?.[r.entryId] ?? r.position;
      if (!map[shown]) map[shown] = [];
      map[shown].push(r);
    }
    return map;
  }, [view.activeRacers, displayPositions, displayEliminated]);

  // Dynamic tile background color
  const getTileBg = (space: TrackSpace): string => {
    if (space.effect === 'start') return '#14151a';
    if (space.effect === 'finish') return '#14151a';
    if (space.effect === 'arrow') return isWild ? '#382a54' : '#e0f2fe';
    if (space.effect === 'trip') return isWild ? '#1d4ed8' : '#fef2f2';
    if (space.effect === 'star') return isWild ? '#7e22ce' : '#fef9c3';
    return palette[space.index % palette.length];
  };

  // Determine infield card grid columns based on how many racers are in this race
  const racerCount = view.activeRacers.length;
  const infieldGridCols =
    racerCount <= 2
      ? 'grid-cols-2 max-w-[540px]'
      : racerCount === 3
      ? 'grid-cols-3 max-w-[780px]'
      : racerCount === 4
      ? 'grid-cols-2 sm:grid-cols-4'
      : racerCount <= 6
      ? 'grid-cols-3 lg:grid-cols-6'
      : 'grid-cols-3 sm:grid-cols-4 lg:grid-cols-6';

  const handleToggleInspect = (entryId: string) => {
    setSelectedEntryId((cur) => (cur === entryId ? null : entryId));
  };

  return (
    <div className="space-y-2.5">
      {/* Stadium Outer Shell (Scrolls horizontally on narrow phones to keep authentic oval track) */}
      <div className="w-full overflow-x-auto pb-1">
        <div
          className={`min-w-[880px] rounded-[46px] p-3 sm:p-4 shadow-[0_14px_34px_rgba(15,23,42,0.28)] border-[3px] ${
            isWild
              ? 'bg-[#121318] border-slate-900'
              : 'bg-[#1c2420] border-emerald-950'
          }`}
        >
          {/* Compact Top Legend Strip on Outer Rim */}
          <div className="flex items-center justify-between px-4 pb-2 text-[11px] font-bold text-white/90">
            <div className="flex items-center gap-2">
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-black tracking-wide border ${
                  isWild
                    ? 'bg-purple-500/30 border-purple-400/60 text-purple-100'
                    : 'bg-emerald-500/30 border-emerald-300/60 text-emerald-100'
                }`}
              >
                第 {view.raceNumber} / 4 场 · {track.zhName}
              </span>
              <span className="text-white/60 text-[10px] hidden sm:inline">
                顺时针绕行：左上起点 → 右弯道 → 左侧冲线 · 第 {track.secondCornerIndex} 格为第二弯道
              </span>
            </div>
            <div className="flex items-center gap-3 text-[10px]">
              <span className="inline-flex items-center gap-1">⭐ 星星 +1分</span>
              <span className="inline-flex items-center gap-1">🪨 TRIP! 摔倒</span>
              <span className="inline-flex items-center gap-1">➡️ 箭头位移</span>
            </div>
          </div>

          {/* White-bordered Track Grid */}
          <div className="rounded-[30px] overflow-hidden border-[3px] border-white bg-white shadow-inner">
            <div
              className="grid gap-[3px] bg-white"
              style={{
                gridTemplateColumns: 'repeat(13, minmax(0, 1fr))',
                gridTemplateRows: '90px 92px 92px 92px 90px',
              }}
            >
              {/* All 31 Spaces (#0..#30) */}
              {track.spaces.map((space) => {
                const pos = SPACE_PLACEMENTS[space.index];
                if (!pos) return null;
                const occupants = racersBySpace[space.index] ?? [];
                const isSecondCorner = space.index === track.secondCornerIndex;
                const isStart = space.effect === 'start';
                const isFinish = space.effect === 'finish';
                const hasHighlightedToken =
                  selectedEntryId !== null &&
                  occupants.some((o) => o.entryId === selectedEntryId);

                if (isFinish) {
                  const firstPlace = occupants.filter((o) => getRacerRank(o) === 1);
                  const secondPlace = occupants.filter((o) => getRacerRank(o) === 2);
                  const otherFinishers = occupants.filter(
                    (o) => getRacerRank(o) !== 1 && getRacerRank(o) !== 2
                  );

                  return (
                    <div
                      key={space.index}
                      className="relative flex flex-col overflow-hidden"
                      style={{
                        gridRow: `${pos.row} / span ${pos.rowSpan ?? 1}`,
                        gridColumn: pos.col,
                      }}
                    >
                      {/* Top half: 1st Podium Sunburst */}
                      <div className="relative flex-1 bg-sunburst-gold flex flex-col items-center justify-center p-1 border-b-[3px] border-white">
                        <span
                          className="text-[11px] font-black text-white bg-slate-950/85 px-1.5 py-0.5 rounded-full leading-none shadow"
                        >
                          1st
                        </span>
                        <div className="flex flex-wrap justify-center items-center gap-0.5 mt-1">
                          {firstPlace.map((r) => (
                            <TrackToken
                              key={`${r.entryId}-${getShownPos(r)}-${hoppingEntryId === r.entryId ? hopTick : 0}`}
                              racer={r}
                              view={view}
                              sizeTier={getTokenSizeTier(firstPlace.length)}
                              tripped={isRacerTripped(r)}
                              isTurn={false}
                              isSelected={r.entryId === selectedEntryId}
                              isHopping={hoppingEntryId === r.entryId}
                              onClick={() => handleToggleInspect(r.entryId)}
                            />
                          ))}
                        </div>
                      </div>

                      {/* Bottom half: 2nd Podium */}
                      <div className="relative flex-1 bg-gradient-to-b from-sky-200 via-sky-300 to-blue-400 flex flex-col items-center justify-center p-1">
                        <span className="text-[10px] font-black text-slate-950 bg-white/90 px-1.5 py-0.5 rounded-full leading-none border border-slate-900">
                          2nd
                        </span>
                        <div className="flex flex-wrap justify-center items-center gap-0.5 mt-1">
                          {[...secondPlace, ...otherFinishers].map((r) => (
                            <TrackToken
                              key={`${r.entryId}-${getShownPos(r)}-${hoppingEntryId === r.entryId ? hopTick : 0}`}
                              racer={r}
                              view={view}
                              sizeTier={getTokenSizeTier(secondPlace.length + otherFinishers.length)}
                              tripped={isRacerTripped(r)}
                              isTurn={false}
                              isSelected={r.entryId === selectedEntryId}
                              isHopping={hoppingEntryId === r.entryId}
                              onClick={() => handleToggleInspect(r.entryId)}
                            />
                          ))}
                        </div>
                      </div>

                      {/* Checkered Finish Line Strip along bottom edge */}
                      <div className="h-[10px] w-full bg-checkered border-t-2 border-slate-900 shrink-0" />
                    </div>
                  );
                }

                return (
                  <div
                    key={space.index}
                    className={`relative flex flex-col justify-between p-1 overflow-visible transition-shadow ${
                      hasHighlightedToken ? 'ring-2 ring-inset ring-yellow-300 z-20' : ''
                    }`}
                    style={{
                      gridRow: pos.row,
                      gridColumn: pos.col,
                      backgroundColor: getTileBg(space),
                    }}
                  >
                    {/* Start zone right checkered stripe */}
                    {isStart && (
                      <div className="pointer-events-none absolute inset-y-0 right-0 w-[8px] bg-checkered opacity-90" />
                    )}

                    {/* Top index chip + corner 2 badge */}
                    <div className="relative z-30 flex items-center justify-between gap-0.5 leading-none">
                      <span
                        className={`text-[9px] font-black px-1 py-0.5 rounded ${
                          isStart
                            ? 'bg-emerald-500 text-slate-950'
                            : 'bg-black/45 text-white'
                        }`}
                      >
                        {isStart ? 'START' : space.index}
                      </span>
                      {isSecondCorner && (
                        <span className="text-[8px] font-black px-1 py-0.5 rounded bg-yellow-300 text-slate-950 border border-slate-900 shadow-xs">
                          弯2
                        </span>
                      )}
                    </div>

                    {/* Special Graphic Background */}
                    {space.effect === 'arrow' && space.arrowDelta !== undefined && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center pt-2">
                        <DirectionalArrowBadge
                          delta={space.arrowDelta}
                          dir={getArrowDir(space.index, space.arrowDelta)}
                        />
                      </div>
                    )}
                    {space.effect === 'star' && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center pt-1.5">
                        <StarTileBadge />
                      </div>
                    )}
                    {space.effect === 'trip' && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center pt-1.5">
                        <TripTileBadge />
                      </div>
                    )}

                    {/* Racer Tokens */}
                    <div
                      className={`relative z-20 flex-1 place-items-center place-content-center ${
                        occupants.length === 4
                          ? 'grid grid-cols-2 gap-[3px]'
                          : occupants.length >= 5
                          ? 'grid grid-cols-3 gap-[2px]'
                          : occupants.length === 3
                          ? 'flex flex-wrap items-center justify-center content-center gap-[3px]'
                          : 'flex flex-wrap items-center justify-center content-center gap-1'
                      } ${isStart ? 'pr-2 pt-0.5' : ''}`}
                    >
                      {occupants.map((r) => (
                        <TrackToken
                          key={`${r.entryId}-${getShownPos(r)}-${hoppingEntryId === r.entryId ? hopTick : 0}`}
                          racer={r}
                          view={view}
                          sizeTier={getTokenSizeTier(occupants.length)}
                          tripped={isRacerTripped(r)}
                          isTurn={r.entryId === activeEntryId && view.phase === 'RACING'}
                          isSelected={r.entryId === selectedEntryId}
                          isHopping={hoppingEntryId === r.entryId}
                          onClick={() => handleToggleInspect(r.entryId)}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}

              {/* Center Infield Arena: Logo + All Players' Selected Racers for This Round */}
              <div
                className={`relative overflow-hidden flex flex-col justify-between px-4 py-3 ${
                  isWild
                    ? 'bg-gradient-to-b from-[#0b0d14] via-[#131624] to-[#1a1333]'
                    : 'bg-gradient-to-b from-[#174238] via-[#1e5245] to-[#184034]'
                }`}
                style={{
                  gridRow: '2 / span 3',
                  gridColumn: '2 / span 11',
                }}
              >
                {/* Background scenic artwork echoing the physical board */}
                <TrackCornerDecor isWild={isWild} />

                {/* Big Retro Display Title Watermark + Round Status */}
                <div className="relative z-10 flex items-center justify-between gap-3">
                  <div className="flex items-baseline gap-2.5">
                    <span
                      className="text-2xl sm:text-3xl font-black italic tracking-wider text-white leading-none select-none"
                      style={{
                        textShadow: isWild
                          ? '3px 3px 0 #6d28d9, 0 0 18px rgba(168,85,247,0.35)'
                          : '3px 3px 0 #0f172a',
                      }}
                    >
                      {track.name.toUpperCase()}
                    </span>
                    <span className="text-[11px] font-bold text-white/75 tracking-wide">
                      本轮出战角色
                    </span>
                  </div>

                  {eliminatedRacers.length > 0 && (
                    <div className="flex items-center gap-1.5 text-[10px] text-rose-200 bg-rose-950/70 border border-rose-500/40 px-2 py-0.5 rounded-full">
                      <span>💀 出局：</span>
                      {eliminatedRacers.map((r) => (
                        <span key={r.entryId} className="line-through font-bold">
                          {RACERS[r.baseRacerId].emoji}
                          {RACERS[r.baseRacerId].zhName}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Selected Racers Cards Grid */}
                <div className="relative z-10 flex-1 flex items-center justify-center py-1.5">
                  <div className={`grid ${infieldGridCols} gap-2.5 w-full mx-auto`}>
                    {view.activeRacers.map((r) => {
                      const player = view.players.find((p) => p.id === r.playerId);
                      const baseDef = RACERS[r.baseRacerId];
                      const effDef = RACERS[r.effectiveRacerId];
                      const isTurn = r.entryId === activeEntryId && view.phase === 'RACING';
                      const isMine = r.playerId === view.myPlayerId;
                      const isSelected = r.entryId === selectedEntryId;
                      const hasTransformed = r.baseRacerId !== r.effectiveRacerId;
                      const hasCopied = Boolean(r.copiedRacerId);
                      const copiedDef = r.copiedRacerId ? RACERS[r.copiedRacerId] : null;

                      const shownTripped = isRacerTripped(r);
                      const shownElim = isRacerEliminated(r);
                      const shownRank = getRacerRank(r);

                      return (
                        <button
                          key={r.entryId}
                          type="button"
                          onClick={() => handleToggleInspect(r.entryId)}
                          className={`group relative text-left rounded-2xl border-2 px-2.5 py-2 transition-all duration-150 cursor-pointer flex flex-col justify-between min-h-[126px] ${
                            shownElim
                              ? 'bg-slate-900/75 border-slate-700 opacity-55 grayscale'
                              : isTurn
                              ? 'bg-amber-50 border-amber-300 ring-[3px] ring-yellow-300/90 shadow-[0_0_20px_rgba(253,224,71,0.5)] -translate-y-0.5'
                              : isSelected
                              ? 'bg-white border-sky-400 ring-2 ring-sky-300 -translate-y-0.5 shadow-lg'
                              : 'bg-white/95 border-slate-900 hover:bg-white hover:-translate-y-0.5 shadow-[0_3px_0_rgba(0,0,0,0.65)]'
                          }`}
                        >
                          {/* Active turn / Finished corner badge */}
                          {isTurn && (
                            <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-yellow-300 text-slate-950 border-2 border-slate-900 text-[9px] font-black whitespace-nowrap shadow">
                              行动中
                            </span>
                          )}
                          {!isTurn && shownRank === 1 && (
                            <span className="absolute -top-2.5 right-2 px-1.5 py-0.5 rounded-full bg-amber-300 text-slate-950 border border-slate-900 text-[9px] font-black shadow">
                              🥇 第1
                            </span>
                          )}
                          {!isTurn && shownRank === 2 && (
                            <span className="absolute -top-2.5 right-2 px-1.5 py-0.5 rounded-full bg-sky-200 text-slate-950 border border-slate-900 text-[9px] font-black shadow">
                              🥈 第2
                            </span>
                          )}

                          {/* Player strip */}
                          <div className="flex items-center justify-between gap-1">
                            <span
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-black text-white max-w-[72%] truncate"
                              style={{ backgroundColor: player?.color ?? '#475569' }}
                            >
                              <span className="truncate">{player?.name ?? '未知'}</span>
                              {isMine && <span className="opacity-90">(我)</span>}
                            </span>
                            <span
                              className={`text-[10px] font-black px-1.5 py-0.5 rounded-md ${
                                shownElim
                                  ? 'bg-rose-900/60 text-rose-200'
                                  : 'bg-slate-100 text-slate-800'
                              }`}
                            >
                              {shownElim ? 'OUT' : `#${getShownPos(r)}`}
                            </span>
                          </div>

                          {/* Character emblem + name */}
                          <div className="flex items-center gap-2 my-1">
                            <span className="text-2xl leading-none shrink-0 drop-shadow-xs">
                              {baseDef.emoji}
                            </span>
                            <div className="min-w-0">
                              <div
                                className={`text-xs font-black truncate ${
                                  shownElim ? 'text-slate-300 line-through' : 'text-slate-900'
                                }`}
                              >
                                {baseDef.zhName}
                              </div>
                              <div
                                className={`text-[10px] font-bold truncate ${
                                  shownElim ? 'text-slate-400' : 'text-amber-700'
                                }`}
                              >
                                【{effDef.zhPowerName}】
                              </div>
                            </div>
                          </div>

                          {/* Short skill teaser or status badges */}
                          <div className="flex flex-wrap items-center gap-1 text-[9px] leading-tight">
                            {hasTransformed && (
                              <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 font-bold truncate max-w-full">
                                化身:{effDef.emoji}
                                {effDef.zhName}
                              </span>
                            )}
                            {hasCopied && copiedDef && (
                              <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 font-bold truncate max-w-full">
                                复制:{copiedDef.emoji}
                                {copiedDef.zhName}
                              </span>
                            )}
                            {shownTripped && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-bold">
                                🤕 摔倒
                              </span>
                            )}
                            {r.sisyphusChips > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">
                                🪨×{r.sisyphusChips}
                              </span>
                            )}
                            {!hasTransformed && !hasCopied && !shownTripped && r.sisyphusChips === 0 && (
                              <span
                                className={`line-clamp-2 ${
                                  shownElim ? 'text-slate-400' : 'text-slate-600'
                                }`}
                              >
                                {effDef.description}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Bottom hint */}
                <div className="relative z-10 flex items-center justify-between text-[10px] text-white/80 drop-shadow-xs">
                  <span className="truncate">{track.description}</span>
                  <span className="shrink-0 ml-2">点击角色卡或棋子查看完整技能</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Expanded Skill Detail Drawer (when a card or token is clicked) */}
      {inspectedEntry && (
        <div className="p-3.5 rounded-2xl bg-white text-slate-900 border-2 border-amber-400 shadow-sm flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-3xl shrink-0">
              {RACERS[inspectedEntry.effectiveRacerId].emoji}
            </span>
            <div className="min-w-0">
              <div className="text-xs font-black flex flex-wrap items-center gap-1.5">
                <span>{RACERS[inspectedEntry.baseRacerId].zhName}</span>
                {inspectedEntry.effectiveRacerId !== inspectedEntry.baseRacerId && (
                  <span className="text-purple-700">
                    （当前化身：{RACERS[inspectedEntry.effectiveRacerId].zhName}）
                  </span>
                )}
                {inspectedEntry.copiedRacerId && (
                  <span className="text-indigo-700">
                    （当前复制：{RACERS[inspectedEntry.copiedRacerId].zhName}）
                  </span>
                )}
                <span className="text-slate-400">·</span>
                <span
                  className="px-1.5 py-0.5 rounded-full text-[10px] text-white"
                  style={{
                    backgroundColor:
                      view.players.find((p) => p.id === inspectedEntry.playerId)?.color ??
                      '#475569',
                  }}
                >
                  {view.players.find((p) => p.id === inspectedEntry.playerId)?.name}
                </span>
                <span className="text-slate-500">第 {inspectedEntry.position} 格</span>
              </div>
              <div className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                <span className="font-bold text-amber-800">
                  【{RACERS[inspectedEntry.effectiveRacerId].zhPowerName}】
                </span>
                {RACERS[inspectedEntry.effectiveRacerId].description}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSelectedEntryId(null)}
            className="text-xs px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold cursor-pointer shrink-0"
          >
            关闭
          </button>
        </div>
      )}
    </div>
  );
};

type TokenSizeTier = 'single' | 'duo' | 'quad' | 'crowd';

function getTokenSizeTier(count: number): TokenSizeTier {
  if (count <= 1) return 'single';
  if (count === 2) return 'duo';
  if (count <= 4) return 'quad';
  return 'crowd';
}

const TOKEN_SIZE_CLASSES: Record<TokenSizeTier, string> = {
  // Single racer fills ~1/4+ of tile cleanly with bold readable avatar
  single: 'w-12 h-12 text-[26px] border-[3px]',
  // 2 racers sit side-by-side cleanly
  duo: 'w-9 h-9 lg:w-10 lg:h-10 text-lg lg:text-xl border-[2.5px]',
  // 3-4 racers form a crisp 2x2 with zero overlap
  quad: 'w-7 h-7 lg:w-8 lg:h-8 text-[15px] lg:text-[17px] border-2',
  // 5-6 racers shrink slightly into a crisp 3x2 so all 6 fit without overlapping
  crowd: 'w-[22px] h-[22px] lg:w-[25px] lg:h-[25px] text-[12px] lg:text-[14px] border-2',
};

interface TrackTokenProps {
  racer: ActiveRacer;
  view: ClientGameView;
  isTurn: boolean;
  isSelected: boolean;
  isHopping?: boolean;
  tripped?: boolean;
  sizeTier?: TokenSizeTier;
  onClick: () => void;
}

const TrackToken: React.FC<TrackTokenProps> = ({
  racer,
  view,
  isTurn,
  isSelected,
  isHopping = false,
  tripped = false,
  sizeTier = 'single',
  onClick,
}) => {
  const player = view.players.find((p) => p.id === racer.playerId);
  const def = RACERS[racer.baseRacerId];

  return (
    <button
      type="button"
      onClick={onClick}
      title={`${def.zhName} (${player?.name})`}
      className={`${
        isHopping ? 'animate-token-hop z-40' : 'animate-token-land'
      } relative flex items-center justify-center rounded-full bg-white shadow-[0_2px_0_rgba(15,23,42,0.72)] transition cursor-pointer shrink-0 ${
        TOKEN_SIZE_CLASSES[sizeTier]
      } ${
        isHopping
          ? 'ring-2 ring-white scale-115'
          : isTurn
          ? 'ring-2 ring-yellow-300 scale-105 z-30 animate-bounce-subtle'
          : isSelected
          ? 'ring-2 ring-sky-300 scale-110 z-30'
          : 'hover:scale-110 hover:z-30'
      } ${tripped ? 'rotate-12 opacity-80' : ''}`}
      style={{ borderColor: player?.color ?? '#475569' }}
    >
      <span className="leading-none">{def.emoji}</span>
      {tripped && (
        <span
          className={`absolute -top-1.5 -right-1.5 leading-none ${
            sizeTier === 'single' ? 'text-[12px]' : 'text-[9px]'
          }`}
        >
          🤕
        </span>
      )}
    </button>
  );
};
