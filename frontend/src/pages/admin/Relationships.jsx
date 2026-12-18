import React,{useState} from "react";
import {useQuery,useMutation,useQueryClient} from "@tanstack/react-query";
import {api,apiError} from "@/lib/api";
import {Link} from "react-router-dom";
import {toast} from "sonner";

const root="/admin/relationships";
const field="border rounded-lg px-3 py-2 bg-white min-w-0 w-full text-sm";
const money=v=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"}).format(v/100);
const action="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
export default function Relationships({cid=""}){
  const [open,toggle]=useState(!!cid),[filter,select]=useState("All"),[staff,assign]=useState(""),[q,search]=useState(""),[page,go]=useState(1);
  const query=useQuery({queryKey:["relationships",cid],queryFn:async()=>(await api.get(root,{params:{cid}})).data,enabled:open,refetchOnWindowFocus:true,staleTime:0});
  const d=query.data;
  const filters=d?{"All":()=>true,"Mobile unverified":r=>r.unverified,"Due or overdue":r=>r.due&&r.due<=d.today,"Outstanding":r=>r.outstanding>0,"Over credit limit":r=>r.over,
    ...(d.orders?{"High value":r=>r.grade==="High value","Active within 30 days":r=>r.days!=null&&r.days<30,"No orders":r=>!r.count,...Object.fromEntries([30,60,90].map(n=>["Inactive "+n+"+ days",r=>r.days!=null&&r.days>=n]))}:{})}:{};
  const rows=d?.items.filter(r=>(filters[filter]||filters.All)(r)&&(!staff||r.owner===(staff==="none"?"":staff))&&[r.name,r.mobile].join(" ").toLowerCase().includes(q.toLowerCase())).sort((a,b)=>(a.due||"9999").localeCompare(b.due||"9999"))||[];
  const current=Math.min(page,Math.max(1,Math.ceil(rows.length/20)));
  return <section className="bg-white border rounded-xl p-4 mb-5 space-y-4">
    <button type="button" className="font-semibold text-left flex w-full justify-between" aria-expanded={open} onClick={()=>toggle(!open)}>{cid?"Purchase insights & follow-up":"Customer activity, assignments & credit alerts"}<span>{open?"−":"+"}</span></button>
    {open&&(query.isError?<p role="alert">{apiError(query.error)} <button onClick={()=>query.refetch()}>Retry</button></p>:!d?<p>Loading customers…</p>:<>
      {!cid&&<>
        <div className="grid sm:grid-cols-3 gap-3">
          <input className={field} aria-label="Find customer" placeholder="Name or mobile" value={q} onChange={e=>{search(e.target.value);go(1);}}/>
          <select aria-label="Activity segment" className={field} value={filter} onChange={e=>{select(e.target.value);go(1);}}>{Object.keys(filters).map(x=><option key={x}>{x}</option>)}</select>
          <select aria-label="Staff assignment" className={field} value={staff} onChange={e=>{assign(e.target.value);go(1);}}><option value="">All staff</option><option value="none">Unassigned</option>{d.staff.map(s=><option key={s.id} value={s.id}>{s.name}{s.id===d.me?" (me)":""}</option>)}</select>
        </div>
        <div className="flex gap-4 flex-wrap text-sm"><strong>{rows.length} customers</strong><span>{rows.filter(filters["Due or overdue"]).length} follow-ups due</span><span>{rows.filter(r=>r.over).length} over limit</span><span>{money(rows.reduce((v,r)=>v+r.outstanding,0))} outstanding</span></div>
      </>}
      {d.orders&&<p className="text-xs text-slate-600">High value starts at ₹1 lakh in posted invoices. Regular means 3+ non-cancelled orders. Activity uses the last order date.</p>}
      {rows.slice((current-1)*20,current*20).map(r=><div key={r.id} className="border-t pt-3 space-y-2 text-sm">
        <div className="flex justify-between flex-wrap gap-2"><Link className="font-semibold underline" to={"/admin/customers/"+encodeURIComponent(r.id)+"/360"}>{r.name} · {r.mobile}</Link><span>{r.status} {r.unverified?" · Mobile unverified":""} {r.blocked?" · Do not contact":""}</span></div>
        {d.orders&&<div>{r.grade} · {r.count} orders · {money(r.billed)} billed {r.days!=null&&" · Last order "+r.days+" days ago"}{r.top.length>0&&<p className="text-slate-600 mt-1">Top products by units · {r.top.map(([n,v])=>n+" × "+v).join(", ")}</p>}</div>}
        <div className={r.over?"text-red-700 font-semibold":""}>{money(r.outstanding)} outstanding {r.credit!=null&&" · Limit "+money(r.credit)} {r.over&&" · Over limit"}</div>
        <details open={cid?true:undefined}><summary className="cursor-pointer py-2 font-medium">{d.staff.find(s=>s.id===r.owner)?.name||"Unassigned"} · {r.due?(r.due<=d.today?"Due now · ":"Follow up · ")+r.due:"Set follow-up"} · Edit</summary>
          <Plan key={JSON.stringify([r.id,r.owner,r.credit,r.due,r.note])} r={r} staff={d.staff}/>
        </details>
      </div>)}
      {!rows.length&&<p>No matching customers.</p>}
      {rows.length>20&&<div className="flex gap-4"><button disabled={current<=1} onClick={()=>go(current-1)}>Previous</button>{current} / {Math.ceil(rows.length/20)}<button disabled={current*20>=rows.length} onClick={()=>go(current+1)}>Next</button></div>}
      {!cid&&d.merge&&<Duplicates/>}
    </>)}
  </section>;
}
function Plan({r,staff}){
  const qc=useQueryClient();
  const save=useMutation({mutationFn:body=>api.put(root+"/plan/"+encodeURIComponent(r.id),body),onSuccess:()=>{qc.invalidateQueries({queryKey:["relationships"]});toast.success("Customer plan saved");},onError:e=>toast.error(apiError(e))});
  return <form className="grid sm:grid-cols-2 gap-3 py-3" onSubmit={e=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.currentTarget));save.mutate({...f,credit:f.credit===""?null:Math.round(Number(f.credit)*100),due:f.due||null});}}>
    <label>Assigned staff<select name="owner" className={field} defaultValue={r.owner}><option value="">Unassigned</option>{staff.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    <label>Next follow-up (IST)<input className={field} name="due" type="date" defaultValue={r.due||""}/></label>
    <label>Credit alert limit (₹)<input name="credit" className={field} type="number" step=".01" min="0" placeholder="No limit" defaultValue={r.credit==null?"":r.credit/100}/></label>
    <label>Staff note<input name="note" className={field} maxLength={500} defaultValue={r.note}/></label>
    <button disabled={save.isPending} className={action}>Save changes</button>
  </form>;
}
function Duplicates(){
  const [open,toggle]=useState(false);
  const qc=useQueryClient();
  const list=useQuery({queryKey:["duplicate-contacts"],enabled:open,queryFn:async()=>(await api.get(root+"/duplicates")).data});
  const edit=useMutation({mutationFn:x=>api.post(root+"/merge",x),onSuccess:()=>{list.refetch();qc.invalidateQueries({queryKey:["crm-customers"]});toast.success("Directory updated");},onError:e=>toast.error(apiError(e))});
  return <div className="border-t pt-3"><button className="font-semibold" onClick={()=>toggle(!open)}>Review duplicate CRM contacts {open?"−":"+"}</button>
    {open&&<><p className="text-sm my-3">Keep one directory entry per mobile. Missing contact details are filled from the linked entry. Chat histories, accounts and balances stay separate.</p>
      {list.isError&&<p>{apiError(list.error)}</p>}{list.data?.length===0&&<p>No duplicate mobiles found.</p>}
      {list.data?.map(g=><div key={g.phone} className="py-3 border-t"><strong>{g.phone}</strong>{g.rows.map(a=><div key={a.id} className="py-2 flex flex-wrap gap-2">{a.name} ({a.id.slice(-6)}) {a.target?<button className="underline" disabled={edit.isPending} onClick={()=>edit.mutate({source:a.id,target:a.target,undo:true})}>Undo merge</button>:g.rows.filter(b=>b.id!==a.id&&!b.target).map(b=><button key={b.id} disabled={edit.isPending} className="text-red-700 underline" onClick={()=>{if(window.confirm("Merge "+a.name+" into "+b.name+" in the CRM directory?"))edit.mutate({source:a.id,target:b.id});}}>Merge into {b.name} ({b.id.slice(-6)})</button>)}</div>)}</div>)}
    </>}
  </div>;
}
