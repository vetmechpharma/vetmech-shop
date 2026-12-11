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
function WhatsAppPreview({text}){
  const format=line=>line.split(/(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|\x60\x60\x60[^\n]+?\x60\x60\x60)/g).map((part,i)=>{
    if(part.startsWith("*")&&part.endsWith("*")&&part.length>2)return <strong key={i}>{part.slice(1,-1)}</strong>;
    if(part.startsWith("_")&&part.endsWith("_")&&part.length>2)return <em key={i}>{part.slice(1,-1)}</em>;
    if(part.startsWith("~")&&part.endsWith("~")&&part.length>2)return <s key={i}>{part.slice(1,-1)}</s>;
    if(part.startsWith("\x60\x60\x60")&&part.endsWith("\x60\x60\x60")&&part.length>6)return <code key={i}>{part.slice(3,-3)}</code>;
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
  return <div className="rounded-lg overflow-hidden border bg-[#efeae2]">
    <div className="bg-[#075e54] text-white px-3 py-2 font-semibold text-sm">WhatsApp preview</div>
    <div className="p-3"><div className="ml-auto max-w-full w-fit rounded-lg shadow-sm bg-[#dcf8c6] p-3 text-sm text-slate-900 break-words whitespace-pre-wrap">{text?text.split("\n").map((line,i)=><React.Fragment key={i}>{i>0&&"\n"}{format(line)}</React.Fragment>):<span className="text-slate-500">Your message preview appears here</span>}</div></div>
  </div>;
}

export default function MarketingDrafts({total,filters,loading,onClose}){
  const qc=useQueryClient();
  const [q,setQ]=useState("");
  const [search,setSearch]=useState("");
  const [page,setPage]=useState(1);
  const [session,setSession]=useState("");
  const editor=useRef(null);
  useEffect(()=>{const timer=setTimeout(()=>{setSearch(q.trim());setPage(1);},250);return ()=>clearTimeout(timer);},[q]);
  const [pid,setPid]=useState("");
  const [chosen,setChosen]=useState([]);
  const [name,setName]=useState("");
  const [text,setText]=useState("");
  const [size,setSize]=useState(30);
  const [include,setInclude]=useState({description:true,mrp:true,rate:false,offers:true,link:true});
  const templates=useQuery({queryKey:["marketing-drafts"],queryFn:async()=>(await api.get(base+"/templates")).data,retry:false});
  const sessions=useQuery({queryKey:["marketing-sessions"],queryFn:async()=>(await api.get(base+"/sessions")).data,refetchInterval:5000,retry:false});
  const products=useQuery({queryKey:["marketing-product-search",search,page],queryFn:async()=>(await api.get(base+"/products",{params:{q:search,page}})).data,retry:false});
  const availableSessions=sessions.data?.items||[];
  const selectedSession=availableSessions.find(v=>v.id===session&&v.configured);
  function insertFormat(mark,placeholder,after=mark){
    const el=editor.current;if(!el)return;
    const start=el.selectionStart??text.length,end=el.selectionEnd??start;
    const content=text.slice(start,end)||placeholder;
    const next=text.slice(0,start)+mark+content+after+text.slice(end);
    if(next.length>4000){toast.error("Message exceeds 4000 characters");return;}
    setText(next);requestAnimationFrame(()=>{el.focus();el.setSelectionRange(start+mark.length,start+mark.length+content.length);});
  }
  const product=useQuery({queryKey:["marketing-product",pid],queryFn:async()=>(await api.get(base+"/products/"+encodeURIComponent(pid))).data,enabled:!!pid,retry:false});
  const save=useMutation({mutationFn:async()=>api.post(base+"/templates",{name:name.trim(),text:text.trim(),session:selectedSession?.id||""}),onSuccess:()=>{qc.invalidateQueries({queryKey:["marketing-drafts"]});toast.success("Template saved");},onError:e=>toast.error(apiError(e))});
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
  const count=filters.crmState==="active"&&!loading?Number(total)||0:0;
  const batches=Math.ceil(count/size);
  return <section className="border rounded-xl bg-white p-4 space-y-4">
    <div className="flex items-center justify-between gap-3"><div><h2 className="text-xl font-bold text-red-800">WhatsApp Marketing</h2><p className="text-xs text-slate-500">Draft planner · reuse CRM filters above · no automatic sending</p></div><Button variant="outline" onClick={onClose}>Close</Button></div>
    {templates.isError?<p className="text-red-700 text-sm">{apiError(templates.error)}</p>:templates.isLoading?<p>Loading marketing workspace…</p>:<>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        <div className="rounded-lg border p-3"><p className="text-xs text-slate-500">Filtered active contacts</p><p className="text-2xl font-bold">{loading?"—":count}</p></div>
        <label className="rounded-lg border p-3 text-xs text-slate-600">Review group size<Input type="number" min={1} max={500} value={size} onChange={e=>setSize(Math.max(1,Math.min(500,Number(e.target.value)||1)))} /></label>
        <div className="rounded-lg border p-3"><p className="text-xs text-slate-500">Review groups (estimate)</p><p className="text-2xl font-bold">{batches}</p>{batches>0&&<p className="text-xs">{batches-1} × {size} + {count-(batches-1)*size}</p>}</div>
      </div>
      <p className="text-xs text-amber-800">Counts are CRM filter results, not consent-verified recipients. Groups are for review only.</p>
      <div className="rounded-lg border p-3 space-y-2"><h3 className="font-bold text-sm">WhatsApp sessions</h3><p className="text-xs text-slate-500">All Windows sessions are shown. Only the configured CRM session can be selected as a draft reference; other sessions are monitored only.</p>{sessions.isError?<p className="text-red-700 text-xs">{apiError(sessions.error)} <button className="underline" onClick={()=>sessions.refetch()}>Retry</button></p>:sessions.isLoading?<p className="text-xs">Checking sessions…</p>:!availableSessions.length?<p className="text-xs text-amber-700">No configured WhatsApp session available.</p>:<><select aria-label="Select WhatsApp session" className="border rounded p-2 w-full" value={session} onChange={e=>setSession(e.target.value)}><option value="">Select session…</option>{availableSessions.map(v=><option key={v.id} value={v.id} disabled={!v.configured}>{v.name} · {v.connected?"Connected":v.online?"Not linked":"Status unavailable"}{v.configured?" · CRM":" · Monitor only"}</option>)}</select>{availableSessions.map(v=><div key={v.id} className="flex justify-between gap-2 text-xs"><span>{v.name} · {v.provider} · {v.configured?"CRM":"Monitor only"}</span><span className={v.connected?"text-green-700":"text-amber-700"}>{v.connected?"Connected":v.status&&v.status!=="UNKNOWN"?v.status:v.online?"Not linked":"Status unavailable"}</span></div>)}</>}</div>
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="space-y-3"><h3 className="font-bold">1. Choose content</h3>
          <label className="text-sm block">Saved templates<select className="w-full border rounded p-2 mt-1" value="" onChange={e=>{const t=templates.data?.items.find(x=>x.id===e.target.value);if(t){setName(t.name);setText(t.text);setSession(t.session||"");}}}><option value="">Load previous template…</option>{(templates.data?.items||[]).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
          <Button variant="outline" size="sm" onClick={()=>{setText("");setName("");setPid("");setChosen([]);}}>New blank template</Button>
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
          <WhatsAppPreview text={text}/>
          <p className="text-xs text-slate-500">{text.length}/4000 · Review product claims and prices. Use only with opted-in, eligible customers.</p>
          <div className="flex flex-wrap gap-2"><Button className="bg-red-700 text-white hover:bg-red-800" disabled={!name.trim()||!text.trim()||save.isPending} onClick={()=>save.mutate()}>Save new template</Button><Button variant="outline" disabled={!text.trim()} onClick={()=>navigator.clipboard.writeText(text).then(()=>toast.success("Draft copied")).catch(()=>toast.error("Clipboard unavailable"))}>Copy draft</Button></div>
        </div>
      </div>
    </>}
  </section>;
}
