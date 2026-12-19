const items={laser:"激光",frag:"破片弹",gatling:"连发"};
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);

export function commentaryStories(teams) {
  let active, nextOpening=0;
  function update(state,events,tactic) {
    const tanks=state.tanks;
    const name=seat=>teams[tanks[seat]?.team]?.name;
    function begin(topic,actor,target,text,extra={}) {
      const story={topic,actor,target,frame:state.frame,accepted:false,shown:false,...extra};
      active=story;
      nextOpening=state.frame+160;
      return {
        key:"story"+topic,tag:"接续_"+topic+"_起",text,level:3,group:"story-start",
        bindings:{"坦克A":name(actor),"坦克B":name(target)},
        accepted:()=>{story.accepted=true;},
        presented:line=>{story.shown=true;story.line=line;},
      };
    }
    function finish(kind,text,role,extra={}) {
      const story=active;
      active=null;
      if(!story.accepted)return;
      return {
        key:"story"+kind,tag:"接续_"+kind+"_解",text,level:4,group:"story-result",
        bindings:{"坦克A":name(story.actor),"坦克B":name(story.target),"坦克C":name(role),...extra},
        allowed:()=>story.shown,
        followup:true,
        waitFor:()=>story.line,
      };
    }
    if(active&&!active.accepted)active=null;
    if(active) {
      const story=active;
      const actor=tanks[story.actor],target=tanks[story.target];
      if(story.topic==="Supply"){
        const pickup=events.find(e=>e.type==="pickup"&&e.crateId===story.crate);
        if(pickup)return finish("Collected",name(pickup.owner)+"抢到了"+items[pickup.kind]+"！",pickup.owner);
      }
      if(story.topic==="Laser"||story.topic==="Shot"){
        const outcome=events.filter(e=>e.shotId===story.id);
        const hit=outcome.find(e=>e.type==="hit");
        if(hit && hit.victim===story.actor)return finish("Return",name(story.actor)+"反被打中。");
        if(hit && hit.victim===story.target)return finish(hit.bounced?"Bank":"Landed",name(story.target)+"没躲开。");
        if(outcome.some(e=>e.type==="miss")){
          if(story.topic==="Laser")return finish("LaserMiss","光束打空，"+name(story.target)+"没事。");
          if(story.closest<35)return finish("Evaded",name(story.target)+"躲过去了！");
          return finish("ShotMiss","这一炮没打中。");
        }
        const bullet=state.bullets.find(b=>b.id===story.id);
        if(bullet && target?.alive) {
          const gap=distance(bullet,target);
          story.closest=Math.min(gap,story.closest);
          if(story.closest<35 && gap>story.closest+18 && gap<70)
            return finish("Evaded",name(story.target)+"躲过去了！");
        }
      }
      if(story.topic==="Chase" && actor?.alive && target?.alive) {
        const gap=distance(actor,target);
        if(gap>story.gap+56&&gap>165)return finish("Escaped",name(story.target)+"甩开了追车。");
        const toward=(actor.x-target.x)*Math.cos(target.angle)+(actor.y-target.y)*Math.sin(target.angle);
        if(gap<145 && toward>gap*.65 && events.some(e=>e.type==="shot"&&e.owner===story.target))
          return finish("Counter",name(story.target)+"回身开炮了。");
      }
      if(state.frame-story.frame>220 || !actor?.alive || target&&!target.alive)active=null;
      if(active)return;
    }
    if(state.frame<nextOpening)return;
    if(tactic?.sound==="contest" && tactic.id!==undefined){
      const crate=state.powerups.find(box=>box.id===tactic.id);
      if(crate){
        const nearby=tanks.filter(t=>t.alive&&distance(t,crate)<95).sort((a,b)=>distance(a,crate)-distance(b,crate));
        const [a]=nearby;
        const b=a&&nearby.find(t=>t.team!==a.team);
        if(b)return begin("Supply",a.seat,b.seat,"两边赶到了补给点！",{crate:crate.id});
      }
    }
    if(tanks.length!==2||tanks.some(t=>!t.alive))return;
    const beam=events.find(e=>e.type==="shot"&&e.kind==="laser"&&e.shotId!=null);
    if(beam)return begin("Laser",beam.owner,1-beam.owner,"激光扫过来了！",{id:beam.shotId,closest:Infinity});
    for(const bullet of state.bullets){
      const target=tanks[1-bullet.owner];
      const rx=bullet.x-target.x,ry=bullet.y-target.y;
      const vx=bullet.vx-target.vx,vy=bullet.vy-target.vy;
      const v2=vx*vx+vy*vy;
      const along=-(rx*vx+ry*vy)/Math.max(1,v2);
      const gap=Math.hypot(rx,ry);
      if(bullet.kind==="normal" && along>4 && along<36 && gap<110 && Math.hypot(rx+along*vx,ry+along*vy)<24)
        return begin("Shot",bullet.owner,target.seat,"这发正往"+name(target.seat)+"这边来。",{id:bullet.id,closest:gap});
    }
    if(tactic?.sound==="chase" && tactic.exchange){
      const {attacker,target}=tactic.exchange;
      return begin("Chase",attacker,target,name(attacker)+"贴上来了。",{gap:distance(tanks[attacker],tanks[target])});
    }
  }
  return { update };
}
