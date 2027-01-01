import { memo, useState } from 'react';
import { getRacerMeta } from '../scene/driftVehicles';
import { MAX_PLAYER_NAME_LENGTH, sanitizePlayerName } from '../ui/driverRoster';
import type { RankedSeasonRow } from '../ui/seasonStandings';

interface RankingsScreenProps {
  rows: RankedSeasonRow[];
  playerName: string;
  onPlayerNameChange: (name: string) => void;
  onBack: () => void;
}

export const RankingsScreen = memo(function RankingsScreen({
  rows,
  playerName,
  onPlayerNameChange,
  onBack,
}: RankingsScreenProps) {
  const [draftName, setDraftName] = useState(playerName);

  const commitName = () => {
    const next = sanitizePlayerName(draftName);
    setDraftName(next);
    if (next !== playerName) onPlayerNameChange(next);
  };

  return (
    <div className="menu-stage fixed inset-0 z-[45] flex flex-col overflow-hidden px-4 py-4 sm:px-8 sm:py-7 [@media(max-height:460px)]:px-3 [@media(max-height:460px)]:py-2">
      <div className="flex shrink-0 items-start justify-between gap-3">
        <div>
          <p className="font-display text-xs font-semibold uppercase tracking-[0.28em] text-cyan-300">
            Season
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-wide text-white sm:mt-2 sm:text-4xl [@media(max-height:460px)]:mt-0 [@media(max-height:460px)]:text-xl">
            Rankings
          </h1>
          <p className="mt-1 text-sm text-slate-300 [@media(max-height:460px)]:hidden">All 8 drivers score points after every finished race.</p>
        </div>
        <button
          type="button"
          onClick={() => {
            commitName();
            onBack();
          }}
          className="rounded-xl border border-white/16 bg-white/8 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-white/14"
        >
          Back
        </button>
      </div>

      <label className="mt-4 flex max-w-sm shrink-0 flex-col gap-1.5 [@media(max-height:460px)]:mt-2 [@media(max-height:460px)]:max-w-xs [@media(max-height:460px)]:flex-row [@media(max-height:460px)]:items-center [@media(max-height:460px)]:gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-300 [@media(max-height:460px)]:shrink-0">Your name</span>
        <input
          value={draftName}
          maxLength={MAX_PLAYER_NAME_LENGTH}
          onChange={(event) => setDraftName(event.target.value)}
          onBlur={commitName}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commitName();
              event.currentTarget.blur();
            }
          }}
          className="h-11 rounded-xl border border-white/16 bg-white/8 px-3 text-sm text-white outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 [@media(max-height:460px)]:h-8 [@media(max-height:460px)]:min-w-0 [@media(max-height:460px)]:flex-1"
          aria-label="Your driver name"
        />
      </label>

      <div className="mt-4 min-h-0 flex-1 overflow-y-auto rounded-2xl border border-white/12 bg-[#0b1224]/55 p-2 sm:p-3 [@media(max-height:460px)]:mt-2">
        <div className="mb-1 hidden grid-cols-[2.5rem_minmax(0,1.4fr)_minmax(0,1fr)_3.2rem_3rem_3.2rem] gap-2 px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400 sm:grid">
          <span>#</span>
          <span>Driver</span>
          <span>Car</span>
          <span className="text-right">Pts</span>
          <span className="text-right">Wins</span>
          <span className="text-right">Races</span>
        </div>
        <div className="flex flex-col gap-1">
          {rows.map((row) => {
            const paintHex = row.vehicleId
              ? `#${getRacerMeta(row.vehicleId).primaryColor.toString(16).padStart(6, '0')}`
              : null;
            return (
              <div
                key={row.racerId}
                className={`grid grid-cols-[2.2rem_minmax(0,1fr)_auto] items-center gap-2 rounded-xl border px-3 py-2 text-xs sm:grid-cols-[2.5rem_minmax(0,1.4fr)_minmax(0,1fr)_3.2rem_3rem_3.2rem] [@media(max-height:460px)]:py-1 ${
                  row.isPlayer
                    ? 'border-cyan-300/65 bg-cyan-400/15 font-semibold text-white'
                    : 'border-white/8 bg-white/[0.03] text-slate-200'
                }`}
              >
                <span className="font-display font-bold text-amber-300">{row.rank}</span>
                <span className="truncate">{row.driverName}</span>
                <span className="hidden items-center gap-2 truncate text-slate-300 sm:flex">
                  {paintHex ? (
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-sm border border-white/25"
                      style={{ backgroundColor: paintHex }}
                      aria-hidden="true"
                    />
                  ) : null}
                  <span className="truncate">{row.vehicleName}</span>
                </span>
                <span className="font-mono-tabular text-right text-cyan-200 sm:hidden">
                  {row.points} pts
                </span>
                <span className="hidden font-mono-tabular text-right sm:block">{row.points}</span>
                <span className="hidden font-mono-tabular text-right sm:block">{row.wins}</span>
                <span className="hidden font-mono-tabular text-right sm:block">{row.races}</span>
                <span className="col-span-3 flex items-center gap-1.5 truncate text-[11px] text-slate-400 sm:hidden">
                  {paintHex ? (
                    <span
                      className="h-2 w-2 shrink-0 rounded-sm border border-white/25"
                      style={{ backgroundColor: paintHex }}
                      aria-hidden="true"
                    />
                  ) : null}
                  <span className="truncate">
                    {row.vehicleName} · {row.wins} wins · {row.races} races
                  </span>
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
});
