import { matchObserver } from "./tactics.mjs?v=2";
import { exportHighlights } from "./highlight-video.mjs?v=2";
import { drawCup,table,score,recordPair,awards } from "./cup.mjs?v=1";
import { bracket } from "./cup-tree.mjs?v=1";
import { camera,film,clock } from "./cup-picture.mjs?v=2";
import { duel } from "./duel.mjs?v=1";
import { makeMaze } from "./maze-generator.mjs?v=6";
import { powerupTypes } from "./powerups.mjs?v=5";
import { names } from "./commentary.mjs?v=3";
import { lines } from "./cup-lines.mjs?v=2";

const $=id=>document.getElementById(id);
const set=(id,s)=>{$(id).textContent=s;};
const el=(tag,txt="")=>{const item=document.createElement(tag);item.textContent=txt;return item;};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const fresh=()=>crypto.getRandomValues(new Uint32Array(1))[0];
const pick=(a,b)=>Math.random()<.5?a:b;
const hitKey=h=>!h?"draw":h.owner===h.victim?"self":h.kind==="laser"?(h.bounced?"laserBounce":"laserHit"):
  h.kind==="fragment"||h.kind==="frag"?"fragHit":h.kind==="gatling"?"gatlingHit":
  h.bounced?pick("bounce","bounce2"):pick("hit","hit2");

export function mountCup(env){
  const {contestants,roster,makeMark,settings,desk}=env;
  const lens=camera($("cup-board"),env);
  let cup,run,current,screen,clips=[],review,tab=false,visible=false,autoFilm=false,skip=false;
  let lastPool=[],lastSettings="";
  const options={camera:true,tactics:false,voice:true,auto:true};
  const speed=()=>Number($("cup-speed").value);
  const pool=()=>$("cup-pool").value==="all"?[...contestants,...roster.filter(e=>!e.preset&&!e.human)]:roster.filter(e=>!e.human);
  function team(id){
    const box=el("span");box.className="cup-team";
    box.append(makeMark(cup.players[id],id),cup.players[id].name);return box;
  }
  function showTitle(m,points=score(m),leg=""){
    $("cup-left").replaceChildren(team(m.a));$("cup-right").replaceChildren(team(m.b));
    set("cup-score",points.join(" – "));set("cup-stage",m.group?"小组赛 · "+m.stage:m.stage);
    set("cup-round",leg);
  }
  function tag(text){
    $("cup-bug").hidden=!text;set("cup-bug",text);
  }
  function showScreen(data){
    if(!data)return;
    if(data.reset){lens.reset(data.map,data.entries);data.reset=false;}
    lens.draw(data,options.camera,options.tactics,data.impact??data.focus);
    set("cup-clock",clock(data.state.frame));
  }
  function preview(){
    if(!cup)return;
    const m=cup.queue[0];
    current=m;
    const map=makeMaze(fresh(),2,cup.settings.size);
    screen={map,reset:true,entries:[cup.players[m.a],cup.players[m.b]],state:{
      frame:0,tanks:map.starts.map((p,seat)=>({...p,seat,alive:true})),bullets:[],effects:[],powerups:[]}};
    showTitle(m,[0,0],"揭幕战");showScreen(screen);
    set("cup-caption","分组已完成，点击「一键开赛」自动打到决赛。");tag("赛前预览");
  }
  function drawGroups(){
    $("cup-groups").replaceChildren(...cup.groups.map(g=>{
      const section=el("section");section.className="cup-group";
      const head=el("div");head.append(el("strong",g.name+" 组"),el("small","胜 平 负"),el("small","分"));section.append(head);
      const rows=table(cup,g);
      for(const r of rows){
        const row=el("div");
        row.append(team(r.id),el("span",[r.wins,r.draws,r.losses].join(" / ")),el("b",r.points));section.append(row);
      }
      return section;
    }));
  }
  function renderList(){
    const body=$("cup-list"),list=[];
    $("cup-fixtures").setAttribute("aria-pressed",String(!tab));
    $("cup-clips").setAttribute("aria-pressed",String(tab));
    let active;
    function row(head,a,b,points,game){
      const button=el("button");button.className="fixture";
      button.append(el("small",head));
      for(const [i,name] of [a,b].entries()){
        const line=el("span");line.append(el("span",name),el("b",points[i]));button.append(line);
      }
      button.disabled=!game||autoFilm;
      if(game)button.onclick=()=>openReview(game);
      list.push(button);return button;
    }
    if(tab){
      for(const g of clips.slice().reverse()){
        const h=g.hits[0];
        const key=g.winner===null||!h?"同时出局":h.owner===h.victim?"反弹自伤":h.bounced?"反弹命中":powerupTypes[h.kind]?.label??(h.kind==="fragment"?"破片击毁":"制胜一击");
        row("▷ "+g.stage+" · "+key+" · "+clock(g.frames),cup.players[g.a].name,cup.players[g.b].name,
          [g.a,g.b].map(id=>id===g.winner?"胜":g.winner==null?"平":""),g);
      }
      if(!list.length)list.push(el("p","首组换边结束后生成回放。"));
    }else for(const [i,m] of cup.queue.entries()){
      const button=row((i+1)+" · "+m.stage+" · "+(m.done?"已结束":m===current&&run?"转播中":"待赛"),
        cup.players[m.a]?.name??m.labels[0],cup.players[m.b]?.name??m.labels[1],
        m.games.length?score(m):["–","–"],m.games.at(-1));
      if(m===current){button.classList.add("active");active=button;}
    }
    body.replaceChildren(...list);
    if(active)body.scrollTop=active.offsetTop-list[0].offsetTop-35;
  }
  function standings(){
    set("cup-progress",cup.completed+" / "+cup.queue.length+" 场");
    $("cup-meter").max=cup.queue.length;$("cup-meter").value=cup.completed;
    $("cup-bracket").replaceChildren(bracket(cup));drawGroups();renderList();
  }
  function controls(){
    for(const id of ["cup-pool","cup-start","cup-draw"])$(id).disabled=!!run||!!review;
    $("cup-start").disabled=!!run||!!review||!cup;
    $("cup-pause").disabled=!run||!!review;
    $("cup-stop").disabled=!run||!!review;
    $("cup-pool").disabled=!!run||!!review;
    $("cup-draw").disabled=!!run||!!review;
    set("cup-pause",run?.paused?"继续":"暂停");
    set("cup-start",cup?.champion!=null?"再办一届":cup?.started?"继续赛程":"一键开赛");
    $("cup-export").disabled=!cup;
    $("tv-replay").hidden=!review;
    $("cup-skip").hidden=!autoFilm;
    $("cup-speed").disabled=!!review;
  }
  function draw(){
    const items=pool();
    lastPool=items;lastSettings=JSON.stringify(settings());
    clips=[];tab=false;screen=null;current=null;cup=null;
    $("cup-podium").hidden=true;
    $("cup-list").replaceChildren();$("cup-groups").replaceChildren();$("cup-bracket").replaceChildren();
    set("cup-message","");tag("");
    if(items.length>=4){
      const taken=new Set();
      const players=items.map(e=>{
        let name=e.name;
        for(let n=2;taken.has(name);n++)name=e.name+" ("+n+")";
        taken.add(name);return {...e,name,quantity:1};
      });
      cup=drawCup(players);cup.settings=settings();
      set("cup-summary",players.length+" 支 AI · "+cup.groups.length+" 个小组 · "+(cup.settings.powerups?"道具开启":"无道具"));
      preview();standings();
    }else{
      set("cup-summary","至少需要 4 支 AI");
      set("cup-caption","请返回对战页选择或导入至少 4 支 AI 策略。");set("cup-progress","—");
      $("cup-meter").value=0;
      for(const id of ["cup-left","cup-right","cup-stage","cup-round","cup-score","cup-clock"])set(id,"");
      $("cup-board").getContext("2d").clearRect(0,0,1280,720);
    }
    controls();
  }
  function pause(value){
    if(!run)return;
    run.paused=value;
    if(!value){run.resume?.();run.resume=null;}
    desk.pause(value);controls();
  }
  function closeReview(){
    if(!review)return;
    cancelAnimationFrame(review.raf);
    const old=review;review=null;
    if(screen){
      screen.reset=true;showScreen(screen);
      for(const id of Object.keys(old.copy))set(id,old.copy[id]);
      $("cup-left").replaceChildren(...old.left);$("cup-right").replaceChildren(...old.right);
      tag(old.bug);
    }
    if(run&&!old.paused)pause(false);
    controls();
  }
  function seek(n){
    const r=review;if(!r)return;
    r.pos=Math.min(r.game.frames,Math.max(0,n));
    $("film-time").value=Math.round(r.pos);
    r.picture=r.at(r.pos);
    lens.draw(r.picture,options.camera,options.tactics,r.game.hits[0]);
    set("cup-clock",clock(r.pos));tag("回放 · 第 "+Math.round(r.pos)+" 帧");
    if(r.pos===0 || r.pos===r.game.frames)r.play=false;
    set("film-toggle",r.play?"暂停回放":"播放回放");
  }
  function openReview(game){
    if(autoFilm)return;
    if(review)closeReview();
    const copy={};
    for(const id of ["cup-clock","cup-round","cup-stage","cup-score","cup-caption"])copy[id]=$(id).textContent;
    const r=review={game,copy,left:[...$("cup-left").childNodes],right:[...$("cup-right").childNodes],
      paused:run?.paused,bug:$("cup-bug").textContent,at:film(game,cup.players),play:true};
    if(run)pause(true);
    desk.stop();
    const start=Math.max(0,game.frames-200);
    lens.reset(r.at(0).map,[cup.players[game.a],cup.players[game.b]]);
    showTitle({a:game.a,b:game.b,stage:game.stage},[game.a,game.b].map(id=>Number(id===game.winner)),"精彩回放");
    set("cup-caption",game.comment+" · 拖动时间线可回看整局");
    $("film-time").max=game.frames;$("film-speed").value="0.5";
    seek(start);r.play=true;controls();
    let last=performance.now();
    function step(time){
      if(review!==r)return;
      if(r.play)seek(r.pos+Math.min(100,time-last)*0.06*Number($("film-speed").value));
      last=time;
      r.raf=requestAnimationFrame(step);
    }
    r.raf=requestAnimationFrame(step);
    $("studio").scrollIntoView({block:"nearest"});
  }
  $("film-time").oninput=e=>{review.play=false;seek(Number(e.target.value));};
  $("film-back").onclick=()=>{review.play=false;seek(Math.round(review.pos)-1);};
  $("film-next").onclick=()=>{review.play=false;seek(Math.round(review.pos)+1);};
  $("film-toggle").onclick=()=>{
    const r=review;
    if(!r.play && r.pos>=r.game.frames && Number($("film-speed").value)>0)seek(0);
    if(!r.play && !r.pos && Number($("film-speed").value)<0)seek(r.game.frames);
    r.play=!r.play;
  };
  $("film-speed").onchange=()=>{review.play=true;};
  $("film-close").onclick=closeReview;
  $("film-export").onclick=async()=>{
    if(!review)return;
    const button=$("film-export");
    button.disabled=true;review.play=false;
    const game=review.game;
    try {
      await exportHighlights({clips:game.highlights,teams:[cup.players[game.a],cup.players[game.b]],environment:env,
        status:text=>set("cup-video-status",text)});
    } catch(error) {set("cup-video-status",error.message);}
    finally {button.disabled=false;}
  };

  async function waitForPlay(){
    while(run.paused&&!run.stopped)await sleep(45);
    return !run.stopped;
  }
  async function slowMotion(game){
    const impact=game.hits[0];
    if(!options.auto||!speed()||!impact||run.stopped)return;
    autoFilm=true;skip=false;controls();renderList();
    const at=film(game,cup.players);
    let pos=Math.max(0,game.frames-86);
    lens.reset(at(pos).map,[cup.players[game.a],cup.players[game.b]]);
    tag("关键回放 · 0.5×");
    desk.say(pick("replay","replay2"),game.comment,1);
    while(!skip&&options.auto&&speed()&&await waitForPlay()){
      const now=performance.now();
      const picture=at(pos);
      lens.draw(picture,options.camera,options.tactics,impact);
      set("cup-clock",clock(pos));
      if(pos>=game.frames)break;
      await sleep(16);
      pos=Math.min(game.frames,pos+Math.min(100,performance.now()-now)*.03);
    }
    autoFilm=false;controls();renderList();screen.reset=true;showScreen(screen);tag("");
  }
  async function leg(m,seed,left){
    const [a,b]=left?[m.b,m.a]:[m.a,m.b];
    const entries=[cup.players[a],cup.players[b]];
    const teams=names(entries);
    const points=score(m);
    if(left?.winner!=null)points[Number(left.winner===m.b)]++;
    const stage=m.group?"小组赛 "+m.stage:m.stage;
    const legNumber=m.games.length+(left?2:1);
    const title="第 "+legNumber+" 局"+(left?" · 换边":"");
    showTitle(m,points,title);
    tag(speed()?"现场":"极速模拟");
    const first=!m.games.length&&!left;
    const key=left?"round":!first?(m.games.length>=2*m.pairs?"decider":null):
      m.group?(!cup.completed?"open":"group"):m.index?null:
      m.stage==="半决赛"?"semi":m.stage==="总决赛"?"final":m.stage==="四分之一决赛"?"quarter":null;
    const lead=Math.abs(points[0]-points[1]);
    const available=Math.max(2,2*m.pairs-m.games.length-(left?1:0));
    const opener=!m.group&&lead===available-1&&available>2?"point":key;
    desk.say(speed()?opener:null,stage+" · "+teams.map(t=>t.name).join(" 对阵 ")+"，"+title,3);
    const inputs=[],hits=[],shots=[0,0];
    let observer;
    let cue,lastCue=0,lastSound,boxes=0,lastPaint=-Infinity,started=performance.now();
    const feed={
      begin(round){
        observer=matchObserver(round.map,entries);
        screen={reset:true,map:round.map,entries,state:round.readState()};
        observer.observe(screen.state);
        showScreen(screen);
      },
      onEvent(e){
        observer.event(e);
        if(e.type==="hit")hits.push(e);
        if(e.type==="shot")shots[e.owner]++;
        if(e.type==="pickup")cue=[e.kind,teams[e.owner].name+" 拿到了"+powerupTypes[e.kind].label];
        else if(e.type==="burst")cue=["burst",lines.burst];
        else if(e.type==="shot"&&e.kind==="laser")cue=["beam",teams[e.owner].name+" 发射激光！"];
        else if(e.type==="shot"&&e.kind==="gatling"&&!cue)cue=["rapid",lines.rapid];
      },
      async update(round,actions){
        inputs.push(actions);
        if(!await waitForPlay())return;
        const now=performance.now();
        const state=round.readState(),{frame,tanks,bullets,powerups}=state;
        const observation=observer.observe(state,round.done);
        if(!speed()&&!round.done&&now-lastPaint<60)return;
        screen.focus=observation.focus;
        screen.state=state;screen.paths=options.tactics?round.readPaths():[];
        showScreen(screen);lastPaint=now;
        if(!round.done&&speed()){
          if(powerups.length>boxes&&!cue)cue=["box",lines.box];
          boxes=powerups.length;
          const [p,q]=tanks;
          const range=Math.round(Math.hypot(p.x-q.x,p.y-q.y));
          if(!cue&&frame-lastCue>155){
            const near=bullets.find(ball=>{
              const t=tanks[1-ball.owner],x=ball.x-t.x,y=ball.y-t.y;
              return Math.hypot(x,y)<29&&x*ball.vx+y*ball.vy>0;
            });
            if(near)cue=[pick("near","near2"),teams[1-near.owner].name+" 躲过近身一发！"];
            else if(range<89)cue=[pick("close","close2"),lines.close2];
          }
          const tactical=observation.tactic;
          if(cue||frame-lastCue>540||(tactical&&frame-lastCue>165&&tactical.sound!==lastSound)){
            const [sound,phrase]=cue??[tactical?.sound??null,
              tactical?.text??("双方相距 "+range+" 像素，场上有 "+bullets.length+" 发炮弹。")];
            desk.say(sound,phrase,2);
            lastCue=frame;cue=null;lastSound=sound;
          }
        }
        if(speed()){
          const delay=4000/60/speed()-(performance.now()-started);
          if(delay>0)await sleep(delay);
        }
        started=performance.now();
      }
    };
    const result=await duel(run,{a,b,seed,...cup.settings},()=>{},feed);
    if(!result||!await waitForPlay())return;
    const h=hits[0],sound=result.winner===null?"draw":hitKey(h);
    const winner=cup.players[result.winner]?.name;
    const comment=winner?winner+" 赢下本局！"+(lines[sound]??lines[sound+"_1"]??""):lines.draw;
    const game={...result,inputs,hits,shots,stage,comment,highlights:observer.highlights(winner)};
    const after=points.slice();
    if(winner)after[Number(result.winner===m.b)]++;
    showTitle(m,after,title+" · 完场");
    desk.say(speed()?sound:null,comment,3);
    if(!m.group||h?.bounced||h?.kind||game.frames<180)await slowMotion(game);
    return game;
  }
  function podium(){
    const name=cup.players[cup.champion].name;
    const items=[["世界杯冠军",{id:cup.champion},()=>"本届共 "+clips.length+" 局"],...awards(cup)];
    $("cup-podium").replaceChildren(...items.map(([label,r,description])=>{
      const box=el("div",label);
      box.append(team(r.id),el("span",description(r)));return box;
    }));
    $("cup-podium").hidden=false;
    const index=contestants.findIndex(c=>c.preset===cup.players[cup.champion].preset);
    tag("冠军诞生");
    desk.say(index<0?"champion":"cup"+index,"恭喜 "+name+" 捧起世界杯！",5);
  }
  async function start(){
    if(run||review||!cup)return;
    if(cup.champion!=null)draw();
    if(!cup)return;
    cup.started=true;
    run={entries:cup.players,bots:[],paused:false,stopped:false};
    desk.begin(s=>{if(!review)set("cup-caption",s);},options.voice);
    controls();set("cup-message","");
    let attempts=0;
    try{
      for(const match of cup.queue){
        if(match.done)continue;
        current=match;renderList();
        let previousLead=Math.sign(score(match)[0]-score(match)[1]);
        while(!match.done){
          if(!await waitForPlay())return;
          const seed=fresh();
          const left=await leg(match,seed);
          if(!await waitForPlay())return;
          const right=left&&await leg(match,seed,left);
          if(!await waitForPlay())return;
          if(!right){
            cup.rematches++;attempts++;
            desk.say("stuck",lines.stuck,3);
            showTitle(match,score(match),"僵局重赛");
            if(attempts%5===0){
              pause(true);set("cup-message","连续 5 次僵局，已暂停。可继续换图重赛，未判负。");
            }
            continue;
          }
          attempts=0;
          recordPair(cup,match,left,right);
          clips.push(left,right);standings();
          const [aScore,bScore]=score(match);
          const lead=Math.sign(aScore-bScore);
          if (speed()&&lead&&previousLead&&lead!==previousLead)
            desk.say("comeback",cup.players[lead>0?match.a:match.b].name+" 完成反超！",4);
          if(lead)previousLead=lead;
          showTitle(match,score(match),match.done?"全场结束":"下一张图");
          if(!match.done&&match.games.length>=2*match.pairs && (match.games.length/2-match.pairs)%5===4){
            pause(true);set("cup-message","连续平分，可点击继续进行换边加赛。");
          }
        }
        if(!match.group&&cup.champion==null){
          desk.say(speed()?"advance":null,cup.players[match.winner].name+" 晋级！",4);
          if(speed())await sleep(1100);
        }
        if(!await waitForPlay())return;
      }
      podium();
      set("cup-message","本届已结束，可下载晋级树或点选精彩回放。");
    }catch(error){
      if(!run.stopped)set("cup-message","转播暂停，可继续赛程。"+error.message);
    }finally{
      if(cup.champion==null){
        desk.stop();tag("已停止");
        if(run.stopped)set("cup-message","已保留完成的换边对局。继续赛程会重打未完成的一对。");
      }
      run=null;autoFilm=false;controls();renderList();
    }
  }
  $("cup-start").onclick=start;
  $("cup-pause").onclick=()=>{pause(!run.paused);if(!run.paused)set("cup-message","");};
  $("cup-stop").onclick=()=>{
    run.stopped=true;pause(false);desk.stop();
    for(const bot of run.bots)bot?.dispose();
  };
  $("cup-skip").onclick=()=>{skip=true;};
  $("cup-draw").onclick=$("cup-pool").onchange=()=>{desk.stop();draw();};
  $("cup-fixtures").onclick=()=>{tab=false;if(cup)renderList();};
  $("cup-clips").onclick=()=>{tab=true;if(cup)renderList();};
  for(const id of Object.keys(options)){
    const button=$("cup-"+id);
    button.onclick=()=>{
      options[id]=!options[id];button.setAttribute("aria-pressed",String(options[id]));
      if(id==="voice")desk.mute(!options.voice);
      if(id==="tactics")$("cup-legend").hidden=!options.tactics;
      if(review)seek(review.pos);else if(!autoFilm)showScreen(screen);
    };
  }
  $("cup-export").onclick=()=>{
    const svg=new XMLSerializer().serializeToString(bracket(cup));
    const a=el("a");
    a.href=URL.createObjectURL(new Blob([svg],{type:"image/svg+xml;charset=utf-8"}));
    a.download="tank-cup.svg";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
  };
  function full(value){
    $("studio").classList.toggle("tv-full",value);document.body.classList.toggle("arena-expanded",value);
    set("cup-full",value?"退出全屏":"全屏");
  }
  $("cup-board").onclick=$("cup-full").onclick=()=>full(!$("studio").classList.contains("tv-full"));
  document.addEventListener("keydown",e=>{if(visible&&e.key==="Escape")full(false);});
  return {
    running:()=>!!run,
    visible(value){
      $("cup").hidden=!value;
      if(visible===value)return;
      visible=value;
      if(!value){closeReview();full(false);desk.stop();return;}
      const entries=pool();
      const changed=entries.length!==lastPool.length||entries.some((e,i)=>lastPool[i]!==e)||JSON.stringify(settings())!==lastSettings;
      if(!cup||changed&&!cup.started)draw();
      else if(changed)set("cup-message","阵容或地图有变化，重新抽签可应用新设置。");
    }
  };
}
