export const PLACEHOLDER = /(坦克[ABC]|阵营[AB]|\bN\b)/g;
const tokenPattern = /^(?:坦克[ABC]|阵营[AB]|N)$/;
const hasSpeech = /[\w\u3400-\u9fff]/;
const digits = [..."零一二三四五六七八九"];
const place = ["千","百","十",""];

function fourDigits(n,omitInitialOne) {
  const result=[];
  let zero=false;
  for(const [i,scale] of [1000,100,10,1].entries()){
    const digit=Math.floor(n/scale)%10;
    if(!digit){
      if(result.length)zero=true;
      continue;
    }
    if(zero){result.push("零");zero=false;}
    if(!(omitInitialOne&&scale===10&&digit===1&&!result.length))result.push(digits[digit]);
    if(place[i])result.push(place[i]);
  }
  return result;
}

export function numberClips(value) {
  const n=Number(value);
  if(!Number.isSafeInteger(n)||n<0)return null;
  if(n<10)return [digits[n]];
  if(n===100)return ["一百"];
  if(n>=1e12)return [...String(n)].map(d=>digits[Number(d)]);
  const result=[];
  let zero=false;
  for(const [scale,suffix] of [[1e8,"亿"],[1e4,"万"],[1,""]]){
    const group=Math.floor(n/scale)%10000;
    if(!group){
      if(result.length)zero=true;
      continue;
    }
    if(result.length&&(zero||group<1000))result.push("零");
    result.push(...fourDigits(group,!result.length));
    if(suffix)result.push(suffix);
    zero=false;
  }
  return result;
}

export function lineClips({template,bindings}) {
  const clips=[];
  for(const raw of template.split(PLACEHOLDER)){
    const part=raw.trim();
    if(!part||!hasSpeech.test(part)){
      if(clips.length&&/[，。！？；、]/.test(part))clips.at(-1).gap=Math.max(clips.at(-1).gap,0.045);
      continue;
    }
    if(tokenPattern.test(part)){
      const value=bindings[part];
      const values=part==="N"?numberClips(value):value?[String(value)]:null;
      if(!values)return null;
      for(const key of values)clips.push({key,gap:0.018});
    }else {
      clips.push({key:part,gap:/[，。！？；、]$/.test(part)?0.046:0.015});
    }
  }
  return clips;
}

let bank,completeBank;
const decoders=new WeakMap();

function load() {
  bank??=import("./yunjian-voice.mjs?v=1").then(module=>module.voices).catch(error=>{
    bank=null;
    throw error;
  });
  return bank;
}

function loadComplete() {
  completeBank??=import("./yunjian-complete.mjs?v=1").then(module=>module.voices).catch(()=>({}));
  return completeBank;
}

export const preloadYunjian=()=>Promise.all([load().catch(()=>null),loadComplete()]);

function speechBounds(pcm,rate){
  const limits=Math.min(Math.floor(rate*.065),Math.floor(pcm.length/6));
  const keep=Math.round(rate*.004);
  let first=0,last=pcm.length;
  while(first<limits&&Math.abs(pcm[first])<.004)first++;
  while(last>pcm.length-limits&&Math.abs(pcm[last-1])<.004)last--;
  return pcm.subarray(Math.max(0,first-keep),Math.min(pcm.length,last+keep));
}

export async function assembleYunjian(selection,context) {
  if(!selection||!context)return null;
  const sequence=lineClips(selection);
  if(!sequence?.length)return null;
  const [voices,complete]=await Promise.all([load(),loadComplete()]);
  const fullText=selection.text.replace(/(?<![\w])100(?![\w])/g,"一百");
  let cached=decoders.get(context);
  if(!cached){cached=new Map();decoders.set(context,cached);}
  function decode(key,base64) {
    if(!cached.has(key)){
      const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
      cached.set(key,context.decodeAudioData(bytes.buffer).catch(error=>{
        cached.delete(key);
        throw error;
      }));
    }
    return cached.get(key);
  }
  if(Object.hasOwn(complete,fullText))return decode("#whole:"+fullText,complete[fullText]);
  if(sequence.some(({key})=>!Object.hasOwn(voices,key)))return null;
  const buffers=await Promise.all(sequence.map(({key})=>decode(key,voices[key])));
  if(buffers.length===1)return buffers[0];

  const rate=context.sampleRate;
  const segments=buffers.map(buffer=>speechBounds(buffer.getChannelData(0),rate));
  const joins=sequence.slice(0,-1).map((part,i)=>part.gap>=.042?Math.round(rate*.032):
    -Math.min(Math.round(rate*.010),Math.floor(segments[i].length/4),Math.floor(segments[i+1].length/4)));
  const length=segments.reduce((sum,part,i)=>sum+part.length+(joins[i]??0),0);
  const outputBuffer=context.createBuffer(1,length,rate);
  const output=outputBuffer.getChannelData(0);
  let cursor=0;
  for(const [i,segment] of segments.entries()){
    const overlap=Math.max(0,-(joins[i-1]??0));
    for(let j=0;j<overlap;j++){
      const mix=(j+1)/(overlap+1);
      output[cursor+j]=output[cursor+j]*(1-mix)+segment[j]*mix;
    }
    output.set(segment.subarray(overlap),cursor+overlap);
    cursor+=segment.length+(joins[i]??0);
  }
  return outputBuffer;
}
