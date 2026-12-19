import { camera,clock } from "./cup-picture.mjs?v=2";

function format() {
  if (typeof MediaRecorder!=="function" || !HTMLCanvasElement.prototype.captureStream) return;
  return ["video/mp4","video/webm;codecs=vp8,opus","video/webm"].find(type=>MediaRecorder.isTypeSupported(type));
}

function download(blob,filename) {
  const url=URL.createObjectURL(blob);
  const link=document.createElement("a");
  link.href=url;link.download=filename;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}

function interpolate(before,after,frame) {
  if (!after || frame<=before.state.frame) return before;
  const a=before.state,b=after.state;
  const weight=Math.min(1,(frame-a.frame)/(b.frame-a.frame));
  const blend=(x,y)=>x+(y-x)*weight;
  const tanks=a.tanks.map((tank,i)=>{
    const next=b.tanks[i];
    const turn=next.angle-tank.angle;
    return {...tank,x:blend(tank.x,next.x),y:blend(tank.y,next.y),
      angle:tank.angle+weight*Math.atan2(Math.sin(turn),Math.cos(turn))};
  });
  const nextBullets=new Map(b.bullets.map(bullet=>[bullet.id,bullet]));
  const bullets=a.bullets.map(bullet=>{
    const next=nextBullets.get(bullet.id);
    return next?{...bullet,x:blend(bullet.x,next.x),y:blend(bullet.y,next.y)}:bullet;
  });
  return {...before,state:{...a,tanks,bullets,frame:Math.round(blend(a.frame,b.frame))}};
}

export async function exportHighlights({clips,spoken=[],commentarySource,teams,environment,status}) {
  const mimeType=format();
  if (!mimeType) throw Error("当前浏览器不支持导出视频，请使用新版 Chrome 或 Edge。");
  if (!clips.length) throw Error("这一局还没有可导出片段。");
  const canvas=document.createElement("canvas");
  canvas.width=960;canvas.height=540;
  const context=canvas.getContext("2d",{alpha:false}),lens=camera(canvas,environment);
  const audio=new AudioContext();
  const destination=audio.createMediaStreamDestination();
  let stream,recorder;
  try {
    await audio.resume();
    const takes=[];
    for (const [i,clip] of clips.entries()) {
      status("正在准备第 "+(i+1)+" / "+clips.length+" 段解说…");
      const first=clip.pictures[0].state.frame;
      const last=clip.pictures.at(-1).state.frame;
      const line=spoken.filter(item=>item.frame>=first&&item.frame<=last)
        .sort((a,b)=>Math.abs(a.frame-clip.frame)-Math.abs(b.frame-clip.frame))[0];
      const buffer=line?await commentarySource?.audio(line.selection,audio).catch(()=>null):null;
      takes.push({clip,text:line?.text??clip.text,source:buffer?"微软云健解说":"赛后回放",buffer});
    }
    stream=canvas.captureStream(25);
    for(const track of destination.stream.getAudioTracks())stream.addTrack(track);
    const chunks=[];
    recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:2800000});
    const completed=new Promise((resolve,reject)=>{
      recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
      recorder.onstop=()=>resolve(new Blob(chunks,{type:recorder.mimeType}));
      recorder.onerror=()=>reject(Error("浏览器录制失败，请重试。"));
    });
    completed.catch(()=>{});
    const extension=mimeType.startsWith("video/mp4")?"mp4":"webm";
    recorder.start();
    for (const [i,{clip,text,source,buffer}] of takes.entries()) {
      status("正在录制 "+(i+1)+" / "+takes.length+" 段，完成后自动下载。");
      const {pictures}=clip;
      lens.reset(pictures[0].map,teams);
      const voice=buffer&&audio.createBufferSource();
      const start=audio.currentTime;
      if(voice){voice.buffer=buffer;voice.connect(destination);voice.start(start+.16);}
      const first=pictures[0].state.frame,last=pictures.at(-1).state.frame;
      const length=Math.max(2.6,(last-first)/48+.55,(buffer?.duration??0)+.45);
      let cursor=0;
      while (true) {
        const time=audio.currentTime-start;
        const frame=first+time*48;
        while(cursor<pictures.length-1&&pictures[cursor+1].state.frame<=frame)cursor++;
        lens.draw(interpolate(pictures[cursor],pictures[cursor+1],frame),true,false,clip);
        context.setTransform(1,0,0,1,0,0);
        context.fillStyle="#07151bdc";context.fillRect(0,0,960,47);context.fillRect(0,440,960,100);
        context.fillStyle="#ffe19a";context.font="600 18px system-ui";context.textAlign="left";
        context.fillText("坦克擂台  ·  "+source+"  ·  "+clock(pictures[cursor].state.frame),26,30);
        context.fillStyle="#fff";context.font="600 23px system-ui";
        const chars=Array.from(text);
        for(let line=0;line<Math.min(3,Math.ceil(chars.length/38));line++)
          context.fillText(chars.slice(line*38,(line+1)*38).join(""),26,467+line*28,910);
        if(time>=length)break;
        if(recorder.state!=="recording")throw Error("录制中断，请重试。");
        await new Promise(resolve=>setTimeout(resolve,39));
      }
    }
    recorder.stop();
    const blob=await completed;
    if(!blob.size)throw Error("未录制到视频，请保持游戏页面打开并重试。");
    download(blob,"坦克擂台-赛后集锦."+extension);
    status("赛后视频已生成。");
  } finally {
    if(recorder?.state==="recording")recorder.stop();
    for(const track of stream?.getTracks()??[])track.stop();
    for(const track of destination.stream.getTracks())track.stop();
    await audio.close();
  }
}
