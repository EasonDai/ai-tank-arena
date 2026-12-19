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

let bank;
const decoders=new WeakMap();

function load() {
  bank??=import("./yunjian-voice.mjs?v=1").then(module=>module.voices).catch(error=>{
    bank=null;
    throw error;
  });
  return bank;
}

export const preloadYunjian=()=>load().catch(()=>null);

export async function assembleYunjian(selection,context) {
  if(!selection||!context)return null;
  const sequence=lineClips(selection);
  if(!sequence?.length)return null;
  const voices=await load();
  if(sequence.some(({key})=>!Object.hasOwn(voices,key)))return null;
  let cached=decoders.get(context);
  if(!cached){cached=new Map();decoders.set(context,cached);}
  const buffers=await Promise.all(sequence.map(({key})=>{
    if(!cached.has(key)){
      const bytes=Uint8Array.from(atob(voices[key]),c=>c.charCodeAt(0));
      cached.set(key,context.decodeAudioData(bytes.buffer).catch(error=>{
        cached.delete(key);
        throw error;
      }));
    }
    return cached.get(key);
  }));
  if(buffers.length===1)return buffers[0];
  const rate=context.sampleRate;
  const gaps=sequence.map(fragment=>Math.round(rate*fragment.gap));
  const length=buffers.reduce((total,buffer,index)=>total+buffer.length+gaps[index],0);
  const result=context.createBuffer(1,length,rate);
  let cursor=0;
  const output=result.getChannelData(0);
  for(const [index,buffer] of buffers.entries()){
    output.set(buffer.getChannelData(0),cursor);
    // Fade a few samples at each splice so the join does not click.
    const edge=Math.min(Math.round(rate*.003),Math.floor(buffer.length/2));
    for(let i=0;i<edge;i++){
      output[cursor+i]*=i/edge;
      output[cursor+buffer.length-1-i]*=i/edge;
    }
    cursor+=buffer.length+gaps[index];
  }
  return result;
}
