export const FIRST_OVER = 1;
export const MAX_OVERS = 20;
export const BALLS_PER_OVER = 6;
export const MAX_WICKETS = 10;
export const DEMO_MATCH_ID = 'demo';
export const DEMO_RETENTION_HOURS = 48;

export type Role = 'fan' | 'admin';

export interface UserPublic {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface AuthResponse {
  token: string;
  user: UserPublic;
}

export type ExtraType = 'wd' | 'nb';

export interface BallExtras {
  type?: ExtraType;
  runs: number;
}

export interface BallEvent {
  matchId: string;
  seq: number;
  cycle: number;
  innings: 1 | 2;
  over: number; // 1-indexed (FIRST_OVER = 1)
  ballInOver: number; // 1..6 for legal balls, or current count for extras
  batter: string;
  nonStriker: string;
  bowler: string;
  runs: number; // runs off the bat
  extras: BallExtras;
  isLegal: boolean;
  isWicket: boolean;
  wicketKind?: string;
  shotAngleDeg?: number; // 0..359 deterministic shot direction from simulator
  commentary?: string;
  createdAt: string;
}

export type PlayerRole = 'batter' | 'bowler' | 'all-rounder';

export interface PlayerInfo {
  name: string;
  role: PlayerRole;
  isCaptain?: boolean;
  isWicketkeeper?: boolean;
}

export interface TeamInfo {
  shortCode: string;
  name: string;
  color: string; // Used ONLY on team badges and player avatars
  players: PlayerInfo[];
}

export interface MatchInfo {
  id: string;
  title: string;
  venue: string;
  toss: string;
  teams: [string, string];
  teamDetails: [TeamInfo, TeamInfo];
  status: 'live' | 'completed';
  cycle: number;
  currentInnings: 1 | 2;
  lastSeq: number;
  target?: number;
}

export interface BatterStat {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
}

export interface BowlerStat {
  name: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  economy: number;
}

export interface Scorecard {
  innings: 1 | 2;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string; // e.g. "12.3"
  runRate: number;
  target?: number;
  striker: string;
  nonStriker: string;
  bowler: string;
  currentOverBalls: BallEvent[];
  batters: Record<string, BatterStat>;
  bowlers: Record<string, BowlerStat>;
  isInningsOver: boolean;
}

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface WsBallMessage {
  type: 'ball';
  seq: number;
  ball: BallEvent;
}

export interface WsCommentaryMessage {
  type: 'commentary';
  matchId: string;
  seq: number;
  text: string;
}
