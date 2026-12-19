// Play one assembled line at a time.
export function voiceDesk() {
  let audio,current,currentLine,priority=-1,enabled=true,caption=()=>{};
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
  function silence() {
    current?.stop();
    current=null;currentLine=null;priority=-1;
  }
  function begin(show,withSound=true) {
    silence();caption=show;enabled=withSound;unlock();
  }
  function prepare(_key,text,level) {
    return {text,level,dynamic:null};
  }
  function attach(line,buffer){line.dynamic=buffer;}
  function voiceRate() {
    return Number(document.getElementById("voice-speed").value)||1;
  }
  function present(line,allowAudio,show=caption) {
    if(current && line.level<4)return false;
    show(line.text);
    if(!allowAudio||!enabled||!line.dynamic||audio?.state!=="running"||
      (current&&line.level<priority))return true;
    silence();
    const node=audio.createBufferSource();
    node.buffer=line.dynamic;node.playbackRate.value=voiceRate();node.connect(audio.destination);
    current=node;currentLine=line;priority=line.level;
    node.onended=()=>{
      if(current===node){current=null;currentLine=null;priority=-1;}
    };
    node.start();
    return true;
  }
  return {
    begin,prepare,attach,present,unlock,stop:silence,silence,context:()=>audio,
    canSpeak:()=>enabled&&!!audio,
    isPlaying:line=>!!line&&currentLine===line,
    mute(value) {enabled=!value;if(value)silence();else unlock();},
    pause(value) {if(value)audio?.suspend().catch(()=>{});else if(enabled)audio?.resume().catch(()=>{});}
  };
}
