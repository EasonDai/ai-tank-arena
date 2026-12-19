addEventListener("message",async ({source,origin,data})=>{
  if(source!==parent||parent===window||origin!==location.origin||data?.type!=="tank-commentary")return;
  if(data.action!=="load")return;
  let corpus="";
  try{
    const response=await fetch("./tank_commentary_corpus_full.txt");
    if(response.ok)corpus=await response.text();
  }catch{
    // The match can still run while the commentary corpus is unavailable.
  }
  source.postMessage({id:data.id,result:{corpus}},origin);
});
