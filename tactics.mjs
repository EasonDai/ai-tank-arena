import { powerupTypes } from "./powerups.mjs?v=5";

const cell = 200;
const radius = 178;
const interval = 8;
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const key = (x,y) => Math.floor(x/cell)+","+Math.floor(y/cell);
const item = kind => powerupTypes[kind]?.label ?? (kind==="fragment" ? "破片" : "炮弹");

function crossesWall(a,b,walls) {
  return walls.some(([x,y,w,h]) => {
    let from=0,to=1;
    for (const [start,end,low,high] of [[a.x,b.x,x,x+w],[a.y,b.y,y,y+h]]) {
      const delta=end-start;
      if (!delta) {
        if (start<low || start>high) return false;
        continue;
      }
      const t1=(low-start)/delta,t2=(high-start)/delta;
      from=Math.max(from,Math.min(t1,t2));
      to=Math.min(to,Math.max(t1,t2));
      if (from>to) return false;
    }
    return true;
  });
}

function opponentsInView(target,buckets,walls) {
  const near=[];
  for (let x=-1;x<=1;x++) for (let y=-1;y<=1;y++) {
    for (const tank of buckets.get(key(target.x+x*cell,target.y+y*cell))??[]) {
      if (tank.team===target.team) continue;
      const gap=distance(tank,target);
      if (gap<=radius) near.push({tank,gap});
    }
  }
  near.sort((a,b)=>a.gap-b.gap);
  return near.slice(0,8).filter(({tank})=>!crossesWall(target,tank,walls)).map(({tank})=>tank);
}

function surround(target, foes) {
  const teams=new Map();
  for (const foe of foes) {
    const set=teams.get(foe.team)??[];
    set.push(foe);
    teams.set(foe.team,set);
  }
  for (const [team,set] of teams) {
    if (set.length<2) continue;
    const angles=set.map(t=>Math.atan2(t.y-target.y,t.x-target.x)).sort((a,b)=>a-b);
    const gaps=angles.map((a,i)=> (angles[i+1]??angles[0]+2*Math.PI)-a);
    const span=2*Math.PI-Math.max(...gaps);
    if (set.length>=3 && span>Math.PI) return {team,count:set.length,label:"围攻",strength:8};
    if (span>1.85) return {team,count:set.length,label:"两侧夹击",strength:6};
  }
}

function describe(t,entries,event) {
  const name = seat => String(entries[t[seat]?.team]?.name??"坦克").slice(0,38);
  const owner=name(event.owner),target=name(event.victim);
  if (event.type==="pickup") return [owner+" 拿到了"+item(event.kind),event.kind,5];
  if (event.type==="shot" && event.kind==="laser") return [owner+" 发射激光", "beam", 6];
  if (event.type==="hit") {
    const weapon=(event.bounced?"反弹":"")+item(event.kind);
    if (event.owner===event.victim) return [owner+" 被自己的"+weapon+"击毁","self",7];
    return [owner+" 用"+weapon+"击毁了 "+target+" 的坦克",
      event.kind==="laser"?(event.bounced?"laserBounce":"laserHit"):event.bounced?"bounce":"hit", event.bounced||event.kind==="laser"?9:7];
  }
}

export function matchObserver(map,entries) {
  const wallBuckets = new Map();
  for(const wall of map.walls){
    const [x,y,w,h]=wall;
    for(let col=Math.floor(x/cell);col<=Math.floor((x+w)/cell);col++)
      for(let row=Math.floor(y/cell);row<=Math.floor((y+h)/cell);row++){
        const id=col+","+row, list=wallBuckets.get(id)??[];
        list.push(wall);wallBuckets.set(id,list);
      }
  }
  let sampled=-Infinity, previous, tactic, focus, ring=[], active=[], saved=[], final;
  const events=[];
  const name = team => String(entries[team]?.name??"坦克").slice(0,38);
  const nearest = (a,b) => ({x:(a.x+b.x)/2,y:(a.y+b.y)/2});

  function observe(state, done=false) {
    if (!done && state.frame-sampled<interval) return {tactic,focus};
    sampled=state.frame;
    const tanks=state.tanks;
    const picture={state,map};
    ring.push(picture);
    ring=ring.filter(p=>p.state.frame>=state.frame-195);
    const buckets=new Map();
    for (const tank of tanks) {
      if (!tank.alive) continue;
      const where=key(tank.x,tank.y), list=buckets.get(where)??[];
      list.push(tank);buckets.set(where,list);
    }
    let hottest;
    function score(text,sound,strength,point,isTactic=false,team,exchange) {
      if (!hottest || strength>hottest.strength) hottest={text,sound,strength,...point,team,exchange,frame:state.frame,isTactic};
    }
    for (const e of events.splice(0)) {
      const result=describe(tanks,entries,e);
      if (!result) continue;
      const tank=tanks[e.victim??e.owner];
      if(tank)score(...result,tank);
    }
    for (const list of buckets.values()) for (const target of list) {
      const walls=[];
      for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)
        walls.push(...(wallBuckets.get(key(target.x+x*cell,target.y+y*cell))??[]));
      const foes=opponentsInView(target,buckets,walls);
      if (!foes.length) continue;
      const wrap=surround(target,foes);
      if (wrap) {
        score(name(wrap.team)+" 的 "+wrap.count+" 辆坦克从不同方向逼近 "+name(target.team)+"，形成"+wrap.label,
          wrap.label==="围攻"?"surround":"flank",wrap.strength,target,true,wrap.team);
        continue;
      }
      const foe=foes[0],gap=distance(target,foe),point=nearest(target,foe);
      const before=previous?.tanks[target.seat],enemyBefore=previous?.tanks[foe.seat];
      if (before && enemyBefore && distance(before,enemyBefore)-gap>9 &&
          distance(target,enemyBefore)>distance(before,enemyBefore)+4) {
        score(name(foe.team)+" 在追击，"+name(target.team)+" 正在后撤","chase",4,point,true,foe.team,{attacker:foe.seat,target:target.seat});
      } else if (gap<115) {
        score(name(target.team)+" 和 "+name(foe.team)+" 正在近距离对峙","close",3,point,true);
      }
    }
    for (const crate of state.powerups) {
      const rivals=new Set();
      for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++){
        for(const tank of buckets.get(key(crate.x+x*cell,crate.y+y*cell))??[])
          if(!tank.powerup&&distance(crate,tank)<90&&!crossesWall(crate,tank,map.walls))rivals.add(tank.team);
      }
      if(rivals.size>=2)score("至少两支队伍同时靠近"+item(crate.kind)+"补给箱","contest",5,crate,true);
    }
    const gunfire=new Map();
    for(const bullet of state.bullets){
      const id=key(bullet.x,bullet.y), group=gunfire.get(id)??[];
      group.push(bullet);gunfire.set(id,group);
    }
    for(const group of gunfire.values()){
      if(group.length<4)continue;
      const lanes=new Set(group.map(b=>Math.floor((Math.atan2(b.vy,b.vx)+Math.PI)/(Math.PI/2))));
      const shooters=new Set(group.map(b=>tanks[b.owner]?.team));
      const center={x:group.reduce((sum,b)=>sum+b.x,0)/group.length,y:group.reduce((sum,b)=>sum+b.y,0)/group.length};
      if(shooters.size>=2&&lanes.size>=2)score("两边的炮弹在同一片区域交叉","crossfire",6,center,true);
      else if(group.length>=6)score("同一片区域有 "+group.length+" 发炮弹","barrage",5,center,true);
    }
    previous=state;
    if (hottest) {
      const old=focus;
      if (!old || state.frame-old.frame>78 || distance(old,hottest)<210 || hottest.strength>=old.strength+2)
        focus=hottest;
      if (hottest.isTactic) tactic=hottest;
      else if (state.frame-(tactic?.frame??-Infinity)>80) tactic=null;
    } else {
      if(state.frame-(focus?.frame??-Infinity)>78)focus=null;
      tactic=null;
    }
    for (const clip of active) clip.pictures.push(picture);
    const ended=active.filter(clip=>state.frame>=clip.frame+78);
    active=active.filter(clip=>!ended.includes(clip));
    saved=[...saved,...ended].sort((a,b)=>b.strength-a.strength).slice(0,4);
    if (hottest && hottest.strength>=4) {
      const recent=active.at(-1)??saved.find(clip=>Math.abs(clip.frame-hottest.frame)<150);
      if (!recent || (hottest.strength>recent.strength+1 && recent.frame!==hottest.frame)) {
        if (recent) {
          active=active.filter(clip=>clip!==recent);
          saved=saved.filter(clip=>clip!==recent);
        }
        active.push({...hottest,pictures:ring.slice()});
      }
    }
    if (done) final={...(hottest??{frame:state.frame,x:focus?.x,y:focus?.y}),pictures:ring.slice()};
    return {focus,tactic};
  }

  return {
    observe,
    event(value) {
      if (value.type!=="pickup" && value.type!=="hit" && value.kind!=="laser") return;
      if (events.length<24) events.push(value);
    },
    highlights(winner) {
      if (!final) return [];
      const chosen=[...saved,...active].sort((a,b)=>b.strength-a.strength)
        .filter(clip=>Math.abs(clip.frame-final.frame)>155).slice(0,2).sort((a,b)=>a.frame-b.frame);
      return [...chosen,{...final,sound:final.sound??(winner?"win":"draw"),
        text:[final.text,winner?winner+" 获胜":"本局打平"].filter(Boolean).join("。")+"！"}];
    }
  };
}
