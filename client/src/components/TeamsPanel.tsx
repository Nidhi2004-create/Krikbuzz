import type { Scorecard, TeamInfo } from '../lib/scorecard';
import { PlayerAvatar, TeamBadge } from './TeamBadge';

interface TeamsPanelProps {
  teamDetails: TeamInfo[];
  scorecard: Scorecard;
}

export function TeamsPanel({ teamDetails, scorecard }: TeamsPanelProps) {
  if (teamDetails.length === 0) {
    return (
      <p className="text-xs text-[#17201C]/70 py-4">
        Squad information is not available for this match yet.
      </p>
    );
  }

  return (
    <div className="space-y-5">
      {teamDetails.map((team) => {
        const isBattingTeam = team.shortCode === scorecard.battingTeam;
        return (
          <section key={team.shortCode} className="border border-[#17201C]/15 bg-[#FFFFFF]">
            <header className="px-3 py-2 bg-[#EDEFEC] border-b border-[#17201C]/15 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <TeamBadge shortCode={team.shortCode} color={team.color} size={28} />
                <span className="font-score text-lg font-bold truncate">{team.name}</span>
              </div>
              <span className="text-xs font-semibold text-[#17201C]/75 shrink-0">
                {isBattingTeam ? 'Batting' : 'Bowling'}
              </span>
            </header>

            <ul className="divide-y divide-[#EDEFEC]">
              {team.players.map((player) => {
                const batStat = scorecard.batters[player.name];
                const isStriker = isBattingTeam && scorecard.striker === player.name;
                const isNonStriker = isBattingTeam && scorecard.nonStriker === player.name;
                const isBatting = isStriker || isNonStriker;
                const isOut = isBattingTeam && Boolean(batStat?.out);
                const isBowling = !isBattingTeam && scorecard.bowler === player.name;

                const tag = [
                  player.isCaptain ? '(C)' : '',
                  player.isWicketkeeper ? '(WK)' : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                return (
                  <li
                    key={player.name}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-sm"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <PlayerAvatar name={player.name} color={team.color} size={28} />
                      <div className="min-w-0">
                        <div className="font-semibold truncate">
                          {player.name}{' '}
                          {tag && (
                            <span className="text-xs font-semibold text-[#17201C]/70">
                              {tag}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#17201C]/65 capitalize">
                          {player.role}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 flex items-center gap-1.5">
                      {isBatting && !isOut && (
                        <span className="px-1.5 py-0.5 text-xs font-semibold bg-[#0F4C3A] text-[#FFFFFF]">
                          {isStriker ? 'Batting *' : 'Batting'}
                        </span>
                      )}
                      {isBowling && (
                        <span className="px-1.5 py-0.5 text-xs font-semibold bg-[#0F4C3A] text-[#FFFFFF]">
                          Bowling
                        </span>
                      )}
                      {isOut && (
                        <span className="px-1.5 py-0.5 text-xs font-semibold bg-[#A3262A] text-[#FFFFFF]">
                          Out
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
