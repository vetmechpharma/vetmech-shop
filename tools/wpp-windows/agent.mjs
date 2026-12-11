// Native Node 22+ Windows agent. No dependencies and no public inbound port.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
export function normalizeIncoming(data, session) {
  if (!data || data.event !== 'onmessage' || data.session !== session || data.fromMe ||
      data.isGroupMsg || typeof data.from !== 'string' || !/^91[6-9]\d{9}@c\.us$/.test(data.from)) return null;
  const id = typeof data.id === 'string' ? data.id : data.id?._serialized;
  if (typeof id !== 'string' || !id || id.length > 500) return null;
  const media = ['image','video','audio','ptt','document','sticker'].includes(data.type);
  const text = data.type === 'chat' ? data.body : data.caption;
  if (!media && (typeof text !== 'string' || !text.trim())) return null;
  return {direction:'incoming', remote_jid:data.from, message_id:id,
          text:typeof text === 'string' ? text.slice(0,16000) : '', ...(media ? {attachment:true} : {})};
}
export function classifySend(status, body) {
  const item = body?.response?.[0];
  const id = typeof item?.id === 'string' ? item.id : item?.id?._serialized;
  if (status === 201 && body?.status === 'success' && typeof id === 'string' && id.length && id.length <= 500)
    return {status:'sent', provider_id:id};
  // No automatic retry, even when a provider errors after accepting the send.
  return {status:'uncertain', provider_id:''};
}
async function main() {
  const site = new URL(process.env.WPP_SHOP_URL || 'https://vetmechpharma.in');
  const key = process.env.WPP_CRM_BRIDGE_KEY || '';
  const localKey = process.env.WPP_LOCAL_HOOK_KEY || '';
  const token = process.env.WPP_SESSION_TOKEN || '';
  const session = process.env.WPP_CRM_SESSION || 'ANIMITRA-TEST';
  if (site.protocol !== 'https:' || site.username || site.password || site.pathname !== '/' ||
      site.search || site.hash || key.length < 32 || localKey.length < 32 || !token ||
      !/^[A-Za-z0-9_-]{1,80}$/.test(session)) throw Error('Missing or invalid private bridge configuration.');
  const local = 'http://127.0.0.1:21465/api/'+encodeURIComponent(session);
  const hookPath = '/incoming/'+localKey;
  const replySession=process.env.WPP_CRM_REPLY_SESSION||'';
  const replyToken=process.env.WPP_REPLY_SESSION_TOKEN||'';
  const replyEnabled=/^[A-Za-z0-9_-]{1,80}$/.test(replySession)&&replySession!==session&&!!replyToken;
  async function call(url, headers, method='GET', body, timeout=10000) {
    const r = await fetch(url,{method,headers:{...headers,'Content-Type':'application/json'},
      body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(timeout),redirect:'error'});
    let data; try {data=await r.json();} catch {data=null;}
    return {ok:r.ok,status:r.status,data};
  }
  const shop = (path,body) => call(site.origin+'/api'+path,{'X-WPP-Bridge-Key':key},'POST',body);
  const wpp = (path,method='GET',body) => call(local+path,{Authorization:'Bearer '+token},method,body,45000);
  const replyWpp=(path,method='GET',body)=>call('http://127.0.0.1:21465/api/'+encodeURIComponent(replySession)+path,{Authorization:'Bearer '+replyToken},method,body,45000);
  // Report read-only session metadata; no account tokens or sender switching.
  const managerConfig=process.env.WPP_MANAGER_CONFIG || '';
  let inventoryDue=0;
  async function reportInventory(){
    if(!managerConfig || Date.now()<inventoryDue)return;
    inventoryDue=Date.now()+20000;
    try{
      const secret=parseEnv(await readFile(managerConfig,'utf8')).SECRET_KEY;
      if(!secret)return;
      const list=await call('http://127.0.0.1:21465/api/manager/sessions',{Authorization:'Bearer '+secret});
      if(!list.ok || !Array.isArray(list.data?.sessions))return;
      const items=list.data.sessions.filter(x=>typeof x.session==='string' && /^[A-Za-z0-9_-]{1,80}$/.test(x.session))
        .slice(0,50).map(x=>({session:x.session,status:typeof x.status==='string' && /^[A-Za-z0-9_-]{1,40}$/.test(x.status)?x.status:'UNKNOWN'}));
      const result=await shop('/integrations/wpp/session-inventory',{session,items});
      if(!result.ok && result.status!==404)console.warn('Session inventory unavailable: HTTP '+result.status);
    }catch{console.warn('Session inventory temporarily unavailable');}
  }
  const server = http.createServer(async(req,res)=>{
    const a=Buffer.from(req.url||''), b=Buffer.from(hookPath);
    if(req.method!=='POST'||a.length!==b.length||!timingSafeEqual(a,b)){res.writeHead(404).end();return;}
    try {
      let bytes=0; const chunks=[];
      for await(const chunk of req){bytes+=chunk.length;if(bytes>1024*1024){res.writeHead(413).end();return;}chunks.push(chunk);}
      const raw=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const incomingSession=raw.session===session?session:replyEnabled&&raw.session===replySession?replySession:null;
      if(!incomingSession){res.writeHead(200).end();return;}
      const incomingWpp=incomingSession===session?wpp:replyWpp;
      if(raw.event==='onmessage' && raw.session===incomingSession && !raw.fromMe && !raw.isGroupMsg && typeof raw.from==='string' && /^\d+@lid$/.test(raw.from)){
        const mapped=await incomingWpp('/contact/pn-lid/'+encodeURIComponent(raw.from));
        const pn=mapped.data?.phoneNumber;
        const number=typeof pn==='string'?pn:pn?._serialized;
        if(mapped.ok && typeof number==='string' && /^91[6-9]\d{9}@c\.us$/.test(number)) raw.from=number;
      }
      const normalized=normalizeIncoming(raw,incomingSession);
      if(normalized){
        const r=await shop('/whatsapp/webhook',{...normalized,sender_session:incomingSession});
        if(!r.ok){res.writeHead(503).end();return;}
        if(normalized.attachment && r.data?.message_id && (!raw.size || Number(raw.size)<=5*1024*1024)){
          try{
            const media=await incomingWpp('/get-media-by-message/'+encodeURIComponent(normalized.message_id));
            const data=media.data;
            if(media.ok && typeof data?.base64==='string' && data.base64.length<=6990508){
              const saved=await shop('/integrations/wpp/incoming-attachment',{message_id:r.data.message_id,attachment:{name:raw.filename||'attachment',mime:data.mimetype,base64:data.base64}});
              if(!saved.ok) console.warn('Incoming attachment not stored: HTTP '+saved.status);
            }
          }catch{console.warn('Incoming attachment download unavailable');}
        }
        console.log('Incoming event processed:',r.data?.received?'stored':r.data?.duplicate?'duplicate':'skipped');
      }
      res.writeHead(200,{'Content-Type':'application/json'}).end('{"ok":true}');
    } catch {res.writeHead(503).end();}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(21466,'127.0.0.1',resolve);});
  console.log('Local webhook listener ready; polling shop. No browser credentials exposed.');
  // Inventory runs independently; an unavailable monitor cannot block chat sends.
  void reportInventory();
  setInterval(()=>void reportInventory(),20000).unref();
  async function runQueue(sender,sendWpp){
  let pending=null;
  while(true) {
    try {
      // Report only after the send; retries of result reports do not resend messages.
      if(pending){
        const r=await shop('/integrations/wpp/result',pending);
        if(r.ok || r.status===404 || r.status===409) pending=null;
        else {await sleep(5000);continue;}
      }
      let connected=false;
      try {const r=await sendWpp('/check-connection-session');connected=r.ok&&r.data?.status===true;}catch{}
      const claimed=await shop('/integrations/wpp/claim',{session:sender,connected});
      if(!claimed.ok) throw Error('Shop connector HTTP '+claimed.status);
      const job=claimed.data?.job;
      if(job){
        let result={status:'uncertain',provider_id:''};
        if((job.sender_session&&job.sender_session!==sender)||!/^91[6-9]\d{9}$/.test(job.phone)||typeof job.text!=='string'||(!job.text.trim()&&!job.attachment)||job.text.length>4000){
          result={status:'failed',provider_id:''};
        }else{
          try{
            const common={phone:job.phone,isGroup:false,isNewsletter:false,isLid:false};
            const a=job.attachment;
            const r=a?await sendWpp('/send-file-base64','POST',{...common,filename:a.name,caption:job.text,base64:'data:'+a.mime+';base64,'+a.base64}):await sendWpp('/send-message','POST',{...common,message:job.text});
            result=classifySend(r.status,r.data);
          }catch{}
        }
        pending={id:job.id,lease:job.lease,...result};
      }
    }catch(e){console.warn('Connector temporarily unavailable:',e.message?.startsWith('Shop connector HTTP ')?e.message:'network or configuration error');}
    await sleep(5000);
  }
  }
  await Promise.all([runQueue(session,wpp),...(replyEnabled?[runQueue(replySession,replyWpp)]:[])]);
}
if(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch(()=>{console.error('Connector startup failed. Check private configuration or port 21466.');process.exitCode=1;});
