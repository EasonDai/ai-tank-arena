// Map and spawn generation from the TOKRACE offline kit.
// Upstream snapshot: 052be03ca46ddd12380c7898cc8a4c2e5ced1deab70e01d16af59e66d44f52c8
/*
MIT License

Copyright (c) 2026 TOKRACE

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/

export const WIDTH = 1280, HEIGHT = 800, COLS = 10, ROWS = 8;
export const CW = WIDTH / COLS, CH = HEIGHT / ROWS, CELLS = COLS * ROWS;
export function centre(i, cols = COLS) {
    return { x: ((i % cols) + 0.5) * CW, y: (Math.floor(i / cols) + 0.5) * CH };
}

export function cell(p, cols = COLS) {
    return Math.floor(p.y / CH) * cols + Math.floor(p.x / CW);
}

export function resolveMapSize(count, requested) {
    const { cols, rows } = requested ?? { cols: COLS, rows: ROWS };
    if (!Number.isSafeInteger(cols) || !Number.isSafeInteger(rows) || cols < 2 || rows < 2)
        throw new RangeError("地图行数和列数都须为至少 2 的整数。");
    const spawnCapacity = requested ? cols * rows : COLS * ROWS / 2;
    const scale = Math.max(1, Math.sqrt(count / spawnCapacity));
    const actualCols = Math.ceil(cols * scale), actualRows = Math.ceil(rows * scale);
    if (actualCols * actualRows >= 2 ** 32)
        throw new RangeError("地图网格超过浏览器可表示的大小。");
    return { cols: actualCols, rows: actualRows };
}

export function makeMaze(seed, count, requested) {
    const { cols, rows } = resolveMapSize(count, requested);
    const width = cols * CW, height = rows * CH;
    const cells = cols * rows;
    let state = seed >>> 0;
    function random() {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    }
    const walls = [
        [0, 0, width, 10],
        [0, height - 10, width, 10],
        [0, 0, 10, height],
        [width - 10, 0, 10, height],
    ];
    const exits = Array.from({ length: cells }, () => []);
    const components = exits.map((_, i) => i);
    const ranks = new Uint8Array(cells);
    function root(cellIndex) {
        while (components[cellIndex] !== cellIndex) {
            components[cellIndex] = components[components[cellIndex]];
            cellIndex = components[cellIndex];
        }
        return cellIndex;
    }
    const edges = [];
    for (let i = 0; i < cells; i++) {
        if (i % cols < cols - 1)
            edges.push([i, i + 1]);
        if (i < cells - cols)
            edges.push([i, i + cols]);
    }
    for (let n = edges.length; n > 1; n--) {
        const j = Math.floor(random() * n);
        [edges[j], edges[n - 1]] = [edges[n - 1], edges[j]];
    }
    for (const [i, j] of edges) {
        const a = root(i), b = root(j);
        if (a !== b || random() < 0.34) {
            exits[i].push(j);
            exits[j].push(i);
            if (a !== b) {
                if (ranks[a] < ranks[b]) components[a] = b;
                else {
                    components[b] = a;
                    if (ranks[a] === ranks[b]) ranks[a]++;
                }
            }
        }
        else {
            const { x, y } = centre(i, cols);
            walls.push(j === i + 1 ? [x + CW / 2 - 5, y - CH / 2, 10, CH] : [x - CW / 2, y + CH / 2 - 5, CW, 10]);
        }
    }
    function spawn(col, row = 0, rowCount = rows) {
        const here = col + cols * (row + Math.floor(random() * rowCount));
        const p = centre(here, cols);
        const next = centre(exits[here][0], cols);
        return {
            x: p.x + Math.floor(random() * 37) - 18,
            y: p.y + Math.floor(random() * 37) - 18,
            angle: Math.atan2(next.y - p.y, next.x - p.x),
        };
    }
    const goals = exits.map((_, i) => {
        const p = centre(i, cols);
        return {
            x: p.x + Math.floor(random() * 51) - 25,
            y: p.y + Math.floor(random() * 39) - 19,
        };
    });
    function spread() {
        const rowCount = Math.min(rows, count, Math.max(
            Math.ceil(count / (cols / 2)), Math.round(Math.sqrt(count * height / width))));
        const phase = () => 0.35 + random() * 0.3;
        const v = phase();
        const starts = [];
        for (let i = 0; i < rowCount; i++) {
            const row = Math.floor(((i + v) * rows) / rowCount);
            const columns = Math.round(((i + 1) * count) / rowCount) - starts.length;
            const u = phase();
            for (let j = 0; j < columns; j++) {
                starts.push(spawn(Math.floor(((j + u) * cols) / columns), row, 1));
            }
        }
        for (let i = starts.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            [starts[i], starts[j]] = [starts[j], starts[i]];
        }
        return starts;
    }
    const edge = (col) => col + Math.floor(random() * 2);
    const starts = requested
        ? spread()
        : count === 2
        ? [spawn(edge(0)), spawn(edge(8))]
        : count === 3
            ? [spawn(edge(0), 0, 2), spawn(edge(8), 3, 2), spawn(edge(0), 6, 2)]
            : count === 4
                ? [spawn(edge(0), 0, 2), spawn(edge(8), 0, 2), spawn(edge(8), 6, 2), spawn(edge(0), 6, 2)]
                : spread();
    return { width, height, cols, rows, walls, exits, goals, starts };
}
