import { lines } from "./cup-lines.mjs?v=1";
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
  return {title:"接下来，"+title+"！",key:hundred?"hundred":list.length===2?"arena":"many"};
}
export function voiceDesk(){
  let audio,current,priority=-1,clips,epoch=0,sequence=0,enabled=true,online=false,bridge,pin="";
  let previous="",cooldown=0,outstanding=false,live=0,caption=()=>{},lockedUntil=0;
  const decoded=new Map();
  const status=s=>{$("voice-state").textContent=s;};
  const mode=s=>{$("voice-menu").textContent=s;};
  function unlock(){
    if(!enabled)return;
    try{
      audio??=new AudioContext();
      audio.resume().catch(()=>{});
      clips??=import("./cup-voices.mjs?v=1").then(m=>m.voices);
    }catch {status("当前浏览器无法播放语音，保留文字解说。");}
  }
  function silence(){
    sequence++;
    current?.stop();current=null;priority=-1;
  }
  async function speak(key,level=1,wav=null){
    if(!enabled || !audio || (current&&level<=priority&&level<5))return;
    const id=++sequence;
    try{
      let buffer=wav?null:decoded.get(key);
      if(!buffer){
        const raw=wav||(await clips)[key];
        if(!raw)return;
        buffer=await audio.decodeAudioData(Uint8Array.from(atob(raw),c=>c.charCodeAt(0)).buffer);
        if(!wav)decoded.set(key,buffer);
      }
      if(id!==sequence||!enabled)return;
      current?.stop();
      const source=audio.createBufferSource();
      source.buffer=buffer;source.connect(audio.destination);
      current=source;priority=level;
      source.onended=()=>{if(current===source){current=null;priority=-1;}};
      source.start();
    }catch{status("语音播放失败，已保留字幕。");}
  }
  function stop(){epoch++;live++;lockedUntil=0;silence();}
  function begin(show,withSound=true){stop();previous="";enabled=withSound;caption=show;unlock();}
  async function request(body){
    if(!bridge){
      const frame=document.createElement("iframe");
      frame.hidden=true;frame.title="本机解说连接";
      bridge=new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error("连接页面加载失败")),5000);
        frame.onload=()=>{clearTimeout(timer);resolve(frame.contentWindow);};
      });
      frame.src="./voice-bridge.html";document.body.append(frame);
    }
    const target=await bridge;
    return new Promise((resolve,reject)=>{
      const id=crypto.randomUUID();
      const finish=()=>{removeEventListener("message",receive);clearTimeout(timer);};
      const receive=e=>{
        if(e.origin!==location.origin||e.source!==target||e.data?.id!==id)return;
        finish();
        if(e.data.result.error)reject(Error(e.data.result.error));else resolve(e.data.result);
      };
      const timer=setTimeout(()=>{finish();reject(Error("本机解说服务连接超时。"));},body.probe?5000:13500);
      addEventListener("message",receive);
      target.postMessage({type:"arena-voice",pin,body,id},location.origin);
    });
  }
  function say(key,text=lines[key],level=1,facts=null){
    const now=performance.now();
    if(level>=3||now>=lockedUntil)caption(text);
    if(level>=3){lockedUntil=now+900;live++;}
    if(online && facts && !outstanding && now>=cooldown){
      const session=epoch,turn=++live,started=now;
      cooldown=now+11000;outstanding=true;
      request({facts:{...facts,previous},voice:enabled?$("voice-person").value:null}).then(result=>{
        if(!online||session!==epoch||turn!==live||performance.now()-started>12000)return;
        previous=result.text;caption(result.text);
        lockedUntil=performance.now()+2700;
        if(result.audio)speak(null,5,result.audio);
        if(result.warning)status(result.warning);
      }).catch(err=>{
        if(!online||session!==epoch)return;
        online=false;pin="";mode("解说设置");status(err.message+" 已切回预录。");
        if(session===epoch&&turn===live){caption("已切回预录 · "+text);speak(key,level);}
      }).finally(()=>{outstanding=false;});
    }else if(key)speak(key,level);
  }
  $("voice-menu").onclick=()=>$("voice-panel").showModal();
  $("voice-close").onclick=()=>$("voice-panel").close();
  $("voice-test").onclick=()=>{
    if(!enabled){status("请先恢复比赛声音再试听。");return;}
    unlock();speak("hundred",5);status("预录试听 · "+lines.hundred);
  };
  $("voice-off").onclick=()=>{
    online=false;pin="";live++;silence();mode("解说设置");status("正在使用云健预录解说。");
    $("voice-pin").value="";
  };
  $("voice-connect").onclick=async()=>{
    const button=$("voice-connect");
    unlock();button.disabled=true;
    pin=$("voice-pin").value.trim();
    $("voice-pin").value="";
    if(!/^(?:[\da-f]{10})?$/.test(pin)){status("这里仅填写本机的 10 位临时连接码。");pin="";button.disabled=false;return;}
    try{
      const result=await request({probe:true});
      online=!!result.ready;
      if(!online)throw Error("服务未设置密钥");
      cooldown=0;mode("DeepSeek 解说");status("本机服务已连接。实际解说将在比赛中调用。");
    }catch(err){online=false;mode("解说设置");status(err.message);}
    finally{button.disabled=false;}
  };
  if(location.origin==="http://127.0.0.1:18764")$("pin-label").hidden=true;
  return {begin,say,stop,unlock,silence,online:()=>online,
    mute(value){enabled=!value;if(value)silence();else{unlock();speak("voice",4);}},
    pause(value){if(value)audio?.suspend().catch(()=>{});else if(enabled)audio?.resume().catch(()=>{});}
  };
}

// Summarize events by team. Do not send the complete game state or any strategy code.
export function fieldReporter(desk,roster,slots){
  const teams=names(roster),shown=teams.slice(0,12);
  const base={mode:"普通赛",teams:shown,total:slots.length,teamCount:teams.length};
  const teamAt=seat=>teams[slots[seat].teamIndex].name;
  const items={laser:"激光",fragment:"破片",frag:"破片弹",gatling:"加特林"};
  let count=teams.length,last=0,recent=[];
  function onEvent(e){
    if(e.type==="pickup")recent.push([e.kind,teamAt(e.owner)+" 捡到了"+items[e.kind]]);
    if(e.type==="hit"){
      const who=teamAt(e.owner),target=teamAt(e.victim);
      const key=e.kind==="laser"?"laserHit":e.bounced?"bounce":null;
      const shot=(e.bounced?"反弹":"")+(items[e.kind]??"炮弹");
      recent.push(e.owner===e.victim?[null,who+" 被自己的"+shot+"击中"]:[key,who+" 用"+shot+"击毁了 "+target+" 的一辆坦克"]);
    }
    if(recent.length>6)recent.shift();
  }
  function update(state,done,winner){
    if(!done&&state.frame-last<360&&(!recent.length||state.frame-last<108))return;
    const alive=teams.map(()=>0);
    for(const t of state.tanks)if(t.alive)alive[t.team]++;
    const remaining=alive.filter(Boolean).length;
    const facts={...base,alive:alive.slice(0,12),remaining,seconds:Math.floor(state.frame/60),
      recent:recent.map(r=>r[1]),bullets:state.bullets.length};
    if(done){
      const text=winner?winner.name+" 拿下胜利！":"全场同时出局，平局！";
      desk.say(winner?"win":"draw",text,4,{...facts,event:"比赛结束",winner:winner?.name??"平局"});
    }else if(remaining<count){
      const out=teams.filter((t,i)=>!alive[i]).map(t=>t.name);
      desk.say(remaining===2?"lead":"out","场上还剩 "+remaining+" 支队伍。",2,
        {...facts,event:"有队伍出局",eliminated:out.slice(-5)});
    }else{
      const tally=teams.slice(0,4).map((t,i)=>t.name+" 剩 "+alive[i]+" 辆").join(" · ");
      const [key,action]=recent.at(-1)??[null,""];
      desk.say(key,action?action+"！ "+tally:tally,2,{...facts,event:"实时战况"});
    }
    count=remaining;last=state.frame;recent=[];
  }
  return {onEvent,update,open(){
    const opener=intro(roster);
    desk.say(opener.key,opener.title,3,{...base,event:"开场报幕"});
  }};
}
