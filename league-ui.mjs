import { createArenaRound } from "./engine.mjs?v=10";
import { ScriptBot } from "./script-bot.mjs?v=6";
import { makeMaps, fixtures, standings, cycleDetector, csvData } from "./league.mjs?v=2";
import { snapshot } from "./league-results.mjs?v=4";

const el = id => document.getElementById(id);
const label = (id, value) => { el(id).textContent = value; };
const rate = (wins, total) => total ? (100 * wins / total).toFixed(1) + "%" : "—";
const seed = () => crypto.getRandomValues(new Uint32Array(1))[0];
const storageKey = "tank-league-recent-v1";
function cell(row, value) {
  const td = row.insertCell();
  td.textContent = value;
  return td;
}

async function duel(run, match, display) {
  const { a, b, seed, size, powerups } = match;
  const entries = [run.entries[a], run.entries[b]];
  const round = createArenaRound(entries.map(e => e.strategy), seed, 0, { size, powerups });
  const loop = cycleDetector(powerups);
  const bots = run.bots;
  try {
    for (const [seat, entry] of entries.entries()) {
      if (!entry.source) continue;
      bots[seat] = new ScriptBot(entry, {map:round.map, seed});
      bots[seat].started.catch(() => {});
    }
    await Promise.all(bots.map(bot => bot?.started));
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
      const inputs = await Promise.all(entries.map((_, seat) =>
        bots[seat]?.decide({...state, me:state.tanks[seat], allies:[]})
      ));
      for (let i=0;i<4 && !round.done;i++) round.advance(inputs);
      if (!bots.length && state.frame % 120 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }
    if (round.done) return {...match, frames:round.readState().frame,
      winner:round.winner === null ? null : [a,b][round.winner]};
  } finally {
    for (const bot of bots) bot?.dispose();
    bots.length = 0;
  }
}

export function mountLeague({ contestants, roster, makeMark, busy, settings }) {
  const view = el("league");
  const link = el("league-link");
  const layout = document.querySelector(".layout");
  let custom = false, run = null, recent = null, selected = null;
  try {
    const data = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(data?.players) && Array.isArray(data?.games) && data.games.every(
      g => data.players[g.a] && data.players[g.b] && [null,g.a,g.b].includes(g.winner))) recent = data;
  } catch {}
  function pool() {
    const ai = roster.filter(e => !e.human);
    if (el("league-pool").value === "roster") return ai;
    return [...contestants, ...ai.filter(e => !e.preset)];
  }
  function plan() {
    const n = pool().length, count = Number(el("league-count").value);
    const {size,powerups} = settings();
    const dim = size ? size.cols+"×"+size.rows : "自动 10×8";
    const total = n*(n-1)*count;
    label("league-plan", n+" 支策略 · "+total+" 局 · "+dim+" · "+(powerups?"有道具":"无道具"));
    for (const id of ["league-pool","league-count"]) el(id).disabled = !!run;
    el("league-start").disabled = !!run || n<2;
    const canResume = recent?.games.length > 0 && recent.games.length < recent.total &&
      Array.isArray(recent.maps) && recent.players.every(p=>p.preset && contestants.some(e=>e.preset===p.preset));
    el("league-resume").hidden = !!run || !canResume;
    el("league-pause").disabled = !run || run.stopped;
    el("league-stop").disabled = !run || run.stopped;
    label("league-pause", run?.paused ? "继续" : "暂停");
    if (!run) label("league-alert", n<2 ? "请先在对战页加入至少两支 AI 策略。" : "");
    return {count,total,size,powerups,dim};
  }
  function data() {
    if (custom) return recent;
    if (el("include-summit").checked) return snapshot;
    const players = snapshot.players.filter(e => e.preset !== "summit");
    return {players, games:snapshot.games.filter(g => players[g.a] && players[g.b])};
  }
  function showDuels(players,games) {
    el("league-duels").hidden = selected === null;
    if (selected === null) return;
    label("duel-title", players[selected].name+" 的交手记录");
    const body = el("duel-rows");
    body.replaceChildren();
    const results = players.map(() => [0,0,0]);
    for (const {a,b,winner} of games) {
      if (a !== selected && b !== selected) continue;
      results[a===selected?b:a][winner===null?1:winner===selected?0:2]++;
    }
    players.forEach((player,i) => {
      if (i===selected) return;
      const row = body.insertRow();
      const [w,d,l] = results[i];
      cell(row,player.name); cell(row,[w,d,l].join(" / ")); cell(row,rate(w,w+d+l));
    });
  }
  function render() {
    const result = data();
    const players = result?.players ?? pool(), games = result?.games ?? [];
    const total = result?.total ?? games.length;
    const finished = games.length === total && total>0;
    label("league-title",!custom?"模型积分榜":!result?"待比赛":finished?"最终排名":run?"实时积分榜":"未完成的积分榜");
    const detail = custom ? result?.description : "10×8 · 道具开启";
    label("league-info", players.length+" 支策略 · "+(result?
      games.length+(custom?" / "+total:"")+" 局 · "+detail+" · 换图重赛 "+games.reduce((n,g)=>n+(g.retries||0),0)+" 次"
      :"开始后自动统计成绩"));
    el("league-export").disabled = !games.length;
    el("league-live").hidden = !custom || !run;
    if (custom && run) {
      el("league-progress").max = total;
      el("league-progress").value = games.length;
    }
    const body = el("standings");
    body.replaceChildren();
    for (const r of standings(players,games)) {
      const row = body.insertRow();
      if (r.id === selected) row.dataset.selected = "";
      cell(row, games.length?r.rank:"—");
      const name = document.createElement("button");
      name.className = "rank-name";
      name.append(makeMark(players[r.id],r.id),r.name);
      name.setAttribute("aria-expanded",String(r.id===selected));
      name.addEventListener("click", () => {
        selected = r.id===selected ? null : r.id;
        render();
        if (selected!==null) el("league-duels").scrollIntoView({block:"nearest"});
      });
      cell(row,"").append(name);
      cell(row,r.played);
      cell(row,[r.wins,r.draws,r.losses].join(" / "));
      cell(row,rate(r.wins,r.played)); cell(row,r.points);
    }
    showDuels(players,games);
  }
  function switchTab(value) {
    custom = value; selected = null;
    view.toggleAttribute("data-custom",custom);
    el("league-snapshot").hidden = custom;
    el("league-settings").hidden = !custom;
    el("published").setAttribute("aria-pressed",String(!custom));
    el("custom").setAttribute("aria-pressed",String(custom));
    plan(); render();
  }
  function navigate() {
    if (location.hash==="#league" && busy()) {
      history.replaceState(null,"",location.pathname+location.search);
      label("notice","请先停止当前对战，再进入排位。");
      return;
    }
    if (run && location.hash!=="#league") {
      history.replaceState(null,"","#league");
      label("league-alert","请先停止排位或等待比赛结束。");
    }
    const open = location.hash==="#league";
    view.hidden = !open; layout.hidden = open;
    link.href = open ? "#arena" : "#league";
    link.textContent = open ? "返回对战" : "模型排位";
    if (open) switchTab(!!run);
    window.scrollTo(0,0);
  }
  function save() {
    try { localStorage.setItem(storageKey,JSON.stringify(recent)); }
    catch { label("league-alert","本机存储空间不足，请导出 CSV 保存战绩。"); }
  }
  async function start(resuming=false) {
    if (run || busy() || (!resuming && pool().length<2)) return;
    const {count,total,size,powerups,dim} = plan();
    const entries = resuming ? recent.players.map(p=>contestants.find(e=>e.preset===p.preset)) : pool();
    const names = new Set();
    const players = entries.map(({name,preset}) => {
      let display = name, suffix = 1;
      while (names.has(display)) display = name+" ("+(++suffix)+")";
      names.add(display);
      return {name:display,preset};
    });
    const maps = resuming ? recent.maps : makeMaps(count,seed(),size,powerups);
    run = {entries,bots:[],stopped:false,paused:false};
    selected = null;
    if (!resuming) recent = {players,maps,games:[],total,description:dim+" · "+(powerups?"道具开启":"道具关闭")};
    label("league-alert","");
    el("published").disabled = true;
    plan();render();
    let message;
    try {
      const schedule = fixtures(players.length,maps);
      for (let skip=0;skip<recent.games.length;skip++) schedule.next();
      for (const first of schedule) {
        const second = schedule.next().value;
        const show = (game,leg) => seconds => label("league-current",
          players[game.a].name+" 对 "+players[game.b].name+" · "+leg+" · "+seconds+" 秒");
        let retries = 0;
        while (!run.stopped) {
          const left = await duel(run,first,show(first,"首局"));
          if (run.stopped) break;
          const right = left && await duel(run,second,show(second,"换边"));
          if (run.stopped) break;
          if (left && right) {
            recent.games.push({...left,retries},right);
            render();
            if (recent.games.length===2 || recent.games.length%12===0) save();
            break;
          }
          first.seed = second.seed = seed();
          retries++;
          label("league-alert","检测到重复走位，本组换图重赛。");
          if (retries%5===0) {
            run.paused = true;
            plan();
            label("league-alert","本组已连续换图 5 次，暂时暂停。可继续重试，或停止后检查这两份策略。");
          }
        }
        if (run.stopped) break;
      }
    } catch (error) {
      if (!run.stopped) message = "策略运行出错，本组未计分。"+error.message;
    } finally {
      message ??= run.stopped?"已停止，仅保留完整的换边对局。":"全部对局已完成。";
      run = null;
      el("published").disabled = false;
      plan(); render();
      label("league-alert",message);
      if (recent.games.length) save();
    }
  }
  el("league-pause").onclick = () => {
    if (!run) return;
    run.paused = !run.paused;
    if (!run.paused) { run.resume?.(); run.resume = null; }
    label("league-alert", run.paused?"已暂停。":"");
    plan();
  };
  el("league-stop").onclick = () => {
    if (!run) return;
    run.stopped = true;
    run.resume?.();
    for (const bot of run.bots) bot?.dispose();
    plan();
  };
  el("league-export").onclick = () => {
    const {players,games} = data();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csvData(players,games)],{type:"text/csv;charset=utf-8"}));
    a.download = (custom?"本机循环赛":"实测总榜")+"-"+games.length+"局.csv";
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  };
  for (const id of ["league-pool","league-count"]) el(id).onchange = () => { plan();render(); };
  el("include-summit").onchange = () => { selected=null;render(); };
  el("league-start").onclick = () => start();
  el("league-resume").onclick = () => start(true);
  el("league-new").onclick = el("custom").onclick = () => switchTab(true);
  el("published").onclick = () => switchTab(false);
  addEventListener("hashchange",navigate);
  navigate();
}
