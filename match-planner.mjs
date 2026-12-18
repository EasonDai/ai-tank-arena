import { CW, CH, makeMaze } from "./maze-generator.mjs?v=6";

function randomSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

export function createMatchPlanner(nextSeed = randomSeed) {
  const usedLayouts = new Set();
  const usedSeeds = new Set();
  const lastStarts = new WeakMap();
  let lastLayout;

  return {
    prepare(entries, size) {
      const count = entries.length;
      let olderLayout;
      for (let attempt = 0; attempt < 128; attempt++) {
        const seed = nextSeed();
        if (usedSeeds.has(seed)) continue;
        const maze = makeMaze(seed, count, size);
        const layout = JSON.stringify(maze.walls.map(wall => wall.join(",")).sort());
        if (layout === lastLayout) continue;
        const seenLayout = usedLayouts.has(layout);
        if (seenLayout && olderLayout) continue;
        const startingCells = maze.starts.map(({ x, y }) => `${Math.floor(x / CW)},${Math.floor(y / CH)}`);
        const offset = (seed >>> 16) % count;
        for (let turn = 0; turn < count; turn++) {
          const rotation = (offset + turn) % count;
          if (entries.every((entry, seat) => lastStarts.get(entry) !== startingCells[(seat + rotation) % count])) {
            const match = { seed, layout, rotation, size, cells: entries.map((_, seat) => startingCells[(seat + rotation) % count]) };
            if (!seenLayout) return match;
            olderLayout = match;
            break;
          }
        }
      }
      if (olderLayout) return olderLayout;
      throw new Error("这一局没有找到与上一局不同的地图和出生格。请再点一次开始对战。");
    },
    remember(match, entries) {
      usedLayouts.add(match.layout);
      lastLayout = match.layout;
      usedSeeds.add(match.seed);
      entries.forEach((entry, seat) => lastStarts.set(entry, match.cells[seat]));
    },
  };
}
