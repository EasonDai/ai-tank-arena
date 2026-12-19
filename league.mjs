// A fixture always includes both seats on the same map. All pairs share each map.
export function makeMaps(count,seed,size,powerups=true,permanentBullets=false) {
  return Array.from({length:count},(_,i)=>{
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    return {seed,size,powerups,permanentBullets};
  });
}

export function* fixtures(count,maps) {
  const ring=Array.from({length:count},(_,i)=>i);
  if(count%2) ring.push(-1);
  for(const map of maps) {
    for(let r=0;r<ring.length-1;r++){
      for(let i=0;i<ring.length/2;i++){
        const a=ring[i],b=ring[ring.length-1-i];
        if(a<0||b<0) continue;
        yield {...map,a,b};
        yield {...map,a:b,b:a};
      }
      ring.splice(1,0,ring.pop());
    }
  }
}

export function standings(players,games) {
  const rows=players.map((entry,id)=>({id,name:entry.name,played:0,wins:0,losses:0,draws:0,points:0,head:0}));
  for(const {a,b,winner} of games) {
    for(const id of [a,b]){
      const row=rows[id];
      row.played++;
      if(winner===null){row.draws++;row.points++;}
      else if(winner===id){row.wins++;row.points+=3;}
      else row.losses++;
    }
  }
  for(const {a,b,winner} of games){
    if(rows[a].points!==rows[b].points)continue;
    if(winner===null){rows[a].head++;rows[b].head++;}
    else rows[winner].head+=3;
  }
  const compare=(x,y)=>y.points-x.points||y.head-x.head||y.wins-x.wins;
  rows.sort(compare);
  rows.forEach((row,i)=>{row.rank=i&&compare(rows[i-1],row)===0?rows[i-1].rank:i+1;});
  return rows;
}

export function csvData(players,games) {
  // Quote untrusted file names and keep spreadsheet formulas inert.
  function quote(value) {
    let s=String(value);
    if(/^[\s\u0000-\u001f]*[=+@-]/.test(s))s="'"+s;
    return '"'+s.replaceAll('"','""')+'"';
  }
  const rows=[["名次","策略","局数","胜","平","负","胜率","积分","同分组积分"]];
  for(const r of standings(players,games)){
    rows.push([r.rank,r.name,r.played,r.wins,r.draws,r.losses,r.played?(100*r.wins/r.played).toFixed(2)+"%":"—",r.points,r.head]);
  }
  rows.push([],["序号","出生位 A","出生位 B","种子","地图","道具","永久普通炮弹","胜者","帧数","结算"]);
  games.forEach(({a,b,seed,size,powerups,permanentBullets,winner,frames},i)=>{
    rows.push([i+1,players[a].name,players[b].name,seed,size?size.cols+"×"+size.rows:"自动 10×8",
      powerups?"开":"关",permanentBullets?"开":"关",winner===null?"平局":players[winner].name,frames,winner===null?"同时出局":"胜负已分"]);
  });
  return "\ufeff"+rows.map(row=>row.map(quote).join(",")).join("\r\n");
}

// Repeated positions in a confined area without item changes indicate a possible loop.
// This invalidates BOTH legs. A fresh mirrored pair replaces them, with no points awarded here.
export function cycleDetector(powerups,permanentBullets=false) {
  const visits=new Map();
  let origin,inventory;
  return state=>{
    if(powerups && state.powerups.length<2) return false;
    const tanks=state.tanks;
    const signature=state.powerups.map(c=>c.id).join(",")+"|"+
      tanks.map(t=>[t.powerup?.kind,t.powerup?.ammo].join(":")).join("|");
    if(signature!==inventory || tanks.some((t,i)=>Math.hypot(t.x-origin[i].x,t.y-origin[i].y)>125)){
      visits.clear();
      origin=tanks;
      inventory=signature;
    }
    const tankCells=tanks.map(t=>[Math.floor(t.x/32),Math.floor(t.y/32)].join(",")).join("|");
    const bulletCells=permanentBullets
      ? (state.bullets??[]).filter(b=>b.permanent).map(b=>
          [b.id,Math.floor(b.x/24),Math.floor(b.y/24),Math.sign(b.vx),Math.sign(b.vy)].join(",")).join("|")
      : "";
    const key=tankCells+";"+bulletCells;
    if(permanentBullets&&visits.size>=4096&&!visits.has(key))visits.delete(visits.keys().next().value);
    const repeats=(visits.get(key)??0)+1;
    visits.set(key,repeats);
    return repeats>=384;
  };
}
