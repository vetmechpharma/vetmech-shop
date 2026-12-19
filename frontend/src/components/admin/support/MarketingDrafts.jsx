import React,{useState,useRef,useEffect} from "react";
import {useQuery,useMutation,useQueryClient} from "@tanstack/react-query";
import {api,apiError} from "@/lib/api";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import {toast} from "sonner";

const base="/admin/marketing";
const rupees=v=>v==null?"Not set":"₹"+v;
const offerText=o=>o.type==="free_qty"?[o.buy+" + "+o.free,o.max?"max "+o.max:""].filter(Boolean).join(" · "):["₹"+o.special_price,o.min?"min "+o.min:"",o.max?"max "+o.max:""].filter(Boolean).join(" · ");

// Render only React text nodes, never raw HTML from templates or product data.
function WhatsAppPreview({text,attachment,previewUrl}){
  const format=line=>line.split(/(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|\x60\x60\x60[^\n]+?\x60\x60\x60)/g).map((part,i)=>{
    if(part.startsWith("*")&&part.endsWith("*")&&part.length>2)return <strong key={i}>{part.slice(1,-1)}</strong>;
    if(part.startsWith("_")&&part.endsWith("_")&&part.length>2)return <em key={i}>{part.slice(1,-1)}</em>;
    if(part.startsWith("~")&&part.endsWith("~")&&part.length>2)return <s key={i}>{part.slice(1,-1)}</s>;
    if(part.startsWith("\x60\x60\x60")&&part.endsWith("\x60\x60\x60")&&part.length>6)return <code key={i}>{part.slice(3,-3)}</code>;
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
  return <div className="rounded-lg overflow-hidden border bg-[#efeae2]">
    <div className="bg-[#075e54] text-white px-3 py-2 font-semibold text-sm">WhatsApp preview</div>
    <div className="p-3"><div className="ml-auto max-w-full w-fit rounded-lg shadow-sm bg-[#dcf8c6] p-3 text-sm text-slate-900 break-words whitespace-pre-wrap">{attachment&&<div className="mb-2 overflow-hidden rounded-md border border-emerald-200 bg-white">
      {attachment.mime.startsWith("image/")&&previewUrl?<img src={previewUrl} alt={attachment.name} className="max-h-72 w-full object-contain"/>:<div className="flex items-center gap-2 p-3 text-sm"><span className="rounded bg-red-100 text-red-700 px-2 py-1 text-xs font-bold">{attachment.mime==="application/pdf"?"PDF":"IMAGE"}</span><span className="break-all">{attachment.name}</span></div>}
      <p className="px-2 py-1 text-xs text-slate-500 break-all">{attachment.name} · {Math.ceil(attachment.size/1024)} KB</p>
    </div>}{text?text.split("\n").map((line,i)=><React.Fragment key={i}>{i>0&&"\n"}{format(line)}</React.Fragment>):!attachment&&<span className="text-slate-500">Your message preview appears here</span>}</div></div>
  </div>;
}

export default function MarketingDrafts({crmFilters={},onClose,onReviewSend}){
  const qc=useQueryClient();
  const [q,setQ]=useState("");
  const [search,setSearch]=useState("");
  const [page,setPage]=useState(1);
  const [session,setSession]=useState("");
  const [recipientId,setRecipientId]=useState("");
  const [selectedIds,setSelectedIds]=useState([]);
  const [recipientSearch,setRecipientSearch]=useState("");
  const [recipientPage,setRecipientPage]=useState(1);
  const filterKey=JSON.stringify(crmFilters);
  const [lastFilterKey,setLastFilterKey]=useState(filterKey);
  const filtersChanged=lastFilterKey!==filterKey;
  const effectivePage=filtersChanged?1:recipientPage;
  const recipients=useQuery({queryKey:["marketing-recipients",crmFilters,recipientSearch,effectivePage],queryFn:async()=>(await api.get("/crm/customers",{params:{...crmFilters,marketing_recipients:true,recipient_q:recipientSearch,page:effectivePage,limit:50}})).data,retry:false,refetchOnWindowFocus:true});
  useEffect(()=>{setRecipientId("");},[recipientSearch,recipientPage]);
  useEffect(()=>{setSelectedIds([]);setRecipientId("");setRecipientPage(1);setLastFilterKey(filterKey);},[recipientSearch,filterKey]);
  const pageRecipients=filtersChanged||recipients.isError||recipients.isFetching?[]:recipients.data?.items||[];
  const pageSelected=pageRecipients.length>0&&pageRecipients.every(c=>selectedIds.includes(c.id));
  const editor=useRef(null);
  useEffect(()=>{const timer=setTimeout(()=>{setSearch(q.trim());setPage(1);},250);return ()=>clearTimeout(timer);},[q]);
  const [pid,setPid]=useState("");
  const [chosen,setChosen]=useState([]);
  const [name,setName]=useState("");
  const [text,setText]=useState("");
  const [file,setFile]=useState(null);
  const [savedMedia,setSavedMedia]=useState(null);
  const [previewUrl,setPreviewUrl]=useState("");
  const [mediaError,setMediaError]=useState("");
  const picker=useRef(null);
  const attachment=file?{name:file.name,mime:file.type,size:file.size}:savedMedia?.attachment;
  useEffect(()=>{
    let active=true,url="";setPreviewUrl("");setMediaError("");
    if(file&&file.type.startsWith("image/")){url=URL.createObjectURL(file);setPreviewUrl(url);}
    else if(!file&&savedMedia?.attachment?.mime?.startsWith("image/")){
      api.get(base+"/templates/"+encodeURIComponent(savedMedia.id)+"/attachment",{responseType:"blob"}).then(r=>{
        if(!active)return;url=URL.createObjectURL(new Blob([r.data],{type:savedMedia.attachment.mime}));setPreviewUrl(url);
      }).catch(()=>{if(active)setMediaError("Unable to load the saved image preview. You can retry by selecting the template again.");});
    }
    return ()=>{active=false;if(url)URL.revokeObjectURL(url);};
  },[file,savedMedia]);
  async function downloadMedia(){
    try{const data=file||(await api.get(base+"/templates/"+encodeURIComponent(savedMedia.id)+"/attachment",{responseType:"blob"})).data;const url=URL.createObjectURL(data);const a=document.createElement("a");a.href=url;a.download=attachment.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){toast.error(apiError(e));}
  }
  const [include,setInclude]=useState({description:true,mrp:true,rate:false,offers:true,link:true});
  const templates=useQuery({queryKey:["marketing-drafts"],queryFn:async()=>(await api.get(base+"/templates")).data,retry:false});
  const sessions=useQuery({queryKey:["marketing-sessions"],queryFn:async()=>(await api.get(base+"/sessions")).data,refetchInterval:5000,retry:false});
  const products=useQuery({queryKey:["marketing-product-search",search,page],queryFn:async()=>(await api.get(base+"/products",{params:{q:search,page}})).data,retry:false});
  const availableSessions=sessions.data?.items||[];
  const selectedSession=availableSessions.find(v=>v.id===session&&v.configured);
  const recipient=!filtersChanged&&!recipients.isFetching&&!recipients.isError?recipients.data?.items?.find(c=>c.id===recipientId):null;
  const review=useMutation({mutationFn:async()=>{
    if(!recipient||!selectedSession?.connected||(!text.trim()&&!attachment))throw Error("Select one active recipient and a connected CRM session");
    let media=file;
    if(!media&&savedMedia){const r=await api.get(base+"/templates/"+encodeURIComponent(savedMedia.id)+"/attachment",{responseType:"blob"});media=new File([r.data],savedMedia.attachment.name,{type:savedMedia.attachment.mime});}
    return {contact:recipient,draft:{text:text.trim(),file:media||null,session:selectedSession.id,phone:recipient.marketing_phone,recordedConsent:true}};
  },onSuccess:result=>onReviewSend?.(result.contact,result.draft),onError:e=>toast.error(apiError(e))});
  function insertFormat(mark,placeholder,after=mark){
    const el=editor.current;if(!el)return;
    const start=el.selectionStart??text.length,end=el.selectionEnd??start;
    const content=text.slice(start,end)||placeholder;
    const next=text.slice(0,start)+mark+content+after+text.slice(end);
    if(next.length>4000){toast.error("Message exceeds 4000 characters");return;}
    setText(next);requestAnimationFrame(()=>{el.focus();el.setSelectionRange(start+mark.length,start+mark.length+content.length);});
  }
  const product=useQuery({queryKey:["marketing-product",pid],queryFn:async()=>(await api.get(base+"/products/"+encodeURIComponent(pid))).data,enabled:!!pid,retry:false});
  const save=useMutation({mutationFn:async()=>{
    const payload={name:name.trim(),text:text.trim(),session:selectedSession?.id||""};
    if(file){const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(",")[1]);reader.onerror=reject;reader.readAsDataURL(file);});payload.attachment={name:file.name,mime:file.type,base64};}
    else if(savedMedia)payload.attachment_source_id=savedMedia.id;
    return (await api.post(base+"/templates",payload)).data;
  },onSuccess:()=>{qc.invalidateQueries({queryKey:["marketing-drafts"]});toast.success("Template saved");},onError:e=>toast.error(apiError(e))});
  const selected=product.data?.variants?.filter(v=>chosen.includes(v.id))||[];
  function generate(){
    const p=product.data;if(!p)return;
    const description=String(p.short_description||"").replace(/<[^>]*>/g,"").trim();
    const parts=["*VETMECH Pharmaceuticals*","*"+p.name+"*",include.description?description:""];
    selected.forEach(v=>{
      const lines=[[v.pack_size,v.unit].filter(Boolean).join(" ")];
      if(include.mrp)lines.push("MRP: "+rupees(v.mrp));
      if(include.rate&&v.base_rate!=null)lines.push("Catalogue base rate (verify eligibility): "+rupees(v.base_rate));
      if(include.offers)(v.offers||[]).forEach(o=>lines.push((o.name||"Offer")+": "+offerText(o)+(o.end_date?" · until "+o.end_date.slice(0,10):"")));
      parts.push(lines.filter(Boolean).join("\n"));
    });
    if(include.link&&p.slug)parts.push("https://vetmechpharma.in/products/"+encodeURIComponent(p.slug));
    parts.push("Contact VETMECH for applicable pricing and availability. Reply STOP to opt out.");
    setText(parts.filter(Boolean).join("\n\n").slice(0,4000));
  }
  return <section className="border rounded-xl bg-white p-4 space-y-4">
    <div className="flex items-center justify-between gap-3"><div><h2 className="text-xl font-bold text-red-800">WhatsApp Marketing</h2><p className="text-xs text-slate-500">Template editor · individual CRM conversations</p></div><Button variant="outline" onClick={onClose}>Close</Button></div>
    {templates.isError?<p className="text-red-700 text-sm">{apiError(templates.error)}</p>:templates.isLoading?<p>Loading marketing workspace…</p>:<>
      <div className="rounded-lg border p-3 space-y-2"><h3 className="font-bold text-sm">WhatsApp sessions</h3><p className="text-xs text-slate-500">The marketing sender is the configured CRM account. Customer-reply accounts are used from the individual CRM chat, not for campaign dispatch.</p>{sessions.isError?<p className="text-red-700 text-xs">{apiError(sessions.error)} <button className="underline" onClick={()=>sessions.refetch()}>Retry</button></p>:sessions.isLoading?<p className="text-xs">Checking sessions…</p>:!availableSessions.length?<p className="text-xs text-amber-700">No configured WhatsApp session available.</p>:<><select aria-label="Select WhatsApp session" className="border rounded p-2 w-full" value={session} onChange={e=>setSession(e.target.value)}><option value="">Select session…</option>{availableSessions.map(v=><option key={v.id} value={v.id} disabled={!v.configured}>{v.name} · {v.connected?"Connected":v.online?"Not linked":"Status unavailable"}{v.configured?" · CRM":v.reply_only?" · Customer replies":" · Monitor only"}</option>)}</select>{availableSessions.map(v=><div key={v.id} className="flex justify-between gap-2 text-xs"><span>{v.name} · {v.provider} · {v.configured?"CRM":v.reply_only?"Customer replies":"Monitor only"}</span><span className={v.connected?"text-green-700":"text-amber-700"}>{v.connected?"Connected":v.status&&v.status!=="UNKNOWN"?v.status:v.online?"Not linked":"Status unavailable"}</span></div>)}</>}</div>
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="space-y-3"><h3 className="font-bold">1. Choose content</h3>
          <label className="text-sm block">Saved templates<select className="w-full border rounded p-2 mt-1" value="" onChange={e=>{const t=templates.data?.items.find(x=>x.id===e.target.value);if(t){setName(t.name);setText(t.text);setSession(t.session||"");setFile(null);setSavedMedia(t.attachment?{id:t.id,attachment:t.attachment}:null);}}}><option value="">Load previous template…</option>{(templates.data?.items||[]).map(t=><option key={t.id} value={t.id}>{t.name}{t.attachment?" · Attachment":""}</option>)}</select></label>
          <Button variant="outline" size="sm" onClick={()=>{setText("");setName("");setPid("");setChosen([]);setFile(null);setSavedMedia(null);}}>New blank template</Button>
          <label className="block text-sm font-medium">Search products<Input value={q} maxLength={100} onChange={e=>setQ(e.target.value)} placeholder="Product name, composition, brand or code"/></label>
          <div className="border rounded-lg overflow-hidden">
            {products.isError?<div className="p-3 text-red-700 text-xs">{apiError(products.error)} <button type="button" className="underline" onClick={()=>products.refetch()}>Retry</button></div>:products.isFetching||q.trim()!==search?<p className="text-xs text-slate-500 p-3">Searching products…</p>:!products.data?.items?.length?<p className="text-xs p-3 text-slate-500">No matching active products. Try a different keyword.</p>:<><div className="text-xs px-3 py-2 bg-slate-50 text-slate-600">{products.data.total} matching products</div><div className="max-h-56 overflow-y-auto divide-y">{products.data.items.map(p=><button type="button" key={p.id} onClick={()=>{setPid(p.id);setChosen([]);}} className={"block w-full text-left px-3 py-2 hover:bg-red-50 "+(p.id===pid?"bg-red-50 font-semibold text-red-800":"text-slate-800")}><span className="block text-sm">{p.name}</span><span className="block text-xs text-slate-500">{[p.brand_name,p.product_code].filter(Boolean).join(" · ")}</span></button>)}</div><div className="flex items-center justify-between p-2 border-t"><Button size="sm" variant="outline" disabled={page<=1} onClick={()=>setPage(p=>p-1)}>Previous</Button><span className="text-xs">Page {page} / {products.data.pages||1}</span><Button size="sm" variant="outline" disabled={page>=(products.data.pages||1)} onClick={()=>setPage(p=>p+1)}>Next</Button></div></>}
          </div>
          {product.isFetching&&<p className="text-xs text-slate-500">Loading product details…</p>}
          {product.isError&&<p className="text-red-700 text-xs">{apiError(product.error)}</p>}
          {product.data&&<div className="border rounded p-3 space-y-2">
            <p className="font-bold">{product.data.name}</p>
            <p className="text-xs whitespace-pre-wrap">{String(product.data.short_description||"").replace(/<[^>]*>/g,"")}</p>
            <div className="space-y-2">{product.data.variants.map(v=><label key={v.id} className="flex items-start gap-2 border-b pb-2 text-sm"><input type="checkbox" checked={chosen.includes(v.id)} onChange={e=>setChosen(old=>e.target.checked?[...old,v.id]:old.filter(id=>id!==v.id))}/><span><strong>{v.pack_size} {v.unit}</strong><span className="block text-xs">MRP {rupees(v.mrp)} · Catalogue base rate {rupees(v.base_rate)}</span>{v.offers.map(o=><span key={o.id} className="block text-xs text-emerald-700">{o.name}: {offerText(o)}</span>)}</span></label>)}</div>
            <div className="grid grid-cols-2 gap-2">{[["description","Short description"],["mrp","MRP"],["rate","Base rate"],["offers","General offers"],["link","Product link"]].map(([k,label])=><label key={k} className="text-xs flex gap-2 items-center"><input type="checkbox" checked={include[k]} onChange={e=>setInclude(old=>({...old,[k]:e.target.checked}))}/>{label}</label>)}</div>
            <Button variant="outline" onClick={generate}>Generate product draft</Button>
            <p className="text-xs text-slate-500">Only general offers are shown. Customer-specific pricing, eligibility, stock and tax must be checked separately.</p>
          </div>}
        </div>
        <div className="space-y-3"><h3 className="font-bold">2. Review and save</h3>
          <Input aria-label="Template name" placeholder="Template name" maxLength={100} value={name} onChange={e=>setName(e.target.value)}/>
          <div className="rounded-lg border overflow-hidden">
            <div className="flex gap-1 flex-wrap p-2 bg-slate-50 border-b" role="toolbar" aria-label="WhatsApp message formatting">
              {[[<b>B</b>,"*","Bold","Bold"],[<i>I</i>,"_","Italic","Italic"],[<s>S</s>,"~","Strikethrough","Strikethrough"],["Code","\x60\x60\x60","Code","Monospace"]].map(([label,mark,placeholder,title])=><Button key={title} type="button" size="sm" variant="outline" title={title} aria-label={title} onMouseDown={e=>e.preventDefault()} onClick={()=>insertFormat(mark,placeholder)}>{label}</Button>)}
              <Button type="button" size="sm" variant="outline" onMouseDown={e=>e.preventDefault()} onClick={()=>insertFormat("\n• ","List item","")}>• List</Button>
              <Button type="button" size="sm" variant="outline" onMouseDown={e=>e.preventDefault()} onClick={()=>insertFormat("","https://","")}>Link</Button>
              {["✅","📦","📢","📞"].map(emoji=><Button key={emoji} type="button" size="sm" variant="ghost" onMouseDown={e=>e.preventDefault()} onClick={()=>insertFormat("",emoji,"")}>{emoji}</Button>)}
            </div>
            <Textarea ref={editor} className="border-0 rounded-none" aria-label="Marketing message" rows={10} maxLength={4000} value={text} onChange={e=>setText(e.target.value)} placeholder="Write a new message or generate product content"/>
          </div>
          <div className="border rounded-lg p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap"><h4 className="font-bold text-sm">Image / PDF attachment</h4><Button type="button" variant="outline" size="sm" disabled={save.isPending} onClick={()=>picker.current?.click()}>{attachment?"Replace file":"Attach image / PDF"}</Button></div>
            <input ref={picker} type="file" hidden accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf" onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(!f)return;if(!["image/jpeg","image/png","image/webp","application/pdf"].includes(f.type)){toast.error("Select a JPG, PNG, WebP or PDF file");return;}if(!f.size||f.size>5*1024*1024){toast.error("Select a non-empty file up to 5 MB");return;}setFile(f);setSavedMedia(null);}}/>
            {attachment?<div className="bg-slate-50 rounded p-2"><p className="text-sm font-semibold break-all">{attachment.name}</p><p className="text-xs text-slate-500">{Math.ceil(attachment.size/1024)} KB · {savedMedia?"Saved template file":"New attachment"}</p><div className="flex gap-2 mt-2"><Button type="button" variant="outline" size="sm" onClick={downloadMedia}>Download</Button><Button type="button" variant="ghost" size="sm" disabled={save.isPending} onClick={()=>{setFile(null);setSavedMedia(null);}}>Remove</Button></div></div>:<p className="text-xs text-slate-500">Upload a product image, promotional poster, visual aid or PDF price list. One attachment, maximum 5 MB.</p>}
            {mediaError&&<p className="text-xs text-red-700">{mediaError}</p>}
          </div>
          <WhatsAppPreview text={text} attachment={attachment} previewUrl={previewUrl}/>
          <p className="text-xs text-slate-500">{text.length}/4000 · Review product claims and prices. </p>
          <div className="border rounded-lg p-3 space-y-2">
            <h4 className="font-bold text-sm">Select CRM customers</h4>
            <p className="text-xs font-medium text-slate-600">Uses all CRM filters above{crmFilters.category?" · "+crmFilters.category:""}{crmFilters.state?" · "+crmFilters.state:""}{crmFilters.district?" · "+crmFilters.district:""}.</p>
            <Input aria-label="Search permitted customers" placeholder="Search customer name, mobile or location" maxLength={100} value={recipientSearch} onChange={e=>{setRecipientSearch(e.target.value);setRecipientPage(1);setRecipientId("");}}/>
            {recipients.isError?<p className="text-xs text-red-700">{apiError(recipients.error)} <button type="button" className="underline" onClick={()=>recipients.refetch()}>Retry</button></p>:recipients.isFetching?<p className="text-xs text-slate-500">Loading customers…</p>:!(recipients.data?.total)?<p className="text-xs text-slate-600">No customers match the current CRM filters and recorded WhatsApp marketing permission.</p>:<p className="text-xs text-slate-500">{recipients.data.total} customers available</p>}
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Button type="button" size="sm" variant="outline" disabled={!pageRecipients.length||review.isPending} onClick={()=>setSelectedIds(old=>pageSelected?old.filter(id=>!pageRecipients.some(c=>c.id===id)):[...new Set([...old,...pageRecipients.map(c=>c.id)])])}>{pageSelected?"Deselect page":"Select all on page"}</Button>
              <Button type="button" size="sm" variant="ghost" disabled={!selectedIds.length||review.isPending} onClick={()=>{setSelectedIds([]);setRecipientId("");}}>Clear selection</Button>
              <strong>{selectedIds.length} selected</strong>
            </div>
            {!!pageRecipients.length&&<div className="max-h-48 overflow-y-auto border rounded-md divide-y">
              {pageRecipients.map(c=><label key={c.id} className="flex items-center gap-2 p-2 text-sm hover:bg-slate-50"><input type="checkbox" checked={selectedIds.includes(c.id)} disabled={review.isPending} onChange={e=>{const checked=e.target.checked;setSelectedIds(old=>checked?[...new Set([...old,c.id])]:old.filter(id=>id!==c.id));if(!checked&&recipientId===c.id)setRecipientId("");}}/><span className="flex-1">{[c.prefix,c.contact_name].filter(Boolean).join(" ")||"Contact"}</span><span className="text-xs text-slate-600">{c.marketing_phone}</span></label>)}
            </div>}
            <p className="text-xs text-slate-500">Selection is for planning across pages. CRM filter or search changes reset the selection. Sending still requires choosing one customer below.</p>
            <label className="block text-sm font-medium">Individual recipient</label>
            <select aria-label="Choose one recipient" className="border rounded p-2 w-full text-sm" value={recipient?.id||""} disabled={recipients.isFetching||recipients.isError||review.isPending||!recipients.data?.items?.length} onChange={e=>setRecipientId(e.target.value)}><option value="">Select customer…</option>{(recipients.data?.items||[]).map(c=><option key={c.id} value={c.id}>{[c.prefix,c.contact_name].filter(Boolean).join(" ")||"Contact"} · {c.marketing_phone}</option>)}</select>
            {(recipients.data?.pages||0)>1&&<div className="flex items-center justify-between gap-2 text-xs"><Button type="button" variant="outline" size="sm" disabled={recipientPage<=1||recipients.isFetching} onClick={()=>setRecipientPage(p=>p-1)}>Previous</Button><span>Page {recipientPage} / {recipients.data.pages}</span><Button type="button" variant="outline" size="sm" disabled={recipientPage>=recipients.data.pages||recipients.isFetching} onClick={()=>setRecipientPage(p=>p+1)}>Next</Button></div>}
            <Button type="button" className="w-full bg-emerald-700 text-white hover:bg-emerald-800" disabled={!recipient||!selectedSession?.connected||(!text.trim()&&!attachment)||review.isPending||save.isPending} onClick={()=>review.mutate()}>{review.isPending?"Preparing chat…":"Review & Send"}</Button>
            {!selectedSession?.connected&&<p className="text-xs text-amber-700">Select a connected CRM session above.</p>}
            <p className="text-xs text-slate-500">Opens one CRM chat with your message and attachment. Selected contacts are not automatically sent messages.</p>
          </div>
          <div className="flex flex-wrap gap-2"><Button className="bg-red-700 text-white hover:bg-red-800" disabled={!name.trim()||(!text.trim()&&!attachment)||save.isPending} onClick={()=>save.mutate()}>Save new template</Button><Button variant="outline" disabled={!text.trim()} onClick={()=>navigator.clipboard.writeText(text).then(()=>toast.success("Draft copied")).catch(()=>toast.error("Clipboard unavailable"))}>Copy draft</Button></div>
        </div>
      </div>
    </>}
  </section>;
}
