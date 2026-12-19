export const BUFFER_SECONDS = 2.0;
export const CUP_EXTRA_WAIT_SECONDS = 7.0;

// Use an active-time clock so pauses preserve both the buffer and audio deadlines.
export function bufferedBroadcast({render,warmup=()=>{},waiting=()=>{},seconds=BUFFER_SECONDS,extraSeconds=0,
  now=()=>performance.now(),request=fn=>requestAnimationFrame(fn),cancel=id=>cancelAnimationFrame(id)}) {
  const delay=seconds*1000, extraLimit=extraSeconds*1000;
  const queue=[];
  let head=0,requestId=null,first=null,previous=-Infinity,pausedAt=null,pausedTotal=0;
  let sealed=false,closed=false,started=false,resolveDrain,extra=0;
  const drained=new Promise(resolve=>{resolveDrain=resolve;});
  const time=()=> (pausedAt??now())-pausedTotal;

  function schedule() {
    if (closed || pausedAt!==null || requestId!==null || head>=queue.length) return;
    requestId=request(tick);
  }
  function tick() {
    requestId=null;
    if(closed || pausedAt!==null)return;
    const clock=time();
    let latest,blocked=false;
    function flush() {
      if(!latest)return;
      started=true;
      render(latest.picture,delay+extra);
      latest=null;
    }
    while(head<queue.length && queue[head].at+extra<=clock+1) {
      const next=queue[head];
      if(extra<extraLimit && next.play?.waiting?.()) {
        flush();
        // Move the head and every later frame forward together.
        // Each leg has one bounded budget so a failed service cannot stall indefinitely.
        blocked=true;
        extra=Math.min(extraLimit,Math.max(extra,clock-next.at+17));
        waiting({added:extra,total:delay+extra,remaining:extraLimit-extra});
        break;
      }
      head++;
      latest=next;
      if(next.play) {
        flush();
        next.play(clock-(next.at+extra));
      }
    }
    if(!blocked) {
      if(latest) flush();
      else if(first!==null && !started)warmup(Math.max(0,first+extra-clock));
    }
    if(head>=queue.length || head>256){queue.splice(0,head);head=0;}
    if(sealed && !queue.length) resolveDrain(true);
    schedule();
  }
  return {
    capture(picture,interval,prepare){
      if(closed||sealed)return;
      const clock=time();
      // Background tabs may suspend painting while simulation timers continue.
      // Keep the current broadcast window instead of replaying minutes of stale frames.
      while(head<queue.length&&queue[head].at+extra<clock-500)head++;
      if(head>256){queue.splice(0,head);head=0;}
      const at=Math.max(clock+delay,previous+interval);
      previous=at;
      if(first===null){first=at;if(delay)warmup(delay);}
      queue.push({frame_id:picture.state.frame,at,picture,play:prepare?.(at)});
      schedule();
    },
    pause(value){
      if(value && pausedAt===null) {
        pausedAt=now();
        if(requestId!==null)cancel(requestId);
        requestId=null;
      } else if(!value && pausedAt!==null) {
        pausedTotal+=now()-pausedAt;pausedAt=null;schedule();
      }
    },
    finish(){
      sealed=true;
      if(head>=queue.length)resolveDrain(true);
      return drained;
    },
    stop(){
      if(closed)return;
      closed=true;queue.length=0;
      if(requestId!==null)cancel(requestId);
      resolveDrain(false);
    },
  };
}
