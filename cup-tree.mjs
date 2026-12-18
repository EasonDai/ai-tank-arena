import { score } from "./cup.mjs?v=1";
const ns="http://www.w3.org/2000/svg";
export function bracket(cup) {
  function node(type,props,text){
    const el=document.createElementNS(ns,type);
    for(const [k,v] of Object.entries(props))el.setAttribute(k,v);
    if(text!==undefined)el.textContent=text;
    return el;
  }
  const width=cup.rounds.length*275+240,height=122*cup.rounds[0].length+94;
  const svg=node("svg",{viewBox:"0 0 "+width+" "+height,width,height,role:"img","aria-label":"世界杯淘汰赛晋级树"});
  function add(...args){const el=node(...args);svg.append(el);return el;}
  function text(x,y,title,size=15,color="#f4faf9",bold=false){
    const el=add("text",{x,y,fill:color,"font-size":size,"font-family":"system-ui, sans-serif","font-weight":bold?700:500},title);
    if(title.length>22){el.setAttribute("lengthAdjust","spacingAndGlyphs");el.setAttribute("textLength",174);}
  }
  add("rect",{width,height,fill:"#0c1e25"});
  const step=275,box=224;
  const center=(r,i)=>70+(i+.5)*122*2**r;
  for(const [r,round] of cup.rounds.entries()){
    const x=22+step*r;
    text(x,42,round[0].stage,17,"#99e5d2",true);
    for(const [i,m] of round.entries()){
      const y=center(r,i);
      const next=round.length===1?y:center(r+1,i>>1);
      add("path",{d:"M"+(x+box)+" "+y+" h25 V"+next+" H"+(x+step),fill:"none",stroke:m.done?"#9ce2cc":"#395761","stroke-width":2});
      add("rect",{x,y:y-39,width:box,height:78,rx:8,fill:"#172f38",stroke:m.done?"#4f786f":"#304951"});
      const points=score(m);
      for(const [k,id] of [m.a,m.b].entries()){
        const winner=m.done&&id===m.winner,ink=winner?"#99f7cf":id==null||m.done?"#99b2bb":"#f1f6f7";
        const label=id==null?m.labels[k]:cup.players[id].name;
        const baseline=y-13+37*k;
        text(x+12,baseline,label,14,ink,winner);
        text(x+198,baseline,m.games.length?String(points[k]):"–",16,ink,true);
      }
    }
  }
  const x=22+cup.rounds.length*step,y=center(cup.rounds.length-1,0);
  add("rect",{x,y:y-42,width:198,height:84,rx:10,fill:"#352a1b",stroke:"#e1b65f"});
  text(x+14,y-10,"世界杯冠军",14,"#ffce68",true);
  text(x+14,y+19,cup.champion==null?"等待决赛":cup.players[cup.champion].name,15,"#fff4dd",true);
  return svg;
}
