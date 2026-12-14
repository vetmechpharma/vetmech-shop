import React, { useState } from "react";
import { Link } from "react-router-dom";
import { MessageCircle, ArrowUpRight, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import StateDistrictFields from "@/components/admin/StateDistrictFields";
import { api, apiError } from "@/lib/api";
import "./floating-whatsapp.css";

const categories = ["Doctor", "Clinic", "Medical", "LI", "Private AI Worker", "Farmer", "Distributor", "Others"];
const empty = {name:"",category:"",email:"",mobile:"",state:"",district:""};
export default function FloatingWhatsApp({shop=false}) {
  const [open,setOpen] = useState(false);
  const [form,setForm] = useState(empty);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [chatUrl,setChatUrl] = useState("");
  const field = (key,value)=>setForm(f=>({...f,[key]:value}));
  async function submit(e) {
    e.preventDefault();
    if(busy)return;
    setError("");
    if(!form.state||!form.district){setError("Select your state and district.");return;}
    setBusy(true);
    try {
      const {data}=await api.post("/whatsapp/chat-enquiry",form);
      if(!data?.submitted||typeof data.chat_url!=="string"||!/^https:\/\/wa\.me\/91[6-9]\d{9}\?/.test(data.chat_url))throw new Error("Chat is currently unavailable");
      setChatUrl(data.chat_url);
      // Same-tab navigation avoids popup blockers after an asynchronous request.
      window.location.assign(data.chat_url);
    } catch(err) {setError(apiError(err));}
    finally {setBusy(false);}
  }
  return <>
    <button type="button" className={"vm-wa-float"+(shop?" vm-wa-shop":"")} aria-label="Chat with VETMECH on WhatsApp" data-testid="public-whatsapp-button" onClick={()=>{setError("");setOpen(true);}}>
      <MessageCircle size={26} strokeWidth={2.4}/><span>WhatsApp Chat</span>
    </button>
    <Dialog open={open} onOpenChange={value=>{if(!busy)setOpen(value);}}>
      <DialogContent className="vm-wa-dialog max-w-[420px] max-h-[calc(100dvh-24px)] overflow-y-auto p-0 gap-0">
        <DialogHeader className="vm-wa-header"><DialogTitle className="flex items-center gap-2"><MessageCircle size={23}/> Chat with VETMECH</DialogTitle><p className="text-sm text-emerald-50">Connect with our team on WhatsApp.</p></DialogHeader>
        {chatUrl?<div className="p-5 space-y-3"><p className="text-sm">Your enquiry has been registered. Open WhatsApp and send the prefilled message to start your chat.</p><a className="vm-wa-submit" href={chatUrl}>Open WhatsApp <ArrowUpRight size={18}/></a><button type="button" className="text-sm underline" onClick={()=>{setChatUrl("");setForm(empty);}}>Start another enquiry</button></div>:
          <form className="vm-wa-form" onSubmit={submit} data-testid="public-whatsapp-form">
            <label>Full Name *<input required autoComplete="name" maxLength={160} value={form.name} onChange={e=>field("name",e.target.value)} placeholder="Enter your name"/></label>
            <label>Category *<select required value={form.category} onChange={e=>field("category",e.target.value)}><option value="">Select category</option>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
            <label>Email ID<input type="email" autoComplete="email" maxLength={254} value={form.email} onChange={e=>field("email",e.target.value)} placeholder="Email address (optional)"/></label>
            <label>WhatsApp Mobile Number *<input required type="tel" autoComplete="tel" maxLength={40} value={form.mobile} onChange={e=>field("mobile",e.target.value)} placeholder="Your WhatsApp mobile number"/></label>
            <div className="vm-wa-locations"><StateDistrictFields idPrefix="public-wa" state={form.state} district={form.district} onChange={(state,district)=>setForm(f=>({...f,state,district}))}/></div>
            <p className="vm-wa-note">Use the same mobile number as your WhatsApp account. Your details will be saved for this enquiry and used to respond to your request. <Link to="/privacy" onClick={()=>setOpen(false)}>Privacy policy</Link>.</p>
            {error&&<p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-800">{error} <Link to="/contact" className="underline" onClick={()=>setOpen(false)}>Contact us</Link></p>}
            <button className="vm-wa-submit" type="submit" disabled={busy}>{busy?<Loader2 className="animate-spin" size={18}/>:<MessageCircle size={18}/>} {busy?"Connecting…":"Start WhatsApp Chat"} <ArrowUpRight size={16}/></button>
            <p className="text-xs text-center text-slate-500">WhatsApp will open with a prefilled message. Tap Send to begin.</p>
          </form>}
      </DialogContent>
    </Dialog>
  </>;
}
