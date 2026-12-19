// A sentence owns the audio channel until its buffer finishes.
export function voiceDesk() {
  let audio,current,currentLine,pending,enabled=true,caption=()=>{};
  const status=document.getElementById("voice-state");

  function unlock() {
    if(!enabled)return;
    try {
      audio??=new AudioContext();
      audio.resume().catch(()=>{});
    } catch {
      status.textContent="浏览器无法播放音频，仍会显示字幕。";
    }
  }
  function stop() {
    pending=null;
    // Ending a match or changing views must not cut an audible sentence.
  }
  function silence() {
    stop();
    const node=current;
    current=null;currentLine=null;
    node?.stop();
  }
  function begin(show,withSound=true) {
    stop();
    caption=show;
    enabled=withSound;
    unlock();
  }
  function prepare(_key,text,level) {
    return {text,level,dynamic:null};
  }
  function attach(line,buffer){line.dynamic=buffer;}
  function voiceRate() {
    return Number(document.getElementById("voice-speed").value)||1;
  }
  function start({line,allowAudio,show,onPresent}){
    show(line.text);
    onPresent();
    if(!allowAudio||!enabled||!line.dynamic||audio?.state!=="running")return;
    const node=audio.createBufferSource();
    node.buffer=line.dynamic;node.playbackRate.value=voiceRate();node.connect(audio.destination);
    current=node;currentLine=line;
    node.onended=()=>{
      if(current!==node)return;
      current=null;currentLine=null;
      const next=pending;
      pending=null;
      if(next)start(next);
    };
    node.start();
  }
  function present(line,allowAudio,show=caption,onPresent=()=>{}) {
    const request={line,allowAudio,show,onPresent};
    if(current){
      if(line.level<4)return false;
      if(!pending||line.level>pending.line.level)pending=request;
      return false;
    }
    start(request);
    return true;
  }
  return {
    begin,prepare,attach,present,unlock,stop,silence,context:()=>audio,
    canSpeak:()=>enabled&&!!audio,
    isPlaying:line=>!!line&&currentLine===line,
    mute(value) {enabled=!value;if(value)silence();else unlock();},
    pause(value) {if(value)audio?.suspend().catch(()=>{});else if(enabled||current)audio?.resume().catch(()=>{});}
  };
}
