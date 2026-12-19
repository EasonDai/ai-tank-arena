import { powerupTypes } from "./powerups.mjs?v=5";
import { createArenaRound } from "./engine.mjs?v=14";

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const mix=(a,b,f)=>a+(b-a)*f;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
export const clock=frame=>[Math.floor(frame/3600),Math.floor(frame/60)%60].map(n=>String(n).padStart(2,"0")).join(":");

// Only actions are retained per match. Replay runs physics locally without executing strategies.
export function film(game,entries){
  const setup=()=>createArenaRound([game.a,game.b].map(i=>entries[i].strategy),game.seed,0,
    {size:game.size,powerups:game.powerups,permanentBullets:game.permanentBullets});
  let round=setup(),cursor=0,cache=new Map();
  return frame=>{
    const target=clamp(Math.round(frame),0,game.frames);
    if(cache.has(target))return cache.get(target);
    if(target<cursor){round=setup();cursor=0;cache.clear();}
    while(cursor<target){
      round.advance(game.inputs[Math.floor(cursor/4)]);
      cursor++;
      if(cursor>target-150 && cursor<target) {
        cache.set(cursor,{state:round.readState(),paths:round.readPaths(),map:round.map});
      }
      if(cache.size>360)cache.delete(cache.keys().next().value);
    }
    const shot={state:round.readState(),paths:round.readPaths(),map:round.map};
    cache.set(cursor,shot);
    return shot;
  };
}

export function camera(canvas,{tankColor,logoImages,brandByPreset}) {
  const ctx=canvas.getContext("2d",{alpha:false});
  const W=canvas.width,H=canvas.height;
  const layer=document.createElement("canvas");
  let map,teams,view,history=[],last=-1,backgroundScale;
  function reset(next,players){
    teams=players;view=null;history=[];last=-1;
    if(map===next)return;
    map=next;
    backgroundScale=Math.min(1.65,2300/map.width,1500/map.height);
    layer.width=Math.round(map.width*backgroundScale);
    layer.height=Math.round(map.height*backgroundScale);
    const c=layer.getContext("2d");
    c.scale(backgroundScale,backgroundScale);
    c.fillStyle="#10252c";c.fillRect(0,0,map.width,map.height);
    c.strokeStyle="#173039";c.lineWidth=1;c.beginPath();
    for(let x=0;x<map.width;x+=32){c.moveTo(x,0);c.lineTo(x,map.height);}
    for(let y=0;y<map.height;y+=32){c.moveTo(0,y);c.lineTo(map.width,y);}
    c.stroke();
    c.fillStyle="#06141a";for(const [x,y,w,h] of map.walls)c.fillRect(x,y+4,w,h);
    c.fillStyle="#58707a";for(const w of map.walls)c.fillRect(...w);
    c.fillStyle="#82979e";for(const [x,y,w,h] of map.walls)c.fillRect(x,y,w,2);
  }
  const color=seat=>tankColor(teams[seat],seat);
  function draw({state,paths=[]},auto,tactics,impact=null) {
    if(!map)return;
    const [a,b]=state.tanks,base=Math.min(W/map.width,H/map.height);
    const duel=state.tanks.length===2;
    const range=distance(a,b);
    const zoom=auto&&duel?clamp(Math.min(W/(Math.abs(a.x-b.x)+265),H/(Math.abs(a.y-b.y)+200)),base,Math.max(base,2.05)):base;
    let cx=duel?(a.x+b.x)/2:map.width/2,cy=duel?(a.y+b.y)/2:map.height/2,z=zoom;
    if(auto&&impact&&Number.isFinite(impact.x)){
      const f=clamp((state.frame-impact.frame+112)/64,0,1);
      z=mix(z,duel?Math.max(z,2.2):Math.max(base,Math.min(base*3.2,2.2)),f);
      cx=mix(cx,impact.x,f);cy=mix(cy,impact.y,f);
    }
    const track=(v,limit,span)=>span>=limit?limit/2:clamp(v,span/2,limit-span/2);
    cx=track(cx,map.width,W/z);cy=track(cy,map.height,H/z);
    const jump=state.frame<last||Math.abs(state.frame-last)>24;
    if(jump)history=[];
    const gain=(!auto||!view||jump)?1:1-Math.pow(.92,Math.max(1,Math.abs(last-state.frame)));
    if(!view)view={cx,cy,z};
    for(const [k,v] of Object.entries({cx,cy,z}))view[k]=mix(view[k],v,gain);
    if(state.frame!==last)history.push({frame:state.frame,tanks:state.tanks});
    history=history.filter(t=>t.frame>=state.frame-54);
    last=state.frame;
    ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle="#07151b";ctx.fillRect(0,0,W,H);
    ctx.translate(W/2,H/2);ctx.scale(view.z,view.z);ctx.translate(-view.cx,-view.cy);
    ctx.drawImage(layer,0,0,map.width,map.height);
    const ring=(x,y,r,c,w=2)=>{
      ctx.strokeStyle=c;ctx.lineWidth=w;ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.stroke();
    };
    const line=(points,c,w)=>{
      ctx.strokeStyle=c;ctx.lineWidth=w;ctx.beginPath();
      for(const [x,y] of points)ctx.lineTo(x,y);
      ctx.stroke();
    };
    if(tactics){
      for(const t of state.tanks){
        line(history.map(h=>[h.tanks[t.seat].x,h.tanks[t.seat].y]),color(t.team??t.seat),3);
        const danger=paths.some(path=>path.points.slice(1,22).some(([x,y],i)=>
          (path.owner!==t.seat||i>8)&&Math.hypot(x-t.x,y-t.y)<26));
        if(danger)ring(t.x,t.y,30,"#ff626a",3);
        if(t.cooldown>0){
          ctx.beginPath();ctx.arc(t.x,t.y,23,-Math.PI/2,2*Math.PI*(1-t.cooldown/54)-Math.PI/2);
          ctx.strokeStyle="#7fefda";ctx.lineWidth=2.5;ctx.stroke();
        }
      }
      ctx.setLineDash([7,5]);
      for(const path of paths)line(path.points,color(state.tanks[path.owner].team??path.owner),1.9);
      ctx.setLineDash([]);
    }
    for(const box of state.powerups){
      const {color:c,mark}=powerupTypes[box.kind];
      ctx.fillStyle="#132a35";ctx.fillRect(box.x-13,box.y-13,26,26);
      ctx.strokeStyle=c;ctx.lineWidth=2;ctx.strokeRect(box.x-13,box.y-13,26,26);
      ctx.fillStyle=c;ctx.font="bold 16px system-ui";ctx.textAlign="center";ctx.fillText(mark,box.x,box.y+6);
    }
    for(const ball of state.bullets){
      ctx.fillStyle=powerupTypes[ball.kind]?.color??color(state.tanks[ball.owner].team??ball.owner);
      ctx.beginPath();ctx.arc(ball.x,ball.y,ball.kind==="fragment"?3:ball.kind==="frag"?8:5,0,Math.PI*2);ctx.fill();
    }
    for(const effect of state.effects){
      if(effect.kind==="laser"){line(effect.points,"#60e4ff99",10);line(effect.points,"#cdffff",4);}
      else ring(effect.x,effect.y,10+(12+state.frame-effect.until)*2,"#ff9766");
    }
    for(const t of state.tanks) {
      const {x,y,seat}=t;
      if(x<view.cx-W/view.z/2-60 || x>view.cx+W/view.z/2+60 ||
         y<view.cy-H/view.z/2-60 || y>view.cy+H/view.z/2+60)continue;
      const team=t.team??seat;
      if(!duel&&!t.alive&&(!impact||state.frame-impact.frame>28||distance(t,impact)>60))continue;
      if(!t.alive){
        ring(x,y,25,"#ff9b64",4);
        for(let j=0;j<12;j++){
          const dx=Math.cos(Math.PI*j/6),dy=Math.sin(Math.PI*j/6);
          line([[x+dx*7,y+dy*7],[x+dx*36,y+dy*36]],"#ffd88e",3);
        }
        continue;
      }
      ctx.save();ctx.translate(x,y);ctx.rotate(t.angle);
      ctx.fillStyle="#070f13";ctx.fillRect(-17,-14,34,29);
      ctx.fillStyle=color(team);ctx.fillRect(-16,-13,32,26);ctx.fillRect(10,-4,19,8);
      ctx.fillStyle="#142532";ctx.fillRect(-14,-9,22,3);ctx.fillRect(-14,6,22,3);ctx.restore();
      const logo=logoImages.get(brandByPreset[teams[team].preset]?.logo);
      if(logo?.naturalWidth){
        ctx.fillStyle="#fff";ctx.beginPath();ctx.arc(x,y,12,0,Math.PI*2);ctx.fill();ctx.drawImage(logo,x-9,y-9,18,18);
      }
      const font=clamp(18/view.z,11,21);
      ctx.textAlign="center";ctx.font="bold "+font+"px system-ui";
      const shift=range<130&&seat?41:-28;
      const ly=y+shift<15?y+42:y+shift>map.height-4?y-27:y+shift;
      const lx=clamp(x,Math.min(map.width/2,76/view.z),Math.max(map.width/2,map.width-76/view.z));
      const text=teams[team].name+(t.powerup?" · "+powerupTypes[t.powerup.kind].mark:"");
      ctx.strokeStyle="#091a20";ctx.lineWidth=4;ctx.strokeText(text,lx,ly,150/view.z);
      ctx.fillStyle=color(team);ctx.fillText(text,lx,ly,150/view.z);
    }
    if(auto && view.z>base*1.15){
      const scale=Math.min(152/map.width,99/map.height);
      ctx.setTransform(1,0,0,1,W-map.width*scale-16,16);
      ctx.drawImage(layer,0,0,map.width*scale,map.height*scale);
      for(const t of state.tanks)if(t.alive)ring(t.x*scale,t.y*scale,4,color(t.team??t.seat),4);
    }
  }
  return {draw,reset};
}
