/* Cloudflare Pages advanced-mode worker: serves the site and relays recordings to Telegram.
   Secrets (Settings > Variables and Secrets): TG_TOKEN (bot token), TG_KEY (a passcode you choose).
   Optional: TG_CHAT (default below) and TG_THREAD (topic id). The bot token never reaches the browser. */
const json=(o,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{'content-type':'application/json'}});
export default{async fetch(req,env){const u=new URL(req.url);
 if(u.pathname==='/api/tg'){
  if(req.method!=='POST')return json({ok:false,error:'POST only'},405);
  if(!env.TG_TOKEN||!env.TG_KEY)return json({ok:false,error:'TG_TOKEN and TG_KEY are not set on the server'},500);
  if(req.headers.get('x-key')!==env.TG_KEY)return json({ok:false,error:'Wrong access key'},403);
  let fd;try{fd=await req.formData()}catch(e){return json({ok:false,error:'Bad upload'},400)}
  const file=fd.get('file'),name=String(fd.get('name')||'DALE-REC.mp4').replace(/[^\w.\-]/g,'_').slice(0,60);
  if(!file||typeof file==='string')return json({ok:false,error:'No file'},400);
  if(file.size>49*1024*1024)return json({ok:false,error:'File is over 50 MB'},413);
  const mp4=/\.mp4$/i.test(name),out=new FormData();
  out.append('chat_id',env.TG_CHAT||'-1003675422918');out.append('message_thread_id',env.TG_THREAD||'1248');
  out.append(mp4?'video':'document',file,name);if(mp4)out.append('supports_streaming','true');out.append('caption',name.replace(/\.\w+$/,''));
  const r=await fetch('https://api.telegram.org/bot'+env.TG_TOKEN+'/'+(mp4?'sendVideo':'sendDocument'),{method:'POST',body:out});
  let j={};try{j=await r.json()}catch(e){}
  return json({ok:!!j.ok,error:j.description||''},j.ok?200:502)}
 return env.ASSETS.fetch(req)}}
