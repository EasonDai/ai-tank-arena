import { lines } from "./cup-lines.mjs?v=2";
const $=id=>document.getElementById(id);
const alias={"codex-astra":"ChatGPT 阿斯特拉",summit:"ChatGPT 终极版","gpt-sol":"ChatGPT 索尔",
  doubao:"豆包",deepseek:"DeepSeek",gemini:"Gemini",kimi:"Kimi",opus:"Claude",qwen:"千问","minimax-m4":"MiniMax","glm-54":"GLM","hy4-flash":"混元","step-5":"阶跃星辰"};
export function names(entries){
  return entries.map(e=>({name:alias[e.preset]||String(e.name).slice(0,36),count:e.quantity||1}));
}
export function intro(entries){
  const list=names(entries);
  const total=list.reduce((s,t)=>s+t.count,0);
  const title=list.length===2?list.map(t=>t.count+" 辆"+t.name).join(" 对阵 "):list.length+" 支队伍共 "+total+" 辆坦克";
  const hundred=entries.length===2 && entries.some(e=>e.preset==="doubao"&&e.quantity===100) &&
    entries.some(e=>["summit","codex-astra","gpt-sol"].includes(e.preset)&&e.quantity===1);
  return {title:"接下来，"+title+"！",key:hundred?"hundred":list.length===2?(Math.max(...list.map(t=>t.count))>=3*Math.min(...list.map(t=>t.count))?"underdog":"arena"):"many"};
}
const alternatives = new Map();
for (const key of Object.keys(lines)) {
  const match=/^(.*?)_\d+$/.exec(key);
  if (!match) continue;
  const group=alternatives.get(match[1])??[];
  group.push(key);
  alternatives.set(match[1],group);
}

const lastLine = new Map();
export function chooseLine(key) {
  if (!key) return null;
  const group=alternatives.get(key);
  if (!group?.length) return key;
  const choices=group.filter(item=>item!==lastLine.get(key));
  const selected=choices.length?choices[Math.floor(Math.random()*choices.length)]:group[0];
  lastLine.set(key,selected);
  return selected;
}

export function voiceDesk() {
  let audio,current,priority=-1,clips,sequence=0,enabled=true,caption=()=>{};
  const decoded=new Map();
  const status=text=>{$("voice-state").textContent=text;};

  function unlock() {
    if (!enabled) return;
    try {
      audio??=new AudioContext();
      audio.resume().catch(()=>{});
      clips??=import("./cup-voices.mjs?v=2").then(module=>module.voices);
    } catch {
      status("浏览器无法播放语音，保留字幕。");
    }
  }
  function silence() {
    sequence++;
    current?.stop();
    current=null;priority=-1;
  }
  async function speak(key,level=1,preview=false) {
    if (!key || (!enabled&&!preview) || !audio || (current&&level<=priority&&level<5)) return;
    const id=++sequence;
    try {
      let buffer=decoded.get(key);
      if (!buffer) {
        const raw=(await clips)[key];
        if (!raw) return;
        buffer=await audio.decodeAudioData(Uint8Array.from(atob(raw),c=>c.charCodeAt(0)).buffer);
        decoded.set(key,buffer);
      }
      if (id!==sequence || (!enabled&&!preview)) return;
      current?.stop();
      const source=audio.createBufferSource();
      source.buffer=buffer;source.connect(audio.destination);
      current=source;priority=level;
      source.onended=()=>{if(current===source){current=null;priority=-1;}};
      source.start();
    } catch {
      status("语音播放失败，已保留字幕。");
    }
  }
  function begin(show,withSound=true) {
    silence();caption=show;enabled=withSound;unlock();
  }
  function say(key,text,level=1) {
    const selected=chooseLine(key);
    caption(text??lines[selected]??"");
    if (selected) void speak(selected,level);
  }
  function preview(key) {
    const selected=chooseLine(key);
    const saved=enabled;
    enabled=true;unlock();
    void speak(selected,5,true);
    enabled=saved;
    status(lines[selected]);
  }
  $("voice-menu").onclick=()=>$("voice-panel").showModal();
  $("voice-close").onclick=()=>$("voice-panel").close();
  $("voice-test").onclick=()=>preview("hundred");
  const samples=["surround","flank","chase","laserBounce","crossfire","laser"];
  let lastSample=null;
  $("voice-tactical-test").onclick=()=>{
    const choices=samples.filter(sample=>sample!==lastSample);
    lastSample=choices[Math.floor(Math.random()*choices.length)];
    preview(lastSample);
  };
  return {
    begin,say,stop:silence,silence,
    mute(value) {enabled=!value;if(value)silence();else{unlock();void speak(chooseLine("voice"),4);}},
    pause(value) {if(value)audio?.suspend().catch(()=>{});else if(enabled)audio?.resume().catch(()=>{});}
  };
}

// Keep the spoken cue and the factual scoreboard caption together.
export function fieldReporter(desk,roster,slots){
  const teams=names(roster);
  const teamAt=seat=>teams[slots[seat].teamIndex].name;
  const items={laser:"激光",fragment:"破片",frag:"破片弹",gatling:"加特林"};
  const lastPlayed=new Map();
  let count=teams.length,last=0,recent=[],boxes=new Set();
  function onEvent(e) {
    const who=teamAt(e.owner);
    if(e.type==="pickup")recent.push([e.kind,who+" 捡到了"+items[e.kind],6]);
    else if(e.type==="burst")recent.push(["burst",who+" 的破片弹炸开了",5]);
    else if(e.type==="shot" && ["laser","gatling"].includes(e.kind))
      recent.push([e.kind==="laser"?"beam":"rapid",who+" 发射了"+items[e.kind],5]);
    else if(e.type==="hit") {
      const target=teamAt(e.victim);
      const shot=(e.bounced?"反弹":"")+(items[e.kind]??"炮弹");
      const sound=e.owner===e.victim?"self":e.kind==="laser" ?
        (e.bounced?"laserBounce":"laserHit") : e.kind==="fragment"?"fragHit":
        e.kind==="gatling"?"gatlingHit":e.bounced?"bounce":"hit";
      recent.push([sound,e.owner===e.victim?who+" 被自己的"+shot+"击毁":
        who+" 用"+shot+"击毁了 "+target+" 的一辆坦克",e.bounced||e.kind==="laser"?9:7]);
    }
    if(recent.length>16)recent.shift();
  }
  function update(state,done,winner,tactics) {
    if(state.powerups){
      const appeared=state.powerups.find(crate=>!boxes.has(crate.id));
      if(appeared)recent.push(["box","地图上出现了"+items[appeared.kind]+"补给箱",4]);
      boxes=new Set(state.powerups.map(crate=>crate.id));
    }
    if(!done&&state.frame-last<360&&(!recent.length&&!tactics||state.frame-last<108))return;
    const alive=teams.map(()=>0);
    for(const t of state.tanks)if(t.alive)alive[t.team]++;
    const remaining=alive.filter(Boolean).length;
    const tally=teams.slice(0,4).map((t,i)=>t.name+" 剩 "+alive[i]+" 辆").join(" · ");
    const candidates=recent.slice();
    if(tactics)candidates.push([tactics.sound,tactics.text,tactics.strength]);
    const [key,action,priority]=candidates.sort((a,b)=>b[2]-a[2])
      .find(([sound])=>state.frame-(lastPlayed.get(sound)??-Infinity)>240)??[];
    if(done) {
      const result=winner?winner.name+" 拿下胜利！":"全场同时出局，平局！";
      desk.say(winner?(key??"win"):"draw",action?action+"！ "+result:result,4);
    }else if(remaining<count && (!key||priority<7)){
      desk.say(remaining===2?"lead":"out","场上还剩 "+remaining+" 支队伍。 "+tally,2);
    }else{
      if(key)lastPlayed.set(key,state.frame);
      desk.say(key,action?action+"！ "+tally:tally,2);
    }
    count=remaining;last=state.frame;
    recent=[];
  }
  return {onEvent,update,open(){
    const opener=intro(roster);
    desk.say(opener.key,opener.title,3);
  }};
}
