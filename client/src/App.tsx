import { useEffect, useMemo, useState } from 'react';
import { useMatchSocket } from './hooks/useMatchSocket';
import { PredictPanel } from './components/PredictPanel';
import { ChatPanel } from './components/ChatPanel';
import { AskPanel } from './components/AskPanel';
import { TeamsPanel } from './components/TeamsPanel';
import { GroundView } from './components/GroundView';
import { PlayerAvatar, TeamBadge } from './components/TeamBadge';
import {
  ResizeHandle,
  clampPanelWidths,
  LEFT_DEFAULT_WIDTH,
  RIGHT_DEFAULT_WIDTH,
  PANEL_MIN_WIDTH,
} from './components/ResizeHandle';
import type { AuthUser } from './components/AuthForm';
import {
  ballMark,
  defaultBallLine,
  deriveScorecard,
  type BallEvent,
} from './lib/scorecard';

type TabKey = 'Live' | 'Teams' | 'Predict' | 'Chat' | 'Ask';
type DesktopTabKey = 'Chat' | 'Predict' | 'Teams' | 'Ask';

function readStoredAuth(): { token: string | null; user: AuthUser | null } {
  try {
    const token = localStorage.getItem('kb_token');
    const rawUser = localStorage.getItem('kb_user');
    return { token, user: rawUser ? (JSON.parse(rawUser) as AuthUser) : null };
  } catch {
    return { token: null, user: null };
  }
}

function readStoredNumber(key: string, fallback: number): number {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? n : fallback;
  } catch {
    return fallback;
  }
}

function readStoredBool(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function OverStrip({ overNumber, balls }: { overNumber: number; balls: BallEvent[] }) {
  return (
    <section className="px-4 py-2 bg-[#EDEFEC] border-b border-[#17201C]/15">
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-xs font-semibold tabular-nums">Over {overNumber}</span>
        <span className="bg-[#E0A100] text-[#17201C] text-xs font-semibold px-2 py-0.5 tabular-nums">
          Over {overNumber + 1} open
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 min-h-[36px]">
        {balls.length === 0 ? (
          <span className="text-xs text-[#17201C]/70">Waiting for first ball of this over.</span>
        ) : (
          balls.map((b) => {
            const mark = ballMark(b);
            return (
              <div
                key={b.seq}
                className={`animate-ball-in w-9 h-9 flex items-center justify-center border border-[#17201C] font-score text-lg font-bold tabular-nums ${
                  mark.kind === 'wicket'
                    ? 'bg-[#A3262A] text-[#FFFFFF]'
                    : mark.kind === 'four' || mark.kind === 'six'
                    ? 'bg-[#0F4C3A] text-[#FFFFFF]'
                    : 'bg-[#FFFFFF] text-[#17201C]'
                }`}
                aria-label={`Ball ${b.over}.${b.ballInOver}: ${defaultBallLine(b)}`}
              >
                {mark.label}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}

function BallFeed({ balls }: { balls: BallEvent[] }) {
  const ordered = useMemo(() => [...balls].reverse(), [balls]);

  if (ordered.length === 0) {
    return (
      <div className="px-4 py-10 text-center text-sm text-[#17201C]/70">
        No deliveries yet. Waiting for the next ball.
      </div>
    );
  }

  return (
    <div className="divide-y divide-[#EDEFEC]">
      {ordered.map((ball) => {
        const mark = ballMark(ball);
        return (
          <article
            key={ball.seq}
            className="animate-ball-in px-4 md:px-6 py-3 md:py-3.5 flex gap-3.5 items-start bg-[#FFFFFF]"
          >
            <div className="w-12 shrink-0 pt-0.5">
              <div className="text-xs md:text-[13px] font-semibold tabular-nums text-[#17201C]/70">
                {ball.over - 1}.{ball.ballInOver}
              </div>
              <div
                className={`mt-1 w-8 h-8 flex items-center justify-center border border-[#17201C] font-score text-base font-bold tabular-nums ${
                  mark.kind === 'wicket'
                    ? 'bg-[#A3262A] text-[#FFFFFF]'
                    : mark.kind === 'four' || mark.kind === 'six'
                    ? 'bg-[#0F4C3A] text-[#FFFFFF]'
                    : 'bg-[#FFFFFF] text-[#17201C]'
                }`}
              >
                {mark.label}
              </div>
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs md:text-[13px] font-semibold text-[#17201C]">
                {ball.bowler} to {ball.batter}
              </div>
              <p className="text-sm md:text-[15px] leading-relaxed text-[#17201C]/90 mt-0.5">
                {defaultBallLine(ball)}
              </p>
            </div>
          </article>
        );
      })}
    </div>
  );
}

function StatusBanner({
  connectionState,
  lastSeq,
  errorMessage,
  onRetry,
}: {
  connectionState: string;
  lastSeq: number;
  errorMessage: string | null;
  onRetry: () => void;
}) {
  if (connectionState === 'reconnecting') {
    return (
      <div
        role="status"
        className="px-4 py-1.5 bg-[#E0A100] text-[#17201C] text-xs font-semibold border-b border-[#17201C]"
      >
        Reconnecting. Catching up from ball {lastSeq}.
      </div>
    );
  }
  if (connectionState === 'error') {
    return (
      <div
        role="alert"
        className="px-4 py-2 bg-[#A3262A] text-[#FFFFFF] text-xs font-semibold flex items-center justify-between gap-2 border-b border-[#17201C]"
      >
        <span>{errorMessage ?? 'Connection lost.'}</span>
        <button
          type="button"
          onClick={onRetry}
          className="px-3 py-1 bg-[#FFFFFF] text-[#17201C] border border-[#17201C] font-semibold min-h-[32px]"
        >
          Retry
        </button>
      </div>
    );
  }
  return null;
}

export default function App() {
  const [activeMatchId, setActiveMatchId] = useState('demo');
  const [activeTab, setActiveTab] = useState<TabKey>('Live');
  const [desktopTab, setDesktopTab] = useState<DesktopTabKey>('Chat');
  const [leftDesired, setLeftDesired] = useState<number>(() =>
    readStoredNumber('kb_left_width', LEFT_DEFAULT_WIDTH)
  );
  const [rightDesired, setRightDesired] = useState<number>(() =>
    readStoredNumber('kb_right_width', RIGHT_DEFAULT_WIDTH)
  );
  const [rightCollapsed, setRightCollapsed] = useState<boolean>(() =>
    readStoredBool('kb_right_collapsed')
  );
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const [auth, setAuth] = useState<{ token: string | null; user: AuthUser | null }>(() =>
    readStoredAuth()
  );

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('kb_left_width', String(leftDesired));
    } catch {
      // ignore storage quota errors
    }
  }, [leftDesired]);

  useEffect(() => {
    try {
      localStorage.setItem('kb_right_width', String(rightDesired));
    } catch {
      // ignore storage quota errors
    }
  }, [rightDesired]);

  useEffect(() => {
    try {
      localStorage.setItem('kb_right_collapsed', rightCollapsed ? '1' : '0');
    } catch {
      // ignore storage quota errors
    }
  }, [rightCollapsed]);

  const panelSizes = clampPanelWidths(leftDesired, rightDesired, viewportWidth, rightCollapsed);
  const isDesktop = viewportWidth >= 768;
  const isRightWide = panelSizes.right > 420;
  const {
    matches,
    match,
    balls,
    chatMessages,
    lastSeq,
    connectionState,
    errorMessage,
    announcement,
    retryNow,
  } = useMatchSocket(activeMatchId);

  function handleAuth(token: string, user: AuthUser) {
    localStorage.setItem('kb_token', token);
    localStorage.setItem('kb_user', JSON.stringify(user));
    setAuth({ token, user });
  }

  function handleSignOut() {
    localStorage.removeItem('kb_token');
    localStorage.removeItem('kb_user');
    setAuth({ token: null, user: null });
  }

  const latestBall = balls.length > 0 ? balls[balls.length - 1] : null;
  const activeCycle = latestBall?.cycle ?? match?.cycle ?? 1;
  const activeInnings: 1 | 2 = latestBall?.innings ?? match?.currentInnings ?? 1;
  const teamDetails = match?.teamDetails ?? [];
  const team1 = teamDetails[0] ?? {
    shortCode: match?.teams[0] ?? 'T1',
    name: match?.teams[0] ?? 'Team 1',
    color: '#0F4C3A',
    players: [],
  };
  const team2 = teamDetails[1] ?? {
    shortCode: match?.teams[1] ?? 'T2',
    name: match?.teams[1] ?? 'Team 2',
    color: '#17201C',
    players: [],
  };

  const battingTeam = activeInnings === 1 ? team1 : team2;
  const bowlingTeam = activeInnings === 1 ? team2 : team1;

  const scorecard = useMemo(
    () =>
      deriveScorecard(balls, {
        cycle: activeCycle,
        innings: activeInnings,
        battingTeam: battingTeam.shortCode,
        bowlingTeam: bowlingTeam.shortCode,
        target: activeInnings === 2 ? match?.target : undefined,
      }),
    [balls, activeCycle, activeInnings, battingTeam.shortCode, bowlingTeam.shortCode, match?.target]
  );

  // Also derive innings 1 score for the compact header comparison during innings 2
  const firstInningsSummary = useMemo(
    () =>
      deriveScorecard(balls, {
        cycle: activeCycle,
        innings: 1,
        battingTeam: team1.shortCode,
        bowlingTeam: team2.shortCode,
      }),
    [balls, activeCycle, team1.shortCode, team2.shortCode]
  );

  const strikerStat = scorecard.striker ? scorecard.batters[scorecard.striker] : null;
  const nonStrikerStat = scorecard.nonStriker ? scorecard.batters[scorecard.nonStriker] : null;
  const bowlerStat = scorecard.bowler ? scorecard.bowlers[scorecard.bowler] : null;

  const team1ScoreLabel =
    activeInnings === 1
      ? `${scorecard.runs}/${scorecard.wickets} (${scorecard.overs})`
      : `${firstInningsSummary.runs}/${firstInningsSummary.wickets} (${firstInningsSummary.overs})`;
  const team2ScoreLabel =
    activeInnings === 2
      ? `${scorecard.runs}/${scorecard.wickets} (${scorecard.overs})`
      : 'Yet to bat';

  const ScorecardPanel = (
    <div className="flex flex-col bg-[#FFFFFF]">
      {/* Compact Pinned Ground Scoreboard Header */}
      <header className="sticky top-0 z-20 bg-[#0F4C3A] text-[#FFFFFF] px-3 md:px-5 py-2 md:py-4 border-b-2 border-[#17201C]">
        <div className="flex items-start justify-between gap-2 text-[11px] md:text-xs font-medium opacity-95">
          <div className="min-w-0">
            <div className="font-semibold truncate md:whitespace-normal">
              {match?.title ?? 'Live Match'}
            </div>
            {match?.venue && (
              <div className="text-[10px] md:text-xs opacity-85 truncate md:whitespace-normal">
                {match.venue}
              </div>
            )}
          </div>
          {match?.status !== 'completed' && (
            <span className="shrink-0 px-2 py-0.5 bg-[#FFFFFF] text-[#0F4C3A] font-bold text-[10px] md:text-[11px] tracking-wide leading-tight">
              LIVE
            </span>
          )}
        </div>

        {/* Both teams with original SVG badges, full names, and scores */}
        <div className="mt-2 md:mt-3.5 space-y-1.5 md:space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <TeamBadge shortCode={team1.shortCode} color={team1.color} size={28} />
              <span className="text-xs md:text-[15px] font-semibold truncate">{team1.name}</span>
            </div>
            <span
              className={`font-score leading-none tabular-nums shrink-0 ${
                activeInnings === 1 ? 'text-2xl md:text-4xl font-bold' : 'text-base md:text-xl opacity-90'
              }`}
            >
              {team1ScoreLabel}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <TeamBadge shortCode={team2.shortCode} color={team2.color} size={28} />
              <span className="text-xs md:text-[15px] font-semibold truncate">{team2.name}</span>
            </div>
            <span
              className={`font-score leading-none tabular-nums shrink-0 ${
                activeInnings === 2 ? 'text-2xl md:text-4xl font-bold' : 'text-xs md:text-sm opacity-85'
              }`}
            >
              {team2ScoreLabel}
            </span>
          </div>
        </div>

        <div className="mt-1.5 md:mt-3.5 md:pt-2.5 md:border-t md:border-[#FFFFFF]/20 flex items-center justify-between text-[11px] md:text-xs opacity-95 gap-2">
          <span className="truncate md:whitespace-normal">{match?.toss ?? ''}</span>
          <span className="tabular-nums shrink-0 font-semibold">
            CRR {scorecard.runRate.toFixed(2)}
          </span>
        </div>
      </header>

      <StatusBanner
        connectionState={connectionState}
        lastSeq={lastSeq}
        errorMessage={errorMessage}
        onRetry={retryNow}
      />

      {matches.length > 1 && (
        <div className="px-3 py-1.5 bg-[#EDEFEC] border-b border-[#17201C]/15 flex gap-2 overflow-x-auto">
          {matches.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setActiveMatchId(m.id)}
              className={`px-2.5 py-1 text-xs font-semibold border border-[#17201C] min-h-[32px] whitespace-nowrap ${
                m.id === activeMatchId
                  ? 'bg-[#0F4C3A] text-[#FFFFFF]'
                  : 'bg-[#FFFFFF] text-[#17201C]'
              }`}
            >
              {m.teams[0]} v {m.teams[1]}
            </button>
          ))}
        </div>
      )}

      {/* Current Batters & Bowler with round initials avatars */}
      <section className="px-3 md:px-5 py-2 md:py-3.5 bg-[#FFFFFF] border-b border-[#17201C]/15 text-xs md:text-sm">
        {connectionState === 'loading' && balls.length === 0 ? (
          <div className="text-xs text-[#17201C]/70 py-1">Loading live scorecard...</div>
        ) : (
          <div className="space-y-2 md:space-y-2.5">
            <div className="hidden md:flex justify-between items-center text-[11px] font-semibold text-[#17201C]/60 pb-1 border-b border-[#EDEFEC]">
              <span>Batters</span>
              <span>R (B)</span>
            </div>

            <div className="flex justify-between items-center gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <PlayerAvatar
                  name={strikerStat?.name ?? 'TBD'}
                  color={battingTeam.color}
                  size={28}
                />
                <span className="font-semibold truncate text-sm md:text-[15px]">
                  {strikerStat ? `${strikerStat.name} *` : 'Waiting for striker'}
                </span>
              </div>
              <span className="tabular-nums font-semibold shrink-0 text-sm md:text-[15px]">
                {strikerStat ? `${strikerStat.runs} (${strikerStat.balls})` : '0 (0)'}
              </span>
            </div>

            <div className="flex justify-between items-center gap-2 text-[#17201C]/85">
              <div className="flex items-center gap-2.5 min-w-0">
                <PlayerAvatar
                  name={nonStrikerStat?.name ?? 'TBD'}
                  color={battingTeam.color}
                  size={28}
                />
                <span className="truncate text-sm md:text-[15px]">
                  {nonStrikerStat ? nonStrikerStat.name : '—'}
                </span>
              </div>
              <span className="tabular-nums shrink-0 text-sm md:text-[15px]">
                {nonStrikerStat ? `${nonStrikerStat.runs} (${nonStrikerStat.balls})` : ''}
              </span>
            </div>

            <div className="pt-2 md:pt-2.5 border-t border-[#EDEFEC]">
              <div className="hidden md:flex justify-between items-center text-[11px] font-semibold text-[#17201C]/60 pb-1.5">
                <span>Bowler</span>
                <span>O-R-W</span>
              </div>
              <div className="flex justify-between items-center gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <PlayerAvatar
                    name={bowlerStat?.name ?? 'TBD'}
                    color={bowlingTeam.color}
                    size={26}
                  />
                  <span className="font-medium truncate text-xs md:text-[15px]">
                    {bowlerStat ? bowlerStat.name : '—'}
                  </span>
                </div>
                <span className="tabular-nums shrink-0 text-xs md:text-[15px] font-medium">
                  {bowlerStat
                    ? `${bowlerStat.overs}-${bowlerStat.runsConceded}-${bowlerStat.wickets}`
                    : '0.0-0-0'}
                </span>
              </div>
            </div>
          </div>
        )}
      </section>

      <div className="hidden md:flex items-center justify-between px-5 py-3 text-xs text-[#17201C]/70 border-b border-[#EDEFEC] tabular-nums">
        <span>Innings {activeInnings} · Cycle {activeCycle}</span>
        <span>Ball #{lastSeq}</span>
      </div>

      {/* Top-down SVG Ground View (desktop left column below scoreboard) */}
      <div className="hidden md:block">
        <GroundView
          ball={latestBall}
          battingColor={battingTeam.color}
          bowlingColor={bowlingTeam.color}
        />
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#EDEFEC] font-sans text-[#17201C]">
      {/* Polite live region for wickets and completed overs only */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {/* Mobile: 390px single-column; Desktop: resizable 3-column ground scoreboard */}
      <div className="mx-auto max-w-[390px] md:max-w-none min-h-screen md:h-screen bg-[#FFFFFF] flex flex-col md:flex-row border-x md:border-x-0 border-[#17201C]/15 md:overflow-hidden">
        {/* Left Column (Desktop) / Top Header (Mobile) */}
        <aside
          style={isDesktop ? { width: `${panelSizes.left}px` } : undefined}
          className="md:shrink-0 md:overflow-y-auto bg-[#FFFFFF]"
        >
          {ScorecardPanel}
        </aside>

        {/* Left Draggable Divider (Desktop only) */}
        {isDesktop && (
          <ResizeHandle
            side="left"
            label="Resize scorecard panel"
            value={panelSizes.left}
            min={PANEL_MIN_WIDTH}
            max={panelSizes.maxPanel}
            onResize={(next) => {
              const clamped = clampPanelWidths(next, rightDesired, viewportWidth, rightCollapsed);
              setLeftDesired(clamped.left);
            }}
            onReset={() => setLeftDesired(LEFT_DEFAULT_WIDTH)}
          />
        )}

        {/* Centre Column: Over Strip + Ruled Ball Feed (never below 360px on desktop) */}
        <main className="flex-1 flex flex-col min-w-0 md:min-w-[360px] md:overflow-hidden">
          {activeTab === 'Live' ? (
            <div className="flex-1 flex flex-col md:overflow-y-auto">
              <OverStrip
                overNumber={scorecard.currentOverNumber}
                balls={scorecard.currentOverBalls}
              />
              {/* Top-down SVG Ground View on mobile (below score & over strip) */}
              <div className="md:hidden">
                <GroundView
                  ball={latestBall}
                  battingColor={battingTeam.color}
                  bowlingColor={bowlingTeam.color}
                />
              </div>
              <BallFeed balls={balls} />
            </div>
          ) : activeTab === 'Teams' ? (
            <div className="flex-1 px-4 py-4 md:hidden overflow-y-auto">
              <TeamsPanel teamDetails={teamDetails} scorecard={scorecard} />
            </div>
          ) : activeTab === 'Predict' ? (
            <div className="flex-1 px-4 py-4 md:hidden overflow-y-auto">
              <PredictPanel
                matchId={activeMatchId}
                innings={activeInnings}
                currentOver={scorecard.currentOverNumber}
                hasBallsInInnings={scorecard.legalBalls > 0 || scorecard.currentOverBalls.length > 0}
                token={auth.token}
                user={auth.user}
                onAuth={handleAuth}
                onSignOut={handleSignOut}
              />
            </div>
          ) : activeTab === 'Chat' ? (
            <div className="flex-1 px-4 py-4 md:hidden flex flex-col">
              <ChatPanel
                matchId={activeMatchId}
                messages={chatMessages}
                token={auth.token}
                user={auth.user}
                onAuth={handleAuth}
              />
            </div>
          ) : (
            <div className="flex-1 px-4 py-4 md:hidden overflow-y-auto">
              <AskPanel matchId={activeMatchId} />
            </div>
          )}
        </main>

        {/* Right Draggable Divider (Desktop only, when expanded) */}
        {isDesktop && !rightCollapsed && (
          <ResizeHandle
            side="right"
            label="Resize right panel"
            value={panelSizes.right}
            min={PANEL_MIN_WIDTH}
            max={panelSizes.maxPanel}
            onResize={(next) => {
              const clamped = clampPanelWidths(leftDesired, next, viewportWidth, false);
              setRightDesired(clamped.right);
            }}
            onReset={() => setRightDesired(RIGHT_DEFAULT_WIDTH)}
          />
        )}

        {/* Right Column (Desktop only, stays mounted when collapsed to preserve state/scroll) */}
        <aside
          style={isDesktop ? { width: `${panelSizes.right}px` } : undefined}
          className="hidden md:flex flex-col shrink-0 bg-[#FFFFFF] overflow-hidden border-l border-[#17201C]/15"
        >
          {/* Slim Collapsed Strip */}
          {rightCollapsed && (
            <div className="flex flex-col items-center h-full py-2 px-1 gap-2 bg-[#FFFFFF]">
              <button
                type="button"
                onClick={() => setRightCollapsed(false)}
                aria-label="Expand right panel"
                title="Expand panel"
                className="w-10 min-h-[36px] border border-[#17201C] bg-[#EDEFEC] text-[#17201C] text-xs font-bold focus-visible:outline-2 focus-visible:outline-[#0F4C3A]"
              >
                &laquo;
              </button>

              <span
                className="w-full py-1 px-0.5 bg-[#E0A100] text-[#17201C] text-[10px] font-bold text-center leading-tight tabular-nums border border-[#17201C]"
                title={`Over ${scorecard.currentOverNumber + 1} open for prediction`}
              >
                Ov {scorecard.currentOverNumber + 1} open
              </span>

              <div className="flex flex-col gap-1.5 w-full mt-1">
                {(['Chat', 'Predict', 'Ask'] as DesktopTabKey[]).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => {
                      setDesktopTab(tab);
                      setRightCollapsed(false);
                    }}
                    className={`w-full min-h-[40px] px-0.5 text-[10px] font-bold border border-[#17201C]/30 focus-visible:outline-2 focus-visible:outline-[#0F4C3A] ${
                      desktopTab === tab
                        ? 'bg-[#0F4C3A] text-[#FFFFFF]'
                        : 'bg-[#FFFFFF] text-[#17201C]'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Expanded Right Panel (kept mounted via hidden/flex so input, selection & scroll persist) */}
          <div className={rightCollapsed ? 'hidden' : 'flex flex-col h-full overflow-hidden'}>
            <div className="flex border-b border-[#17201C]/15 shrink-0">
              <div className="grid grid-cols-4 flex-1">
                {(['Chat', 'Teams', 'Predict', 'Ask'] as DesktopTabKey[]).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setDesktopTab(tab)}
                    className={`min-h-[48px] font-score text-lg font-bold border-r border-[#17201C]/15 tracking-wide ${
                      desktopTab === tab
                        ? 'bg-[#0F4C3A] text-[#FFFFFF]'
                        : 'bg-[#FFFFFF] text-[#17201C]'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setRightCollapsed(true)}
                aria-label="Collapse right panel"
                title="Collapse panel"
                className="w-10 min-h-[48px] bg-[#EDEFEC] text-[#17201C] text-xs font-bold shrink-0 focus-visible:outline-2 focus-visible:outline-[#0F4C3A]"
              >
                &raquo;
              </button>
            </div>

            <div className="p-5 flex-1 overflow-hidden flex flex-col">
              <div className={desktopTab === 'Chat' ? 'flex-1 overflow-hidden flex flex-col' : 'hidden'}>
                <ChatPanel
                  matchId={activeMatchId}
                  messages={chatMessages}
                  token={auth.token}
                  user={auth.user}
                  onAuth={handleAuth}
                  isWide={isRightWide}
                />
              </div>
              <div className={desktopTab === 'Teams' ? 'flex-1 overflow-y-auto' : 'hidden'}>
                <TeamsPanel teamDetails={teamDetails} scorecard={scorecard} />
              </div>
              <div className={desktopTab === 'Predict' ? 'flex-1 overflow-y-auto' : 'hidden'}>
                <PredictPanel
                  matchId={activeMatchId}
                  innings={activeInnings}
                  currentOver={scorecard.currentOverNumber}
                  hasBallsInInnings={scorecard.legalBalls > 0 || scorecard.currentOverBalls.length > 0}
                  token={auth.token}
                  user={auth.user}
                  onAuth={handleAuth}
                  onSignOut={handleSignOut}
                  isWide={isRightWide}
                />
              </div>
              <div className={desktopTab === 'Ask' ? 'flex-1 overflow-y-auto' : 'hidden'}>
                <AskPanel matchId={activeMatchId} />
              </div>
            </div>
          </div>
        </aside>

        {/* Mobile Bottom Tabs */}
        <nav
          aria-label="Primary navigation"
          className="md:hidden sticky bottom-0 z-20 bg-[#FFFFFF] border-t-2 border-[#17201C] grid grid-cols-5"
        >
          {(['Live', 'Teams', 'Predict', 'Chat', 'Ask'] as TabKey[]).map((tab) => {
            const active = tab === activeTab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`min-h-[44px] text-xs font-semibold border-r last:border-r-0 border-[#17201C]/15 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#17201C] ${
                  active ? 'bg-[#0F4C3A] text-[#FFFFFF]' : 'bg-[#FFFFFF] text-[#17201C]'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                {tab}
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
