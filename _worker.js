/* Cloudflare Pages advanced-mode worker: serves the site and relays recordings to Telegram.
   Secrets (Settings > Variables and Secrets): TG_TOKEN (bot token), TG_KEY (a passcode you choose).
   Optional: TG_CHAT (default below) and TG_THREAD (topic id). The bot token never reaches the browser. */
const json=(o,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{'content-type':'application/json'}});
/* ---- DALE Cloud: boards stored in Cloudflare D1, so student links work even when the tutor is offline ---- */
let dbReady=false;
async function dbInit(db){if(dbReady)return;await db.batch([
 db.prepare('CREATE TABLE IF NOT EXISTS items(room TEXT NOT NULL,id TEXT NOT NULL,v TEXT,ts INTEGER NOT NULL,PRIMARY KEY(room,id))'),
 db.prepare('CREATE INDEX IF NOT EXISTS items_ts ON items(room,ts)'),
 db.prepare('CREATE TABLE IF NOT EXISTS peers(room TEXT NOT NULL,pid TEXT NOT NULL,v TEXT,ts INTEGER NOT NULL,PRIMARY KEY(room,pid))'),
 db.prepare('CREATE TABLE IF NOT EXISTS files(room TEXT NOT NULL,k TEXT NOT NULL,n INTEGER NOT NULL,d TEXT,PRIMARY KEY(room,k,n))')]);dbReady=true}
const okRoom=r=>/^[\w-]{1,60}$/.test(r||''),okKey=k=>/^[\w.-]{1,80}$/.test(k||'');
async function dbApi(req,env,u){
 const p=u.pathname.slice('/api/db/'.length);
 if(p==='ping')return json({ok:!!env.DB});
 if(!env.DB)return json({ok:false,error:'D1 binding DB is not set'},503);
 await dbInit(env.DB);const db=env.DB,now=Date.now();
 if(req.method==='GET'&&p==='sync'){const room=u.searchParams.get('room'),since=+u.searchParams.get('since')||0;if(!okRoom(room))return json({ok:false},400);
  const it=await db.prepare('SELECT id,v,ts FROM items WHERE room=?1 AND ts>=?2 ORDER BY ts LIMIT 3000').bind(room,since).all();
  const pe=await db.prepare('SELECT pid,v FROM peers WHERE room=?1 AND ts>?2').bind(room,now-15000).all();
  return json({ok:true,now,items:it.results.map(r=>[r.id,r.v,r.ts]),peers:pe.results.map(r=>[r.pid,r.v])})}
 if(req.method==='GET'&&p==='file'){const room=u.searchParams.get('room'),k=u.searchParams.get('k');if(!okRoom(room)||!okKey(k))return json({ok:false},400);
  const r=await db.prepare('SELECT d FROM files WHERE room=?1 AND k=?2 ORDER BY n').bind(room,k).all();let d=null;if(r.results.length){try{d=JSON.parse(r.results.map(x=>x.d).join(''))}catch(e){}}return json({ok:true,d})}
 if(req.method!=='POST')return json({ok:false},405);
 let b;try{b=await req.json()}catch(e){return json({ok:false,error:'bad json'},400)}
 if(!okRoom(b.room))return json({ok:false,error:'bad room'},400);
 if(p==='put'){if(!/^[\w-]{1,80}$/.test(b.id||''))return json({ok:false,error:'bad id'},400);const v=b.v==null?null:JSON.stringify(b.v);if(v&&v.length>900000)return json({ok:false,error:'item too large'},413);
  await db.prepare('INSERT INTO items(room,id,v,ts) VALUES(?1,?2,?3,?4) ON CONFLICT(room,id) DO UPDATE SET v=excluded.v,ts=excluded.ts').bind(b.room,b.id,v,now).run();return json({ok:true})}
 if(p==='presence'){if(!/^[\w-]{1,40}$/.test(b.pid||''))return json({ok:false},400);const v=JSON.stringify(b.v||{}).slice(0,6000);
  await db.prepare('INSERT INTO peers(room,pid,v,ts) VALUES(?1,?2,?3,?4) ON CONFLICT(room,pid) DO UPDATE SET v=excluded.v,ts=excluded.ts').bind(b.room,b.pid,v,now).run();
  if(Math.random()<.05)await db.prepare('DELETE FROM peers WHERE ts<?1').bind(now-120000).run();return json({ok:true})}
 if(p==='bye'){await db.prepare('DELETE FROM peers WHERE room=?1 AND pid=?2').bind(b.room,String(b.pid||'')).run();return json({ok:true})}
 if(p==='file'){if(!okKey(b.k))return json({ok:false},400);const s=JSON.stringify(b.d??null);if(s.length>12e6)return json({ok:false,error:'file too large'},413);
  const st=[db.prepare('DELETE FROM files WHERE room=?1 AND k=?2').bind(b.room,b.k)];for(let i=0,n=0;i<s.length;i+=800000,n++)st.push(db.prepare('INSERT INTO files(room,k,n,d) VALUES(?1,?2,?3,?4)').bind(b.room,b.k,n,s.slice(i,i+800000)));
  await db.batch(st);return json({ok:true})}
 return json({ok:false},404)}
export default{async fetch(req,env){const u=new URL(req.url);
 if(u.pathname.startsWith('/api/db/')){try{return await dbApi(req,env,u)}catch(e){return json({ok:false,error:String(e.message||e)},500)}}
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
