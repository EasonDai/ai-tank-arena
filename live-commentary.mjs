import { assembleYunjian, PLACEHOLDER, preloadYunjian } from "./yunjian-player.mjs?v=2";
import { commentaryStories } from "./commentary-stories.mjs?v=1";


const spokenNames={
  deepseek:"Deepseek",doubao:"豆包","gpt-sol":"GPTSol","codex-astra":"GPTAstra",
  "glm-54":"GLM","step-5":"Step5",summit:"终极Astra",opus:"OPUS5.5",
  gemini:"GeminiNeon",qwen:"千问","minimax-m4":"MiniMax","hy4-flash":"Hy4",kimi:"kimi",
};

export function commentaryName(entry) {
  return spokenNames[entry.preset]??String(entry.name).slice(0,38);
}

const weaponNames={laser:"激光",gatling:"高速连发",frag:"破片弹",fragment:"破片弹"};
const placeboPattern=/掉血|血量|一截血|吃到了连发伤害|连续打中|连续命中|好几发|打残|率先|刚好|飞溅/;

export function parseCorpus(text) {
  const corpus=new Map();
  for(const line of text.split(/\r?\n/)) {
    const match=/^【([^】]+)】\s*(.+)$/.exec(line.trim());
    if(!match)continue;
    const alternatives=corpus.get(match[1])??[];
    alternatives.push(match[2]);
    corpus.set(match[1],alternatives);
  }
  return corpus;
}

export function renderLine(line,bindings) {
  let missing=false;
  const text=line.replace(PLACEHOLDER,token=>{
    if(bindings[token]==null){missing=true;return token;}
    return String(bindings[token]);
  });
  return missing?null:text;
}

function speechSource() {
  const callbacks=new Map();
  let sequence=0,frame;
  const ready=new Promise(resolve=>{
    frame=document.createElement("iframe");
    frame.hidden=true;frame.title="观战语音与解说语料";
    const timer=setTimeout(()=>resolve(null),4000);
    frame.onload=()=>{clearTimeout(timer);resolve(frame.contentWindow);};
    frame.src="./commentary-source.html?v=4";
    document.body.append(frame);
  });
  addEventListener("message",event=>{
    if(event.source!==frame.contentWindow || event.origin!==location.origin)return;
    callbacks.get(event.data?.id)?.(event.data.result);
  });
  return async(action)=>{
    const target=await ready;
    if(!target)return null;
    return new Promise(resolve=>{
      const id=++sequence;
      const accept=value=>{clearTimeout(timer);callbacks.delete(id);resolve(value);};
      const timer=setTimeout(()=>accept(null),4500);
      callbacks.set(id,accept);
      target.postMessage({type:"tank-commentary",id,action},location.origin);
    });
  };
}

export function createCommentarySource() {
  const send=speechSource();
  const status=document.getElementById("tts-status");
  let corpus=new Map();
  const recent=new Map();
  const ready=send("load").then(result=>{
    corpus=parseCorpus(result?.corpus??"");
    status.textContent=(corpus.size?"已载入 "+corpus.size+" 类语料。 ":"语料暂未载入。 ")+
      "微软云健 · 快速语音";
  });
  function choose(cue){
    const bindings=cue.bindings??{};
    const lines=(corpus.get(cue.tag)??[]).filter(line=>!cue.filter||cue.filter(line))
      .map(template=>({template,bindings,text:renderLine(template,bindings)})).filter(line=>line.text);
    const different=lines.filter(line=>line.template!==recent.get(cue.tag));
    const pool=different.length?different:lines;
    const chosen=pool[Math.floor(Math.random()*pool.length)]??null;
    if(chosen)recent.set(cue.tag,chosen.template);
    return chosen;
  }
  return {
    ready,choose,preload:preloadYunjian,
    line:cue=>choose(cue)?.text??null,
    audio:assembleYunjian,
  };
}

// Judge requests at their future presentation time, before spending TTS quota.
export function scheduledCommentary(desk,source,{adaptive=false,onPresent=()=>{}}={}) {
  const used=new Map();
  let reservedUntil=-Infinity,reservedPriority=-1;
  return (cue,at,frame)=>{
    if(!cue)return undefined;
    const group=cue.group??cue.tag??cue.key??"field";
    const last=used.get(group)??-Infinity;
    const critical=cue.level>=4;
    if(!critical && (at-last<(cue.cooldown??5500) || at<reservedUntil))return undefined;
    if(critical && at<reservedUntil && cue.level<reservedPriority)return undefined;
    const selection=source.choose(cue);
    if(!selection)return undefined;
    const {text}=selection;
    const prepared=desk.prepare(cue.key,text,cue.level);
    used.set(group,at);
    cue.accepted?.();
    let pending=false;
    if(desk.canSpeak()){
      reservedPriority=cue.level;
      reservedUntil=at+Math.max(750,[...text].length*112);
      pending=true;
      source.audio(selection,desk.context()).then(audio=>{if(audio)desk.attach(prepared,audio);})
        .catch(()=>{}).finally(()=>{pending=false;});
    }
    const play=(late)=>{
      if(late>175 && !critical)return;
      if(cue.allowed && !cue.allowed()){
        if(cue.fallbackCue){
          const fallback=source.line(cue.fallbackCue);
          if(fallback)desk.present(desk.prepare(null,fallback,5),false);
        }
        return;
      }
      desk.present(prepared,late<=175,undefined,()=>{
        cue.presented?.(prepared);
        onPresent(frame,text,cue.level,selection);
      });
    };
    play.waiting=()=>adaptive&&desk.canSpeak()&&(!cue.allowed||cue.allowed())&&
      (pending||desk.isPlaying?.(cue.waitFor?.()));
    return play;

  };
}

const data=(key,text,level,tag,bindings,group,filter)=>({key,text,level,tag,bindings,group,filter});
const eligible=line=>!placeboPattern.test(line);
const weaponCue=(kind,laser,gatling,frag)=>kind==="laser"?laser:kind==="gatling"?gatling:frag;

export function liveEvents(entries) {
  const teams=entries.map(entry=>({name:commentaryName(entry),count:entry.quantity??1}));
  const solo=teams.length===2?teams.findIndex(t=>t.count===1):-1;
  const crowd=solo>=0 && teams[1-solo].count>1 ? 1-solo : -1;
  const versus=crowd>=0;
  const total=teams.reduce((sum,team)=>sum+team.count,0);
  const crew=versus?{"阵营A":teams[solo].name,"阵营B":teams[crowd].name,N:teams[crowd].count}:null;
  const two=teams.length===2 && total===2;
  let previousBoxes=new Set(), lastTactic="", firstAdvance=false, leader=null, previouslyTight=false;
  const streak=new Map();
  const stories=commentaryStories(teams);

  function opening() {
    const title="",key=null;
    if(versus)return data(key,title,3,"非对称开局_1打N",crew,"open",
      line=>!line.includes("以一敌百")||teams[crowd].count>=100);
    if(two)return data(key,title,3,"对局开局_出场",{"坦克A":teams[0].name,"坦克B":teams[1].name},"open");
    if(teams.length>2)return data(key,title,3,"混战开局_出场",{N:total},"open",
      line=>!line.includes("N方")||total===teams.length);
    return data(key,title,3,"对局开局_组队",{"阵营A":teams[0].name,"阵营B":teams[1].name,N:total},"open");
  }

  function frame(state,events,observation,done,winner) {
    const candidates=[];
    const tanks=state.tanks;
    const name=tank=>teams[tank?.team]?.name;
    const bindings=(actor,target)=>({"坦克A":name(actor),"坦克B":name(target)});
    const alive=teams.map(()=>0);
    for(const tank of tanks)if(tank.alive)alive[tank.team]++;
    const boxes=new Set(state.powerups.map(crate=>crate.id));
    const crate=state.powerups.find(crate=>!previousBoxes.has(crate.id));
    previousBoxes=boxes;
    if(crate) candidates.push(data("box",weaponNames[crate.kind]+"补给已刷新！",1,
      "道具刷新_"+(weaponNames[crate.kind]??"通用"),null,"supply"));
    const tactic=observation?.tactic;
    const story=stories.update(state,events,tactic);
    if(story)candidates.push(story);
    if(tactic && tactic.text!==lastTactic) {
      if(versus&&tactic.sound==="surround")candidates.push(data("surround",tactic.text,2,
        tactic.team===crowd?"非对称_人海包围":undefined,crew,"tactic"));
      else {
        const tag={surround:"混战_多车围攻",flank:"混战_两侧夹击",close:"混战_近身",
          crossfire:"混战_交叉火力",barrage:"混战_弹幕"}[tactic.sound];
        if(tag)candidates.push(data(tactic.sound,tactic.text,2,tag,null,"tactic"));
      }
    }
    lastTactic=tactic?.text??"";
    // A near miss is a projectile still present after passing the tank's flank.
    if(two&&state.frame%8===0) {
      for (const bullet of state.bullets) {
        const target=tanks[1-bullet.owner];
        const d=Math.hypot(bullet.x-target.x,bullet.y-target.y);
        const escaping=(bullet.x-target.x)*(bullet.vx-target.vx)+(bullet.y-target.y)*(bullet.vy-target.vy)>8;
        if(!target.alive||d<21||d>27||!escaping) continue;
        const actor=tanks[bullet.owner];
        const text=name(target)+" 刚躲过 "+name(actor)+" 的一发炮弹！";
        const tag=bullet.kind==="normal"?"对射拉扯_A普通攻击打空":undefined;
        candidates.push(data("near",text,1,tag,bindings(actor,target),"near",
          line=>line.includes("擦着")||line.includes("闪躲开")));
        break;
      }
    }
    const victims=new Map();
    for(const e of events) {
      const actor=tanks[e.owner];
      if(!actor)continue;
      const target=e.victim===undefined?(two?tanks[1-e.owner]:undefined):tanks[e.victim];
      const actorIsB=two && e.owner===1;
      const letter=actorIsB?"B":"A";
      const bind=actorIsB?bindings(target,actor):bindings(actor,target);
      const actorFirst=bindings(actor,target);
      const who=name(actor),rival=name(target),weapon=weaponNames[e.kind];
      if(e.type==="hit") {
        const hits=victims.get(e.victim)??[];
        hits.push(e);victims.set(e.victim,hits);
        if(e.owner===e.victim)
          candidates.push(data("self",who+" 被自己的反弹击中！",3,e.kind==="laser"?"激光反射_自伤":"AI抽风_自杀反弹_A",actorFirst,"self"));
        else if(e.bounced)
          candidates.push(data(e.kind==="laser"?"laserBounce":"bounce",who+" 反弹命中 "+rival+"！",3,
            e.kind==="laser"?"激光反射_命中":"AI神操作_几何反弹命中_A",actorFirst,"bounce"));
        else candidates.push(data(weapon?weaponCue(e.kind,"laserHit","gatlingHit","fragHit"):"hit",
          who+" 用"+(weapon??"炮弹")+"击中了 "+rival+"！",2,
          weapon?"道具攻击_"+letter+"_"+weapon+"_命中":"对射拉扯_"+letter+"普通攻击命中",bind,"hit",eligible));
      } else if(e.type==="pickup" && weapon) {
        candidates.push(data(e.kind,who+" 拿到了"+weapon+"！",2,"抢道具成功_"+letter+"_"+weapon,bind,"pickup"));
      } else if(e.type==="shot" && (e.kind==="laser" || e.kind==="gatling")) {
        candidates.push(data(weaponCue(e.kind,"beam","rapid","burst"),who+" 发射了"+weapon+"！",2,
          "道具攻击_"+letter+"_"+weapon+"_发射",bind,"fire"));
      } else if(e.type==="burst") {
        candidates.push(data("burst",who+" 的破片弹炸开了！",2,"道具攻击_"+letter+"_破片弹_发射",bind,"fire"));
      } else if(e.type==="miss" && e.kind==="laser" && two) {
        candidates.push(data(null,who+" 的激光落空了！",1,"道具攻击打空_"+letter+"_激光",bind,"miss",
          line=>line.includes("白白浪费了")));
      } else if(two && e.type==="shot" && !firstAdvance && state.frame<165 && target &&
        Math.hypot(actor.x-target.x,actor.y-target.y)<158 &&
        actor.vx*(target.x-actor.x)+actor.vy*(target.y-actor.y)>40) {
        firstAdvance=true;
        candidates.push(data("close",who+" 率先靠近开火！",1,"对局开局_"+letter+"率先发起进攻",bind,"pressure"));
      }
    }
    for(const [victim,hits] of victims){
      const clean=hits.filter(event=>event.owner!==victim);
      if(clean.length!==1||hits.length!==1)continue;
      const actor=tanks[clean[0].owner];
      const past=streak.get(actor.seat);
      const count=past && state.frame-past.frame<=360?past.count+1:1;
      streak.set(actor.seat,{count,frame:state.frame});
      if(count>=2)candidates.push(data("hit",name(actor)+" 连续淘汰了 "+count+" 辆坦克！",4,
        "混战_连续淘汰_A连杀",{"坦克A":name(actor),N:count},"streak"));
    }
    if(versus && !done && alive[solo] && alive[crowd]>0) {
      const n=streak.get(tanks.find(t=>t.team===solo).seat)?.count??0;
      if(n>=4 && candidates.some(c=>c.group==="streak"&&c.bindings?.["坦克A"]===teams[solo].name))
        candidates.unshift(data("hit",teams[solo].name+" 连续击毁 "+n+" 辆对手！",4,
          "非对称_BOSS无双割草",crew,"streak"));
    }
    if(teams.length===2 && !two && alive.every(Boolean)) {
      const current=Math.sign(alive[0]-alive[1]);
      if(leader && current && current!==leader) {
        const turn=current>0?0:1;
        candidates.push(data("comeback",teams[turn].name+" 反超了！",4,"劣势翻盘_A",
          {"坦克A":teams[turn].name},"comeback"));
      }
      if(current)leader=current;
    }
    const count=alive.reduce((a,b)=>a+b,0);
    if(!previouslyTight&&total>=4&&count>=2&&count<=3&&!done){
      previouslyTight=true;
      candidates.push(data("lead","场上只剩 "+count+" 辆坦克！",2,"混战_决赛圈",{N:count},"finalStage"));
    }
    if(done){
      if(winner===null)return data("draw","同帧出局，本局打平！",5,"对局结束_平",null,"final");
      const title=teams[winner].name+" 赢下本局！";
      if(versus)return data("win",title,5,winner===solo?"非对称_少胜多":"非对称_多胜少",crew,"final");
      // A linked final shot can answer the opening while the result goes up.
      if(story?.followup && ["storyLanded","storyBank","storyReturn"].includes(story.key)){
        story.level=5;
        story.text+=" "+title;
        story.fallbackCue=data("win",title,5,"对局结束_胜",{"阵营A":teams[winner].name});
        return story;
      }
      if(two)return data("win",title,5,winner===0?"胜负已分_A胜":"胜负已分_B胜",
        {"坦克A":teams[0].name,"坦克B":teams[1].name},"final",
        line=>!line.includes("轰出致命一击")||events.some(e=>e.type==="hit"&&e.owner===winner&&e.victim!==winner));
      return data("win",title,5,"对局结束_胜",{"阵营A":teams[winner].name},"final");
    }
    return candidates.sort((a,b)=>b.level-a.level);
  }
  return {opening,frame};
}
