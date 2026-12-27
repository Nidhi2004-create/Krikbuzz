import type { CSSProperties } from 'react';
import type { BallEvent } from '../lib/scorecard';

interface GroundViewProps {
  ball: BallEvent | null;
  battingColor: string;
  bowlingColor: string;
}

const CX = 160;
const CY = 100;
const BOWLER_X = CX;
const BOWLER_Y = 128;
const STRIKER_X = CX;
const STRIKER_Y = 82;
const NON_STRIKER_Y = 118;

function clampToEllipse(x: number, y: number, rx: number, ry: number): { x: number; y: number } {
  const dx = (x - CX) / rx;
  const dy = (y - CY) / ry;
  const dist = Math.hypot(dx, dy);
  if (dist <= 1) return { x, y };
  return { x: CX + (x - CX) / dist, y: CY + (y - CY) / dist };
}

function resultHeadline(ball: BallEvent): { text: string; isWicket: boolean; signal?: string } {
  if (ball.isWicket) {
    const kind = ball.wicketKind ? ` (${ball.wicketKind})` : '';
    return { text: `OUT${kind}, ${ball.batter}`, isWicket: true };
  }
  if (ball.extras?.type === 'wd') {
    return { text: `WIDE, ${ball.bowler}`, isWicket: false, signal: 'WIDE' };
  }
  if (ball.extras?.type === 'nb') {
    return { text: `NO BALL, ${ball.bowler}`, isWicket: false, signal: 'NO BALL' };
  }
  if (ball.runs === 6) return { text: `SIX, ${ball.batter}`, isWicket: false };
  if (ball.runs === 4) return { text: `FOUR, ${ball.batter}`, isWicket: false };
  if (ball.runs === 0) return { text: `DOT, ${ball.batter}`, isWicket: false };
  return {
    text: `${ball.runs} RUN${ball.runs === 1 ? '' : 'S'}, ${ball.batter}`,
    isWicket: false,
  };
}

export function GroundView({ ball, battingColor, bowlingColor }: GroundViewProps) {
  if (!ball) {
    return (
      <section className="px-3 md:px-5 py-3 bg-[#FFFFFF] border-b border-[#17201C]/15">
        <div className="text-xs text-[#17201C]/70 text-center py-4">
          Waiting for the first delivery on the ground view.
        </div>
      </section>
    );
  }

  const angleDeg = ball.shotAngleDeg ?? ((ball.seq * 137) % 360);
  const rad = (angleDeg * Math.PI) / 180;
  const dirX = Math.cos(rad);
  const dirY = Math.sin(rad);

  const isWide = ball.extras?.type === 'wd';
  const isNoBall = ball.extras?.type === 'nb';
  const isFour = ball.runs === 4 && !ball.isWicket;
  const isSix = ball.runs === 6 && !ball.isWicket;
  const isRunning = !ball.isWicket && !isWide && !isFour && !isSix && ball.runs >= 1 && ball.runs <= 3;
  const isBowled = ball.isWicket && ball.wicketKind === 'bowled';
  const isCaught = ball.isWicket && ball.wicketKind === 'caught';
  const isRunOut = ball.isWicket && ball.wicketKind === 'run out';

  // Destination off the bat
  let endX = STRIKER_X;
  let endY = STRIKER_Y;

  if (isWide) {
    endX = STRIKER_X + (angleDeg % 2 === 0 ? 22 : -22);
    endY = 66;
  } else if (isNoBall) {
    const pt = clampToEllipse(STRIKER_X + dirX * 52, STRIKER_Y + dirY * 42, 128, 76);
    endX = pt.x;
    endY = pt.y;
  } else if (isBowled) {
    endX = STRIKER_X;
    endY = 77;
  } else if (ball.isWicket && ball.wicketKind === 'lbw') {
    endX = STRIKER_X + 2;
    endY = 81;
  } else if (isCaught) {
    const pt = clampToEllipse(STRIKER_X + dirX * 82, STRIKER_Y + dirY * 56, 118, 70);
    endX = pt.x;
    endY = pt.y;
  } else if (isRunOut) {
    endX = STRIKER_X;
    endY = 79;
  } else if (isSix) {
    // Past the boundary rope (ellipse 136x82)
    const pt = { x: CX + dirX * 145, y: CY + dirY * 87 };
    endX = pt.x;
    endY = pt.y;
  } else if (isFour) {
    // Exactly on the boundary rope
    endX = CX + dirX * 135;
    endY = CY + dirY * 81;
  } else if (ball.runs === 3) {
    const pt = clampToEllipse(STRIKER_X + dirX * 112, STRIKER_Y + dirY * 72, 126, 75);
    endX = pt.x;
    endY = pt.y;
  } else if (ball.runs === 2) {
    const pt = clampToEllipse(STRIKER_X + dirX * 84, STRIKER_Y + dirY * 56, 118, 70);
    endX = pt.x;
    endY = pt.y;
  } else if (ball.runs === 1) {
    const pt = clampToEllipse(STRIKER_X + dirX * 58, STRIKER_Y + dirY * 42, 108, 64);
    endX = pt.x;
    endY = pt.y;
  } else {
    // Dot ball: tapped gently near the pitch
    endX = STRIKER_X + dirX * 18;
    endY = STRIKER_Y + dirY * 14;
  }

  const midX = (STRIKER_X + endX) / 2;
  const midY = (STRIKER_Y + endY) / 2;

  const ballVars = {
    '--bx0': `${BOWLER_X}px`,
    '--by0': `${BOWLER_Y}px`,
    '--bx1': `${STRIKER_X}px`,
    '--by1': `${STRIKER_Y}px`,
    '--bxm': `${midX}px`,
    '--bym': `${midY - 12}px`,
    '--bx2': `${endX}px`,
    '--by2': `${endY}px`,
  } as CSSProperties;

  const strikerRunVars = {
    '--run-dy': `${NON_STRIKER_Y - STRIKER_Y}px`,
    '--run-end': `${ball.runs % 2 === 1 ? NON_STRIKER_Y - STRIKER_Y : 0}px`,
  } as CSSProperties;

  const nonStrikerRunVars = {
    '--run-dy': `${STRIKER_Y - NON_STRIKER_Y}px`,
    '--run-end': `${ball.runs % 2 === 1 ? STRIKER_Y - NON_STRIKER_Y : 0}px`,
  } as CSSProperties;

  const headline = resultHeadline(ball);

  return (
    <section
      className="px-3 md:px-5 py-2.5 md:py-3 bg-[#FFFFFF] border-b border-[#17201C]/15"
      aria-label="Top-down ground view"
    >
      <div className="flex items-baseline justify-between gap-2 mb-1.5">
        <span
          className={`font-score text-xl md:text-2xl font-bold leading-none ${
            headline.isWicket ? 'text-[#A3262A]' : 'text-[#17201C]'
          }`}
        >
          {headline.text}
        </span>
        <span className="text-[11px] font-semibold text-[#17201C]/60 tabular-nums shrink-0">
          {ball.over - 1}.{ball.ballInOver}
        </span>
      </div>

      <svg
        key={ball.seq}
        viewBox="0 0 320 200"
        className="w-full h-auto block border border-[#17201C]/20 bg-[#0F4C3A]"
        role="img"
        aria-label={`Ground view: ${headline.text}`}
      >
        {/* Subtle mown outfield rings */}
        <ellipse cx={CX} cy={CY} rx="148" ry="90" fill="#135A45" />
        <ellipse cx={CX} cy={CY} rx="112" ry="68" fill="#0F4C3A" />

        {/* Boundary rope */}
        <ellipse
          cx={CX}
          cy={CY}
          rx="136"
          ry="82"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2"
        />

        {/* 30-yard circle */}
        <ellipse
          cx={CX}
          cy={CY}
          rx="74"
          ry="46"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="1"
          strokeDasharray="4 4"
          opacity="0.7"
        />

        {/* Shot trail line */}
        {!isWide && (
          <line
            x1={STRIKER_X}
            y1={STRIKER_Y}
            x2={endX}
            y2={endY}
            stroke={ball.isWicket ? '#A3262A' : '#FFFFFF'}
            strokeWidth={isFour || isSix ? 2 : 1.5}
            strokeDasharray={isSix ? '3 3' : undefined}
            opacity="0.75"
          />
        )}

        {/* Pitch strip */}
        <rect
          x="151"
          y="74"
          width="18"
          height="52"
          fill="#EDEFEC"
          stroke="#17201C"
          strokeWidth="0.75"
        />
        {/* Creases */}
        <line x1="148" y1="81" x2="172" y2="81" stroke="#17201C" strokeWidth="1" />
        <line x1="148" y1="119" x2="172" y2="119" stroke="#17201C" strokeWidth="1" />

        {/* Top stumps (striker's end) */}
        <g>
          {[-3, 0, 3].map((dx, i) => (
            <line
              key={dx}
              x1={CX + dx}
              y1="78"
              x2={CX + dx}
              y2="75"
              stroke={isBowled || isRunOut ? '#A3262A' : '#17201C'}
              strokeWidth="1.5"
              className={isBowled || isRunOut ? 'gv-stump-hit' : undefined}
              style={
                isBowled || isRunOut
                  ? ({
                      '--stump-rot': `${(i - 1) * 32}deg`,
                      '--stump-dx': `${(i - 1) * 4}px`,
                    } as CSSProperties)
                  : undefined
              }
            />
          ))}
        </g>

        {/* Bottom stumps (bowler's end) */}
        <g>
          {[-3, 0, 3].map((dx) => (
            <line
              key={dx}
              x1={CX + dx}
              y1="122"
              x2={CX + dx}
              y2="125"
              stroke="#17201C"
              strokeWidth="1.5"
            />
          ))}
        </g>

        {/* Fielder dot when caught */}
        {isCaught && (
          <circle
            cx={endX}
            cy={endY}
            r="5"
            fill={bowlingColor}
            stroke="#FFFFFF"
            strokeWidth="1.25"
          />
        )}

        {/* Striker & Non-striker dots */}
        <circle
          cx={STRIKER_X}
          cy={STRIKER_Y}
          r="4.5"
          fill={battingColor}
          stroke="#FFFFFF"
          strokeWidth="1.25"
          className={isRunning || isRunOut ? 'gv-batter-run' : undefined}
          style={isRunning || isRunOut ? strikerRunVars : undefined}
        />
        <circle
          cx={STRIKER_X}
          cy={NON_STRIKER_Y}
          r="4.5"
          fill={battingColor}
          stroke="#FFFFFF"
          strokeWidth="1.25"
          className={isRunning || isRunOut ? 'gv-batter-run' : undefined}
          style={isRunning || isRunOut ? nonStrikerRunVars : undefined}
        />

        {/* Bowler dot */}
        <circle
          cx={BOWLER_X}
          cy={BOWLER_Y}
          r="4"
          fill={bowlingColor}
          stroke="#FFFFFF"
          strokeWidth="1.25"
        />

        {/* Animated ball (keyed on seq so only the latest ball animates) */}
        <g className={isSix ? 'gv-ball-anim gv-ball-six' : 'gv-ball-anim'} style={ballVars}>
          <circle
            cx="0"
            cy="0"
            r="3.8"
            fill={ball.isWicket ? '#A3262A' : '#FFFFFF'}
            stroke="#17201C"
            strokeWidth="0.9"
          />
        </g>

        {/* Wide / No-ball short signal label */}
        {headline.signal && (
          <g transform="translate(160, 48)">
            <rect
              x="-28"
              y="-10"
              width="56"
              height="18"
              fill="#FFFFFF"
              stroke="#17201C"
              strokeWidth="1.2"
            />
            <text
              x="0"
              y="3"
              textAnchor="middle"
              fill="#17201C"
              fontSize="10"
              fontWeight="700"
              fontFamily="Barlow Condensed, system-ui, sans-serif"
            >
              {headline.signal}
            </text>
          </g>
        )}
      </svg>
    </section>
  );
}
