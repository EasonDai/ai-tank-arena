// Keep the game and its strategy Workers on connect-src 'none'.
addEventListener("message",async({data,origin,source})=>{
  if(parent===window || source!==parent || origin!==location.origin || data?.type!=="arena-voice")return;
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),data.body.probe?3500:12000);
  let result;
  try {
    const response=await fetch("http://127.0.0.1:18764/api/commentary",{
      method:"POST",headers:{"Content-Type":"application/json","X-Arena-Pin":data.pin},
      body:JSON.stringify(data.body),signal:controller.signal,credentials:"omit",redirect:"error",
    });
    result=await response.json();
  } catch { result={error:"请先启动本机解说服务，或使用启动器打开的本地页面。"}; }
  finally {clearTimeout(timer);}
  parent.postMessage({id:data.id,result},origin);
});
