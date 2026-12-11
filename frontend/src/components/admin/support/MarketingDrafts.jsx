import React,{useState} from "react";
import {useQuery,useMutation,useQueryClient} from "@tanstack/react-query";
import {api,apiError} from "@/lib/api";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import {toast} from "sonner";

const base="/admin/marketing";
const rupees=v=>v==null?"Not set":"₹"+v;
const offerText=o=>o.type==="free_qty"?[o.buy+" + "+o.free,o.max?"max "+o.max:""].filter(Boolean).join(" · "):["₹"+o.special_price,o.min?"min "+o.min:"",o.max?"max "+o.max:""].filter(Boolean).join(" · ");

export default function MarketingDrafts({total,filters,loading,onClose}){
  const qc=useQueryClient();
  const [q,setQ]=useState("");
  const [pid,setPid]=useState("");
  const [chosen,setChosen]=useState([]);
  const [name,setName]=useState("");
  const [text,setText]=useState("");
  const [size,setSize]=useState(30);
  const [include,setInclude]=useState({description:true,mrp:true,rate:false,offers:true,link:true});
  const templates=useQuery({queryKey:["marketing-drafts"],queryFn:async()=>(await api.get(base+"/templates")).data,retry:false});
  const products=useQuery({queryKey:["marketing-product-search",q],queryFn:async()=>(await api.get(base+"/products",{params:{q}})).data,enabled:templates.isSuccess,retry:false});
  const product=useQuery({queryKey:["marketing-product",pid],queryFn:async()=>(await api.get(base+"/products/"+encodeURIComponent(pid))).data,enabled:!!pid,retry:false});
  const save=useMutation({mutationFn:async()=>api.post(base+"/templates",{name:name.trim(),text:text.trim()}),onSuccess:()=>{qc.invalidateQueries({queryKey:["marketing-drafts"]});toast.success("Template saved");},onError:e=>toast.error(apiError(e))});
  const selected=product.data?.variants?.filter(v=>chosen.includes(v.id))||[];
  function generate(){
    const p=product.data;if(!p)return;
    const description=String(p.short_description||"").replace(/<[^>]*>/g,"").trim();
    const parts=["VETMECH Pharmaceuticals",p.name,include.description?description:""];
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
      <p className="text-xs text-amber-800">Counts are CRM filter results, not consent-verified marketing recipients. Groups are for reviewing audiences only; no sender assignment or delivery is performed.</p>
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="space-y-3"><h3 className="font-bold">1. Choose content</h3>
          <label className="text-sm block">Saved templates<select className="w-full border rounded p-2 mt-1" value="" onChange={e=>{const t=templates.data?.items.find(x=>x.id===e.target.value);if(t){setName(t.name);setText(t.text);}}}><option value="">Load previous template…</option>{(templates.data?.items||[]).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
          <Button variant="outline" size="sm" onClick={()=>{setText("");setName("");setPid("");setChosen([]);}}>New blank template</Button>
          <label className="block text-sm">Search product<Input value={q} onChange={e=>setQ(e.target.value)} placeholder="Product name"/></label>
          {products.isError&&<p className="text-red-700 text-xs">{apiError(products.error)}</p>}
          <select aria-label="Choose product" value={pid} className="border rounded p-2 w-full" onChange={e=>{setPid(e.target.value);setChosen([]);}}><option value="">Select product…</option>{(products.data?.items||[]).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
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
          <Textarea aria-label="Marketing message" rows={12} maxLength={4000} value={text} onChange={e=>setText(e.target.value)} placeholder="Write a new message or generate product content"/>
          <p className="text-xs text-slate-500">{text.length}/4000 · Review product claims and prices. Use only with opted-in, eligible customers.</p>
          <div className="flex flex-wrap gap-2"><Button className="bg-red-700 text-white hover:bg-red-800" disabled={!name.trim()||!text.trim()||save.isPending} onClick={()=>save.mutate()}>Save new template</Button><Button variant="outline" disabled={!text.trim()} onClick={()=>navigator.clipboard.writeText(text).then(()=>toast.success("Draft copied")).catch(()=>toast.error("Clipboard unavailable"))}>Copy draft</Button></div>
        </div>
      </div>
    </>}
  </section>;
}
