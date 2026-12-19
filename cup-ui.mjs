import { bufferedBroadcast, CUP_EXTRA_WAIT_SECONDS } from "./broadcast-buffer.mjs?v=3";
import { commentaryName, liveEvents, scheduledCommentary } from "./live-commentary.mjs?v=8";
import { matchObserver } from "./tactics.mjs?v=4";
import { exportHighlights } from "./highlight-video.mjs?v=8";
import { drawCup,table,score,recordPair,awards } from "./cup.mjs?v=1";
import { bracket } from "./cup-tree.mjs?v=1";
import { camera,film,clock } from "./cup-picture.mjs?v=3";
import { duel } from "./duel.mjs?v=4";
import { makeMaze } from "./maze-generator.mjs?v=6";

const $=id=>document.getElementById(id);
const set=(id,s)=>{$(id).textContent=s;};
const el=(tag,txt="")=>{const item=document.createElement(tag);item.textContent=txt;return item;};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const fresh=()=>crypto.getRandomValues(new Uint32Array(1))[0];
export function mountCup(env){
  const {contestants,roster,makeMark,settings,desk,commentarySource}=env;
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
      set("cup-summary",players.length+" 支 AI · "+cup.groups.length+" 个小组 · "+(cup.settings.powerups?"道具开启":"无道具")+(cup.settings.permanentBullets?" · 永久普通炮弹":""));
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
    desk.pause(value);run.broadcast?.pause(value);controls();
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
      await exportHighlights({clips:game.highlights,spoken:game.spoken,commentarySource,teams:[cup.players[game.a],cup.players[game.b]],environment:env,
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
    set("cup-caption",game.comment);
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
    const points=score(m);
    if(left?.winner!=null)points[Number(left.winner===m.b)]++;
    const stage=m.group?"小组赛 "+m.stage:m.stage;
    const legNumber=m.games.length+(left?2:1);
    const title="第 "+legNumber+" 局"+(left?" · 换边":"");
    showTitle(m,points,title);
    tag(speed()?"现场":"极速模拟");
    const inputs=[],hits=[],shots=[0,0],events=[],spoken=[];
    const mapper=liveEvents(entries);
    const queueSpeech=scheduledCommentary(desk,commentarySource,{adaptive:true,
      onPresent:(frame,text,level,selection)=>spoken.push({frame,text,level,selection}),
    });
    const labels=entries.map(entry=>entry.name);
    let observer,stream,lastPaint=-Infinity,started=performance.now();
    function render(picture,delay) {
      screen.state=picture.state;screen.focus=picture.focus;screen.paths=picture.paths;
      if(picture.live && !review)tag("现场 · 延时 "+(delay/1000).toFixed(1)+" 秒");
      if(!review)showScreen(screen);
    }
    function liveCapture(round,matchStart=false) {
      if(!stream || !speed()) return;
      const state=round.readState();
      const observation=observer.observe(state,round.done);
      const cues=matchStart?(left?{tag:"赛事_换边",group:"open",level:3}:mapper.opening()):
        mapper.frame(state,events.splice(0),observation,round.done,round.winnerTeam);
      const paths=options.tactics&&state.frame%4===0?round.readPaths():screen.paths;
      stream.capture({state,names:labels,paths,focus:observation.focus,live:true},
        matchStart?0:1000/60/speed(),at=>{
          if(!Array.isArray(cues))return queueSpeech(cues,at,state.frame);
          for(const cue of cues){
            const play=queueSpeech(cue,at,state.frame);
            if(play)return play;
          }
        });
    }
    const feed={
      begin(round){
        observer=matchObserver(round.map,entries);
        screen={reset:true,map:round.map,entries,state:round.readState()};
        observer.observe(screen.state);
        showScreen(screen);
      },
      start(round){
        if(!speed()) return;
        stream=run.broadcast=bufferedBroadcast({render,extraSeconds:CUP_EXTRA_WAIT_SECONDS,
          waiting:({total})=>tag("等待配音 · 转播延时 "+(total/1000).toFixed(1)+" 秒"),
          warmup:ms=>tag("转播准备中 · "+(ms/1000).toFixed(1)+" 秒")});
        liveCapture(round,true);
      },
      batch(){
        started=performance.now();
      },
      onEvent(e){
        observer.event(e);
        if(stream)events.push(e);
        if(e.type==="hit")hits.push(e);
        if(e.type==="shot")shots[e.owner]++;
      },
      frame(round){
        liveCapture(round);
      },
      async update(round,actions){
        inputs.push(actions);
        if(!await waitForPlay())return;
        if(!speed()&&stream){
          stream.stop();stream=run.broadcast=null;
          tag("极速模拟");
        }
        if(!stream){
          const state=round.readState(),observation=observer.observe(state,round.done);
          const now=performance.now();
          if(now-lastPaint>=60||round.done){
            render({state,focus:observation.focus,paths:options.tactics?round.readPaths():[]});
            lastPaint=now;
          }
        }
        if(speed()){
          const delay=4000/60/speed()-(performance.now()-started);
          if(delay>0)await sleep(delay);
        }
      }
    };
    let result;
    try {
      result=await duel(run,{a,b,seed,...cup.settings},()=>{},feed);
      if(result&&stream)await stream.finish();
    } finally {
      stream?.stop();run.broadcast=null;
    }
    if(!result||!await waitForPlay())return;
    const h=hits[0];
    const winner=cup.players[result.winner]?.name;
    const comment=winner?winner+" 赢下本局":"本局平局";
    const game={...result,inputs,hits,shots,stage,comment,spoken,highlights:observer.highlights(winner)};
    const after=points.slice();
    if(winner)after[Number(result.winner===m.b)]++;
    showTitle(m,after,title+" · 完场");
    if(!stream)set("cup-caption",comment);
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
    tag("冠军诞生");
    set("cup-caption",commentarySource.line({tag:"赛事_冠军",bindings:{"阵营A":commentaryName(cup.players[cup.champion])}})??name);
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
            set("cup-caption",commentarySource.line({tag:"赛事_重赛"})??"僵局重赛");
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
            set("cup-caption",commentarySource.line({tag:"劣势翻盘_A",bindings:{"坦克A":commentaryName(cup.players[lead>0?match.a:match.b])}})??"比分反超");
          if(lead)previousLead=lead;
          showTitle(match,score(match),match.done?"全场结束":"下一张图");
          if(!match.done&&match.games.length>=2*match.pairs && (match.games.length/2-match.pairs)%5===4){
            pause(true);set("cup-message","连续平分，可点击继续进行换边加赛。");
          }
        }
        if(!match.group&&cup.champion==null){
          set("cup-caption",commentarySource.line({tag:"赛事_晋级",bindings:{"阵营A":commentaryName(cup.players[match.winner])}})??"已晋级");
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
    run.stopped=true;run.broadcast?.stop();pause(false);desk.stop();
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
