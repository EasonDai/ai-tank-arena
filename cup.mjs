import { fixtures, standings } from "./league.mjs?v=2";

const groupName = index => index < 26 ? String.fromCharCode(65 + index) : String(index+1);
const stageName = n => n===1 ? "总决赛" : n===2 ? "半决赛" : n===4 ? "四分之一决赛" : n*2+" 强赛";

export function drawCup(players, random=Math.random) {
  if (players.length<4) throw Error("世界杯需要至少 4 支 AI 策略。");
  let count=2;
  while (count*6<=players.length) count*=2;
  const pool=players.map((_,i)=>i);
  for(let i=pool.length-1;i>0;i--) {
    const j=Math.floor(random()*(i+1));
    [pool[i],pool[j]]=[pool[j],pool[i]];
  }
  const groups=Array.from({length:count},(_,i)=>({name:groupName(i),ids:[],games:[],matches:[]}));
  pool.forEach((id,i)=>groups[i%count].ids.push(id));
  for(const group of groups){
    const schedule=fixtures(group.ids.length,[{}]);
    for(const {a,b} of schedule) {
      schedule.next();
      group.matches.push({a:group.ids[a],b:group.ids[b],group,stage:group.name+" 组",pairs:1,games:[]});
    }
  }
  // Interleave groups, and keep the two halves of the draw separate until the final.
  const queue=[];
  for(let i=0;i<Math.max(...groups.map(g=>g.matches.length));i++){
    for(const g of groups) if(g.matches[i])queue.push(g.matches[i]);
  }
  const rounds=[];
  for(let n=count;n>=1;n/=2) {
    const stage=stageName(n);
    const list=Array.from({length:n},(_,i)=>{
      const m={stage,pairs:n===1?3:2,games:[],index:i};
      if(n===count){
        const first=i<n/2?i*2:(i-n/2)*2+1;
        m.groups=[first,first^1];
        m.labels=[groups[first].name+" 组第一",groups[first^1].name+" 组第二"];
      }else{
        m.from=[rounds.at(-1)[2*i],rounds.at(-1)[2*i+1]];
        m.labels=m.from.map(t=>t.stage+" "+(t.index+1)+" 胜者");
      }
      return m;
    });
    rounds.push(list);
    queue.push(...list);
  }
  return {players,groups,queue,rounds,completed:0,champion:null,rematches:0};
}
export function table(cup,g) {
  const local=new Map(g.ids.map((id,i)=>[id,i]));
  const rows=standings(g.ids.map(id=>cup.players[id]),g.games.map(({a,b,winner})=>({
    a:local.get(a), b:local.get(b), winner:winner===null?null:local.get(winner),
  })));
  return rows.map(r=>({...r,id:g.ids[r.id]}));
}
export function resolveDraw(cup) {
  if(cup.groups.some(g=>g.matches.some(m=>!m.done)))return;
  for(const round of cup.rounds)for(const m of round) {
    if(m.a!=null)continue;
    if(m.groups) {
      [m.a,m.b]=m.groups.map((id,index)=>table(cup,cup.groups[id])[index].id);
    }else if(m.from.every(t=>t.done)){
      [m.a,m.b]=m.from.map(t=>t.winner);
    }
  }
}
export function score(m) {
  return [m.a,m.b].map(id=>m.games.filter(g=>g.winner===id).length);
}
export function recordPair(cup,m,left,right) {
  if(m.done || left.a!==m.a || left.b!==m.b || right.a!==m.b || right.b!==m.a || left.seed!==right.seed ||
      ![left,right].every(g=>[null,m.a,m.b].includes(g.winner)))throw Error("换边记录不完整");
  m.games.push(left,right);
  if(m.group)m.group.games.push(left,right);
  const [a,b]=score(m);
  const pairs=m.games.length/2;
  const remaining=Math.max(0,m.pairs-pairs)*2;
  // Never decide elimination in the middle of a mirrored pair.
  if(!m.group && (a===b || Math.abs(a-b)<=remaining))return;
  m.winner=a===b?null:a>b?m.a:m.b;
  m.done=true;
  cup.completed++;
  if(m===cup.rounds.at(-1)[0])cup.champion=m.winner;
  resolveDraw(cup);
}
export function awards(cup){
  const stats=cup.players.map((_,id)=>({id,wins:0,shots:0,kills:0,deaths:0,played:0}));
  for(const m of cup.queue)for(const g of m.games) {
    for(const [seat,id] of [g.a,g.b].entries()){
      const r=stats[id];
      r.played++;r.shots+=g.shots[seat];
      if(id===g.winner)r.wins++;else r.deaths++;
      if(g.hits.some(h=>h.owner===seat&&h.victim!==seat))r.kills++;
    }
  }
  const candidates=stats.filter(r=>r.played);
  const best=fn=>candidates.slice().sort((a,b)=>fn(b)-fn(a)||b.wins-a.wins||b.played-a.played)[0];
  return [
    ["MVP",best(r=>r.wins*2+r.kills),r=>r.wins+" 胜 · "+r.kills+" 击毁"],
    ["最佳射手",best(r=>r.kills/Math.max(1,r.shots)),r=>r.kills+" 击毁 / "+r.shots+" 次开火"],
    ["最佳防守",best(r=>1-r.deaths/r.played),r=>"存活率 "+Math.round(100*(1-r.deaths/r.played))+"%"],
  ];
}
