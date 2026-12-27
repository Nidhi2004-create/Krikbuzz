export const BALLS_PER_OVER = 6;
export const MAX_OVERS = 20;
export const MAX_WICKETS = 10;

export interface BallExtras {
  type?: 'wd' | 'nb';
  runs: number;
}

export interface BallEvent {
  matchId: string;
  seq: number;
  cycle: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  batter: string;
  nonStriker: string;
  bowler: string;
  runs: number;
  extras: BallExtras;
  isLegal: boolean;
  isWicket: boolean;
  wicketKind?: string;
  shotAngleDeg?: number;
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
  overs: string;
  runRate: number;
  target?: number;
  striker: string;
  nonStriker: string;
  bowler: string;
  currentOverNumber: number;
  currentOverBalls: BallEvent[];
  batters: Record<string, BatterStat>;
  bowlers: Record<string, BowlerStat>;
  isInningsOver: boolean;
}

export function formatOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / BALLS_PER_OVER)}.${legalBalls % BALLS_PER_OVER}`;
}

export function ballMark(ball: BallEvent): { label: string; kind: 'dot' | 'run' | 'four' | 'six' | 'extra' | 'wicket' } {
  if (ball.isWicket) return { label: 'W', kind: 'wicket' };
  if (ball.extras?.type === 'wd') return { label: 'wd', kind: 'extra' };
  if (ball.extras?.type === 'nb') return { label: 'nb', kind: 'extra' };
  if (ball.runs === 0) return { label: '•', kind: 'dot' };
  if (ball.runs === 4) return { label: '4', kind: 'four' };
  if (ball.runs === 6) return { label: '6', kind: 'six' };
  return { label: String(ball.runs), kind: 'run' };
}

export function defaultBallLine(ball: BallEvent): string {
  if (ball.commentary) return ball.commentary;
  if (ball.isWicket) return `OUT (${ball.wicketKind ?? 'wicket'}).`;
  if (ball.extras?.type === 'wd') return 'Called wide.';
  if (ball.extras?.type === 'nb') return `No ball, ${ball.runs + ball.extras.runs} run(s) added.`;
  if (ball.runs === 0) return 'No run.';
  if (ball.runs === 4) return 'FOUR runs.';
  if (ball.runs === 6) return 'SIX runs.';
  return `${ball.runs} run${ball.runs === 1 ? '' : 's'}.`;
}

export function deriveScorecard(
  allBalls: BallEvent[],
  opts: {
    cycle: number;
    innings: 1 | 2;
    battingTeam: string;
    bowlingTeam: string;
    target?: number;
  }
): Scorecard {
  const inningsBalls = allBalls.filter((b) => b.cycle === opts.cycle && b.innings === opts.innings);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  const batters: Record<string, BatterStat> = {};
  const bowlers: Record<string, BowlerStat> = {};

  let striker = '';
  let nonStriker = '';
  let bowler = '';

  for (const ball of inningsBalls) {
    const totalBallRuns = ball.runs + (ball.extras?.runs ?? 0);
    runs += totalBallRuns;
    if (ball.isLegal) legalBalls += 1;
    if (ball.isWicket) wickets += 1;

    if (!batters[ball.batter]) {
      batters[ball.batter] = { name: ball.batter, runs: 0, balls: 0, fours: 0, sixes: 0, out: false };
    }
    if (!batters[ball.nonStriker]) {
      batters[ball.nonStriker] = { name: ball.nonStriker, runs: 0, balls: 0, fours: 0, sixes: 0, out: false };
    }

    batters[ball.batter].runs += ball.runs;
    if (ball.extras?.type !== 'wd') batters[ball.batter].balls += 1;
    if (ball.runs === 4) batters[ball.batter].fours += 1;
    if (ball.runs === 6) batters[ball.batter].sixes += 1;
    if (ball.isWicket) batters[ball.batter].out = true;

    if (!bowlers[ball.bowler]) {
      bowlers[ball.bowler] = { name: ball.bowler, legalBalls: 0, overs: '0.0', runsConceded: 0, wickets: 0, economy: 0 };
    }
    bowlers[ball.bowler].runsConceded += totalBallRuns;
    if (ball.isLegal) {
      bowlers[ball.bowler].legalBalls += 1;
      bowlers[ball.bowler].overs = formatOvers(bowlers[ball.bowler].legalBalls);
    }
    if (ball.isWicket) bowlers[ball.bowler].wickets += 1;
    bowlers[ball.bowler].economy =
      bowlers[ball.bowler].legalBalls > 0
        ? Number((bowlers[ball.bowler].runsConceded / (bowlers[ball.bowler].legalBalls / BALLS_PER_OVER)).toFixed(2))
        : 0;

    striker = ball.batter;
    nonStriker = ball.nonStriker;
    bowler = ball.bowler;
  }

  const currentOverNumber = inningsBalls.length > 0 ? inningsBalls[inningsBalls.length - 1].over : 1;
  const currentOverBalls = inningsBalls.filter((b) => b.over === currentOverNumber);
  const runRate = legalBalls > 0 ? Number((runs / (legalBalls / BALLS_PER_OVER)).toFixed(2)) : 0;
  const isChased = opts.innings === 2 && opts.target !== undefined && runs >= opts.target;
  const isInningsOver = wickets >= MAX_WICKETS || legalBalls >= MAX_OVERS * BALLS_PER_OVER || isChased;

  return {
    innings: opts.innings,
    battingTeam: opts.battingTeam,
    bowlingTeam: opts.bowlingTeam,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate,
    target: opts.target,
    striker,
    nonStriker,
    bowler,
    currentOverNumber,
    currentOverBalls,
    batters,
    bowlers,
    isInningsOver,
  };
}
