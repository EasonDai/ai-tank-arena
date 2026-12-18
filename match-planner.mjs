import { cell, makeMaze } from "./maze-generator.mjs";

function randomSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

export function createMatchPlanner(nextSeed = randomSeed) {
  const usedLayouts = new Set();
  const usedSeeds = new Set();
  const lastStarts = new WeakMap();

  return {
    prepare(entries) {
      const count = entries.length;
      for (let attempt = 0; attempt < 128; attempt++) {
        const seed = nextSeed();
        if (usedSeeds.has(seed)) continue;
        const maze = makeMaze(seed, count);
        const layout = JSON.stringify(maze.walls.map(wall => wall.join(",")).sort());
        if (usedLayouts.has(layout)) continue;
        const startingCells = maze.starts.map(cell);
        const offset = (seed >>> 16) % count;
        for (let turn = 0; turn < count; turn++) {
          const rotation = (offset + turn) % count;
          const cells = entries.map((_, seat) => startingCells[(seat + rotation) % count]);
          if (entries.every((entry, seat) => lastStarts.get(entry) !== cells[seat])) {
            return { seed, layout, rotation, cells };
          }
        }
      }
      throw new Error("这一局没有找到全新的地图和出生格。请再点一次开始对战。");
    },
    remember(match, entries) {
      usedLayouts.add(match.layout);
      usedSeeds.add(match.seed);
      entries.forEach((entry, seat) => lastStarts.set(entry, match.cells[seat]));
    },
  };
}
