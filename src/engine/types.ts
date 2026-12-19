export type RacerId =
  | 'alchemist'
  | 'baba_yaga'
  | 'banana'
  | 'blimp'
  | 'centaur'
  | 'cheerleader'
  | 'coach'
  | 'copycat'
  | 'dicemonger'
  | 'duelist'
  | 'egg'
  | 'flip_flop'
  | 'genius'
  | 'gunk'
  | 'hare'
  | 'heckler'
  | 'huge_baby'
  | 'hypnotist'
  | 'inchworm'
  | 'lackey'
  | 'leaptoad'
  | 'legs'
  | 'lovable_loser'
  | 'magician'
  | 'mastermind'
  | 'mouth'
  | 'party_animal'
  | 'rocket_scientist'
  | 'romantic'
  | 'scoocher'
  | 'sisyphus'
  | 'skipper'
  | 'stickler'
  | 'suckerfish'
  | 'third_wheel'
  | 'twin';

export type TrackSide = 'mild' | 'wild';

export type SpaceEffectType = 'normal' | 'start' | 'finish' | 'trip' | 'star' | 'arrow';

export interface TrackSpace {
  index: number;
  effect: SpaceEffectType;
  /** Offset for arrow spaces (e.g. +3 or -2) */
  arrowDelta?: number;
  label?: string;
}

export interface TrackConfig {
  id: TrackSide;
  name: string;
  zhName: string;
  description: string;
  length: number; // 30 -> indices 0..30 (31 spaces total)
  secondCornerIndex: number; // Blimp threshold
  spaces: TrackSpace[];
}

export type GamePhase =
  | 'LOBBY'
  | 'DRAFT'
  | 'BLIND_PICK'
  | 'BEFORE_RACE'
  | 'RACING'
  | 'RACE_END'
  | 'GAME_OVER';

export type TurnSubPhase =
  | 'PRE_MOVE_PROMPTS'
  | 'AWAIT_ROLL'
  | 'POST_ROLL_DECISION'
  | 'RESOLVING_PROMPT';

export interface PlayerChips {
  gold: number[];
  silver: number[];
  bronze1: number;
  bronze3: number;
}

export interface Player {
  id: string;
  name: string;
  color: string;
  isHost: boolean;
  isBot?: boolean;
  connected: boolean;
  clientToken: string;
  roster: RacerId[];
  usedRacers: RacerId[];
  chips: PlayerChips;
}

export interface ActiveRacer {
  entryId: string;
  playerId: string;
  baseRacerId: RacerId;
  effectiveRacerId: RacerId;
  /** Copycat currently resolved power (if any) */
  copiedRacerId?: RacerId;
  position: number;
  tripped: boolean;
  eliminated: boolean;
  finishedRank: number | null;
  hasTakenFirstTurn: boolean;
  mastermindPrediction?: string;
  /** Remaining personal Sisyphus chips held on card */
  sisyphusChips: number;
}

export type PendingPrompt =
  | {
      id: string;
      type: 'EGG_PICK';
      playerId: string;
      entryId: string;
      options: RacerId[];
    }
  | {
      id: string;
      type: 'TWIN_PICK';
      playerId: string;
      entryId: string;
      options: RacerId[];
    }
  | {
      id: string;
      type: 'COPYCAT_TIE_PICK';
      playerId: string;
      entryId: string;
      candidates: { entryId: string; racerId: RacerId }[];
    }
  | {
      id: string;
      type: 'MASTERMIND_PREDICT';
      playerId: string;
      entryId: string;
      candidates: string[];
    }
  | {
      id: string;
      type: 'GENIUS_PREDICT';
      playerId: string;
      entryId: string;
    }
  | {
      id: string;
      type: 'CHEERLEADER_ASK';
      playerId: string;
      entryId: string;
      lastPlaceEntryIds: string[];
    }
  | {
      id: string;
      type: 'HYPNOTIST_PICK';
      playerId: string;
      entryId: string;
      targets: string[];
    }
  | {
      id: string;
      type: 'THIRD_WHEEL_PICK';
      playerId: string;
      entryId: string;
      spaces: number[];
    }
  | {
      id: string;
      type: 'FLIP_FLOP_PICK';
      playerId: string;
      entryId: string;
      targets: string[];
    }
  | {
      id: string;
      type: 'POST_ROLL_DECISION';
      playerId: string;
      entryId: string;
      dieRoll: number;
      canReroll: boolean;
      canAlchemist: boolean;
      canRocketDouble: boolean;
    }
  | {
      id: string;
      type: 'SUCKERFISH_FOLLOW';
      playerId: string;
      entryId: string;
      leaderEntryId: string;
      targetSpace: number;
    };

export interface TurnState {
  activeEntryId: string;
  turnOrder: string[];
  turnIndex: number;
  turnStartPos: number;
  subPhase: TurnSubPhase;
  currentRoll: number | null;
  rerollsUsed: number;
  dicemongerUsedByActive: boolean;
  geniusPrediction: number | null;
  rocketDoubled: boolean;
  alchemistUsed: boolean;
  extraTurnGranted: boolean;
  skipperNextEntryId: string | null;
  preMoveDone: Record<string, boolean>;
}

export interface RaceHistoryRecord {
  raceNumber: number; // 1..4
  track: TrackSide;
  firstEntryId: string | null;
  firstRacerId: RacerId | null;
  firstPlayerId: string | null;
  secondEntryId: string | null;
  secondRacerId: RacerId | null;
  secondPlayerId: string | null;
  goldPoints: number;
  silverPoints: number;
}

export interface LogEntry {
  id: string;
  timestamp: number;
  raceNumber: number;
  kind: 'info' | 'roll' | 'power' | 'track' | 'finish' | 'system';
  message: string;
}

export interface GameSettings {
  /** Progressive [3/1, 4/2, 5/3, 6/4] vs flat [3/1, 3/1, 3/1, 3/1] */
  progressiveScoring: boolean;
  /** Draft pool size multiplier: standard offers extra cards */
  draftPoolBuffer: number;
}

export interface BlindPickEntry {
  playerId: string;
  racerIds: RacerId[];
}

export interface GameState {
  roomId: string;
  phase: GamePhase;
  settings: GameSettings;
  players: Player[];
  /** Snake draft state */
  draftPool: RacerId[];
  unusedDeck: RacerId[];
  draftSequence: string[]; // playerIds in full snake order
  draftStep: number;
  /** Race state (1..4) */
  raceNumber: number;
  trackSide: TrackSide;
  /** Blind picks for current race (hidden in snapshots until revealed) */
  blindPicks: Record<string, RacerId[]>;
  activeRacers: ActiveRacer[];
  turn: TurnState | null;
  pendingPrompts: PendingPrompt[];
  /** Queue of continuation callbacks represented declaratively */
  continuation: ContinuationStep | null;
  previousWinners: RacerId[];
  raceHistory: RaceHistoryRecord[];
  logs: LogEntry[];
  /** Internal recursion guard counter during a single turn */
  powerTriggerDepth: number;
}

export type ContinuationStep =
  | { type: 'START_RACE_AFTER_BEFORE_PROMPTS' }
  | { type: 'CONTINUE_BEFORE_MAIN_MOVE'; entryId: string }
  | { type: 'EXECUTE_MAIN_MOVE'; entryId: string; dieRoll: number; stepsOverride?: number }
  | { type: 'AFTER_SUCKERFISH'; nextTurnCleanup: boolean };

export interface SanitizedBlindPickStatus {
  playerId: string;
  hasPicked: boolean;
  racerIds: RacerId[] | null; // null for other players until all picked
}

export interface ClientGameView extends Omit<GameState, 'blindPicks' | 'unusedDeck'> {
  myPlayerId: string | null;
  blindPickStatus: SanitizedBlindPickStatus[];
  unusedDeckCount: number;
}

export type GameIntent =
  | { type: 'START_GAME'; settings?: Partial<GameSettings> }
  | { type: 'ADD_BOT' }
  | { type: 'REMOVE_BOT'; playerId: string }
  | { type: 'DRAFT_PICK'; racerId: RacerId }
  | { type: 'BLIND_PICK'; racerIds: RacerId[] }
  | { type: 'ROLL_DICE' }
  | { type: 'USE_LEGS_MOVE' }
  | { type: 'USE_FLIP_FLOP' }
  | { type: 'RESOLVE_PROMPT'; promptId: string; choice: unknown }
  | { type: 'NEXT_RACE' }
  | { type: 'RESTART_GAME' }
  | { type: 'FORCE_SKIP_PROMPT' };
