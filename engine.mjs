// TOKRACE engine and strategy parser from the official offline kit, MIT licensed.
// Upstream snapshot: 052be03ca46ddd12380c7898cc8a4c2e5ced1deab70e01d16af59e66d44f52c8
// The arena adapter adds per-seat input and a live state view. See LICENSE-TOKRACE.txt.
import {
    createPowerups, FRAG_FUSE, FRAG_ARM_FRAMES, FRAGMENT_LIFE, LASER_RANGE, GATLING_SPIN_FRAMES,
} from "./powerups.mjs?v=6";
import { CW, CH, cell, centre, makeMaze } from "./maze-generator.mjs?v=6";

const engine = {}, strategy = {};
(function(exports){"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createArenaRound = createArenaRound;
exports.resolveFocus = resolveFocus;
exports.createHumanGame = createHumanGame;
exports.simulateScores = simulateScores;
exports.simulateSeries = simulateSeries;
exports.simulatePair = simulatePair;
const FPS = 60, LIMIT = 60 * FPS;
const OPEN_MAP = 36 * FPS;
const R = 17, DOT_R = 5;
const speeds = { slow: 1.56, normal: 1.95, fast: 2.34 };
const LIFE = 4 * FPS, LOOKAHEAD = 24, DOT_SPEED = 5.5, CONTACT = (R + DOT_R) ** 2;
function nextRoom(maze, from, end, route, angle) {
    if (from === end)
        return end;
    const start = 2 * from + (Math.abs(Math.sin(angle)) > 0.707 ? 1 : 0);
    const cost = new Int32Array(maze.exits.length * 2).fill(1e8);
    const first = new Int32Array(maze.exits.length * 2);
    const queue = [start];
    cost[start] = 0;
    for (let k = 0; k < queue.length; k++) {
        const at = queue[k], room = at >> 1;
        for (const to of maze.exits[room]) {
            const axis = Math.abs(room - to) === 1 ? 0 : 1;
            const key = 2 * to + axis;
            const turn = route === "fewTurns" && (at & 1) !== axis ? 200 : 0;
            const score = cost[at] + (axis ? CH : CW) + turn;
            if (score < cost[key]) {
                cost[key] = score;
                first[key] = at === start ? to : first[at];
                queue.push(key);
            }
        }
    }
    return first[2 * end + (cost[2 * end] <= cost[2 * end + 1] ? 0 : 1)];
}
function clearPath(maze, p, q, margin) {
    const dx = q.x - p.x, dy = q.y - p.y;
    const minX = Math.min(p.x, q.x), maxX = Math.max(p.x, q.x);
    const minY = Math.min(p.y, q.y), maxY = Math.max(p.y, q.y);
    for (let i = 0; i < maze.walls.length; i++) {
        const wall = maze.walls[i];
        const l = wall[0] - margin, r = wall[0] + wall[2] + margin, t = wall[1] - margin, b = wall[1] + wall[3] + margin;
        if (maxX < l || minX > r || maxY < t || minY > b)
            continue;
        if (dx === 0 || dy === 0)
            return false;
        const x1 = (l - p.x) / dx, x2 = (r - p.x) / dx;
        const y1 = (t - p.y) / dy, y2 = (b - p.y) / dy;
        if (Math.max(Math.min(x1, x2), Math.min(y1, y2)) <= Math.min(Math.max(x1, x2), Math.max(y1, y2)))
            return false;
    }
    return true;
}
const bucketSize = 64;
const collisionBuckets = new WeakMap();

function makeCollisionBuckets(maze, margin) {
    const stride = Math.floor((maze.width + margin) / bucketSize) + 2;
    const rows = Math.floor((maze.height + margin) / bucketSize) + 2;
    const buckets = new Array(stride * rows);
    for (const [x, y, width, height] of maze.walls) {
        const bounds = [x - margin, y - margin, x + width + margin, y + height + margin];
        for (let row = Math.floor(bounds[1] / bucketSize); row <= Math.floor(bounds[3] / bucketSize); row++) {
            for (let col = Math.floor(bounds[0] / bucketSize); col <= Math.floor(bounds[2] / bucketSize); col++) {
                const key = (row + 1) * stride + col + 1;
                const bucket = buckets[key] ?? (buckets[key] = []);
                bucket.push(bounds);
            }
        }
    }
    return { buckets, stride, min: -margin, maxX: maze.width + margin, maxY: maze.height + margin };
}

function collisionIndex(maze) {
    let index = collisionBuckets.get(maze);
    if (!index) {
        index = {
            forTank: makeCollisionBuckets(maze, R),
            forBall: makeCollisionBuckets(maze, DOT_R),
        };
        collisionBuckets.set(maze, index);
    }
    return index;
}

function pointFree(index, x, y) {
    if (x < index.min || x > index.maxX || y < index.min || y > index.maxY) return true;
    const walls = index.buckets[(Math.floor(y / bucketSize) + 1) * index.stride + Math.floor(x / bucketSize) + 1];
    if (!walls) return true;
    for (let i = 0; i < walls.length; i++) {
        const wall = walls[i];
        if (x >= wall[0] && x <= wall[2] && y >= wall[1] && y <= wall[3])
            return false;
    }
    return true;
}

function free(maze, x, y, margin) {
    const index = collisionIndex(maze);
    return pointFree(margin === R ? index.forTank : index.forBall, x, y);
}

const PROJECTED_BULLET_FRAMES = 32;

function extendBallPath(ball, walls, from) {
    const {x, y, life} = ball;
    let {dx, dy} = ball;
    for (let t = from; t <= life; t++) {
        x[t] = x[t - 1];
        y[t] = y[t - 1];
        let bounced = false;
        if (pointFree(walls, x[t] + dx, y[t]))
            x[t] += dx;
        else {
            dx = -dx;
            bounced = true;
        }
        if (pointFree(walls, x[t], y[t] + dy))
            y[t] += dy;
        else {
            dy = -dy;
            bounced = true;
        }
        if (bounced) {
            if (ball.firstBounce === Infinity)
                ball.firstBounce = t;
            else if (ball.secondBounce === Infinity)
                ball.secondBounce = t;
        }
    }
    ball.dx = dx;
    ball.dy = dy;
}

function newBall(maze, p, id, life = LIFE, permanent = false) {
    const walls = collisionIndex(maze).forBall;
    const ball = {
        x: new Float64Array(life + 1), y: new Float64Array(life + 1), life,
        dx: DOT_SPEED * Math.cos(p.angle), dy: DOT_SPEED * Math.sin(p.angle),
        firstBounce: Infinity, secondBounce: Infinity,
        age: 0, owner: p.seat, id, kind: "normal", permanent,
    };
    ball.x[0] = p.x;
    ball.y[0] = p.y;
    extendBallPath(ball, walls, 1);
    return ball;
}

function rollBulletPath(maze, ball) {
    // Reuse the same storage and keep the previous point for the reported velocity.
    const shift = ball.age - 1;
    ball.x.copyWithin(0, shift);
    ball.y.copyWithin(0, shift);
    ball.age -= shift;
    ball.firstBounce = Math.max(0, ball.firstBounce - shift);
    ball.secondBounce = Math.max(0, ball.secondBounce - shift);
    extendBallPath(ball, collisionIndex(maze).forBall, ball.life - shift + 1);
}

function advanceLaser(beam, positions, frame, canHit) {
    const { ray, effect } = beam;
    const limit = Math.min(ray.life, ray.secondBounce);
    let victim;
    for (let step = beam.progress + 1; step <= Math.min(limit, beam.progress + 9); step++) {
        for (const car of nearbyCars(positions, ray.x[step], ray.y[step], R)) {
            if ((!victim || car.seat < victim.seat) && canHit(car.seat, ray, step) &&
                (car.x - ray.x[step]) ** 2 + (car.y - ray.y[step]) ** 2 <= R ** 2)
                victim = car;
        }
        if (victim) {
            beam.progress = step;
            break;
        }
    }
    if (!victim) beam.progress = Math.min(limit, beam.progress + 9);
    const end = beam.progress;
    const points = [[ray.x[0], ray.y[0]]];
    if (ray.firstBounce < end)
        points.push([ray.x[ray.firstBounce], ray.y[ray.firstBounce]]);
    points.push([ray.x[end], ray.y[end]]);
    effect.points = points;
    effect.until = frame + 7;
    return { victim, finished: Boolean(victim) || end === limit };
}
function safeFrames(p, balls, dx, dy) {
    let safe = LOOKAHEAD;
    for (const b of balls) {
        const start = b.owner === p.seat ? Math.max(1, b.firstBounce - b.age) : 1;
        const end = Math.min(safe, b.life - b.age);
        if (start > end)
            continue;
        const reach = (DOT_SPEED + speeds.fast) * end + R + DOT_R;
        if ((b.x[b.age] - p.x) ** 2 + (b.y[b.age] - p.y) ** 2 > reach ** 2)
            continue;
        for (let n = start; n <= end; n++) {
            const x = b.x[b.age + n] - (p.x + dx * n);
            const y = b.y[b.age + n] - (p.y + dy * n);
            if (x * x + y * y <= CONTACT) {
                safe = n - 1;
                break;
            }
        }
    }
    return safe;
}
function choose(maze, p, living, style) {
    let best = p, rank = -1, distance = Infinity;
    for (const car of living) {
        if (car === p)
            continue;
        const d = (p.x - car.x) ** 2 + (p.y - car.y) ** 2;
        if (style === "visible" && rank === 1 && d > distance)
            continue;
        const priority = style === "leader" ? car.score : style === "visible" ? Number(clearPath(maze, p, car, 0)) : 0;
        if (priority > rank ||
            (priority === rank &&
                (d < distance || (d === distance && (car.x < best.x || (car.x === best.x && car.y < best.y)))))) {
            best = car;
            rank = priority;
            distance = d;
        }
    }
    return best;
}
function resolveFocus(maze, p, living, style, best, visible) {
    const fresh = { other: best, visible, focus: { seat: best.seat, style } };
    const previous = p.focus;
    if (!previous || previous.style !== style || previous.seat === best.seat)
        return fresh;
    const old = living.find(car => car.seat === previous.seat);
    if (!old || (style === "leader" && best.score > old.score))
        return fresh;
    const oldVisible = clearPath(maze, p, old, 0);
    if (style === "visible" && visible && !oldVisible) {
        const frames = previous.pending === best.seat ? (previous.frames ?? 0) + 1 : 1;
        if (frames >= 6)
            return fresh;
        return { other: old, visible: false, focus: { seat: old.seat, style, pending: best.seat, frames } };
    }
    const distance = (car) => Math.hypot(car.x - p.x, car.y - p.y);
    if (distance(best) <= 0.85 * distance(old))
        return fresh;
    return { other: old, visible: oldVisible, focus: { seat: old.seat, style } };
}
function rotate(p, turn) {
    const request = Math.max(-0.092, Math.min(0.092, 0.245 * turn));
    const yaw = p.yaw + Math.max(-0.014, Math.min(0.014, 0.55 * (request - p.yaw)));
    const angle = (p.angle + yaw) % (2 * Math.PI);
    return { yaw, angle };
}
function slide(maze, p, dx, dy) {
    if (!free(maze, p.x + dx, p.y + dy, R)) {
        if (free(maze, p.x + dx, p.y, R) && Math.abs(dx) > 0.06)
            dy = 0;
        else if (free(maze, p.x, p.y + dy, R) && Math.abs(dy) > 0.06)
            dx = 0;
        else
            dx = dy = 0;
    }
    const x = p.x + dx, y = p.y + dy;
    const moved = dx !== 0 || dy !== 0;
    return { x: moved ? x : p.x, y: moved ? y : p.y, vx: dx, vy: dy, moved };
}
const idle = { x: 0, y: 0, turn: 0, autoAim: false, fire: false };
function control(maze, p, living, input) {
    const { x, y } = input;
    const pace = speeds.normal / Math.max(1, Math.hypot(x, y));
    const motion = slide(maze, p, x * pace, y * pace);
    let turn = input.turn;
    if (!turn && input.autoAim) {
        const other = choose(maze, p, living, "visible");
        const heading = clearPath(maze, p, other, 0)
            ? Math.atan2(other.y - p.y, other.x - p.x)
            : motion.moved ? Math.atan2(motion.vy, motion.vx) : p.angle;
        const delta = heading - p.angle;
        turn = Math.atan2(Math.sin(delta), Math.cos(delta));
    }
    const next = { ...p, ...motion, ...rotate(p, turn), ready: Math.max(0, p.ready - 1) };
    return {
        next,
        fire: input.fire && !next.ready,
        usePowerup: input.usePowerup,
        triggerHeld: input.usePowerup === true || (input.usePowerup !== false && input.fire),
        detonate: input.detonate === true,
    };
}
function navigation(maze, p, plan) {
    if (!plan)
        return;
    const settings = [plan, ...(plan.rules ?? [])];
    const guard = settings.some(s => s.roamRadius !== undefined);
    if (!guard && !settings.some(s => s.pursuitMs !== undefined))
        return;
    const nav = { lastSeen: 0, rival: -1, patrolling: false, travel: 0, visited: new Int32Array(maze.exits.length) };
    if (guard) {
        const home = new Int32Array(maze.exits.length).fill(-1);
        const queue = [cell(p, maze.cols)];
        home[queue[0]] = 0;
        for (const from of queue) {
            for (const to of maze.exits[from]) {
                if (home[to] !== -1)
                    continue;
                home[to] = home[from] + 1;
                queue.push(to);
            }
        }
        nav.home = home;
    }
    return nav;
}
function patrol(nav, rival, visible, ms, frame, pace) {
    if (visible || nav.rival !== rival) {
        nav.rival = visible ? rival : -1;
        nav.lastSeen = frame;
        nav.travel = 0;
        return false;
    }
    if (ms === undefined || (frame - nav.lastSeen - 1) * 1000 < ms * FPS || nav.travel >= CW + CH)
        return false;
    nav.travel += pace;
    return true;
}
function decide(maze, p, living, balls, plan, frame, nav, trace, nearby = living) {
    let other = choose(maze, p, living, plan.target);
    let visible = clearPath(maze, p, other, 0);
    const blocked = !free(maze, p.x + 26 * Math.cos(p.angle), p.y + 26 * Math.sin(p.angle), R);
    const stuck = p.stalled * 1000 >= plan.rerouteMs * FPS;
    const danger = safeFrames(p, balls, p.vx, p.vy) < LOOKAHEAD;
    const flags = {
        visible,
        hidden: !visible,
        moving: p.moved,
        blocked,
        stuck: stuck || p.recovering,
        danger,
        crowded: living.length > 2,
        duel: living.length === 2,
    };
    const rule = plan.rules?.find(({ when }) => flags[when]);
    if (trace && p.seat === 0) {
        for (const item of trace) {
            if (flags[item.when])
                item.available++;
            if (rule?.when === item.when)
                item.selected++;
        }
    }
    if (rule?.target && rule.target !== plan.target) {
        other = choose(maze, p, living, rule.target);
        visible = clearPath(maze, p, other, 0);
    }
    let focus;
    if (plan.targetStability === "focused" && living.length > 2) {
        ({ other, visible, focus } = resolveFocus(maze, p, living, rule?.target ?? plan.target ?? "nearest", other, visible));
    }
    const route = rule?.route ?? plan.route;
    const shoot = rule?.shoot ?? plan.shoot;
    const pace = speeds[rule?.speed ?? plan.speed ?? "normal"];
    const dodge = rule?.dodge ?? plan.dodge ?? "off";
    const here = cell(p, maze.cols);
    let goal = p.goal;
    const gap = frame > OPEN_MAP ? undefined : rule?.preferredGap ?? plan.preferredGap;
    const limit = rule?.roamRadius ?? plan.roamRadius;
    const radius = limit === undefined || frame > OPEN_MAP
        ? Infinity
        : limit + Math.ceil(Math.max(0, frame - 16 * FPS) / (2 * FPS));
    const home = nav?.home;
    const outside = home && home[here] > radius;
    const guarded = home && home[cell(other, maze.cols)] > radius;
    let exploring = false;
    if (nav) {
        nav.visited[here] = frame;
        exploring = frame <= OPEN_MAP && patrol(nav, other.seat, visible, rule?.pursuitMs ?? plan.pursuitMs, frame, pace);
        if (exploring !== nav.patrolling || (home && goal >= 0 && home[goal] > radius && home[goal] > home[here]))
            goal = -1;
        nav.patrolling = exploring;
    }
    const centrePoint = centre(here, maze.cols);
    const recovering = stuck || (p.recovering && Math.hypot(centrePoint.x - p.x, centrePoint.y - p.y) > 7);
    const distance = Math.hypot(other.x - p.x, other.y - p.y);
    const usual = route === "fewTurns" ? 106 : 78;
    let room = usual;
    if (gap !== undefined && visible) {
        const desired = gap * distance / Math.hypot((other.x - p.x) / CW, (other.y - p.y) / CH);
        room += (desired - usual) * Math.min(1, (OPEN_MAP - frame) / (6 * FPS));
    }
    const direct = visible && !outside && !guarded && (distance < 44 || clearPath(maze, p, other, R));
    const tracked = p.intent === other.seat;
    const close = visible && !outside && (direct || distance < (gap === undefined ? (tracked ? 180 : 144) : room + 36));
    if (recovering || direct)
        goal = -1;
    else if (goal < 0 ||
        !clearPath(maze, p, maze.goals[goal], R) ||
        (here === goal &&
            (route !== p.lastRoute || Math.hypot(maze.goals[goal].x - p.x, maze.goals[goal].y - p.y) < 35))) {
        goal = nextRoom(maze, here, cell(other, maze.cols), route, p.angle);
        if (nav && (exploring || outside || (home && home[goal] > radius))) {
            let best = Infinity;
            const chase = goal;
            for (const to of maze.exits[here]) {
                if (home && (outside ? home[to] >= home[here] : home[to] > radius))
                    continue;
                const score = nav.visited[to] + (exploring && to === chase ? LIMIT + 1 : 0);
                if (score < best) {
                    best = score;
                    goal = to;
                }
            }
        }
    }
    const waypoint = recovering
        ? centrePoint
        : close
            ? other
            : clearPath(maze, p, maze.goals[goal], R)
                ? maze.goals[goal]
                : centrePoint;
    const dir = Math.atan2(waypoint.y - p.y, waypoint.x - p.x);
    const delta = dir - p.angle;
    const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
    const { yaw, angle } = rotate(p, turn);
    const ahead = Math.cos(turn);
    const forward = pace * (ahead < -0.5 ? -0.42 : Math.max(0.16, ahead));
    let dx = Math.cos(angle) * forward, dy = Math.sin(angle) * forward;
    let arc = p.arc;
    let winding = close && tracked && distance < 155 ? p.winding + yaw : 0;
    let peel = Math.max(0, p.peel - 1), lane = p.lane;
    if (Math.abs(winding) > 2.35 && !peel && close) {
        let high = -Infinity;
        for (const step of [0, 1, -1, 2, -2, 3, -3, 4]) {
            const a = dir + Math.PI + (step * Math.PI) / 6;
            const cx = Math.cos(a), cy = Math.sin(a);
            let depth = 0;
            for (let n = 12; n <= 156; n += 12) {
                if (!free(maze, p.x + n * cx, p.y + n * cy, R))
                    break;
                depth = n;
            }
            const score = depth - 11 * Math.abs(step) + 6 * (cx * p.vx + cy * p.vy);
            if (score > high) {
                lane = a;
                high = score;
            }
        }
        peel = route === "fewTurns" ? 36 : 27;
        arc = -arc;
        winding = 0;
    }
    if (peel && !recovering) {
        dx = Math.cos(lane) * pace;
        dy = Math.sin(lane) * pace;
        if (!free(maze, p.x + dx * 4, p.y + dy * 4, R))
            peel = 0;
        winding = 0;
    }
    else if (close && !recovering && distance < room + 54) {
        const mix = Math.min(1, (room + 54 - distance) / 54);
        const drive = Math.max(-0.86, Math.min(1, (distance - room) * 0.023));
        const cross = Math.sqrt(1 - drive * drive) * 0.63;
        const ux = Math.cos(dir), uy = Math.sin(dir);
        const wayOpen = (d) => free(maze, p.x + 18 * (drive * ux - d * cross * uy), p.y + 18 * (drive * uy + d * cross * ux), R);
        if (!wayOpen(arc) && wayOpen(-arc))
            arc = -arc;
        dx = dx * (1 - mix) + pace * mix * (drive * ux - arc * cross * uy);
        dy = dy * (1 - mix) + pace * mix * (drive * uy + arc * cross * ux);
    }
    for (const q of nearby) {
        if (q === p)
            continue;
        const gap = Math.hypot(p.x - q.x, p.y - q.y);
        if (gap >= 73)
            continue;
        const ux = (q.x - p.x) / gap, uy = (q.y - p.y) / gap;
        const a = Math.min(1, (73 - gap) / 25);
        const toward = Math.max(0, ux * dx + uy * dy);
        dx -= a * (ux * (toward + pace * 0.73) + uy * pace * 0.47);
        dy -= a * (uy * (toward + pace * 0.73) - ux * pace * 0.47);
    }
    const k = Math.max(1, Math.hypot(dx, dy) / pace);
    dx /= k;
    dy /= k;
    const m = p.coast > 0 ? 0.65 : 0.38;
    const cap = Math.max(1, Math.hypot(p.vx, p.vy) / pace);
    dx = m * dx + ((1 - m) * p.vx) / cap;
    dy = m * dy + ((1 - m) * p.vy) / cap;
    let side = p.side, coast = Math.max(0, p.coast - 1);
    if (dodge !== "off" &&
        (danger || safeFrames(p, balls, dx, dy) < LOOKAHEAD || (coast > 0 && dodge === "sidestep"))) {
        let high = -Infinity, xx = dx, yy = dy, selected = 0;
        const option = (x, y, d) => {
            if (!free(maze, p.x + x, p.y + y, R))
                return;
            let usable = LOOKAHEAD;
            if ((x || y) && !clearPath(maze, p, { x: p.x + x * LOOKAHEAD, y: p.y + y * LOOKAHEAD }, R)) {
                for (let t = 1; t <= LOOKAHEAD; t++)
                    if (!free(maze, p.x + x * t, p.y + y * t, R)) {
                        usable = t - 1;
                        break;
                    }
            }
            const safe = Math.min(usable, safeFrames(p, balls, x, y));
            const bonus = d === 0 ? 0.26 : d === 2 ? 0 : coast && side === d ? 0.75 : 0.18;
            const score = safe + bonus;
            if (score > high) {
                high = score;
                xx = x;
                yy = y;
                selected = d;
            }
        };
        option(dx, dy, 0);
        if (dodge === "sidestep") {
            for (const d of [1, -1])
                option(-Math.sin(angle) * pace * d, Math.cos(angle) * pace * d, d);
        }
        option(0, 0, 2);
        if (Math.abs(selected) === 1) {
            if (!coast || side !== selected)
                coast = 8;
            side = selected;
        }
        else
            coast = 0;
        dx = xx;
        dy = yy;
    }
    const moving = dx !== 0 || dy !== 0;
    const motion = slide(maze, p, dx, dy);
    const next = {
        seat: p.seat,
        yaw,
        intent: close ? other.seat : -1,
        focus,
        winding,
        peel,
        lane,
        vx: motion.vx,
        vy: motion.vy,
        side,
        coast,
        arc,
        score: p.score,
        x: motion.x,
        y: motion.y,
        angle,
        goal,
        lastRoute: route,
        moved: motion.moved,
        recovering,
        stalled: motion.moved || stuck || !moving ? 0 : p.stalled + 1,
        ready: Math.max(0, p.ready - 1),
        alive: true,
    };
    const requested = shoot === "always" || visible;
    const triggerHeld = requested &&
        ((visible && Math.cos(Math.atan2(other.y - p.y, other.x - p.x) - angle) > 0.994) ||
            clearPath(maze, p, { x: p.x + Math.cos(angle) * 320, y: p.y + Math.sin(angle) * 320 }, DOT_R));
    return { next, fire: !next.ready && triggerHeld, triggerHeld };
}
function indexCars(cars, stride) {
    const buckets = new Map();
    for (const car of cars) {
        if (!car.alive) continue;
        const key = Math.floor(car.y / bucketSize) * stride + Math.floor(car.x / bucketSize);
        let bucket = buckets.get(key);
        if (!bucket) buckets.set(key, bucket = []);
        bucket.push(car);
    }
    return { buckets, stride };
}

function* nearbyCars({ buckets, stride }, x, y, radius) {
    const minCol = Math.floor((x - radius) / bucketSize);
    const maxCol = Math.floor((x + radius) / bucketSize);
    const minRow = Math.floor((y - radius) / bucketSize);
    const maxRow = Math.floor((y + radius) / bucketSize);
    for (let row = minRow; row <= maxRow; row++) {
        for (let col = minCol; col <= maxCol; col++) {
            const bucket = buckets.get(row * stride + col);
            if (bucket) yield* bucket;
        }
    }
}

function separate(cars, next, stride) {
    let stopped;
    let positions;
    do {
        positions = indexCars(next, stride);
        stopped = new Set();
        for (const a of next) {
            if (!a.alive || !a.moved)
                continue;
            for (const b of nearbyCars(positions, a.x, a.y, 2 * R)) {
                if (a === b || (b.moved && a.seat > b.seat))
                    continue;
                if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 < (2 * R) ** 2) {
                    stopped.add(a);
                    stopped.add(b);
                }
            }
        }
        for (const car of stopped) {
            car.x = cars[car.seat].x;
            car.y = cars[car.seat].y;
            car.moved = false;
            car.vx = car.vy = 0;
            car.stalled = cars[car.seat].stalled + 1;
            car.goal = -1;
        }
    } while (stopped.size);
    return positions;
}
function snapshot(cars, balls, previous) {
    const round = (n) => Math.round(n * 10) / 10;
    const vehicle = (p) => {
        if (!p.alive && previous && !previous[0][p.seat][3])
            return previous[0][p.seat];
        const angle = Math.round(p.angle * 1000) / 1000 || 0;
        return [round(p.x), round(p.y), angle, p.alive ? 1 : 0];
    };
    return [cars.map(vehicle), balls.map((b) => [round(b.x[b.age]), round(b.y[b.age]), b.owner, b.id])];
}
function traineeEnd(hits, surviving) {
    if (!hits)
        return surviving === 1 ? "win" : "timeout";
    if (hits.has(0) && hits.size === 1)
        return "self";
    return hits.has(0) ? "mixed" : "opponent";
}
function createRound(maze, plans, leg, scoreOnly, powerupSeed, frameLimit = LIMIT,
    teams = plans.map((_, seat) => seat), permanentBullets = false) {
    const count = plans.length;
    const stride = Math.ceil(maze.width / bucketSize) + 4;
    const grouped = new Set(teams).size < count;
    const isTeammate = (seat, other) => seat !== other && teams[seat] === teams[other];
    const canHit = (seat, ball, age) => seat === ball.owner
        ? age >= ball.firstBounce
        : !isTeammate(seat, ball.owner);
    let cars = plans.map((plan, seat) => ({
        ...maze.starts[(seat + leg) % count],
        seat,
        score: 0,
        yaw: 0,
        intent: -1,
        winding: 0,
        peel: 0,
        lane: 0,
        vx: 0,
        vy: 0,
        side: 0,
        coast: 0,
        arc: 1,
        alive: true,
        goal: -1,
        lastRoute: plan?.route ?? "shortest",
        moved: false,
        stalled: 0,
        ready: 35,
        recovering: false,
    }));
    let living = cars.slice();
    const navigators = cars.map((p) => navigation(maze, p, plans[p.seat]));
    let balls = [];
    const cooldowns = plans.map((plan) => Math.max(54, Math.ceil(((plan?.fireIntervalMs ?? 900) * FPS) / 1000)));
    const active = plans.map(() => 0);
    const shots = plans.map(() => 0);
    const supplies = powerupSeed === undefined
        ? null
        : createPowerups(powerupSeed, maze.exits.map((_, index) => centre(index, maze.cols)), count);
    let fragmentsMade = 0;
    let effects = [];
    let lasers = [];
    const spool = plans.map(() => 0);
    const frames = scoreOnly ? [] : [snapshot(cars, balls)];
    const game = { walls: maze.walls, frames, winner: null, reason: "timeout", shots };
    let duel = false;
    let frame = 0;
    let done = false;
    function canShoot(seat, kind) {
        return kind === "laser" || active[seat] < (kind === "gatling" ? 6 : 3);
    }
    function step(input = idle, scriptInputs) {
        if (done)
            return;
        frame++;
        if (scoreOnly?.events && living.length === 2 && cars[0].alive)
            duel = true;
        if (living.length > 2)
            living.sort((a, b) => a.x - b.x || a.y - b.y);
        const actions = cars.map((p) => {
            if (!p.alive)
                return { next: p, fire: false };
            const plan = plans[p.seat];
            const commands = scriptInputs?.[p.seat] ?? input;
            if (!plan && (!commands.autoAim || commands.turn))
                return control(maze, p, living, commands);
            const rivals = grouped ? living.filter(car => !isTeammate(p.seat, car.seat)) : living;
            if (!plan)
                return control(maze, p, rivals, commands);
            const threats = grouped ? balls.filter(ball => !isTeammate(p.seat, ball.owner)) : balls;
            return decide(maze, p, rivals, threats, plan, frame, navigators[p.seat], scoreOnly?.trace, living);
        });
        const next = actions.map((a) => a.next);
        const positions = separate(cars, next, stride);
        cars = next;
        const observe = scoreOnly?.onEvent;
        supplies?.update(cars,frame,observe?((owner,crate)=>{
            observe({type:"pickup",frame,owner,kind:crate.kind,crateId:crate.id});
        }):undefined);
        if (supplies)
            effects = effects.filter(effect => effect.until > frame);
        const hits = new Map();
        function recordHit(victim, owner, kind, bounced, shotId) {
            observe?.({type:"hit",frame,victim,owner,kind,bounced,shotId,x:cars[victim].x,y:cars[victim].y});
            let owners = hits.get(victim);
            if (!owners) hits.set(victim, owners = new Set());
            owners.add(owner);
        }
        for (const { next: p, fire, usePowerup, triggerHeld } of actions) {
            const i = p.seat;
            const item = usePowerup === false ? null : supplies?.inventory[i];
            spool[i] = item?.kind === "gatling" && triggerHeld && p.alive
                ? Math.min(GATLING_SPIN_FRAMES, spool[i] + 1)
                : 0;
            if (!p.alive || p.ready || (!fire && !(item && usePowerup === true)) || !canShoot(i, item?.kind))
                continue;
            if (item?.kind === "laser") {
                const effect = { kind: "laser", owner: i, points: [], until: frame + 7 };
                effects.push(effect);
                const ray=newBall(maze,p,shots[i]*count+i,LASER_RANGE);
                lasers.push({ray,progress:0,effect});
                supplies.consume(i);
                p.ready = cooldowns[i];
                shots[i]++;
                observe?.({type:"shot",owner:i,kind:"laser",frame,shotId:ray.id});
                continue;
            }
            if (item?.kind === "gatling" && spool[i] < GATLING_SPIN_FRAMES)
                continue;
            const spread = item?.kind === "gatling" ? [0.06, -0.1, 0.1, 0][item.ammo - 1] : 0;
            const candidate = newBall(maze, { ...p, angle: p.angle + spread }, shots[i] * count + i,
                item?.kind === "frag" ? FRAG_FUSE : LIFE, permanentBullets && !item);
            if (candidate.firstBounce <= LOOKAHEAD && safeFrames(p, [candidate], p.vx, p.vy) < LOOKAHEAD)
                continue;
            if (item) {
                candidate.kind = item.kind;
                supplies.consume(i);
            }
            p.ready = item?.kind === "gatling" && item.ammo > 1 ? 11 : cooldowns[i];
            shots[i]++;
            observe?.({type:"shot",owner:i,kind:candidate.kind,frame,shotId:candidate.id});
            balls.push(candidate);
            active[i]++;
        }
        if (lasers.length) {
            lasers = lasers.filter(beam => {
                const { victim, finished } = advanceLaser(beam, positions, frame, canHit);
                if (victim)
                    recordHit(victim.seat, beam.ray.owner, "laser", beam.progress >= beam.ray.firstBounce,beam.ray.id);
                else if(finished)observe?.({type:"miss",owner:beam.ray.owner,kind:"laser",frame,shotId:beam.ray.id});
                return !finished;
            });
        }
        const fragments = [];
        balls = balls.filter((b) => {
            b.age++;
            let hit = false;
            for (const p of nearbyCars(positions, b.x[b.age], b.y[b.age], R + DOT_R)) {
                if (!canHit(p.seat, b, b.age))
                    continue;
                if ((b.x[b.age] - p.x) ** 2 + (b.y[b.age] - p.y) ** 2 <= CONTACT) {
                    hit = true;
                    recordHit(p.seat, b.owner, b.kind, b.kind!=="fragment" && b.age>=b.firstBounce,b.shotId??b.id);
                }
            }
            const detonate = b.kind === "frag" && b.age >= FRAG_ARM_FRAMES && actions[b.owner].detonate;
            if (!hit && (b.permanent || b.age < b.life) && !detonate) {
                if (b.permanent && b.age + PROJECTED_BULLET_FRAMES > b.life)
                    rollBulletPath(maze, b);
                return true;
            }
            if(!hit&&b.kind==="normal"){
                observe?.({type:"miss",kind:"normal",owner:b.owner,frame,shotId:b.id});
            }
            if (b.kind === "frag") {
                const x = b.x[b.age], y = b.y[b.age];
                const heading = Math.atan2(y - b.y[b.age - 1], x - b.x[b.age - 1]);
                for (let index = 0; index < 7; index++) {
                    const angle = heading + (index + 0.5) * 2 * Math.PI / 7;
                    const shard = newBall(maze, { x, y, angle, seat: b.owner }, -1 - fragmentsMade++, FRAGMENT_LIFE);
                    shard.kind = "fragment";
                    shard.shotId = b.id;
                    shard.firstBounce = 0;
                    fragments.push(shard);
                }
                observe?.({type:"burst",owner:b.owner,frame,x,y,shotId:b.id});
                effects.push({ kind: "frag", x, y, until: frame + 12 });
            }
            if (b.kind !== "fragment")
                active[b.owner]--;
            return false;
        });
        if (fragments.length)
            balls.push(...fragments);
        let self = false;
        for (const [seat, owners] of hits) {
            cars[seat].alive = false;
            if (owners.size === 1 && owners.has(seat))
                self = true;
            for (const owner of owners) {
                if (owner !== seat)
                    cars[owner].score++;
            }
        }
        if (!scoreOnly)
            frames.push(snapshot(cars, balls, frames[frames.length - 1]));
        living = cars.filter((p) => p.alive);
        if (scoreOnly?.events && (hits.has(0) || (cars[0].alive && (living.length === 1 || frame === frameLimit)))) {
            scoreOnly.events.push({ end: traineeEnd(hits.get(0), living.length), sec: Math.round(frame * 100 / FPS) / 100, duel });
        }
        const remainingTeam = living.length <= 1 ||
            (grouped && living.every(car => teams[car.seat] === teams[living[0].seat]));
        if (remainingTeam) {
            game.winner = living[0]?.seat ?? null;
            game.reason = game.winner === null ? "double" : self ? "self" : "hit";
        }
        done = remainingTeam || frame === frameLimit;
    }
    function readState() {
        return {
            frame,
            powerups: supplies ? supplies.crates.map(crate => ({ ...crate })) : [],
            effects: effects.map(effect => ({ ...effect })),
            tanks: cars.map(({ seat, x, y, angle, vx, vy, alive, ready, score }) => {
                const item = supplies?.inventory[seat];
                return {
                    seat, team: teams[seat], x, y, angle, vx, vy, alive, score,
                    cooldown: ready,
                    canFire: alive && ready === 0 && canShoot(seat, item?.kind),
                    canFireNormal: alive && ready === 0 && canShoot(seat),
                    canUsePowerup: alive && ready === 0 && !!item && canShoot(seat, item.kind),
                    powerup: item ? { ...item, ...(item.kind === "gatling" ? { charge: spool[seat] } : {}) } : null,
                };
            }),
            bullets: balls.map(({ id, owner, age, x, y, life, firstBounce, kind, permanent }) => ({
                id, owner, kind, x: x[age], y: y[age],
                remainingFrames: permanent ? LIFE : life - age,
                ...(permanent ? {permanent: true} : {}),
                dangerousToOwner: age >= firstBounce,
                canDetonate: kind === "frag" && age >= FRAG_ARM_FRAMES,
                vx: x[age] - x[Math.max(0, age - 1)],
                vy: y[age] - y[Math.max(0, age - 1)],
            })),
        };
    }
    // Broadcast-only geometry. Never include future trajectories in the bots' snapshots.
    function readPaths(frames=PROJECTED_BULLET_FRAMES) {
        return balls.map(b=>{
            const points=[];
            for(let i=b.age;i<=Math.min(b.life,b.age+frames);i++)points.push([b.x[i],b.y[i]]);
            return {owner:b.owner,points};
        });
    }
    return { game, step, cooldowns, readState, readPaths, get done() { return done; } };
}
function createArenaRound(plans, seed, rotation = 0, {
    powerups = false, teams = plans.map((_, seat) => seat), size, onEvent, permanentBullets = false,
} = {}) {
    const count = plans.length;
    if (count < 2)
        throw new RangeError("至少需要两辆坦克。");
    if (teams.length !== count || !Array.from(teams).every(Number.isSafeInteger) || new Set(teams).size < 2)
        throw new RangeError("至少需要两支队伍，并为每辆车分配队伍。");
    const teamBySeat = Array.from(teams);
    const maze = makeMaze(seed, count, size);
    // Empty score options avoid retaining every frame. The arena renders readState().
    const round = createRound(maze, plans, rotation, {onEvent}, powerups ? seed : undefined, Infinity, teamBySeat, permanentBullets);
    return {
        map: { width: maze.width, height: maze.height, cols: maze.cols, rows: maze.rows, walls: maze.walls, exits: maze.exits },
        advance: inputs => round.step(idle, inputs),
        readState: round.readState,
        readPaths: round.readPaths,
        get done() { return round.done; },
        get winner() { return round.game.winner; },
        get winnerTeam() { return round.game.winner === null ? null : teamBySeat[round.game.winner]; },
    };
}
function play(maze, plans, leg, scoreOnly) {
    const round = createRound(maze, plans, leg, scoreOnly);
    while (!round.done)
        round.step();
    return round.game;
}
function createHumanGame(opponents, seed, leg = 0) {
    const count = opponents.length + 1;
    if (count < 2)
        throw new RangeError("至少需要一个对手。");
    if (!Number.isInteger(leg) || leg < 0 || leg >= count)
        throw new RangeError("Invalid starting rotation");
    return createRound(makeMaze(seed, count), [null, ...opponents], leg);
}
function simulateScores(plans, seed, trace, events) {
    if (plans.length < 2)
        throw new RangeError("至少需要两辆坦克。");
    const maze = makeMaze(seed, plans.length);
    return plans.map((_, leg) => play(maze, plans, leg, { trace, events }).winner);
}
function simulateSeries(plans, seed) {
    if (plans.length < 2)
        throw new RangeError("至少需要两辆坦克。");
    const maze = makeMaze(seed, plans.length);
    return plans.map((_, leg) => play(maze, plans, leg));
}
function simulatePair(a, b, seed) {
    return simulateSeries([a, b], seed);
}
})(engine);
(function(exports){"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.preferredGaps = exports.conditions = exports.initialStrategy = exports.maxStrategyBytes = exports.strategyFormat = void 0;
exports.rejectDuplicates = rejectDuplicates;
exports.parseStrategy = parseStrategy;
exports.strategyFingerprint = strategyFingerprint;
exports.strategyFormat = "tokrace.tanks/2";
exports.maxStrategyBytes = 16 * 1024;
exports.initialStrategy = {
    format: exports.strategyFormat,
    route: "shortest",
    rerouteMs: 1000,
    shoot: "onSight",
};
exports.conditions = ["danger", "crowded", "duel", "blocked", "visible", "hidden", "moving", "stuck"];
exports.preferredGaps = [1, 1.5, 2, 2.5, 3];
function invalid(detail) {
    throw new Error(detail);
}
function rejectDuplicates(raw) {
    const objects = [];
    const tokens = /"(?:[^"\\]|\\.)*"|[{}]/g;
    for (let match; (match = tokens.exec(raw));) {
        const token = match[0];
        if (token === "{")
            objects.push(new Set());
        else if (token === "}")
            objects.pop();
        else if (/^\s*:/.test(raw.slice(tokens.lastIndex))) {
            const key = JSON.parse(token);
            const fields = objects.at(-1);
            if (fields.has(key))
                invalid("Duplicate JSON key / 字段重复 " + key.slice(0, 48));
            fields.add(key);
        }
    }
}
function record(value, allowed, at) {
    if (!value || typeof value !== "object" || Array.isArray(value))
        invalid(at + " must be an object / 需要对象");
    for (const key of Object.keys(value))
        if (!allowed.includes(key))
            invalid(at + "." + key.slice(0, 48) + " unknown field / 未知字段");
    return value;
}
function choice(value, options, at) {
    if (typeof value === "string" && options.includes(value))
        return value;
    return invalid(at + " must be / 可选 " + options.join(" | "));
}
function integer(value, min, max, at) {
    if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max)
        invalid(at + " must be an integer / 请输入整数 " + min + "–" + max);
    return value;
}
function parseStrategy(raw) {
    if (typeof raw !== "string" || new TextEncoder().encode(raw).length > exports.maxStrategyBytes)
        invalid("Expected JSON text up to 16 KiB / 请输入 16 KiB 以内的 JSON 文本");
    let value;
    try {
        value = JSON.parse(raw);
    }
    catch {
        invalid("Invalid JSON / JSON 格式错误");
    }
    rejectDuplicates(raw);
    const settings = ["route", "shoot", "speed", "dodge", "target", "preferredGap", "pursuitMs", "roamRadius"];
    const data = record(value, ["format", "rerouteMs", "targetStability", "fireIntervalMs", "rules", ...settings], "strategy");
    if (data.format !== exports.strategyFormat)
        invalid("format must be / 版本应为 " + exports.strategyFormat);
    const rerouteMs = integer(data.rerouteMs, 250, 3000, "rerouteMs");
    const routes = ["shortest", "fewTurns"];
    const shots = ["onSight", "always"];
    const strategy = {
        format: exports.strategyFormat,
        route: choice(data.route, routes, "route"),
        rerouteMs,
        shoot: choice(data.shoot, shots, "shoot"),
    };
    function addOptions(item, fields, at) {
        if (fields.speed !== undefined)
            item.speed = choice(fields.speed, ["slow", "normal", "fast"], at + "speed");
        if (fields.dodge !== undefined)
            item.dodge = choice(fields.dodge, ["off", "brake", "sidestep"], at + "dodge");
        if (fields.target !== undefined)
            item.target = choice(fields.target, ["nearest", "visible", "leader"], at + "target");
        if (fields.preferredGap !== undefined) {
            const gap = exports.preferredGaps.find(value => value === fields.preferredGap);
            if (gap === undefined)
                invalid(at + "preferredGap must be / 可选 " + exports.preferredGaps.join(" | "));
            item.preferredGap = gap;
        }
        if (fields.pursuitMs !== undefined)
            item.pursuitMs = integer(fields.pursuitMs, 0, 3000, at + "pursuitMs");
        if (fields.roamRadius !== undefined)
            item.roamRadius = integer(fields.roamRadius, 1, 8, at + "roamRadius");
    }
    addOptions(strategy, data, "");
    if (data.targetStability !== undefined) {
        const mode = choice(data.targetStability, ["flexible", "focused"], "targetStability");
        if (mode === "focused")
            strategy.targetStability = mode;
    }
    if (data.fireIntervalMs !== undefined)
        strategy.fireIntervalMs = integer(data.fireIntervalMs, 900, 3000, "fireIntervalMs");
    if (data.rules !== undefined) {
        if (!Array.isArray(data.rules) || data.rules.length > exports.conditions.length)
            invalid("rules must be an array of up to 8 rules / 最多 8 条条件规则");
        const used = new Set();
        const rules = data.rules.map((rawRule, index) => {
            const at = "rules[" + index + "]";
            const r = record(rawRule, ["when", ...settings], at);
            const when = choice(r.when, exports.conditions, at + ".when");
            if (used.has(when))
                invalid(at + " duplicate condition / 条件重复");
            used.add(when);
            const rule = { when };
            if (r.route !== undefined)
                rule.route = choice(r.route, routes, at + ".route");
            if (r.shoot !== undefined)
                rule.shoot = choice(r.shoot, shots, at + ".shoot");
            addOptions(rule, r, at + ".");
            if (Object.keys(rule).length < 2)
                invalid(at + " needs a setting / 请至少写一项策略变更");
            return rule;
        });
        if (rules.length)
            strategy.rules = rules;
    }
    return strategy;
}
function strategyFingerprint(plan) {
    return JSON.stringify({
        route: plan.route, shoot: plan.shoot, rerouteMs: plan.rerouteMs,
        speed: plan.speed ?? "normal", dodge: plan.dodge ?? "off",
        target: plan.target ?? "nearest", targetStability: plan.targetStability ?? "flexible",
        fireIntervalMs: plan.fireIntervalMs ?? 900,
        preferredGap: plan.preferredGap, pursuitMs: plan.pursuitMs, roamRadius: plan.roamRadius,
        rules: (plan.rules ?? []).map(({ when, route, shoot, speed, dodge, target, preferredGap, pursuitMs, roamRadius }) => {
            const base = [when, route, shoot, speed, dodge, target];
            return preferredGap === undefined && pursuitMs === undefined && roamRadius === undefined
                ? base : [...base, preferredGap, pursuitMs, roamRadius];
        }),
    });
}
})(strategy);

export const { createArenaRound } = engine;
export const { parseStrategy } = strategy;
