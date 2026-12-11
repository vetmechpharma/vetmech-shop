import React, { useEffect, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, apiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { MessageCircle, Send, X, Loader2, RefreshCw, Paperclip } from "lucide-react";
import { toast } from "sonner";

const dateTime = value => value ? new Date(value).toLocaleString("en-IN", {timeZone:"Asia/Kolkata", dateStyle:"short", timeStyle:"short"}) : "";
const nameOf = c => [c.prefix,c.contact_name].filter(Boolean).join(" ") || "Contact";

export function CrmWhatsAppUnread({onOpen}) {
  const bridge=useQuery({queryKey:["wpp-windows-status"],queryFn:async()=>(await api.get("/crm/whatsapp/windows-status")).data,refetchInterval:5000,retry:false});
  const query=useQuery({queryKey:["crm-whatsapp-unread"],queryFn:async()=>(await api.get("/crm/whatsapp/unread")).data,refetchInterval:5000,staleTime:0});
  return <section className="border rounded-lg bg-white p-3 space-y-2">
    <div className="flex items-center gap-2"><MessageCircle className="w-5 h-5 text-emerald-700"/><h2 className="font-bold text-sm">New WhatsApp messages</h2>
      <span className="text-xs rounded-full bg-emerald-100 text-emerald-800 px-2 py-1 font-bold">{query.data?.total??"—"}</span>
      <Button variant="ghost" size="icon" className="ml-auto h-7 w-7" onClick={()=>query.refetch()} aria-label="Refresh WhatsApp messages"><RefreshCw className="w-4 h-4"/></Button></div>
    {bridge.data?.enabled&&<p className="text-xs font-semibold text-slate-700">Windows WhatsApp: {!bridge.data.configured?"Configuration incomplete":bridge.data.connected?"Connected":bridge.data.online?"WhatsApp not linked":"Connector offline — messages will queue"}</p>}
    {query.isError?<p className="text-xs text-red-700">Unable to fetch messages: {apiError(query.error)}</p>:query.isLoading?<p className="text-xs text-slate-500">Loading messages…</p>:!query.data?.items?.length?<p className="text-xs text-slate-500">No unread messages from CRM contacts.</p>:
      <div className="flex gap-2 overflow-x-auto pb-1">{query.data.items.map(c=><button key={c.id} type="button" onClick={()=>onOpen(c)} className="text-left shrink-0 w-64 p-2 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100">
        <div className="flex items-center justify-between gap-2"><strong className="text-sm truncate">{nameOf(c)}</strong><span className="rounded-full px-2 bg-emerald-700 text-white text-xs">{c.unread}</span></div>
        <p className="text-xs truncate">{c.phone} · {c.last_message}</p><p className="text-[10px] text-slate-500">{dateTime(c.last_at)}</p>
      </button>)}</div>}
  </section>;
}

export default function CrmWhatsAppChat({contact,onClose,initialDraft}) {
  const qc=useQueryClient();
  const [text,setText]=useState(initialDraft?.text||"");
  const [file,setFile]=useState(initialDraft?.file||null);
  const [confirmed,setConfirmed]=useState(false);
  const [replyTo,setReplyTo]=useState(null);
  const picker=useRef(null);
  const bridge=useQuery({queryKey:["wpp-windows-status"],queryFn:async()=>(await api.get("/crm/whatsapp/windows-status")).data,refetchInterval:5000,retry:false});
  const canAttach=bridge.data?.configured===true;
  const draftReady=initialDraft?(confirmed&&bridge.data?.connected===true&&bridge.data?.session===initialDraft.session):!replyTo||bridge.data?.reply?.connected===true;
  async function download(m){
    try{const r=await api.get(base+"/attachment/"+encodeURIComponent(m.id),{responseType:"blob"});const url=URL.createObjectURL(new Blob([r.data],{type:"application/octet-stream"}));const a=document.createElement("a");a.href=url;a.download=m.attachment.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){toast.error(apiError(e));}
  }
  const [phone,setPhone]=useState("");
  const [limit,setLimit]=useState(100);
  const scroll=useRef(null);
  const reading=useRef(false);
  const queryKey=["crm-whatsapp-chat",contact.id,limit];
  const base="/crm/customers/"+encodeURIComponent(contact.id)+"/whatsapp";
  const query=useQuery({queryKey,queryFn:async()=>(await api.get(base,{params:{limit}})).data,refetchInterval:4000,staleTime:0});
  const items=query.data?.items||[];
  const lastId=items[items.length-1]?.id;
  useEffect(()=>{ if (!phone && query.data) setPhone(query.data.primary||query.data.phones?.[0]||""); },[phone,query.data]);
  useEffect(()=>{ if(scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight; },[lastId]);
  useEffect(()=>{
    if(!query.data||reading.current||document.visibilityState!=="visible")return;
    const ids=query.data.items.filter(m=>m.unread&&m.direction==="incoming").map(m=>m.id);
    if(!ids.length)return;
    reading.current=true;
    api.post(base+"/read",{ids}).then(()=>{qc.invalidateQueries({queryKey:["crm-whatsapp-unread"]});qc.invalidateQueries({queryKey:["crm-whatsapp-chat",contact.id]});}).catch(()=>{}).finally(()=>{reading.current=false;});
  },[query.data,base,qc,contact.id]);
  const send=useMutation({mutationFn:async()=> {
    const payload={text:text.trim(),phone};
    if(replyTo&&!initialDraft){payload.sender_session=replyTo.sender_session;payload.reply_to=replyTo.id;}
    if(file){const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(",")[1]);reader.onerror=reject;reader.readAsDataURL(file);});payload.attachment={name:file.name,mime:file.type,base64};}
    return (await api.post(base,payload)).data;
  },
    onSuccess:m=>{if(m.status==="sent"||m.status==="queued"){setText("");setFile(null);setConfirmed(false);setReplyTo(null);if(m.status==="queued")toast.success("Message queued");}else{toast.error(m.status==="simulated"?"WhatsApp gateway is not configured; message not sent":"Message not sent. Check gateway connection.");}qc.invalidateQueries({queryKey:["crm-whatsapp-chat",contact.id]});},onError:e=>toast.error(apiError(e))});
  return <section role="region" aria-label={"WhatsApp chat with "+nameOf(contact)} className="fixed bottom-3 right-3 z-40 flex flex-col bg-white border border-slate-300 rounded-xl shadow-2xl overflow-hidden w-[min(420px,calc(100vw-24px))] h-[min(520px,62vh)]">
    <header className="bg-emerald-800 text-white flex items-center gap-2 p-3 shrink-0">
      <MessageCircle className="w-5 h-5 shrink-0"/><div className="min-w-0 flex-1"><h3 className="font-bold truncate">{nameOf(contact)}</h3><p className="text-xs text-emerald-100 truncate">{phone||contact.phone}</p></div>
      <Button variant="ghost" size="icon" className="text-white hover:bg-emerald-700 h-8 w-8" aria-label="Close chat" onClick={onClose}><X className="w-5 h-5"/></Button>
    </header>
    {query.data?.phones?.length>1&&<label className="text-xs flex items-center gap-2 p-2 border-b">Send to<select className="border rounded p-1 flex-1" value={phone} onChange={e=>{setPhone(e.target.value);setConfirmed(false);setReplyTo(null);}}>{query.data.phones.map(n=><option key={n}>{n}</option>)}</select></label>}
    <div ref={scroll} className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2 bg-[#eee9e1]">
      {query.isLoading?<Loader2 className="animate-spin mx-auto"/>:query.isError?<p className="text-sm text-red-700">{apiError(query.error)}</p>:<>
      {query.data?.total>items.length&&<Button variant="outline" className="w-full text-xs" disabled={limit>=500} onClick={()=>setLimit(n=>Math.min(500,n+100))}>{limit>=500?"Showing latest 500 messages":"Load older messages"}</Button>}
      {!items.length&&<p className="text-center text-xs text-slate-500">No messages captured yet. Start a conversation.</p>}
      {items.map(m=><div key={m.id} className={"flex "+(m.direction==="outgoing"?"justify-end":"justify-start")}>
        <div className={"max-w-[88%] rounded-lg px-3 py-2 shadow-sm "+(m.direction==="outgoing"?"bg-[#d9fdd3]":"bg-white")}>
          {m.sender_session&&<p className="text-[10px] font-semibold text-emerald-800">Account: {m.sender_session}</p>}
          {m.text&&<p className="text-sm whitespace-pre-wrap break-words">{m.text}</p>}
          {!initialDraft&&m.direction==="incoming"&&m.sender_session&&m.sender_session===bridge.data?.reply?.session&&bridge.data?.reply?.connected&&Date.now()-new Date(m.created_at).getTime()<86400000&&!items.some(x=>x.reply_to===m.id)&&<Button type="button" size="sm" variant="outline" onClick={()=>{setPhone(m.phone);setReplyTo(m);}}>Reply via {m.sender_session}</Button>}
          {m.attachment&&<button type="button" onClick={()=>download(m)} className="flex gap-2 items-center rounded border border-slate-300 p-2 mt-1 text-sm text-emerald-800 break-all text-left"><Paperclip size={15}/><span>{m.attachment.name}<small className="block text-slate-500">{Math.ceil(m.attachment.size/1024)} KB · Download</small></span></button>}
          {m.media_pending&&<p className="text-xs flex gap-1 items-center text-slate-600"><Paperclip size={13}/> Attachment received — download pending or unsupported</p>}
          <p className="text-[10px] mt-1 text-slate-500 text-right">{dateTime(m.created_at)} {m.direction==="outgoing"&&<span className={m.status==="sent"?"text-emerald-800":m.status==="queued"||m.status==="sending"?"text-amber-700":"text-red-700"}>· {m.status==="sent"?"Sent to gateway":m.status==="simulated"?"Not sent (simulation)":m.status==="queued"?"Queued":m.status==="uncertain"?"Delivery uncertain — check WhatsApp before resending":m.status}</span>}</p>
        </div>
      </div>)}</>}
    </div>
    {file&&<div className="flex items-center gap-2 px-3 py-1 text-xs bg-slate-50"><Paperclip size={14}/><span className="truncate flex-1">{file.name} · {Math.ceil(file.size/1024)} KB</span><button type="button" aria-label="Remove attachment" disabled={send.isPending} onClick={()=>setFile(null)}><X size={16}/></button></div>}
    {replyTo&&<div className="p-2 border-t bg-emerald-50 flex items-center gap-2 text-xs"><span className="flex-1 font-semibold">Replying to incoming message via {replyTo.sender_session}</span><Button variant="ghost" size="sm" onClick={()=>setReplyTo(null)}>Cancel reply</Button></div>}
    {initialDraft&&<div className="shrink-0 border-t p-2 bg-amber-50 text-xs space-y-1">
      <p className="font-semibold">Individual marketing message · {initialDraft.session}</p>
      <label className="flex gap-2 items-start"><input type="checkbox" checked={confirmed} disabled={send.isPending||!phone} onChange={e=>setConfirmed(e.target.checked)}/><span>I confirm this recipient ({phone||"select number"}) has opted in to receive this relevant marketing message.</span></label>
      {bridge.data?.connected!==true&&<p className="text-red-700">The configured WhatsApp connection must be online before sending.</p>}
    </div>}
    <form className="shrink-0 p-2 flex gap-2 items-end border-t" onSubmit={e=>{e.preventDefault();if((text.trim()||(file&&canAttach))&&phone&&!send.isPending&&!query.isError&&(!file||canAttach)&&draftReady)send.mutate();}}>
      <input ref={picker} type="file" className="hidden" accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,.mp4" onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(!f)return;if(!f.size||f.size>5*1024*1024){toast.error("Choose a file up to 5 MB");return;}setFile(f);}}/>
      <Button type="button" variant="ghost" size="icon" title="Attach file (up to 5 MB)" aria-label="Attach file" disabled={!canAttach||send.isPending} onClick={()=>picker.current?.click()}><Paperclip className="w-5 h-5"/></Button>
      <textarea aria-label="Type WhatsApp message" className="border rounded-lg resize-none text-sm p-2 flex-1 min-w-0" rows={2} maxLength={4000} value={text} onChange={e=>setText(e.target.value)} placeholder="Type a message…"/>
      <Button type="submit" size="icon" className="bg-emerald-700 hover:bg-emerald-800 text-white" disabled={!draftReady||send.isPending||(!text.trim()&&!file)||(!!file&&!canAttach)||!phone||query.isError||query.isLoading} aria-label="Send WhatsApp message">{send.isPending?<Loader2 className="animate-spin w-4 h-4"/>:<Send className="w-4 h-4"/>}</Button>
    </form>
  </section>;
}
