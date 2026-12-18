import { createArenaRound, maxPlayers, parseStrategy } from "./engine.mjs?v=8";
import { ScriptBot } from "./script-bot.mjs?v=5";
import { powerupTypes } from "./powerups.mjs?v=5";
import { createMatchPlanner } from "./match-planner.mjs";
import { contestants } from "./contestants.mjs?v=3";
import { createHumanControls } from "./human-controls.mjs";
import { brandByPreset, logos } from "./model-brands.mjs";

const colors = [
  "#ff866b", "#56d8e5", "#b8e27a", "#bea1ff", "#f8cc67", "#ff9bd1", "#73b2ff", "#70ebbc",
  "#f19853", "#b3c4e4", "#eeed8e", "#e59cf6", "#6df7ff", "#eb8e9e", "#c3dfb5", "#eee5db",
];
const decisionFrames = 4;
const maxCodeBytes = 64 * 1024;
const ui = Object.fromEntries([
  "board", "roster", "count", "files", "start", "stop", "speed", "seed",
  "clock", "match-status", "notice", "add-bot", "paste-form", "bot-name", "bot-code",
  "paste-add", "powerups", "bot-options", "add-human", "human-controls", "player-status",
  "battlefield", "fullscreen",
].map(id => [id, document.getElementById(id)]));
const context = ui.board.getContext("2d");
const humanControls = createHumanControls(ui["human-controls"]);
function team(details) {
  return { ...details, wins: 0, quantity: 1, slots: [{}] };
}
const roster = [];
const matchPlanner = createMatchPlanner();
let upcoming;
let active = null;
let importing = false;

const logoImages = new Map(Object.entries(logos).map(([id, url]) => {
  const image = new Image();
  image.addEventListener("load", () => { if (!active && upcoming) preview(); });
  image.src = url;
  return [id, image];
}));

function tankColor(entry, teamIndex) {
  return brandByPreset[entry.preset]?.color ?? colors[teamIndex];
}

function makeMark(entry, teamIndex) {
  const mark = document.createElement("span");
  mark.className = "model-mark";
  mark.style.setProperty("--tank-color", tankColor(entry, teamIndex));
  const brand = brandByPreset[entry.preset];
  if (brand) {
    const image = document.createElement("img");
    image.src = logos[brand.logo];
    image.alt = "";
    mark.append(image);
  } else {
    mark.classList.add("no-logo");
    mark.setAttribute("aria-hidden", "true");
  }
  return mark;
}

function tankCount() {
  return roster.reduce((count, entry) => count + entry.quantity, 0);
}

function matchSlots() {
  return roster.flatMap((entry, teamIndex) => entry.slots.slice(0, entry.quantity).map(identity => ({
    identity, teamIndex, entry,
  })));
}

function renderRoster() {
  const count = tankCount();
  const locked = Boolean(active) || importing;
  const remaining = maxPlayers - count;
  const hasHuman = roster.some(entry => entry.human);
  ui.count.textContent = `${count} / ${maxPlayers} 辆`;
  ui.roster.replaceChildren(...roster.map((entry, teamIndex) => {
    const row = document.createElement("li");
    const swatch = makeMark(entry, teamIndex);
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = entry.name;
    name.title = entry.name;
    const quantity = document.createElement("select");
    quantity.className = "quantity";
    quantity.setAttribute("aria-label", `${entry.name}的坦克数量`);
    quantity.title = "坦克数量";
    quantity.disabled = locked || entry.human === true;
    const maxQuantity = entry.human ? 1 : entry.quantity + remaining;
    for (let value = 1; value <= maxQuantity; value++) {
      const option = document.createElement("option");
      option.value = String(value);
      option.textContent = `${value} 辆`;
      quantity.append(option);
    }
    quantity.value = String(entry.quantity);
    quantity.addEventListener("change", () => {
      const value = Number(quantity.value);
      if (active || importing || !Number.isInteger(value) || value < 1 ||
          tankCount() - entry.quantity + value > maxPlayers) return;
      while (entry.slots.length < value) entry.slots.push({});
      entry.quantity = value;
      lineupChanged();
      ui.roster.children[teamIndex].querySelector("select").focus();
    });
    const record = document.createElement("span");
    record.className = "record";
    record.textContent = `${entry.wins} 胜`;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "移除";
    remove.setAttribute("aria-label", `移除 ${entry.name}`);
    remove.disabled = locked;
    remove.addEventListener("click", () => {
      roster.splice(teamIndex, 1);
      lineupChanged();
    });
    row.append(swatch, name, quantity, record, remove);
    return row;
  }));
  ui.start.disabled = locked || roster.length < 2;
  ui.stop.disabled = !active;
  ui.files.disabled = locked || remaining === 0;
  ui["paste-add"].disabled = ui.files.disabled;
  ui["add-human"].disabled = ui.files.disabled || hasHuman;
  ui["add-human"].textContent = hasHuman ? "玩家已加入" : "我来驾驶";
  ui["human-controls"].hidden = !hasHuman;
  const available = contestants.filter(candidate => !roster.some(entry => entry.preset === candidate.preset));
  ui["bot-options"].replaceChildren(...available.map(candidate => {
    const button = document.createElement("button");
    button.type = "button";
    button.disabled = ui.files.disabled;
    button.append(makeMark(candidate, 0), candidate.name);
    button.addEventListener("click", () => addContestant(candidate));
    return button;
  }));
  ui["add-bot"].disabled = ui.files.disabled || available.length === 0;
  if (ui["add-bot"].disabled) setPicker(false);
  ui.powerups.disabled = locked;
}

function setPicker(open) {
  ui["bot-options"].hidden = !open;
  ui["add-bot"].setAttribute("aria-expanded", String(open));
}

function addContestant(candidate) {
  if (active || importing || tankCount() >= maxPlayers ||
      roster.some(({ preset }) => preset === candidate.preset)) return;
  roster.push(team(candidate));
  setPicker(false);
  lineupChanged();
  ui["add-bot"].focus();
  ui.notice.textContent = `${candidate.name} 已加入阵容`;
}

function lineupChanged() {
  upcoming = undefined;
  for (const entry of roster) entry.wins = 0;
  ui["match-status"].textContent = roster.length < 2 ? "加入至少两方参赛" : "阵容已就绪";
  ui["player-status"].textContent = "";
  ui.clock.textContent = "00:00";
  renderRoster();
  preview();
}

function draw(map, state) {
  context.fillStyle = "#0b2026";
  context.fillRect(0, 0, map.width, map.height);
  context.strokeStyle = "#11343b";
  context.lineWidth = 1;
  for (let x = 0; x < map.width; x += 32) {
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, map.height);
    context.stroke();
  }
  for (let y = 0; y < map.height; y += 32) {
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(map.width, y);
    context.stroke();
  }
  context.fillStyle = "#6b8993";
  for (const wall of map.walls) context.fillRect(...wall);
  for (const crate of state.powerups) {
    const { color, mark } = powerupTypes[crate.kind];
    context.save();
    context.translate(crate.x, crate.y);
    context.fillStyle = "#172429";
    context.fillRect(-13, -13, 26, 26);
    context.strokeStyle = color;
    context.lineWidth = 3;
    context.strokeRect(-13, -13, 26, 26);
    context.fillStyle = color;
    context.font = "bold 15px system-ui";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(mark, 0, 1);
    context.restore();
  }
  for (const bullet of state.bullets) {
    const teamIndex = state.tanks[bullet.owner].team;
    context.fillStyle = powerupTypes[bullet.kind]?.color ?? tankColor(roster[teamIndex], teamIndex);
    context.beginPath();
    const radius = bullet.kind === "frag" ? 8 : bullet.kind === "fragment" ? 3 : 5;
    context.arc(bullet.x, bullet.y, radius, 0, 2 * Math.PI);
    context.fill();
  }
  for (const effect of state.effects) {
    context.save();
    context.globalAlpha = Math.min(1, (effect.until - state.frame) / 8);
    context.strokeStyle = powerupTypes[effect.kind].color;
    context.lineWidth = effect.kind === "laser" ? 5 : 3;
    context.beginPath();
    if (effect.kind === "laser") {
      context.moveTo(...effect.points[0]);
      for (const point of effect.points.slice(1)) context.lineTo(...point);
    } else {
      context.arc(effect.x, effect.y, 12 + (12 - effect.until + state.frame) * 2, 0, 2 * Math.PI);
    }
    context.stroke();
    context.restore();
  }
  for (const tank of state.tanks) {
    if (!tank.alive) continue;
    const entry = roster[tank.team];
    const color = tankColor(entry, tank.team);
    const name = entry.name;
    context.save();
    context.translate(tank.x, tank.y);
    context.rotate(tank.angle);
    context.fillStyle = color;
    context.fillRect(-16, -13, 31, 26);
    context.fillRect(8, -4, 20, 8);
    context.fillStyle = "#0b2026";
    context.fillRect(-13, -8, 20, 2);
    context.fillRect(-13, 6, 20, 2);
    context.restore();
    const logo = logoImages.get(brandByPreset[entry.preset]?.logo);
    if (logo?.complete && logo.naturalWidth) {
      context.beginPath();
      context.arc(tank.x, tank.y, 12, 0, 2 * Math.PI);
      context.fillStyle = "#f9fbfc";
      context.fill();
      context.drawImage(logo, tank.x - 9, tank.y - 9, 18, 18);
    }
    if (entry.human) {
      context.beginPath();
      context.arc(tank.x, tank.y, 24, 0, 2 * Math.PI);
      context.strokeStyle = "#ffffff";
      context.lineWidth = 2.5;
      context.stroke();
    }
    context.font = "600 18px system-ui";
    context.textAlign = "center";
    context.lineWidth = 4;
    context.strokeStyle = "#0b2026";
    context.strokeText(name, tank.x, tank.y - 22, 145);
    context.fillStyle = color;
    context.fillText(name, tank.x, tank.y - 22, 145);
    if (tank.powerup) {
      const { color, mark } = powerupTypes[tank.powerup.kind];
      context.fillStyle = color;
      context.fillText(mark, tank.x, tank.y + 31);
    }
  }
  const elapsed = Math.floor(state.frame / 60);
  ui.clock.textContent = `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;
}

function preview() {
  if (roster.length < 2) {
    ui.seed.textContent = "—";
    context.clearRect(0, 0, ui.board.width, ui.board.height);
    return;
  }
  try {
    const slots = matchSlots();
    upcoming ??= matchPlanner.prepare(slots.map(slot => slot.identity));
    const round = buildRound(upcoming, slots);
    ui.seed.textContent = String(upcoming.seed);
    draw(round.map, round.readState());
  } catch (error) {
    ui.notice.textContent = error.message;
  }
}

function buildRound({ seed, rotation }, slots) {
  return createArenaRound(slots.map(({ entry }) => entry.strategy), seed, rotation, {
    powerups: ui.powerups.checked,
    teams: slots.map(({ teamIndex }) => teamIndex),
  });
}

function strategyState(state, me, map, seed) {
  const allies = state.tanks.filter(tank => tank.team === me.team && tank.seat !== me.seat);
  if (!allies.length) return { ...state, allies, map, me, seed };
  return {
    ...state, allies, map, me, seed,
    tanks: state.tanks.filter(tank => tank.team !== me.team || tank.seat === me.seat),
    bullets: state.bullets.filter(bullet => bullet.owner === me.seat || state.tanks[bullet.owner].team !== me.team),
  };
}

async function importFiles(files) {
  importing = true;
  renderRoster();
  const errors = [];
  let added = 0;
  for (const file of files) {
    if (tankCount() >= maxPlayers) {
      errors.push(`最多 ${maxPlayers} 辆车，其余文件未导入`);
      break;
    }
    try {
      if (file.size > maxCodeBytes) throw new Error("文件须小于 64 KB");
      const name = file.name.replace(/\.(m?js|json)$/i, "").slice(0, 32);
      const source = await file.text();
      if (/\.json$/i.test(file.name)) {
        roster.push(team({ name, strategy: parseStrategy(source) }));
      } else if (/\.m?js$/i.test(file.name) && source.trim()) {
        roster.push(team({ name, source }));
      } else {
        throw new Error("请选择非空的 JS、MJS 或 JSON 文件");
      }
      added++;
    } catch (error) {
      errors.push(`${file.name}：${error.message}`);
    }
  }
  importing = false;
  if (added) lineupChanged();
  else renderRoster();
  ui.notice.textContent = [added ? `已导入 ${added} 份策略` : "", ...errors].filter(Boolean).join("。");
}

async function play() {
  if (active || importing || roster.length < 2) return;
  const run = { canceled: false, scripts: [] };
  active = run;
  ui.notice.textContent = "";
  ui["match-status"].textContent = "正在启动参赛策略…";
  renderRoster();
  try {
    const slots = matchSlots();
    const playerSeat = slots.findIndex(({ entry }) => entry.human);
    const identities = slots.map(slot => slot.identity);
    const match = upcoming ?? matchPlanner.prepare(identities);
    const { seed } = match;
    const round = buildRound(match, slots);
    matchPlanner.remember(match, identities);
    upcoming = undefined;
    ui.seed.textContent = String(seed);
    draw(round.map, round.readState());
    for (const [seat, { entry }] of slots.entries()) {
      if (!entry.source) continue;
      run.scripts.push({ seat, bot: new ScriptBot(entry) });
      // Register each rejection immediately, including if a later constructor throws.
      run.scripts.at(-1).bot.started.catch(() => {});
    }
    await Promise.all(run.scripts.map(({ bot }) => bot.started));
    if (run.canceled) return;
    if (playerSeat >= 0) {
      humanControls.setPlaying(true);
      if (matchMedia("(max-width: 780px)").matches) {
        ui.board.closest(".field").scrollIntoView({ block: "start" });
      }
    }
    ui["match-status"].textContent = `对战中 · ${roster.length} 队 · ${slots.length} 辆车`;
    while (!run.canceled && !round.done) {
      const startedAt = performance.now();
      const state = round.readState();
      const inputs = [];
      await Promise.all(run.scripts.map(async ({ seat, bot }) => {
        const me = state.tanks[seat];
        if (me.alive) inputs[seat] = await bot.decide(strategyState(state, me, round.map, seed));
      }));
      if (run.canceled) break;
      const player = state.tanks[playerSeat];
      if (player?.alive) inputs[playerSeat] = humanControls.read(player);
      for (let index = 0; index < decisionFrames && !round.done; index++) round.advance(inputs);
      const nextState = round.readState();
      if (player?.alive && !nextState.tanks[playerSeat].alive) {
        humanControls.setPlaying(false);
        ui["player-status"].textContent = "你已出局，可以继续观战。";
      }
      draw(round.map, nextState);
      const delay = decisionFrames * 1000 / 60 / Number(ui.speed.value);
      await new Promise(resolve => setTimeout(resolve, Math.max(0, delay - (performance.now() - startedAt))));
    }
    if (run.canceled) return;
    const winner = round.winnerTeam === null ? null : roster[round.winnerTeam];
    if (winner) winner.wins++;
    ui["match-status"].textContent = winner ? `${winner.name}${winner.quantity > 1 ? "队" : ""} 获胜` : "本局平局";
  } catch (error) {
    if (!run.canceled) {
      ui["match-status"].textContent = "对战中止";
      ui.notice.textContent = error.message;
    }
  } finally {
    humanControls.setPlaying(false);
    for (const { bot } of run.scripts) bot.dispose();
    active = null;
    renderRoster();
  }
}

ui.files.addEventListener("change", () => {
  const files = [...ui.files.files];
  ui.files.value = "";
  if (files.length) void importFiles(files);
});
ui["paste-form"].addEventListener("submit", event => {
  event.preventDefault();
  if (active || importing || tankCount() >= maxPlayers) return;
  const name = ui["bot-name"].value.trim();
  const source = ui["bot-code"].value.trim();
  try {
    if (!name || !source) throw new Error("请填写参赛名称和策略代码");
    if (new TextEncoder().encode(source).byteLength > maxCodeBytes) {
      throw new Error("策略须小于 64 KB");
    }
    const entry = source.startsWith("{") ? { name, strategy: parseStrategy(source) } : { name, source };
    roster.push(team(entry));
    event.currentTarget.reset();
    lineupChanged();
    ui.notice.textContent = `${name} 已加入阵容`;
  } catch (error) {
    ui.notice.textContent = error.message;
  }
});
ui["add-bot"].addEventListener("click", () => {
  setPicker(ui["bot-options"].hidden);
});
ui["add-human"].addEventListener("click", () => {
  if (active || importing || tankCount() >= maxPlayers || roster.some(entry => entry.human)) return;
  roster.push(team({ name: "玩家", human: true }));
  ui.speed.value = "1";
  lineupChanged();
});
ui.powerups.addEventListener("change", lineupChanged);
ui.start.addEventListener("click", play);
ui.stop.addEventListener("click", () => {
  if (!active) return;
  active.canceled = true;
  humanControls.setPlaying(false);
  for (const { bot } of active.scripts) bot.dispose();
  ui["match-status"].textContent = "已停止";
});

function isExpanded() {
  return document.fullscreenElement === ui.battlefield ||
    ui.battlefield.classList.contains("expanded");
}

function renderFullscreenButton() {
  const expanded = isExpanded();
  ui.fullscreen.textContent = expanded ? "退出全屏" : "全屏";
  ui.fullscreen.setAttribute("aria-pressed", String(expanded));
}

function setExpanded(expanded) {
  ui.battlefield.classList.toggle("expanded", expanded);
  document.body.classList.toggle("arena-expanded", expanded);
  renderFullscreenButton();
}

async function toggleFullscreen() {
  if (document.fullscreenElement === ui.battlefield) {
    await document.exitFullscreen();
  } else if (isExpanded()) {
    setExpanded(false);
  } else {
    try {
      if (!ui.battlefield.requestFullscreen) {
        setExpanded(true);
        return;
      }
      await ui.battlefield.requestFullscreen();
    } catch {
      setExpanded(true);
    }
  }
}

ui.fullscreen.addEventListener("click", toggleFullscreen);
ui.board.addEventListener("click", () => { if (!isExpanded()) void toggleFullscreen(); });
document.addEventListener("fullscreenchange", renderFullscreenButton);
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && ui.battlefield.classList.contains("expanded")) setExpanded(false);
});
renderRoster();
preview();
