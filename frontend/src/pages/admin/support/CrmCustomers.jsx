import "./crm-contacts.css";
import MarketingDrafts from "@/components/admin/support/MarketingDrafts";
import CrmWhatsAppChat, { CrmWhatsAppUnread } from "@/components/admin/support/CrmWhatsAppChat";
import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, apiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import StateDistrictFields from "@/components/admin/StateDistrictFields";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import TicketDetailSheet from "@/components/admin/support/TicketDetailSheet";
import { StatusBadge } from "@/components/admin/support/TicketBadges";
import { toast } from "sonner";
import { Loader2, Plus, Eye, Phone, MessageCircle, Mail, MapPin, Search, Download, Upload, Pencil, CalendarClock, ExternalLink, Trash2, Ban } from "lucide-react";

const CATEGORIES = ["Doctor", "Clinic", "Medical", "LI", "Private AI Worker", "Farmer", "Distributor", "Others"];
const GRADES = ["Bulk Buyer", "New", "Bargainer", "High Priority Customer"];
const PREFIXES = ["Dr.", "Mr.", "Mrs.", "Ms.", "Prof."];
const JOBS = ["VAS", "Private Practitioner", "Clinic", "Agency", "Medical", "LI", "Farmer", "Distributor", "Others"];
const FIELDS = [
  ["prefix", "Prefix"], ["contact_name", "Name"], ["job", "Job / Designation"],
  ["company_name", "Clinic / Agency / Medical Name"], ["category", "Category"],
  ["phone", "Phone Number"], ["alt_phone", "Additional Phone Number"],
  ["email", "Email ID"], ["location", "Location"], ["district", "District"], ["state", "State"],
  ["lead_grade", "Lead Grade"], ["notes", "Notes"],
];
const EMPTY = { prefix: "", contact_name: "", category: "Others", lead_grade: "New" };
const PRIMARY = "bg-red-700 hover:bg-red-800 text-white";
const GRADE_STYLE = {
  "Bulk Buyer": "bg-purple-100 text-purple-800", New: "bg-sky-100 text-sky-800",
  Bargainer: "bg-amber-100 text-amber-800", "High Priority Customer": "bg-rose-100 text-rose-800",
};
const mobile = (value) => {
  let d = String(value || "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : "";
};

function ContactBadge({ status }) {
  if (!status) return <span className="text-slate-400">—</span>;
  return <span className={"inline-flex rounded-full px-3 py-1.5 text-xs font-bold whitespace-nowrap " +
    (status === "Customer" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900")}>{status}</span>;
}
function GradeBadge({ grade }) {
  return <span className={"inline-flex rounded-md px-2 py-1 text-xs font-semibold " + (GRADE_STYLE[grade] || "bg-slate-100 text-slate-700")}>{grade || "New"}</span>;
}
function Choice({ value, onChange, options, placeholder, label }) {
  return <select aria-label={label || placeholder} className="h-10 w-full rounded-md border border-input bg-white px-3 text-sm" value={value || ""} onChange={e => onChange(e.target.value)}>
    {placeholder && <option value="">{placeholder}</option>}
    {options.map(option => <option key={option} value={option}>{option}</option>)}
  </select>;
}

export function CustomerDialog({ open, onOpenChange, editing, onSaved }) {
  const [form, setForm] = useState(EMPTY);
  const qc = useQueryClient();
  React.useEffect(() => { setForm(editing ? { ...EMPTY, ...editing } : { ...EMPTY }); }, [editing, open]);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const save = useMutation({
    mutationFn: async () => {
      const payload = Object.fromEntries([...FIELDS, ["address"]].map(([key]) => [key, form[key] || ""]));
      return editing?.id ? (await api.put("/crm/customers/" + editing.id, payload)).data : (await api.post("/crm/customers", payload)).data;
    },
    onSuccess: d => {
      qc.invalidateQueries({ queryKey: ["crm-customers"] });
      qc.invalidateQueries({ queryKey: ["crm-customer"] });
      toast.success("Contact saved"); onSaved?.(d); onOpenChange(false);
    },
    onError: e => toast.error(apiError(e)),
  });
  const input = (key, label, type = "text", testId) => <div><Label htmlFor={"crm-" + key}>{label}</Label><Input id={"crm-" + key} type={type} value={form[key] || ""} onChange={e => set(key, e.target.value)} data-testid={testId} /></div>;
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="crm-dialog">
      <DialogHeader><DialogTitle className="font-heading">{editing?.id ? "Edit" : "Add"} CRM Contact</DialogTitle></DialogHeader>
      {editing?.contact_status && <div><ContactBadge status={editing.contact_status} /></div>}
      <form onSubmit={e => { e.preventDefault(); if (!form.contact_name.trim()) return toast.error("Name is required"); save.mutate(); }}>
        <div className="grid sm:grid-cols-2 gap-3">
          <div><Label>Prefix</Label><Choice label="Prefix" value={form.prefix} onChange={v => set("prefix", v)} options={[...new Set([...PREFIXES, ...(form.prefix ? [form.prefix] : [])])]} placeholder="Select prefix" /></div>
          {input("contact_name", "Name *", "text", "crm-contact")}
          <div><Label htmlFor="crm-job">Job / Designation</Label><Input id="crm-job" list="crm-job-options" value={form.job || ""} onChange={e => set("job", e.target.value)} placeholder="Select or type job" /><datalist id="crm-job-options">{JOBS.map(j => <option key={j} value={j} />)}</datalist></div>
          {input("company_name", "Clinic / Agency / Medical Name", "text", "crm-company")}
          <div><Label>Category</Label><Choice label="Category" value={form.category} onChange={v => set("category", v)} options={CATEGORIES} /></div>
          <div><Label>Lead Grade</Label><Choice label="Lead Grade" value={form.lead_grade} onChange={v => set("lead_grade", v)} options={GRADES} /></div>
          {input("phone", "Phone Number *", "tel", "crm-phone")}
          {input("alt_phone", "Additional Phone Number", "tel")}
          {input("location", "Location")}
          <StateDistrictFields key={editing?.id || "new-crm"} idPrefix="crm" state={form.state} district={form.district}
            onChange={(state, district) => setForm(f => ({ ...f, state, district }))} />
          {input("email", "Email ID (optional)", "email")}
          <div className="sm:col-span-2">{input("address", "Address (optional)")}</div>
          <div className="sm:col-span-2"><Label htmlFor="crm-notes">Notes / Contact Remarks</Label><Textarea id="crm-notes" value={form.notes || ""} onChange={e => set("notes", e.target.value)} /></div>
        </div>
        <p className="text-xs text-slate-500 mt-3">Customer or Lead is assigned automatically from registered mobile numbers.</p>
        <div className="flex justify-end gap-2 mt-4"><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" className={PRIMARY} disabled={save.isPending} data-testid="save-crm">{save.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Save Contact</Button></div>
      </form>
    </DialogContent>
  </Dialog>;
}

async function downloadTemplate() {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([FIELDS.map(([, label]) => label)]);
  ws["!cols"] = FIELDS.map(([key]) => ({ wch: key === "email" ? 38 : key.includes("phone") ? 23 : 25 }));
  XLSX.utils.book_append_sheet(wb, ws, "CRM Contacts");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ["Instructions"], ["Name and primary Phone Number are mandatory. Blank or invalid primary numbers are skipped, even if an additional phone is present."], ["Use a valid 10-digit Indian mobile number, optionally with +91 or 0 prefix."],
    ["Email ID is optional. Enter the customer email address if available."],
    ["Category", ...CATEGORIES], ["Lead Grade", ...GRADES],
    ["Duplicate primary/additional mobile numbers are skipped across CRM, registered customers and the uploaded file; existing contacts are never overwritten."],
    ["Customer / Lead status is assigned automatically."],
  ]), "Instructions");
  XLSX.writeFile(wb, "VETMECH-CRM-Import-Template.xlsx");
}

function importPhoneIssue(row) {
  const value = String(row.phone || "").trim();
  if (!value) return "Primary Phone Number is mandatory";
  if (!/^[0-9+().\s-]+$/.test(value) || !mobile(value)) return "Invalid primary Phone Number";
  return "";
}
function ImportDialog({ open, onOpenChange }) {
  const [rows, setRows] = useState([]);
  const [result, setResult] = useState(null);
  const [validation, setValidation] = useState(null);
  const [reading, setReading] = useState(false);
  const [filename, setFilename] = useState("");
  const qc = useQueryClient();
  const errorsByRow = new Map((validation?.errors || []).map(e=>[e.row,e.reason]));
  const rowIssue = row => errorsByRow.get(row._excel_row) || importPhoneIssue(row);
  const eligibleCount = validation?.imported || 0;
  React.useEffect(() => { if (!open) { setRows([]); setResult(null); setValidation(null); setFilename(""); } }, [open]);
  const readFile = async file => {
    if (!file) return;
    setRows([]); setResult(null); setValidation(null); setFilename(file.name); setReading(true);
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error("File must be 5 MB or smaller");
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const grid = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "", raw: true, blankrows: true });
      const normalize = v => String(v).toLowerCase().trim().replace(/[^a-z0-9]/g, "");
      const aliases = { name: "contact_name", contactperson: "contact_name", mobile: "phone", mobilenumber: "phone", phone: "phone", contactnumber: "phone", contactno: "phone", primaryphone: "phone", primaryphonenumber: "phone", alternatephone: "alt_phone", addphone: "alt_phone", job: "job", companyname: "company_name", email: "email", emailid: "email", emailaddress: "email", customeremail: "email", customeremailid: "email", customeremailaddress: "email" };
      const mapping = (grid[0] || []).map(h => {
        const key = normalize(h);
        return aliases[key] || FIELDS.find(([k, label]) => [normalize(k), normalize(label)].includes(key))?.[0];
      });
      if (!mapping.includes("contact_name") || !mapping.includes("phone")) throw new Error("Name and Phone Number columns are required. Use the template.");
      const parsed = grid.slice(1).map((row,i)=>({row,excelRow:i+2})).filter(({row})=>row.some(v=>String(v).trim())).map(({row,excelRow}) =>
        ({...Object.fromEntries(mapping.flatMap((key, i) => key ? [[key, String(row[i] || "").trim()]] : [])), _excel_row:excelRow}));
      if (!parsed.length || parsed.length > 1000) throw new Error("Upload 1–1000 contact rows at a time");
      for (const row of parsed) {
        for (const [key, options] of [["category", CATEGORIES], ["lead_grade", GRADES]]) {
          if (row[key]) row[key] = options.find(v => v.toLowerCase() === row[key].trim().replace(/\s+/g, " ").toLowerCase()) || row[key];
        }
      }
      const checked = (await api.post("/crm/customers/import", {rows:parsed,dry_run:true})).data;
      setValidation(checked); setRows(parsed);
    } catch (e) { toast.error(apiError(e) || e.message || "Cannot validate Excel file"); }
    finally { setReading(false); }
  };
  const upload = useMutation({
    mutationFn: async () => (await api.post("/crm/customers/import", { rows })).data,
    onSuccess: d => { setResult(d); qc.invalidateQueries({ queryKey: ["crm-customers"] }); toast.success(d.imported + " contacts imported"); },
    onError: e => toast.error(apiError(e)),
  });
  return <Dialog open={open} onOpenChange={v => { if (!upload.isPending && !reading) onOpenChange(v); }}>
    <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
      <DialogHeader><DialogTitle>Import CRM Contacts from Excel</DialogTitle></DialogHeader>
      <p className="text-sm text-slate-600">Primary Phone Number is mandatory. Duplicate mobile numbers are checked against CRM, registered customers and this file before import. Existing contacts are not overwritten.</p>
      <Button variant="outline" onClick={() => downloadTemplate().catch(() => toast.error("Template download failed"))}><Download className="w-4 h-4 mr-2" />Download Template</Button>
      <Input type="file" accept=".xlsx,.xls,.csv" disabled={upload.isPending || reading} onChange={e => { readFile(e.target.files?.[0]); e.target.value = ""; }} />
      {reading && <p className="text-sm">Reading workbook and checking mobile numbers…</p>}
      {rows.length > 0 && <div><p className="font-semibold mb-2">{filename} · {eligibleCount} eligible · {validation?.duplicates||0} duplicate · {validation?.invalid||0} invalid</p>
        <div className="overflow-x-auto"><Table><TableHeader><TableRow>{["Excel Row", "Name", "Phone", "Email ID", "Category", "Grade", "Validation"].map(h => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader><TableBody>{rows.slice(0, 5).map((r, i) => <TableRow key={i} className={rowIssue(r)?"bg-red-50":""}><TableCell>{r._excel_row}</TableCell><TableCell>{r.contact_name}</TableCell><TableCell>{r.phone||"—"}</TableCell><TableCell>{r.email || "—"}</TableCell><TableCell>{r.category || "Others"}</TableCell><TableCell>{r.lead_grade || "New"}</TableCell><TableCell className={rowIssue(r)?"text-red-700":"text-slate-600"}>{rowIssue(r)||"Eligible"}</TableCell></TableRow>)}</TableBody></Table></div>
        {!result&&validation?.errors?.length>0&&<div className="mt-3 max-h-40 overflow-auto border rounded p-2 text-sm text-red-700">{validation.errors.map((r,i)=><p key={i}>Excel row {r.row}: {r.reason}</p>)}</div>}
        {!result && <Button className={PRIMARY + " mt-3"} disabled={upload.isPending||!validation||eligibleCount===0} onClick={() => upload.mutate()}>{upload.isPending ? "Importing…" : "Import " + eligibleCount + " Eligible Contacts"}</Button>}
      </div>}
      {result && <div className="border rounded-lg p-3 text-sm space-y-2">
        <p className="font-bold">Import Summary</p><p>{result.imported} imported ({result.customers} customers, {result.leads} leads) · {result.duplicates} duplicates skipped · {result.invalid} invalid</p>
        {result.errors?.length > 0 && <div className="max-h-52 overflow-auto">{result.errors.map((e, i) => <p key={i} className="py-1 border-t">Excel row {e.row}: {e.reason}</p>)}</div>}
      </div>}
    </DialogContent>
  </Dialog>;
}

const METHODS = ["Call", "WhatsApp", "Email", "Meeting", "Other"];
const OUTCOMES = ["Connected", "No Answer", "Interested", "Not Interested", "Follow-up Requested", "Order Expected", "Other"];
const ACCOUNT = [["pending","Pending Approval"],["active","Active"],["suspended","Suspended"],["rejected","Rejected"]];
const indiaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const dateLabel = value => {
  if (!value) return "—";
  const d = new Date(value.length === 10 ? value + "T00:00:00+05:30" : value);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" });
};
const orderLabel = v => (v || "").replace(/_/g, " ").replace(/\b\w/g, x => x.toUpperCase());
const FOLLOWUP_STYLE = { today: "bg-red-100 text-red-800", overdue: "bg-amber-100 text-amber-900", upcoming: "bg-blue-100 text-blue-800", none: "text-slate-400" };
function SelectFilter({label,value,onChange,options}) {
  return <label className="block text-xs font-semibold text-slate-600">{label}<select className="mt-1 h-9 w-full rounded border bg-white px-2 text-sm font-normal text-slate-900" value={value} onChange={e => onChange(e.target.value)}>
    {options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
  </select></label>;
}
function FollowupBadge({c}) {
  if (c.do_not_contact) return <span className="font-bold text-red-800">No more follow-up</span>;
  return c.next_followup_date ? <span className={"rounded px-2 py-1 font-semibold " + FOLLOWUP_STYLE[c.followup_status]}>{dateLabel(c.next_followup_date)} · {c.followup_status === "today" ? "Due" : orderLabel(c.followup_status)}</span> : <span className="text-slate-400">Not scheduled</span>;
}
function FollowupDialog({ contact, onClose }) {
  const qc = useQueryClient();
  const [action, setAction] = useState("contact");
  const [method, setMethod] = useState("Call");
  const [outcome, setOutcome] = useState("Connected");
  const [due, setDue] = useState("");
  const [notes, setNotes] = useState("");
  React.useEffect(() => { setAction("contact"); setMethod("Call"); setOutcome("Connected"); setDue(contact?.next_followup_date || ""); setNotes(""); }, [contact]);
  const mutation = useMutation({
    mutationFn: async () => (await api.post("/crm/customers/" + contact.id + "/followups", {action, method, outcome, notes, next_followup_date: action === "clear" || action === "stop" || (action==="contact"&&outcome==="Not Interested") ? null : due || null})).data,
    onSuccess: () => { qc.invalidateQueries(); toast.success("Follow-up saved"); onClose(); },
    onError: e => toast.error(apiError(e)),
  });
  return <Dialog open={!!contact} onOpenChange={v => {if (!v && !mutation.isPending) onClose();}}>
    <DialogContent className="max-w-md">
      <DialogHeader><DialogTitle>Contact / Follow-up · {contact?.contact_name}</DialogTitle></DialogHeader>
      <form className="space-y-3" onSubmit={e => {e.preventDefault(); mutation.mutate();}}>
        <SelectFilter label="Action" value={action} onChange={setAction} options={[[ "contact","Log contact attempt"],["schedule","Schedule / reschedule follow-up"],["clear","Clear next follow-up"],["stop","Not Interested — No More Follow-up"]]}/>
        {action === "contact" && <div className="grid grid-cols-2 gap-2">
          <SelectFilter label="Method" value={method} onChange={setMethod} options={METHODS.map(v=>[v,v])}/>
          <SelectFilter label="Outcome" value={outcome} onChange={setOutcome} options={OUTCOMES.map(v=>[v,v])}/>
        </div>}
        {action !== "clear" && action !== "stop" && !(action==="contact"&&outcome==="Not Interested") && <label className="block text-sm">Next follow-up date <Input type="date" value={due} onChange={e=>setDue(e.target.value)} required={action==="schedule" || outcome==="Follow-up Requested"}/></label>}
        <label className="block text-sm">Remarks <Textarea value={notes} onChange={e=>setNotes(e.target.value)} maxLength={2000} placeholder="Customer request, discussion or next step"/></label>
        {(action==="stop"||(action==="contact"&&outcome==="Not Interested"))&&<p className="bg-red-50 p-2 text-red-800 text-sm font-semibold">This contact will be inactive and excluded from future outreach and contact exports.</p>}<p className="text-xs text-slate-500">Only a logged contact attempt increases the contact count. Scheduling alone does not. Leave the date empty after a contact to clear its reminder.</p>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={mutation.isPending} onClick={onClose}>Cancel</Button><Button type="submit" className={PRIMARY} disabled={mutation.isPending}>Save</Button></div>
      </form>
    </DialogContent>
  </Dialog>;
}
export default function CrmCustomers() {
  const [marketingOpen,setMarketingOpen]=useState(false);
  const [permissionContact,setPermissionContact]=useState(null);
  const [filters, setFilters] = useState({q:"", status:"", category:"", grade:"", state:"", district:"", source:"", crmState:"active", account:"", order:"", days:"30", lastStatus:"", followup:"", asOf:"", min:"", max:""});
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [detailId, setDetailId] = useState(null);
  const [chatContact, setChatContact] = useState(null);
  const [ticketId, setTicketId] = useState(null);
  const [followContact, setFollowContact] = useState(null);
  const [confirmContact, setConfirmContact] = useState(null);
  const qc = useQueryClient();
  const contactAction = useMutation({mutationFn: async () => confirmContact.kind==="delete" ? api.delete("/crm/customers/"+confirmContact.contact.id) : api.post("/crm/customers/"+confirmContact.contact.id+"/stop-contact",{}), onSuccess:()=>{qc.invalidateQueries();setConfirmContact(null);setPage(1);toast.success("Contact updated");},onError:e=>toast.error(apiError(e))});
  const f = filters;
  const crmFilterParams = { q:f.q||undefined, contact_status:f.status||undefined, category:f.category||undefined, lead_grade:f.grade||undefined, state:f.state||undefined, district:f.district||undefined, enquiry_source:f.source||undefined, crm_state:f.crmState, account_status:f.account||undefined, order_mode:f.order||undefined, inactive_days:Math.max(1,Math.min(3650,Number(f.days)||30)), last_order_status:f.lastStatus||undefined, followup:f.followup||undefined, as_of:f.asOf||undefined, contact_min:f.min===""?undefined:Math.max(0,Number(f.min)||0), contact_max:f.max===""?undefined:Math.max(0,Number(f.max)||0) };
  const { data, isLoading, isError, error, isFetching, refetch } = useQuery({
    queryKey: ["crm-customers", filters, page],
    queryFn: async () => (await api.get("/crm/customers", { params: { ...crmFilterParams, page, limit:50 } })).data,
    staleTime: 0, placeholderData: previous => previous, refetchOnWindowFocus: "always", refetchInterval: 30000,
  });
  const { data: locations, isError: locationsError, refetch: refetchLocations } = useQuery({
    queryKey: ["crm-customers", "locations"],
    queryFn: async () => (await api.get("/crm/customers/locations")).data,
    staleTime: 0, refetchOnWindowFocus: true,
  });
  const stateOptions = (locations?.states || []).map(x=>[x.value,x.label]);
  const districtOptions = Array.from(new Map((locations?.districts || [])
    .filter(x=>!f.state || x.state===f.state).map(x=>[x.value,x.label])).entries());
  if (f.state && !stateOptions.some(x=>x[0]===f.state)) stateOptions.push([f.state,f.state]);
  if (f.district && !districtOptions.some(x=>x[0]===f.district)) districtOptions.push([f.district,f.district]);
  const set = (key,value) => {setFilters(old=>({...old,[key]:value,...(key==="state"?{district:""}:{})}));setPage(1);};
  const reset = () => {setFilters({q:"",status:"",category:"",grade:"",state:"",district:"",source:"",crmState:"active",account:"",order:"",days:"30",lastStatus:"",followup:"",asOf:"",min:"",max:""});setPage(1);};
  const counts = data?.counts || {};
  const canOrders = data?.permissions?.orders;
  const canCustomers = data?.permissions?.customers;
  const choice = (key,label,options) => <SelectFilter label={label} value={f[key]} onChange={v=>set(key,v)} options={options}/>;
  const cards = [["All Contacts","status","",(counts.Customer||0)+(counts.Lead||0)],["Customers","status","Customer",counts.Customer],["Leads","status","Lead",counts.Lead],["Due on date","followup","today",counts.today],["Overdue","followup","overdue",counts.overdue],["Upcoming","followup","upcoming",counts.upcoming],...(canOrders?[["Never ordered","order","never",counts.never],["Inactive / no order","order","inactive",counts.inactive]]:[])];
  const activeQuick = f.crmState!=="active" ? ["crmState",f.crmState] : f.status ? ["status",f.status] : f.followup ? ["followup",f.followup] : f.order ? ["order",f.order] : ["status",""];
  const selectCard = (key,value) => {
    if (!value) { reset(); return; }
    setFilters(old=>({...old,status:"",followup:"",order:"",crmState:"active",[key]:value}));
    setPage(1);
  };
  cards.push(["Do Not Contact","crmState","inactive",counts.do_not_contact],["Deleted","crmState","deleted",counts.deleted]);
  const headings = ["Status","Prefix","Name","Account Status","Job","Organisation","Category","Phone","Additional Phone","Email ID","Location","District","State","Grade","Address","Notes","Source","Last Order","Days Since Order","Orders","Last Order Status","Contacts","Last Contact","Last Outcome","Next Follow-up","Actions"];
  return <div className="space-y-4">
    <div className="flex items-center justify-between flex-wrap gap-3">
      <div><h1 className="font-heading text-2xl font-bold text-vm-ink">CRM Contacts</h1><p className="text-slate-500 text-sm">Customer directory · order activity · follow-up planner</p></div>
      <div className="flex gap-2 flex-wrap">{data?.permissions?.marketing&&<Button variant="outline" onClick={()=>setMarketingOpen(v=>!v)}><MessageCircle className="w-4 h-4 mr-2"/>WhatsApp Marketing</Button>}<Button variant="outline" onClick={()=>setImportOpen(true)}><Upload className="w-4 h-4 mr-2"/>Import Excel</Button><Button className={PRIMARY} onClick={()=>{setEditing(null);setDialog(true);}} data-testid="add-customer"><Plus className="w-4 h-4 mr-2"/>Add Contact</Button></div>
    </div>
    <CrmWhatsAppUnread onOpen={setChatContact}/>
    <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2">
      {cards.map(([label,key,value,count])=><button type="button" key={label} onClick={()=>selectCard(key,value)} className={"text-left border rounded-lg p-3 bg-white "+(activeQuick[0]===key&&activeQuick[1]===value?"border-red-600 ring-1 ring-red-600":"border-slate-200")}><span className="text-xs font-semibold text-slate-600">{label}</span><span className="block text-2xl font-bold mt-1 text-slate-900">{isLoading||isError||!data?"—":count??0}</span></button>)}
    </div>
    <div className="bg-white border rounded-lg p-3 space-y-3">
      <div className="flex justify-between items-center"><h2 className="font-bold text-sm">Filters {isFetching&&<span className="text-xs font-normal text-slate-500">· Updating…</span>}</h2><Button size="sm" variant="outline" onClick={reset}>Clear all filters</Button></div>
      <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-6 gap-3">
        <label className="text-xs font-semibold text-slate-600 col-span-2">Search contact<div className="relative mt-1"><Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><Input className="pl-9 h-9" placeholder="Name, phone, email, district, state..." value={f.q} onChange={e=>set("q",e.target.value)} data-testid="crm-search"/></div></label>
        {choice("crmState","Contact availability",[["active","Active contacts"],["inactive","Inactive — Do Not Contact"],["deleted","Deleted contacts"]])}
        {choice("status","CRM status",[["","All"],["Customer","Customer"],["Lead","Lead"]])}
        {choice("category","Category",[["","All"],...CATEGORIES.map(x=>[x,x])])}
        {choice("grade","Lead grade",[["","All"],...GRADES.map(x=>[x,x])])}
        {choice("state","State",[["","All states"],...stateOptions])}
        {choice("district","District",[["","All districts"],...districtOptions])}
        {choice("source","Enquiry source",[["","All contacts"],["contact_form","Contact Form Enquiry"],["whatsapp_chat","WhatsApp Chat Enquiry"]])}
        {locationsError&&<div className="text-xs text-red-700">Unable to load locations. <button type="button" className="underline" onClick={()=>refetchLocations()}>Retry</button></div>}
        {canCustomers&&choice("account","Customer 360 account",[["","All"],...ACCOUNT])}
        {canOrders&&choice("order","Order activity",[["","All"],["ordered","Has orders"],["never","No order till date"],["inactive","No order in last N days (incl. never)"],["recent","Ordered in last N days"]])}
        {canOrders&&<label className="text-xs font-semibold text-slate-600">Order inactivity days<Input className="mt-1 h-9" type="number" min="1" max="3650" value={f.days} onChange={e=>set("days",e.target.value)}/></label>}
        {canOrders&&choice("lastStatus","Last order status",[["","All"],...Array.from(new Set([...(data?.order_statuses||[]),...(f.lastStatus?[f.lastStatus]:[])])).map(x=>[x,orderLabel(x)])])}
        {choice("followup","Follow-up status",[["","All"],["due","Due on or before date"],["today","Due on selected date"],["overdue","Overdue"],["upcoming","Upcoming"],["none","Not scheduled"]])}
        <label className="text-xs font-semibold text-slate-600">Follow-up as of (IST)<Input className="mt-1 h-9" type="date" value={f.asOf||data?.as_of||indiaToday()} onChange={e=>set("asOf",e.target.value)}/></label>
        <label className="text-xs font-semibold text-slate-600">Min. contact attempts<Input className="mt-1 h-9" type="number" min="0" value={f.min} onChange={e=>set("min",e.target.value)} placeholder="Any"/></label>
        <label className="text-xs font-semibold text-slate-600">Max. contact attempts<Input className="mt-1 h-9" type="number" min="0" value={f.max} onChange={e=>set("max",e.target.value)} placeholder="Any"/></label>
      </div>
      <p className="text-xs text-slate-500">Dashboard totals show all accessible contacts; filters affect the table. Due contacts appear first, then overdue, upcoming and unscheduled. Order inactivity uses today in IST; cancelled orders are excluded. Status, Prefix and Name stay fixed while you scroll horizontally.</p>
    </div>
    {marketingOpen&&data?.permissions?.marketing&&<MarketingDrafts crmFilters={crmFilterParams} onReviewSend={(contact,draft)=>setChatContact({...contact,initialMarketingDraft:draft,draftKey:Date.now()})} onClose={()=>setMarketingOpen(false)}/>}
    <div className="border border-slate-200 rounded-lg bg-white overflow-hidden">
      <Table className="crm-directory-table text-xs whitespace-nowrap"><TableHeader><TableRow className="bg-slate-100">{headings.map((x,i)=><TableHead key={x} className={"font-bold whitespace-nowrap "+(i<3?"crm-pinned crm-pinned-"+i:"")}>{x}</TableHead>)}</TableRow></TableHeader><TableBody>
        {isLoading?<TableRow><TableCell colSpan={headings.length} className="text-center py-10"><Loader2 className="w-5 h-5 animate-spin inline"/></TableCell></TableRow>:isError?<TableRow><TableCell colSpan={headings.length}>Unable to load contacts: {apiError(error)} <Button variant="outline" onClick={()=>refetch()}>Retry</Button></TableCell></TableRow>:!(data?.items||[]).length?<TableRow><TableCell colSpan={headings.length} className="text-center py-8">No matching contacts. <Button variant="outline" size="sm" onClick={reset}>Clear all filters</Button></TableCell></TableRow>:data.items.map(c=><TableRow key={c.id} data-testid={"crm-row-"+c.id} className={c.do_not_contact?"crm-row-blocked bg-red-100 text-red-900":c.followup_status==="today"?"crm-row-today bg-red-50":c.followup_status==="overdue"?"crm-row-overdue bg-amber-50":""}>
          <TableCell className="crm-pinned crm-pinned-0"><ContactBadge status={c.contact_status}/>{c.do_not_contact&&<span className="block mt-1 text-[10px] leading-tight whitespace-normal font-bold text-red-800">{c.crm_state==="deleted"?"Deleted":"DO NOT CONTACT"}</span>}</TableCell>
          <TableCell className="crm-pinned crm-pinned-1"><span className="crm-pinned-text" title={c.prefix||""}>{c.prefix||"—"}</span></TableCell>
          <TableCell className="crm-pinned crm-pinned-2 font-bold"><span className="crm-pinned-text" title={c.contact_name||""}>{c.contact_name||"—"}</span></TableCell>
          <TableCell>{c.account_match_ambiguous?"Multiple matches":c.account_status_label||(c.contact_status==="Customer"?"Restricted":"—")}</TableCell>
          {["job","company_name","category","phone","alt_phone"].map(k=><TableCell key={k}>{c[k]||"—"}</TableCell>)}
          <TableCell className="whitespace-nowrap" title={c.email||""}>{String(c.email||"").trim()||<span className="text-slate-400">Not available</span>}</TableCell>
          {["location","district","state"].map(k=><TableCell key={k}>{c[k]||"—"}</TableCell>)}
          <TableCell><GradeBadge grade={c.lead_grade}/></TableCell>
          {["address","notes"].map(k=><TableCell key={k} className="max-w-[320px] truncate" title={c[k]||""}>{c[k]||"—"}</TableCell>)}
          <TableCell>{c.tags?.some(tag=>["Contact Form Enquiry","WhatsApp Chat Enquiry"].includes(tag))?<div className="flex gap-1 flex-wrap">{c.tags.filter(tag=>["Contact Form Enquiry","WhatsApp Chat Enquiry"].includes(tag)).map(tag=><button key={tag} type="button" className={"rounded px-2 py-1 font-semibold "+(tag==="WhatsApp Chat Enquiry"?"bg-emerald-100 text-emerald-900":"bg-blue-100 text-blue-900")} onClick={()=>setDetailId(c.id)}>{tag}</button>)}<span className="text-xs text-slate-500">({c.enquiry_count||0})</span></div>:orderLabel(c.source)||"—"}</TableCell>
          <TableCell>{c.contact_status==="Lead"?"—":!c.orders_visible?"Restricted":c.order_count===0?<span className="font-bold text-red-700">No order till date</span>:dateLabel(c.last_order_at)}</TableCell>
          <TableCell className="font-bold">{c.last_order_days==null?"—":c.last_order_days+" days"}</TableCell><TableCell>{c.orders_visible?c.order_count:"—"}</TableCell><TableCell>{orderLabel(c.last_order_status)||"—"}</TableCell>
          <TableCell><Button variant="ghost" size="sm" onClick={()=>setDetailId(c.id)}>{c.contact_count||0}</Button></TableCell><TableCell>{dateLabel(c.last_contact_at)}</TableCell><TableCell>{c.last_contact_outcome||"—"}</TableCell><TableCell><FollowupBadge c={c}/></TableCell>
          <TableCell><div className="flex items-center gap-1">
            {!c.do_not_contact&&<Button size="icon" variant="ghost" aria-label="Log contact or follow-up" title="Log contact or follow-up" onClick={()=>setFollowContact(c)}><CalendarClock className="w-4 h-4 text-red-700"/></Button>}
            {c.registered_customer_id&&<Link className="inline-flex items-center gap-1 font-semibold text-red-700 px-2" to={"/admin/customers/"+encodeURIComponent(c.registered_customer_id)+"/360"}>360<ExternalLink className="w-3 h-3"/></Link>}
            <Button size="icon" variant="ghost" aria-label="View contact" onClick={()=>setDetailId(c.id)}><Eye className="w-4 h-4"/></Button>{!c.do_not_contact&&<Button size="icon" variant="ghost" aria-label="Edit contact" onClick={()=>{setEditing(c);setDialog(true);}}><Pencil className="w-4 h-4"/></Button>}
            {!c.do_not_contact&&c.phone&&<a href={"tel:"+c.phone} aria-label="Call contact" className="p-2"><Phone className="w-4 h-4"/></a>}{!c.do_not_contact&&(mobile(c.phone)||mobile(c.alt_phone))&&<Button size="icon" variant="ghost" aria-label="WhatsApp chat" title="Open WhatsApp chat" className="text-emerald-700" onClick={()=>setChatContact(c)}><MessageCircle className="w-4 h-4"/></Button>}
            {data?.permissions?.marketing&&!c.do_not_contact&&(mobile(c.phone)||mobile(c.alt_phone))&&<Button variant="outline" size="sm" title="Record actual WhatsApp marketing permission for this customer" onClick={()=>setPermissionContact(c)}>Permission</Button>}
            {!c.do_not_contact&&<Button variant="ghost" size="icon" title="Not interested — no more follow-up" aria-label="Do not contact" onClick={()=>setConfirmContact({kind:"stop",contact:c})}><Ban className="w-4 h-4 text-red-700"/></Button>}
            {c.crm_state!=="deleted"&&<Button variant="ghost" size="icon" title="Delete CRM contact" aria-label="Delete CRM contact" onClick={()=>setConfirmContact({kind:"delete",contact:c})}><Trash2 className="w-4 h-4 text-red-700"/></Button>}
          </div></TableCell>
        </TableRow>)}
      </TableBody></Table>
    </div>
    <div className="flex justify-between items-center flex-wrap text-sm text-slate-600"><span>{data?.total||0} contacts · Page {data?.page||page} of {Math.max(1,data?.pages||1)}</span><div className="flex gap-2"><Button variant="outline" disabled={page<=1||isLoading} onClick={()=>setPage(p=>p-1)}>Previous</Button><Button variant="outline" disabled={page>=(data?.pages||1)||isLoading} onClick={()=>setPage(p=>p+1)}>Next</Button></div></div>
    <CustomerDialog open={dialog} onOpenChange={setDialog} editing={editing}/>
    <ImportDialog open={importOpen} onOpenChange={setImportOpen}/>
    <CustomerProfile id={detailId} onClose={()=>setDetailId(null)} onEdit={c=>{setDetailId(null);setEditing(c);setDialog(true);}} onOpenTicket={setTicketId} onChat={c=>{setDetailId(null);setChatContact(c);}}/>
    {chatContact&&<CrmWhatsAppChat key={chatContact.id+":"+(chatContact.draftKey||"chat")} contact={chatContact} initialDraft={chatContact.initialMarketingDraft} onClose={()=>setChatContact(null)}/>}
    {permissionContact&&<CustomerMarketingPermission key={permissionContact.id} contact={permissionContact} onClose={()=>setPermissionContact(null)}/>}
    <FollowupDialog contact={followContact} onClose={()=>setFollowContact(null)}/>
    <Dialog open={!!confirmContact} onOpenChange={open=>{if(!open&&!contactAction.isPending)setConfirmContact(null);}}><DialogContent className="max-w-md"><DialogHeader><DialogTitle>{confirmContact?.kind==="delete"?"Delete CRM contact?":"Mark as Do Not Contact?"}</DialogTitle></DialogHeader><p className="text-sm">{confirmContact?.contact?.contact_name} will be hidden from active contact lists, follow-ups and contact exports. Account and transaction history are retained.</p><div className="flex justify-end gap-2"><Button variant="outline" disabled={contactAction.isPending} onClick={()=>setConfirmContact(null)}>Cancel</Button><Button className={PRIMARY} disabled={contactAction.isPending} onClick={()=>contactAction.mutate()}>Confirm</Button></div></DialogContent></Dialog>
    <TicketDetailSheet id={ticketId} onClose={()=>setTicketId(null)}/>
  </div>;
}

function CustomerProfile({ id, onClose, onEdit, onOpenTicket, onChat }) {
  const { data: c } = useQuery({ queryKey: ["crm-customer", id], queryFn: async () => (await api.get(`/crm/customers/${id}`)).data, enabled: !!id });
  return (
    <Sheet open={!!id} onOpenChange={(v) => !v && onClose()}>
      <SheetContent className="w-full sm:max-w-lg overflow-y-auto" data-testid="customer-profile">
        {!c ? <div className="py-20 text-center text-slate-400"><SheetHeader><SheetTitle className="sr-only">Customer</SheetTitle></SheetHeader><Loader2 className="w-5 h-5 animate-spin inline" /></div> : (
          <>
            <SheetHeader><SheetTitle className="font-heading">{[c.prefix, c.contact_name].filter(Boolean).join(" ")}</SheetTitle></SheetHeader>
            <p className="text-sm text-slate-500">{[c.job, c.company_name, c.category].filter(Boolean).join(" · ")}</p><div className="flex gap-2 mt-2"><ContactBadge status={c.contact_status} /><GradeBadge grade={c.lead_grade} /></div><p className="text-sm mt-2">{c.phone}{c.alt_phone ? " / " + c.alt_phone : ""}</p>
            <p className="text-sm mt-1 break-all"><span className="font-medium">Email ID: </span>{String(c.email||"").trim()||"Not available"}</p>
            <div className="flex flex-wrap gap-2 mt-3">
              {c.do_not_contact?<span className="font-bold text-red-800">DO NOT CONTACT — no further follow-up</span>:<><a href={`tel:${c.phone}`}><Button size="sm" variant="outline" className="h-8"><Phone className="w-3.5 h-3.5 mr-1" />Call</Button></a>
              <Button size="sm" variant="outline" className="h-8" disabled={!mobile(c.phone)&&!mobile(c.alt_phone)} onClick={()=>onChat(c)}><MessageCircle className="w-3.5 h-3.5 mr-1" />WhatsApp</Button>
              {String(c.email||"").trim()&&<a href={`mailto:${c.email}`}><Button size="sm" variant="outline" className="h-8"><Mail className="w-3.5 h-3.5 mr-1" />Email</Button></a>}
              <Button size="sm" variant="outline" className="h-8" onClick={() => onEdit(c)}>Edit</Button></>}
            </div>
            <div className="text-sm text-slate-500 mt-3 flex gap-2"><MapPin className="w-4 h-4 flex-shrink-0" />{[c.location, c.district, c.state, c.address].filter(Boolean).join(', ')}</div>{c.notes && <p className="text-sm mt-3 whitespace-pre-wrap">{c.notes}</p>}

            {c.tags?.some(tag=>["Contact Form Enquiry","WhatsApp Chat Enquiry"].includes(tag))&&<section className="mt-5 border rounded-lg p-3 space-y-3 text-sm">
              <h4 className="font-bold text-blue-900">Website enquiries · {c.enquiry_count||0}</h4>
              {(c.contact_enquiries||[]).map(e=><article key={e.id} className="border-t pt-2">
                <p className="font-semibold">{e.subject||"General enquiry"} · {dateLabel(e.created_at)}</p>
                <p className="text-xs text-slate-500">{[e.name,e.category,e.mobile,e.email,e.location,e.district,e.state].filter(Boolean).join(" · ")}</p>
                <p className="whitespace-pre-wrap break-words mt-1">{e.message}</p>
              </article>)}
              {c.enquiry_count>100&&<p className="text-xs text-slate-500">Showing latest 100 enquiries.</p>}
            </section>}
            <div className="mt-5 border rounded-lg p-3 text-sm space-y-2">
              <h4 className="font-bold">CRM Contact History · {c.contact_count || 0} attempts</h4>
              <p>Last contact: {dateLabel(c.last_contact_at)} · {c.last_contact_outcome || "—"}</p>
              <p>Next follow-up: <FollowupBadge c={c}/></p>
              {c.registered_customer_id && <Link className="text-red-700 font-bold" to={"/admin/customers/"+encodeURIComponent(c.registered_customer_id)+"/360"}>Open Customer 360</Link>}
              {c.orders_visible && <p>{c.order_count === 0 ? "No order till date" : "Last order: "+dateLabel(c.last_order_at)+" · "+(c.last_order_days??"—")+" days"} · {c.order_count} orders</p>}
              {(c.crm_followups||[]).map(a=><div className="border-t pt-2" key={a.id}><p className="font-medium">{dateLabel(a.at)} · {a.action==="contact"?a.method+" · "+a.outcome:orderLabel(a.action)} · {a.actor}</p>{a.notes&&<p className="whitespace-pre-wrap">{a.notes}</p>}{a.next_followup_date&&<p className="text-slate-500">Follow-up: {dateLabel(a.next_followup_date)}</p>}</div>)}
              {!c.crm_followups?.length&&<p className="text-slate-500">No CRM contact history yet.</p>}
            </div>
            <div className="grid grid-cols-5 gap-2 mt-5 text-center">
              {[["Total", c.stats.total], ["Open", c.stats.open], ["Pending", c.stats.pending], ["Done", c.stats.completed], ["Overdue", c.stats.overdue]].map(([l, v]) => (
                <div key={l} className="bg-vm-bg rounded-lg py-2"><p className="font-heading font-bold text-vm-ink">{v}</p><p className="text-[10px] text-slate-500">{l}</p></div>
              ))}
            </div>

            <div className="mt-5">
              <h4 className="font-heading font-bold text-vm-ink mb-2">Ticket History</h4>
              <div className="space-y-2">
                {c.tickets.map((t) => (
                  <div key={t.id} className="flex justify-between items-center border rounded p-2 cursor-pointer hover:bg-vm-bg" onClick={() => onOpenTicket(t.id)}>
                    <div><span className="font-medium text-vm-green text-sm">{t.ticket_number}</span><p className="text-xs text-slate-500">{t.title}</p></div>
                    <StatusBadge status={t.effective_status} />
                  </div>
                ))}
                {c.tickets.length === 0 && <p className="text-sm text-slate-400">No tickets yet.</p>}
              </div>
            </div>

            <div className="mt-5">
              <h4 className="font-heading font-bold text-vm-ink mb-2">Activity Timeline</h4>
              <div className="space-y-2 border-l-2 border-vm-accent/30 pl-3">
                {c.timeline.map((a, i) => <div key={i} className="text-sm"><p className="text-vm-ink">{a.message || a.action} <span className="text-vm-green">{a.ticket_number}</span></p><p className="text-xs text-slate-400">{new Date(a.at).toLocaleString()}</p></div>)}
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function CustomerMarketingPermission({contact,onClose}) {
  const qc=useQueryClient();
  const [phone,setPhone]=useState("");
  const [evidence,setEvidence]=useState("");
  const permission=useQuery({queryKey:["marketing-permission",contact.id],queryFn:async()=>(await api.get("/admin/marketing/consent/"+encodeURIComponent(contact.id))).data,retry:false});
  const selected=permission.data?.items?.find(p=>p.phone===phone);
  const save=useMutation({mutationFn:async opted_in=>(await api.put("/admin/marketing/consent/"+encodeURIComponent(contact.id),{phone,opted_in,evidence:evidence.trim()})).data,onSuccess:()=>{qc.invalidateQueries({queryKey:["marketing-permission",contact.id]});qc.invalidateQueries({queryKey:["marketing-recipients"]});setEvidence("");toast.success("Customer permission updated");},onError:e=>toast.error(apiError(e))});
  return <Dialog open onOpenChange={v=>{if(!v&&!save.isPending)onClose();}}><DialogContent className="max-w-md"><DialogHeader><DialogTitle>WhatsApp permission</DialogTitle></DialogHeader>
    <p className="font-semibold text-sm">{[contact.prefix,contact.contact_name].filter(Boolean).join(" ")}</p>
    {permission.isLoading?<p className="text-sm">Loading…</p>:permission.isError?<p className="text-sm text-red-700">{apiError(permission.error)} <button className="underline" onClick={()=>permission.refetch()}>Retry</button></p>:!permission.data?.items?.length?<p className="text-sm">No unique valid number available for this contact.</p>:<>
      <Label>Mobile number</Label><select className="border rounded p-2 w-full text-sm" value={phone} onChange={e=>{setPhone(e.target.value);setEvidence("");}}><option value="">Select mobile number</option>{permission.data.items.map(p=><option key={p.phone} value={p.phone}>{p.phone} · {p.status==="opted_in"?"Permitted":p.status==="opted_out"?"Withdrawn":"Not recorded"}</option>)}</select>
      {selected&&<p className="text-xs text-slate-600">Current status: {selected.status==="opted_in"?"Permitted":selected.status==="opted_out"?"Withdrawn":"Not recorded"}</p>}
      <Label>Permission evidence</Label><Textarea rows={3} maxLength={500} value={evidence} onChange={e=>setEvidence(e.target.value)} placeholder="Record the customer's actual permission or withdrawal, date and source."/>
      <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" disabled={save.isPending} onClick={onClose}>Close</Button><Button variant="outline" disabled={!selected||!evidence.trim()||save.isPending||permission.isFetching} onClick={()=>save.mutate(false)}>Withdraw</Button><Button className="bg-emerald-700 text-white hover:bg-emerald-800" disabled={!selected||!evidence.trim()||save.isPending||permission.isFetching} onClick={()=>save.mutate(true)}>Record permission</Button></div>
    </>}
  </DialogContent></Dialog>;
}
