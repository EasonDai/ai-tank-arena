import { createArenaRound } from "./engine.mjs?v=14";
import { ScriptBot } from "./script-bot.mjs?v=6";
import { cycleDetector } from "./league.mjs?v=3";

export async function duel(run, match, display, feed) {
  const { a, b, seed, size, powerups, permanentBullets } = match;
  const entries = [run.entries[a], run.entries[b]];
  const round = createArenaRound(entries.map(e => e.strategy), seed, 0, { size, powerups, permanentBullets, onEvent:feed?.onEvent });
  feed?.begin(round);
  const loop = cycleDetector(powerups,permanentBullets);
  const bots = run.bots;
  try {
    for (const [seat, entry] of entries.entries()) {
      if (!entry.source) continue;
      bots[seat] = new ScriptBot(entry, {map:round.map, seed});
      bots[seat].started.catch(() => {});
    }
    await Promise.all(bots.map(bot => bot?.started));
    feed?.start?.(round);
    let last = -Infinity;
    while (!round.done && !run.stopped) {
      if (run.paused) await new Promise(resolve => { run.resume = resolve; });
      if (run.stopped) return;
      const state = round.readState();
      if (loop(state)) return;
      if (performance.now() - last >= 350) {
        display(Math.floor(state.frame / 60));
        last = performance.now();
      }
      feed?.batch?.();
      const inputs = await Promise.all(entries.map((_, seat) =>
        bots[seat]?.decide({...state, me:state.tanks[seat], allies:[]})
      ));
      for (let i=0;i<4 && !round.done;i++) {
        round.advance(inputs);
        feed?.frame?.(round);
      }
      if (feed && !run.stopped) await feed.update(round,inputs);
      if (!bots.length && state.frame % 120 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }
    if (round.done) return {...match, frames:round.readState().frame,
      winner:round.winner === null ? null : [a,b][round.winner]};
  } finally {
    for (const bot of bots) bot?.dispose();
    bots.length = 0;
  }
}

