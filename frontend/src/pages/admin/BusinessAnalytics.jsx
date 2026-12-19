import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, ResponsiveContainer, Tooltip } from "recharts";
import { api, apiError } from "@/lib/api";
import { Button } from "@/components/ui/button";

const money = n => "₹" + Number(n).toLocaleString("en-IN",{maximumFractionDigits:2});
const percent = (n,d) => d ? (100*n/d).toFixed(1)+"%" : "—";
const input = "border border-slate-300 bg-white rounded-md px-3 py-2 max-w-full text-sm";
const card = "rounded-xl border border-slate-200 bg-white p-4 min-w-0";
function download(month, group, rows) {
  const quote = v => {
    const s = String(v);
    return '"' + (/^\s*[=+@-]/.test(s) ? "'" : "") + s.replace(/"/g,'""') + '"';
  };
  const csv = [[group,"Orders","Paid units","Order value (INR)"], ...rows.map(r=>[r.name,r.orders,r.qty,r.sales])];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff"+csv.map(row=>row.map(quote).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
  a.download = group+"-"+month+".csv";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

export default function BusinessAnalytics() {
  const today = new Date(Date.now()+19800000).toISOString().slice(0,7);
  const [month,setMonth] = useState(today);
  const [group,setGroup] = useState("Products");
  const [sort,setSort] = useState("sales");
  const [limit,setLimit] = useState(10);
  const [tag,setTag] = useState("");
  const [saving,setSaving] = useState(false);
  const [message,setMessage] = useState("");
  const path = "/admin/reports/business/"+month;
  const {data:d,isError,refetch} = useQuery({queryKey:["business",month],queryFn:async()=> (await api.get(path)).data,retry:1});
  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.put(path,{amount:e.target.elements.amount.value});
      await refetch();
      setMessage("Target saved");
    } catch (err) { setMessage(apiError(err)); }
    finally { setSaving(false); }
  }
  const rows = [...(d?.groups?.[group] || [])].sort((a,b)=>b[sort]-a[sort]);
  const prev = d?.trend?.[4]?.sales;
  const tiles = d ? [
    ["Order value",money(d.sales),prev ? percent(d.sales-prev,prev)+" vs previous month" : "No prior sales to compare"],
    ["Orders",d.orders,d.cancelled+" cancelled separately"],
    ["Active customers",d.buyers,d.repeat+" ordered more than once"],
    ["Average order",d.orders?money(d.sales/d.orders):"—",d.free+" free units"],
    ["Registrations",d.registrations,"New accounts"],
    ["WhatsApp enquiries",d.chats,"Website chat form"],
    ["Website visitors",d.visitors || "—","Tracked browsers"],
    ["Visitor conversion",percent(d.converted,d.visitors),d.converted+" purchasing browsers"],
    ["Pending dispatch",d.pending,"Current · all dates"],
    ...(d.outstanding == null ? [] : [["Outstanding",money(d.outstanding),"Current · all customer dues"]])
  ] : [];
  return <div className="space-y-4 text-slate-900">
    <div className="flex flex-wrap gap-3 items-center justify-between">
      <label className="text-sm font-semibold">Month (IST) <input aria-label="Report month" className={input} type="month" min="2000-01" max={today} value={month} disabled={saving} onChange={e=>{if(e.target.value && e.target.validity.valid){setMonth(e.target.value);setMessage("");setLimit(10);}}}/></label>
      <Link className="text-red-700 text-sm font-semibold" to="/admin/customers/reports">Customer reports →</Link>
    </div>
    {isError ? <div role="alert">Report unavailable. <Button onClick={()=>refetch()}>Retry</Button></div> : !d ? <p role="status">Loading analytics…</p> : <>
      <p className="text-sm text-slate-600">Paid quantity × unit price, excluding cancellations. {month===today && "This month is in progress. Growth compares with the full previous month."}</p>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">{tiles.map(([name,value,note])=><div key={name} className={card}>
        <p className="text-xs text-slate-600">{name}</p><strong className="block my-1 text-lg break-words">{value}</strong><p className="text-xs text-slate-500">{note}</p>
      </div>)}</div>
      <div className="grid lg:grid-cols-3 gap-4">
        <section className={card+" lg:col-span-2"}><h2 className="font-bold mb-4">Monthly order value</h2>
          <ResponsiveContainer width="100%" height={200}><BarChart data={d.trend}><CartesianGrid vertical={false} stroke="#e2e8f0"/><XAxis dataKey="month" fontSize={11} tickFormatter={m=>m.slice(2)}/><YAxis fontSize={11} tickFormatter={n=>new Intl.NumberFormat("en-IN",{notation:"compact"}).format(n)}/><Tooltip formatter={v=>money(v)}/><Bar dataKey="sales" name="Order value" fill="#df2030" radius={[4,4,0,0]}/></BarChart></ResponsiveContainer>
        </section>
        <section className={card}><h2 className="font-bold mb-3">Sales target</h2>
          {d.target ? <><strong className="text-2xl">{percent(d.sales,d.target)}</strong> of {money(d.target)}
            <progress className="block w-full my-3 accent-red-600" value={d.sales} max={d.target}/>
            <p className="text-sm">{d.sales>=d.target ? "Target achieved" : money(d.target-d.sales)+" remaining"}</p></> : <p>No target set</p>}
          {d.can_edit && <form key={month} className="mt-4 flex flex-wrap gap-2" onSubmit={save}>
            <input className={input+" w-36"} type="number" name="amount" aria-label="Monthly target in rupees" min="0" step="0.01" defaultValue={d.target} required/>
            <Button disabled={saving}>Save target</Button><span role="status" className="text-xs">{message}</span>
          </form>}
        </section>
      </div>
      <section className={card}>
        <div className="flex flex-wrap gap-2 items-center mb-4"><h2 className="mr-auto font-bold">Sales breakdown</h2>
          <select className={input} aria-label="Group sales by" value={group} onChange={e=>{setGroup(e.target.value);setLimit(10);}}>{Object.keys(d.groups).map(g=><option key={g}>{g}</option>)}</select>
          <select className={input} aria-label="Rank by" value={sort} onChange={e=>setSort(e.target.value)}><option value="sales">Highest value</option><option value="qty">Most units</option><option value="orders">Most orders</option></select>
          <Button variant="outline" disabled={!rows.length} onClick={()=>download(month,group,rows)}>Export CSV</Button>
        </div>
        <div className="overflow-x-auto"><table className="w-full text-sm text-right"><thead><tr><th className="text-left">{group}</th><th>Orders</th><th className="px-3">Units</th><th>Value</th></tr></thead>
          <tbody>{rows.slice(0,limit).map((r,i)=><tr key={i} className="border-t"><td className="text-left py-3 pr-2 break-words">{r.name}</td><td>{r.orders}</td><td className="px-3">{r.qty}</td><td className="font-semibold">{money(r.sales)}</td></tr>)}</tbody></table></div>
        {!rows.length && <p className="py-4 text-slate-500">No orders this month.</p>}
        {limit<rows.length && <Button variant="outline" onClick={()=>setLimit(limit+20)}>Show more</Button>}
      </section>
      <section className={card}><h2 className="font-bold">WhatsApp campaign conversion</h2>
        <p className="my-2 text-sm text-slate-600">Use a tagged shop link in each campaign. We count browsers whose first tracked visit that month came through the link and who ordered in the same month. Tracking starts at rollout. A dash means no tracked visits.</p>
        <input className={input} placeholder="Campaign code" aria-label="Campaign code" value={tag} maxLength={60} onChange={e=>setTag(e.target.value.replace(/[^a-zA-Z0-9_-]/g,""))}/>
        {tag && <input className={input+" mt-2 w-full"} aria-label="WhatsApp campaign link" readOnly onFocus={e=>e.target.select()} value={window.location.origin+"/shop?utm_source=whatsapp&utm_campaign="+tag}/>}
        {d.campaigns.map(r=><div className="flex flex-wrap justify-between gap-2 border-t mt-3 pt-3 text-sm" key={r.name}><b className="break-all">{r.name}</b><span>{r.converted} of {r.visits} ordered · {percent(r.converted,r.visits)}</span></div>)}
        {!d.campaigns.length && <p className="mt-3 text-sm">No tracked campaign visits.</p>}
      </section>
    </>}
  </div>;
}
