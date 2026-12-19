import { bufferedBroadcast } from "./broadcast-buffer.mjs?v=3";
import { createCommentarySource, liveEvents, scheduledCommentary } from "./live-commentary.mjs?v=8";
import { matchObserver } from "./tactics.mjs?v=4";
import { exportHighlights } from "./highlight-video.mjs?v=8";
import { voiceDesk } from "./commentary.mjs?v=8";
import { mountCup } from "./cup-ui.mjs?v=12";
import { mountLeague } from "./league-ui.mjs?v=6";
import { createArenaRound, parseStrategy } from "./engine.mjs?v=14";
import { ScriptBot } from "./script-bot.mjs?v=6";
import { powerupTypes } from "./powerups.mjs?v=5";
import { createMatchPlanner } from "./match-planner.mjs?v=6";
import { makeMaze, resolveMapSize, COLS, ROWS } from "./maze-generator.mjs?v=6";
import { contestants } from "./contestants.mjs?v=5";
import { createHumanControls } from "./human-controls.mjs";
import { brandByPreset, logos } from "./model-brands.mjs?v=3";

const colors = [
  "#ff866b", "#56d8e5", "#b8e27a", "#bea1ff", "#f8cc67", "#ff9bd1", "#73b2ff", "#70ebbc",
  "#f19853", "#b3c4e4", "#eeed8e", "#e59cf6", "#6df7ff", "#eb8e9e", "#c3dfb5", "#eee5db",
];
const decisionFrames = 4;
const maxCodeBytes = 64 * 1024;
const ui = Object.fromEntries([
  "board", "roster", "count", "files", "start", "stop", "speed", "seed",
  "clock", "match-status", "notice", "add-bot", "paste-form", "bot-name", "bot-code",
  "paste-add", "powerups", "permanent-bullets", "bot-options", "add-human", "human-controls", "player-status",
  "battlefield", "fullscreen", "playback", "theme", "map-auto", "map-cols", "map-rows", "map-size-info",
].map(id => [id, document.getElementById(id)]));
const context = ui.board.getContext("2d");
const boardColors = {
  dark: { ground: "#0b2026", grid: "#11343b", wall: "#6b8993", outline: "#0b2026", ring: "#fff", crate: "#172429" },
  light: { ground: "#f5f8fa", grid: "#e0e8ed", wall: "#8499a6", outline: "#fff", ring: "#172c37", crate: "#243b49", label: "#162a34" },
};
const background = document.createElement("canvas");
let cachedBoard;
let theme = "dark";
let scene;
let paintRequest = 0;
let displayedClock;
const desk=voiceDesk();
const commentarySource=createCommentarySource();
const voiceSetting=id=>document.getElementById(id);
voiceSetting("voice-menu").onclick=()=>{voiceSetting("voice-panel").showModal();void commentarySource.preload();};
voiceSetting("voice-close").onclick=()=>voiceSetting("voice-panel").close();
async function sampleVoice(tag,bindings) {
  desk.unlock();
  await commentarySource.ready;
  const selection=commentarySource.choose({tag,bindings});
  if(!selection)return;
  const {text}=selection;
  const box=voiceSetting("voice-state");
  const line=desk.prepare(null,text,5);
  const buffer=await commentarySource.audio(selection,desk.context()).catch(()=>null);
  if(buffer)desk.attach(line,buffer);
  desk.present(line,true,value=>{box.textContent=value;});
}
voiceSetting("voice-test").onclick=()=>sampleVoice("非对称开局_1打N",{"阵营A":"GPTAstra","阵营B":"豆包",N:100});
voiceSetting("voice-tactical-test").onclick=()=>sampleVoice("接续_Laser_起",{"坦克A":"豆包","坦克B":"GPTAstra"});
const autoCamera=document.getElementById("arena-camera");
const exportButton=document.getElementById("arena-export");
const videoStatus=document.getElementById("arena-video-status");
let arenaHighlights,view,focus;
const narration=document.getElementById("arena-voice");
const mute=document.getElementById("arena-mute");
const gameLine=document.getElementById("arena-line");
mute.onclick=()=>{
  const off=mute.textContent==="静音";
  desk.mute(off);mute.textContent=off?"打开声音":"静音";
};
const humanControls = createHumanControls(ui["human-controls"]);
function team(details) {
  return { ...details, wins: 0, quantity: 1, slots: [{}] };
}
const roster = [];
const matchPlanner = createMatchPlanner();
let upcoming;
let active = null;
let importing = false;
let manualSize = { cols: COLS, rows: ROWS };

const logoImages = new Map(Object.entries(logos).map(([id, url]) => {
  const image = new Image();
  image.addEventListener("load", () => { if (!active && upcoming) preview(); });
  image.src = url;
  return [id, image];
}));

function tankColor(entry, teamIndex) {
  return brandByPreset[entry.preset]?.color ?? colors[teamIndex % colors.length];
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

function selectedMapSize() {
  return ui["map-auto"].checked ? undefined : manualSize;
}

function renderMapControls(locked = Boolean(active) || importing) {
  const auto = ui["map-auto"].checked;
  ui["map-auto"].disabled = locked;
  ui["map-cols"].disabled = locked || auto;
  ui["map-rows"].disabled = locked || auto;
  const dimensions = resolveMapSize(tankCount(), selectedMapSize());
  ui["map-cols"].value = auto ? dimensions.cols : manualSize.cols;
  ui["map-rows"].value = auto ? dimensions.rows : manualSize.rows;
  const expanded = !auto && (dimensions.cols !== manualSize.cols || dimensions.rows !== manualSize.rows);
  ui["map-size-info"].textContent = expanded
    ? `阵容需要更多出生格，实际使用 ${dimensions.cols} 列 × ${dimensions.rows} 行。`
    : `当前地图 ${dimensions.cols} 列 × ${dimensions.rows} 行`;
}

function mapSettingsChanged() {
  if (active || importing) return;
  if (!ui["map-auto"].checked) {
    const size = { cols: ui["map-cols"].valueAsNumber, rows: ui["map-rows"].valueAsNumber };
    try {
      resolveMapSize(tankCount(), size);
      manualSize = size;
      ui.notice.textContent = "";
    } catch (error) {
      ui.notice.textContent = error.message;
      renderMapControls();
      return;
    }
  }
  upcoming = undefined;
  renderMapControls();
  preview();
}

function renderRoster() {
  const count = tankCount();
  const locked = Boolean(active) || importing;
  const hasHuman = roster.some(entry => entry.human);
  ui.count.textContent = `${count} 辆`;
  ui.roster.replaceChildren(...roster.map((entry, teamIndex) => {
    const row = document.createElement("li");
    const swatch = makeMark(entry, teamIndex);
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = entry.name;
    name.title = entry.name;
    const quantity = document.createElement("input");
    quantity.type = "number";
    quantity.inputMode = "numeric";
    quantity.min = "1";
    quantity.step = "1";
    quantity.className = "quantity";
    quantity.setAttribute("aria-label", `${entry.name}的坦克数量`);
    quantity.title = "坦克数量";
    quantity.disabled = locked || entry.human === true;
    quantity.value = String(entry.quantity);
    quantity.addEventListener("change", () => {
      const value = quantity.valueAsNumber;
      if (active || importing || !Number.isSafeInteger(value) || value < 1) {
        quantity.value = String(entry.quantity);
        return;
      }
      if (value === entry.quantity) return;
      const hadFocus = document.activeElement === quantity;
      while (entry.slots.length < value) entry.slots.push({});
      entry.quantity = value;
      lineupChanged();
      if (hadFocus) ui.roster.children[teamIndex].querySelector(".quantity").focus({ preventScroll: true });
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
  updatePlayback();
  ui.files.disabled = locked;
  ui["paste-add"].disabled = ui.files.disabled;
  ui["add-human"].disabled = ui.files.disabled || hasHuman;
  ui["add-human"].textContent = hasHuman ? "玩家已加入" : "我来驾驶";
  ui["human-controls"].hidden = !hasHuman;
  const available = contestants.filter(candidate => !roster.some(entry => entry.preset === candidate.preset));
  // Keep the two Astra versions adjacent without changing the benchmark seat IDs.
  const ultimate = available.findIndex(entry => entry.preset === "summit");
  if (ultimate >= 0) {
    const [entry] = available.splice(ultimate, 1);
    const original = available.findIndex(item => item.preset === "codex-astra");
    available.splice(original + 1, 0, entry);
  }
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
  narration.disabled=locked;
  ui.powerups.disabled = locked;
  ui["permanent-bullets"].disabled = locked;
  renderMapControls(locked);
}

function setPicker(open) {
  ui["bot-options"].hidden = !open;
  ui["add-bot"].setAttribute("aria-expanded", String(open));
}

function addContestant(candidate) {
  if (active || importing || roster.some(({ preset }) => preset === candidate.preset)) return;
  roster.push(team(candidate));
  setPicker(false);
  lineupChanged();
  ui["add-bot"].focus();
  ui.notice.textContent = `${candidate.name} 已加入阵容`;
}

function lineupChanged() {
  exportButton.hidden=true;arenaHighlights=null;videoStatus.textContent="";focus=null;view=null;
  desk.stop();gameLine.parentElement.hidden=true;
  upcoming = undefined;
  for (const entry of roster) entry.wins = 0;
  ui["match-status"].textContent = roster.length < 2 ? "加入至少两方参赛" : "阵容已就绪";
  ui["player-status"].textContent = "";
  updateClock(0);
  renderRoster();
  preview();
}

function prepareBoard(map) {
  if (cachedBoard?.map === map && cachedBoard.theme === theme) return cachedBoard;
  const palette = boardColors[theme];
  const scale = Math.min(1, 1280 / map.width, 800 / map.height);
  const width = Math.round(map.width * scale);
  const height = Math.round(map.height * scale);
  if (ui.board.width !== width) ui.board.width = width;
  if (ui.board.height !== height) ui.board.height = height;
  background.width = width;
  background.height = height;
  const paint = background.getContext("2d", { alpha: false });
  const scaleX = width / map.width, scaleY = height / map.height;
  paint.setTransform(scaleX, 0, 0, scaleY, 0, 0);
  paint.fillStyle = palette.ground;
  paint.fillRect(0, 0, map.width, map.height);
  paint.strokeStyle = palette.grid;
  paint.lineWidth = 1;
  paint.beginPath();
  for (let x = 0; x < map.width; x += 32) {
    paint.moveTo(x, 0);
    paint.lineTo(x, map.height);
  }
  for (let y = 0; y < map.height; y += 32) {
    paint.moveTo(0, y);
    paint.lineTo(map.width, y);
  }
  paint.stroke();
  paint.fillStyle = palette.wall;
  for (const wall of map.walls) paint.fillRect(...wall);
  cachedBoard = { map, theme, palette, scaleX, scaleY, labels: new Map() };
  return cachedBoard;
}

function teamLabel(labels, entry, teamIndex, palette) {
  if (labels.has(teamIndex)) return labels.get(teamIndex);
  const image = document.createElement("canvas");
  image.width = 153;
  image.height = 26;
  const text = image.getContext("2d");
  text.font = "600 18px system-ui";
  text.textAlign = "center";
  text.lineWidth = 4;
  text.strokeStyle = palette.outline;
  text.strokeText(entry.name, image.width / 2, 20, 145);
  text.fillStyle = palette.label ?? tankColor(entry, teamIndex);
  text.fillText(entry.name, image.width / 2, 20, 145);
  labels.set(teamIndex, image);
  return image;
}

function updateClock(frame) {
  const elapsed = Math.floor(frame / 60);
  if (elapsed === displayedClock) return;
  displayedClock = elapsed;
  ui.clock.textContent = `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;
}

function draw(map, state, from, oldBullets, progress) {
  const { palette, scaleX, scaleY, labels } = prepareBoard(map);
  context.setTransform(1, 0, 0, 1, 0, 0);
  const subject=autoCamera.checked&&!active?.playerAlive&&state.tanks.length>1?focus:null;
  const zoom=subject?Math.min(3.2,Math.max(1.35,map.width/480)):1;
  const aim=subject??{x:map.width/2,y:map.height/2};
  if(view?.map!==map)view={map,x:aim.x,y:aim.y,zoom:1};
  view.zoom+=(zoom-view.zoom)*.13;
  const bounds=(u,max)=>Math.max(max/(2*view.zoom),Math.min(max*(1-1/(2*view.zoom)),u));
  view.x=bounds(view.x+(aim.x-view.x)*.14,map.width);
  view.y=bounds(view.y+(aim.y-view.y)*.14,map.height);
  const left=view.x-map.width/(2*view.zoom),top=view.y-map.height/(2*view.zoom);
  context.setTransform(view.zoom,0,0,view.zoom,-left*scaleX*view.zoom,-top*scaleY*view.zoom);
  context.drawImage(background, 0, 0);
  context.scale(scaleX,scaleY);
  for (const crate of state.powerups) {
    const { color, mark } = powerupTypes[crate.kind];
    context.save();
    context.translate(crate.x, crate.y);
    context.fillStyle = palette.crate;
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
    const previous = oldBullets?.get(bullet.id) ?? bullet;
    const x = previous.x + (bullet.x - previous.x) * progress;
    const y = previous.y + (bullet.y - previous.y) * progress;
    const teamIndex = state.tanks[bullet.owner].team;
    context.fillStyle = powerupTypes[bullet.kind]?.color ?? tankColor(roster[teamIndex], teamIndex);
    context.beginPath();
    const radius = bullet.kind === "frag" ? 8 : bullet.kind === "fragment" ? 3 : 5;
    context.arc(x, y, radius, 0, 2 * Math.PI);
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
    if (tank.x<left-60 || tank.x>left+map.width/view.zoom+60 ||
        tank.y<top-60 || tank.y>top+map.height/view.zoom+60) continue;
    const previous = from?.tanks[tank.seat] ?? tank;
    const x = previous.x + (tank.x - previous.x) * progress;
    const y = previous.y + (tank.y - previous.y) * progress;
    const turn = tank.angle - previous.angle;
    const angle = previous.angle + Math.atan2(Math.sin(turn), Math.cos(turn)) * progress;
    const entry = roster[tank.team];
    const color = tankColor(entry, tank.team);
    context.save();
    context.translate(x, y);
    context.rotate(angle);
    context.fillStyle = color;
    context.fillRect(-16, -13, 31, 26);
    context.fillRect(8, -4, 20, 8);
    context.fillStyle = palette.ground;
    context.fillRect(-13, -8, 20, 2);
    context.fillRect(-13, 6, 20, 2);
    context.restore();
    const logo = logoImages.get(brandByPreset[entry.preset]?.logo);
    if (logo?.complete && logo.naturalWidth) {
      context.beginPath();
      context.arc(x, y, 12, 0, 2 * Math.PI);
      context.fillStyle = "#f9fbfc";
      context.fill();
      context.drawImage(logo, x - 9, y - 9, 18, 18);
    }
    if (entry.human) {
      context.beginPath();
      context.arc(x, y, 24, 0, 2 * Math.PI);
      context.strokeStyle = palette.ring;
      context.lineWidth = 2.5;
      context.stroke();
    }
    const label = teamLabel(labels, entry, tank.team, palette);
    context.drawImage(label, x - label.width / 2, y - 42);
    if (tank.powerup) {
      const { color, mark } = powerupTypes[tank.powerup.kind];
      context.fillStyle = color;
      context.font = "600 18px system-ui";
      context.textAlign = "center";
      context.textBaseline = "alphabetic";
      context.fillText(mark, x, y + 31);
    }
  }
  if (view.zoom>1.24) {
    const w=Math.min(150,ui.board.width*.23),h=w*ui.board.height/ui.board.width;
    const x=ui.board.width-w-10,y=10;
    context.setTransform(1,0,0,1,0,0);
    context.drawImage(background,x,y,w,h);
    context.strokeStyle=palette.ring;context.lineWidth=1.5;
    context.strokeRect(x+w*left/map.width,y+h*top/map.height,w/view.zoom,h/view.zoom);
  }
  updateClock(state.frame);
}

function paintScene(time) {
  paintRequest = 0;
  if (!scene) return;
  const progress = scene.duration ? Math.min(1, Math.max(0, (time - scene.time) / scene.duration)) : 1;
  draw(scene.map, scene.state, scene.previous, scene.oldBullets, progress);
  if (progress < 1) requestPaint();
}

function requestPaint() {
  if (!paintRequest) paintRequest = requestAnimationFrame(paintScene);
}

function present(map, state, animate = false, immediate = false) {
  const previous = animate && scene?.map === map ? scene.state : undefined;
  const now = performance.now();
  const duration = previous ? Math.min(125, Math.max(8, now - scene.time)) : 0;
  const oldBullets = previous ? new Map(previous.bullets.map(bullet => [bullet.id, bullet])) : undefined;
  scene = { map, state, previous, oldBullets, time: now, duration };
  if(immediate) {
    if(paintRequest)cancelAnimationFrame(paintRequest);
    paintScene(now);
  } else requestPaint();
}

function preview() {
  if (roster.length < 2) {
    ui.seed.textContent = "—";
    const map = makeMaze(0, Math.max(tankCount(), 2), selectedMapSize());
    present(map, { frame: 0, tanks: [], bullets: [], powerups: [], effects: [] });
    return;
  }
  try {
    const slots = matchSlots();
    upcoming ??= matchPlanner.prepare(slots.map(slot => slot.identity), selectedMapSize());
    const round = buildRound(upcoming, slots);
    ui.seed.textContent = String(upcoming.seed);
    present(round.map, round.readState());
  } catch (error) {
    ui.notice.textContent = error.message;
  }
}

function buildRound({ seed, rotation, size }, slots, onEvent) {
  return createArenaRound(slots.map(({ entry }) => entry.strategy), seed, rotation, {
    powerups: ui.powerups.checked,
    permanentBullets: ui["permanent-bullets"].checked,
    teams: slots.map(({ teamIndex }) => teamIndex), onEvent,
    size,
  });
}

function strategyState(state, me, hasAllies) {
  if (!hasAllies) return { ...state, allies: [], me };
  const allies = state.tanks.filter(tank => tank.team === me.team && tank.seat !== me.seat);
  return {
    ...state, allies, me,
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
  const run = { canceled: false, paused: false, ready: false, scripts: [] };
  active = run;
  arenaHighlights=null;exportButton.hidden=true;videoStatus.textContent="";focus=null;view=null;
  const comment=narration.checked;
  gameLine.parentElement.hidden=!comment;
  mute.textContent="静音";
  if(comment)desk.begin(s=>{gameLine.textContent=s;});
  else desk.stop();
  ui.notice.textContent = "";
  ui["match-status"].textContent = "正在启动参赛策略…";
  renderRoster();
  try {
    const slots = matchSlots();
    const playerSeat = slots.findIndex(({ entry }) => entry.human);
    const identities = slots.map(slot => slot.identity);
    const match = upcoming ??= matchPlanner.prepare(identities, selectedMapSize());
    const { seed } = match;
    const buffered=comment && playerSeat<0;

    const recordedEvents=[];
    let observer;
    const round = buildRound(match, slots, event=>{
      if(comment)recordedEvents.push(event);
      observer.event(event);
    });
    const entrants=roster.map(({name,preset,quantity,human})=>({name,preset,quantity,human}));
    observer=matchObserver(round.map,entrants);
    const spoken=[];
    const eventMapper=comment?liveEvents(entrants):null;
    const scheduleVoice=buffered?scheduledCommentary(desk,commentarySource,{
      onPresent:(frame,text,level,selection)=>spoken.push({frame,text,level,selection}),
    }):null;
    function writeCaption(cues){
      for(const cue of Array.isArray(cues)?cues:[cues]){
        const text=cue&&commentarySource.line(cue);
        if(text){gameLine.textContent=text;break;}
      }
    }
    const names=entrants.map(entry=>entry.name);
    if(comment&&!buffered)writeCaption(eventMapper.opening());
    matchPlanner.remember(match, identities);
    upcoming = undefined;
    ui.seed.textContent = String(seed);
    let state = round.readState();
    observer.observe(state);
    present(round.map, state);
    for (const [seat, { entry }] of slots.entries()) {
      if (!entry.source) continue;
      run.scripts.push({ seat, hasAllies: entry.quantity > 1, bot: new ScriptBot(entry, { map: round.map, seed }) });
      // Register each rejection immediately, including if a later constructor throws.
      run.scripts.at(-1).bot.started.catch(() => {});
    }
    await Promise.all(run.scripts.map(({ bot }) => bot.started));
    if (run.canceled) return;
    run.ready = true;
    run.playerAlive = playerSeat >= 0;
    updatePlayback();
    if (playerSeat >= 0) {
      humanControls.setPlaying(true);
      if (matchMedia("(max-width: 780px)").matches) {
        ui.board.closest(".field").scrollIntoView({ block: "start" });
      }
    }
    run.status = `对战中 · ${roster.length} 队 · ${slots.length} 辆车`;
    if(buffered) {
      run.broadcast=bufferedBroadcast({
        warmup(ms){ui["match-status"].textContent="转播准备中 · "+(ms/1000).toFixed(1)+" 秒";},
        render(picture){
          focus=picture.focus;
          present(round.map,picture.state,false,true);
          if(ui["match-status"].textContent!==run.status)ui["match-status"].textContent=run.status;
        },
      });
      run.broadcast.capture({state,names},0,at=>scheduleVoice(eventMapper.opening(),at,0));
    } else ui["match-status"].textContent = run.status;
    while (!run.canceled && !round.done) {
      if (run.paused) await waitForResume(run);
      if (run.canceled) break;
      const startedAt = performance.now();
      const inputs = [];
      await Promise.all(run.scripts.map(async ({ seat, bot, hasAllies }) => {
        const me = state.tanks[seat];
        if (me.alive) inputs[seat] = await bot.decide(strategyState(state, me, hasAllies));
      }));
      if (run.paused) await waitForResume(run);
      if (run.canceled) break;
      const player = state.tanks[playerSeat];
      if (player?.alive) inputs[playerSeat] = humanControls.read(player);
      const stepMs=1000 / 60 / Number(ui.speed.value);
      for (let index = 0; index < decisionFrames && !round.done; index++) {
        round.advance(inputs);
        if(!buffered) continue;
        state=round.readState();
        const observation=observer.observe(state,round.done);
        const cues=eventMapper.frame(state,recordedEvents.splice(0),observation,round.done,round.winnerTeam);
        run.broadcast.capture({state,names,focus:observation.focus,done:round.done},stepMs,at=>{
          if(!Array.isArray(cues))return scheduleVoice(cues,at,state.frame);
          for(const cue of cues){
            const play=scheduleVoice(cue,at,state.frame);
            if(play)return play;
          }
        });
      }
      const nextState = buffered?state:round.readState();
      if (player?.alive && !nextState.tanks[playerSeat].alive) {
        run.playerAlive = false;
        humanControls.setPlaying(false);
        ui["player-status"].textContent = "你已出局，可以继续观战。";
      }
      if(!buffered){
        const observation=observer.observe(nextState,round.done);
        focus=observation.focus;
        if(comment&&(recordedEvents.length||nextState.frame%60===0||round.done)){
          writeCaption(eventMapper.frame(nextState,recordedEvents.splice(0),observation,round.done,round.winnerTeam));
        }
        present(round.map,nextState,!round.done);
      }
      state = nextState;
      const delay = decisionFrames * stepMs;
      const remaining = delay - (performance.now() - startedAt);
      if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
      else if (!run.scripts.length) await new Promise(resolve => requestAnimationFrame(resolve));
    }
    if (run.canceled) return;
    if (run.broadcast && !await run.broadcast.finish()) return;
    if (run.canceled) return;
    const winner = round.winnerTeam === null ? null : roster[round.winnerTeam];
    if (winner) winner.wins++;
    arenaHighlights={clips:observer.highlights(winner?.name),teams:entrants,spoken};
    exportButton.hidden=!arenaHighlights.clips.length;
    ui["match-status"].textContent = winner ? `${winner.name}${winner.quantity > 1 ? "队" : ""} 获胜` : "本局平局";
  } catch (error) {
    desk.stop();
    if (!run.canceled) {
      ui["match-status"].textContent = "对战中止";
      ui.notice.textContent = error.message;
    }
  } finally {
    run.broadcast?.stop();
    humanControls.setPlaying(false);
    for (const { bot } of run.scripts) bot.dispose();
    active = null;
    renderRoster();
  }
}

function updatePlayback() {
  ui.playback.disabled = active ? !active.ready || active.canceled : importing || roster.length < 2;
  ui.playback.textContent = active?.canceled || !active ? "开始" : active.paused ? "继续" : active.ready ? "暂停" : "启动中";
}

function waitForResume(run) {
  return new Promise(resolve => { run.resume = resolve; });
}

function wakeRun(run) {
  run.resume?.();
  run.resume = undefined;
}

function togglePlayback() {
  const run = active;
  if (!run) {
    void play();
    return;
  }
  if (!run.ready || run.canceled) return;
  run.paused = !run.paused;
  desk.pause(run.paused);
  run.broadcast?.pause(run.paused);
  if (run.paused) {
    humanControls.setPlaying(false);
    if (scene) present(scene.map, scene.state);
  } else {
    humanControls.setPlaying(run.playerAlive);
    wakeRun(run);
  }
  ui["match-status"].textContent = run.paused ? "已暂停" : run.status;
  updatePlayback();
}

ui.files.addEventListener("change", () => {
  const files = [...ui.files.files];
  ui.files.value = "";
  if (files.length) void importFiles(files);
});
ui["paste-form"].addEventListener("submit", event => {
  event.preventDefault();
  if (active || importing) return;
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
  if (active || importing || roster.some(entry => entry.human)) return;
  roster.push(team({ name: "玩家", human: true }));
  ui.speed.value = "1";
  lineupChanged();
});
ui.powerups.addEventListener("change", lineupChanged);
ui["permanent-bullets"].addEventListener("change", lineupChanged);
for (const id of ["map-cols", "map-rows"]) ui[id].addEventListener("change", mapSettingsChanged);
ui["map-auto"].addEventListener("change", () => {
  renderMapControls();
  mapSettingsChanged();
});
ui.start.addEventListener("click", play);
ui.playback.addEventListener("click", togglePlayback);
ui.stop.addEventListener("click", () => {
  if (!active) return;
  active.canceled = true;
  active.broadcast?.stop();
  desk.stop();gameLine.parentElement.hidden=true;
  wakeRun(active);
  updatePlayback();
  humanControls.setPlaying(false);
  for (const { bot } of active.scripts) bot.dispose();
  ui["match-status"].textContent = "已停止";
});

function setTheme(value) {
  theme = value;
  document.documentElement.dataset.theme = value;
  ui.theme.setAttribute("aria-pressed", String(value === "light"));
  ui.theme.textContent = value === "light" ? "深色模式" : "浅色模式";
  if (scene) requestPaint();
}

try {
  setTheme(localStorage.getItem("tank-arena-theme") === "light" ? "light" : "dark");
} catch {
  setTheme("dark");
}
ui.theme.addEventListener("click", () => {
  setTheme(theme === "dark" ? "light" : "dark");
  try { localStorage.setItem("tank-arena-theme", theme); } catch {}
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

autoCamera.onchange=()=>{view=null;requestPaint();};
exportButton.onclick=async()=>{
  if(!arenaHighlights)return;
  exportButton.disabled=true;
  try {
    await exportHighlights({...arenaHighlights,commentarySource,environment:{tankColor,logoImages,brandByPreset},
      status:text=>{videoStatus.textContent=text;}});
  } catch(error) {videoStatus.textContent=error.message;}
  finally {exportButton.disabled=false;}
};
ui.fullscreen.addEventListener("click", toggleFullscreen);
ui.board.addEventListener("click", () => { if (!isExpanded()) void toggleFullscreen(); });
document.addEventListener("fullscreenchange", renderFullscreenButton);
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && ui.battlefield.classList.contains("expanded")) setExpanded(false);
});
renderRoster();
preview();


const matchSettings = () => ({
  size: selectedMapSize(),
  powerups: ui.powerups.checked,
  permanentBullets: ui["permanent-bullets"].checked,
});
const cup = mountCup({ desk, commentarySource, contestants, roster, makeMark, tankColor, logoImages, brandByPreset,
  settings: matchSettings });
mountLeague({ cup,
  contestants, roster, makeMark,
  busy: () => Boolean(active) || importing,
  settings: matchSettings,
});
