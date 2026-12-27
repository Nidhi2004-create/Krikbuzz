import {
  BALLS_PER_OVER,
  MAX_OVERS,
  MAX_WICKETS,
  type BallEvent,
  type BatterStat,
  type BowlerStat,
  type Scorecard,
} from '@krikbuzz/shared';

export function formatOvers(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / BALLS_PER_OVER);
  const ballsInCurrent = legalBalls % BALLS_PER_OVER;
  return `${completedOvers}.${ballsInCurrent}`;
}

export function deriveScorecard(
  balls: BallEvent[],
  opts: {
    innings: 1 | 2;
    battingTeam: string;
    bowlingTeam: string;
    target?: number;
  }
): Scorecard {
  const inningsBalls = balls.filter((b) => b.innings === opts.innings);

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
    if (ball.isLegal) {
      legalBalls += 1;
    }
    if (ball.isWicket) {
      wickets += 1;
    }

    if (!batters[ball.batter]) {
      batters[ball.batter] = {
        name: ball.batter,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        out: false,
      };
    }
    if (!batters[ball.nonStriker]) {
      batters[ball.nonStriker] = {
        name: ball.nonStriker,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        out: false,
      };
    }

    const batterStat = batters[ball.batter];
    batterStat.runs += ball.runs;
    // Wides do not count as balls faced by the batter; no-balls do
    if (ball.extras?.type !== 'wd') {
      batterStat.balls += 1;
    }
    if (ball.runs === 4) batterStat.fours += 1;
    if (ball.runs === 6) batterStat.sixes += 1;
    if (ball.isWicket) {
      batterStat.out = true;
    }

    if (!bowlers[ball.bowler]) {
      bowlers[ball.bowler] = {
        name: ball.bowler,
        legalBalls: 0,
        overs: '0.0',
        runsConceded: 0,
        wickets: 0,
        economy: 0,
      };
    }
    const bowlerStat = bowlers[ball.bowler];
    bowlerStat.runsConceded += totalBallRuns;
    if (ball.isLegal) {
      bowlerStat.legalBalls += 1;
      bowlerStat.overs = formatOvers(bowlerStat.legalBalls);
    }
    if (ball.isWicket) {
      bowlerStat.wickets += 1;
    }
    bowlerStat.economy =
      bowlerStat.legalBalls > 0
        ? Number((bowlerStat.runsConceded / (bowlerStat.legalBalls / BALLS_PER_OVER)).toFixed(2))
        : 0;

    striker = ball.batter;
    nonStriker = ball.nonStriker;
    bowler = ball.bowler;
  }

  const currentOverNumber =
    inningsBalls.length > 0 ? inningsBalls[inningsBalls.length - 1].over : 1;
  const currentOverBalls = inningsBalls.filter((b) => b.over === currentOverNumber);

  const runRate =
    legalBalls > 0 ? Number((runs / (legalBalls / BALLS_PER_OVER)).toFixed(2)) : 0;

  const isChased = opts.innings === 2 && opts.target !== undefined && runs >= opts.target;
  const isInningsOver =
    wickets >= MAX_WICKETS || legalBalls >= MAX_OVERS * BALLS_PER_OVER || isChased;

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
    currentOverBalls,
    batters,
    bowlers,
    isInningsOver,
  };
}
