import { useEffect, useState, useCallback } from 'react';
import { MAX_OVERS } from '../lib/scorecard';
import { AuthForm, type AuthUser } from './AuthForm';

type Bucket = '0-5' | '6-10' | '11+';

interface LeaderboardRow {
  rank: number;
  userId: string;
  name: string;
  points: number;
  predictionsCount: number;
}

interface PredictPanelProps {
  matchId: string;
  innings: 1 | 2;
  currentOver: number;
  hasBallsInInnings: boolean;
  token: string | null;
  user: AuthUser | null;
  onAuth: (token: string, user: AuthUser) => void;
  onSignOut: () => void;
  isWide?: boolean;
}

export function PredictPanel({
  matchId,
  innings,
  currentOver,
  hasBallsInInnings,
  token,
  user,
  onAuth,
  onSignOut,
  isWide = false,
}: PredictPanelProps) {
  const [selectedBucket, setSelectedBucket] = useState<Bucket>('6-10');
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([]);

  // Mirror server transition rule for display (server remains source of truth)
  let targetInnings: 1 | 2 = innings;
  let targetOver = currentOver + 1;
  if (!hasBallsInInnings) {
    targetInnings = innings;
    targetOver = 1;
  } else if (currentOver >= MAX_OVERS) {
    targetInnings = innings === 1 ? 2 : 1;
    targetOver = 1;
  }

  const loadLeaderboard = useCallback(async () => {
    try {
      const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`);
      if (!res.ok) return;
      const data = (await res.json()) as { leaderboard: LeaderboardRow[] };
      setLeaderboard(data.leaderboard);
    } catch {
      // ignore transient network error
    }
  }, [matchId]);

  useEffect(() => {
    void loadLeaderboard();
    const id = window.setInterval(loadLeaderboard, 10_000);
    return () => window.clearInterval(id);
  }, [loadLeaderboard]);

  async function submitPrediction() {
    if (!token) return;
    setSubmitting(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          innings: targetInnings,
          over: targetOver,
          bucket: selectedBucket,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg({ kind: 'err', text: data?.error ?? 'Could not save prediction.' });
        return;
      }
      setStatusMsg({
        kind: 'ok',
        text: `Saved ${selectedBucket} runs for Over ${data.prediction.over} (Innings ${data.prediction.innings}).`,
      });
      void loadLeaderboard();
    } catch {
      setStatusMsg({ kind: 'err', text: 'Unable to reach server.' });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="border-b border-[#17201C]/15 pb-3">
        <div className="flex items-center justify-between mb-2">
          <span className="bg-[#E0A100] text-[#17201C] text-xs font-bold px-2 py-0.5 tabular-nums">
            Predict Innings {targetInnings}, Over {targetOver}
          </span>
          {user && (
            <button
              type="button"
              onClick={onSignOut}
              className="text-xs underline text-[#17201C]/80 min-h-[32px]"
            >
              Sign out
            </button>
          )}
        </div>

        <p className="text-xs text-[#17201C]/75 mb-3">
          Total runs in the over including extras. 10 pts exact, 3 pts adjacent.
        </p>

        {!user ? (
          <AuthForm onAuth={onAuth} />
        ) : (
          <div className="space-y-2.5">
            <div className="grid grid-cols-3 gap-2">
              {(['0-5', '6-10', '11+'] as Bucket[]).map((bucket) => {
                const active = selectedBucket === bucket;
                return (
                  <button
                    key={bucket}
                    type="button"
                    onClick={() => setSelectedBucket(bucket)}
                    className={`min-h-[44px] border border-[#17201C] font-score text-lg font-bold tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#17201C] ${
                      active
                        ? 'bg-[#E0A100] text-[#17201C]'
                        : 'bg-[#FFFFFF] text-[#17201C]'
                    }`}
                  >
                    {bucket}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={submitPrediction}
              className="w-full min-h-[44px] bg-[#0F4C3A] text-[#FFFFFF] text-sm font-semibold border border-[#17201C] disabled:opacity-60"
            >
              {submitting ? 'Submitting...' : `Lock in ${selectedBucket} for Over ${targetOver}`}
            </button>

            {statusMsg && (
              <p
                role={statusMsg.kind === 'err' ? 'alert' : 'status'}
                className={`text-xs font-semibold ${
                  statusMsg.kind === 'err' ? 'text-[#A3262A]' : 'text-[#0F4C3A]'
                }`}
              >
                {statusMsg.text}
              </p>
            )}
          </div>
        )}
      </div>

      <div>
        <h3 className="font-score text-lg font-bold mb-2">Leaderboard</h3>
        {leaderboard.length === 0 ? (
          <p className="text-xs text-[#17201C]/70">No predictions scored yet.</p>
        ) : isWide ? (
          <table className="w-full text-sm border border-[#17201C]/15 bg-[#FFFFFF] border-collapse">
            <thead>
              <tr className="bg-[#EDEFEC] text-xs font-semibold text-[#17201C]/80 border-b border-[#17201C]/15">
                <th className="py-2 px-3 text-left w-10">#</th>
                <th className="py-2 px-3 text-left">Fan</th>
                <th className="py-2 px-3 text-right">Picks</th>
                <th className="py-2 px-3 text-right">Points</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDEFEC]">
              {leaderboard.map((row) => (
                <tr key={row.userId}>
                  <td className="py-2 px-3 font-score font-bold tabular-nums text-[#17201C]/70">
                    {row.rank}
                  </td>
                  <td className="py-2 px-3 font-medium truncate max-w-[160px]">{row.name}</td>
                  <td className="py-2 px-3 text-right tabular-nums text-[#17201C]/75">
                    {row.predictionsCount}
                  </td>
                  <td className="py-2 px-3 text-right font-score text-lg font-bold tabular-nums">
                    {row.points}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <ol className="divide-y divide-[#EDEFEC] border border-[#17201C]/15">
            {leaderboard.map((row) => (
              <li
                key={row.userId}
                className="px-3 py-2 flex items-center justify-between text-sm bg-[#FFFFFF]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-5 font-score font-bold tabular-nums text-[#17201C]/70">
                    {row.rank}.
                  </span>
                  <span className="truncate font-medium">{row.name}</span>
                </div>
                <span className="font-score text-lg font-bold tabular-nums">
                  {row.points} pts
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
