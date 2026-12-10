import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, apiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import TicketDetailSheet from "@/components/admin/support/TicketDetailSheet";
import { StatusBadge } from "@/components/admin/support/TicketBadges";
import { toast } from "sonner";
import { Loader2, Plus, Eye, Phone, MessageCircle, Mail, MapPin, Search, Download, Upload, Pencil } from "lucide-react";

const CATEGORIES = ["Doctor", "Clinic", "Medical", "LI", "Farmer", "Distributor", "Others"];
const GRADES = ["Bulk Buyer", "New", "Bargainer", "High Priority Customer"];
const PREFIXES = ["Dr.", "Mr.", "Mrs.", "Ms.", "Prof."];
const JOBS = ["VAS", "Private Practitioner", "Clinic", "Agency", "Medical", "LI", "Farmer", "Distributor", "Others"];
const FIELDS = [
  ["prefix", "Prefix"], ["contact_name", "Name"], ["job", "Job / Designation"],
  ["company_name", "Clinic / Agency / Medical Name"], ["category", "Category"],
  ["phone", "Phone Number"], ["alt_phone", "Additional Phone Number"],
  ["location", "Location"], ["district", "District"], ["state", "State"],
  ["lead_grade", "Lead Grade"], ["email", "Email"], ["notes", "Notes"],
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
          {input("district", "District")}
          {input("state", "State")}
          {input("email", "Email (optional)", "email")}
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
  ws["!cols"] = FIELDS.map(([key]) => ({ wch: key.includes("phone") ? 23 : 25 }));
  XLSX.utils.book_append_sheet(wb, ws, "CRM Contacts");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ["Instructions"], ["Name and Phone Number are required. Use Indian mobile numbers."],
    ["Category", ...CATEGORIES], ["Lead Grade", ...GRADES],
    ["Duplicate mobile numbers are skipped; existing contacts are not overwritten."],
    ["Customer / Lead status is assigned automatically."],
  ]), "Instructions");
  XLSX.writeFile(wb, "VETMECH-CRM-Import-Template.xlsx");
}

function ImportDialog({ open, onOpenChange }) {
  const [rows, setRows] = useState([]);
  const [result, setResult] = useState(null);
  const [reading, setReading] = useState(false);
  const [filename, setFilename] = useState("");
  const qc = useQueryClient();
  React.useEffect(() => { if (!open) { setRows([]); setResult(null); setFilename(""); } }, [open]);
  const readFile = async file => {
    if (!file) return;
    setRows([]); setResult(null); setFilename(file.name); setReading(true);
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error("File must be 5 MB or smaller");
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const grid = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "", raw: false });
      const normalize = v => String(v).toLowerCase().trim().replace(/[^a-z0-9]/g, "");
      const aliases = { name: "contact_name", contactperson: "contact_name", mobile: "phone", mobilenumber: "phone", phone: "phone", alternatephone: "alt_phone", addphone: "alt_phone", job: "job", companyname: "company_name" };
      const mapping = (grid[0] || []).map(h => {
        const key = normalize(h);
        return aliases[key] || FIELDS.find(([k, label]) => [normalize(k), normalize(label)].includes(key))?.[0];
      });
      if (!mapping.includes("contact_name") || !mapping.includes("phone")) throw new Error("Name and Phone Number columns are required. Use the template.");
      const parsed = grid.slice(1).filter(row => row.some(v => String(v).trim())).map(row =>
        Object.fromEntries(mapping.flatMap((key, i) => key ? [[key, String(row[i] || "").trim()]] : [])));
      if (!parsed.length || parsed.length > 1000) throw new Error("Upload 1–1000 contact rows at a time");
      for (const row of parsed) {
        for (const [key, options] of [["category", CATEGORIES], ["lead_grade", GRADES]]) {
          if (row[key]) row[key] = options.find(v => v.toLowerCase() === row[key].toLowerCase()) || row[key];
        }
      }
      setRows(parsed);
    } catch (e) { toast.error(e.message || "Cannot read Excel file"); }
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
      <p className="text-sm text-slate-600">Use the template, then upload an Excel or CSV file. Existing CRM contacts are not overwritten.</p>
      <Button variant="outline" onClick={() => downloadTemplate().catch(() => toast.error("Template download failed"))}><Download className="w-4 h-4 mr-2" />Download Template</Button>
      <Input type="file" accept=".xlsx,.xls,.csv" disabled={upload.isPending || reading} onChange={e => { readFile(e.target.files?.[0]); e.target.value = ""; }} />
      {reading && <p className="text-sm">Reading workbook…</p>}
      {rows.length > 0 && <div><p className="font-semibold mb-2">{filename} · {rows.length} contacts ready for validation</p>
        <div className="overflow-x-auto"><Table><TableHeader><TableRow>{["Name", "Phone", "Category", "Grade"].map(h => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader><TableBody>{rows.slice(0, 5).map((r, i) => <TableRow key={i}><TableCell>{r.contact_name}</TableCell><TableCell>{r.phone}</TableCell><TableCell>{r.category || "Others"}</TableCell><TableCell>{r.lead_grade || "New"}</TableCell></TableRow>)}</TableBody></Table></div>
        {!result && <Button className={PRIMARY + " mt-3"} disabled={upload.isPending} onClick={() => upload.mutate()}>{upload.isPending ? "Importing…" : "Import " + rows.length + " Contacts"}</Button>}
      </div>}
      {result && <div className="border rounded-lg p-3 text-sm space-y-2">
        <p className="font-bold">Import Summary</p><p>{result.imported} imported ({result.customers} customers, {result.leads} leads) · {result.duplicates} duplicates skipped · {result.invalid} invalid</p>
        {result.errors?.length > 0 && <div className="max-h-52 overflow-auto">{result.errors.map((e, i) => <p key={i} className="py-1 border-t">Data row {e.row - 1}: {e.reason}</p>)}</div>}
      </div>}
    </DialogContent>
  </Dialog>;
}

export default function CrmCustomers() {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [grade, setGrade] = useState("");
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [detailId, setDetailId] = useState(null);
  const [ticketId, setTicketId] = useState(null);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["crm-customers", q, status, category, grade, page],
    queryFn: async () => (await api.get("/crm/customers", { params: { q: q || undefined, contact_status: status || undefined, category: category || undefined, lead_grade: grade || undefined, page, limit: 50 } })).data,
    staleTime: 0, refetchOnWindowFocus: "always", refetchInterval: 30000,
  });
  const filter = setter => value => { setter(value); setPage(1); };
  const counts = data?.counts || {};
  return <div className="space-y-5">
    <div className="flex items-center justify-between flex-wrap gap-3">
      <div><h1 className="font-heading text-2xl font-bold text-vm-ink">CRM Contacts</h1><p className="text-slate-500 text-sm">Simple contact directory · Customers and Leads</p></div>
      <div className="flex gap-2 flex-wrap">
        <Button variant="outline" onClick={() => setImportOpen(true)}><Upload className="w-4 h-4 mr-2" />Import Excel</Button>
        <Button className={PRIMARY} onClick={() => { setEditing(null); setDialog(true); }} data-testid="add-customer"><Plus className="w-4 h-4 mr-2" />Add Contact</Button>
      </div>
    </div>
    <div className="grid grid-cols-3 gap-2 sm:gap-4">
      {[["All Contacts", "", (counts.Customer || 0) + (counts.Lead || 0)], ["Customers", "Customer", counts.Customer || 0], ["Leads", "Lead", counts.Lead || 0]].map(([label, value, count]) =>
        <button type="button" key={label} onClick={() => filter(setStatus)(value)} className={"text-left border rounded-lg p-3 sm:p-4 bg-white " + (status === value ? "border-red-600 ring-1 ring-red-600" : "border-slate-200")}>
          <span className="text-xs sm:text-sm font-semibold text-slate-600">{label}</span><span className="block text-xl sm:text-3xl font-bold mt-1 text-slate-900">{isLoading ? "—" : count}</span>
        </button>)}
    </div>
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      <div className="relative"><Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><Input className="pl-9" placeholder="Search name, mobile, location…" value={q} onChange={e => filter(setQ)(e.target.value)} data-testid="crm-search" /></div>
      <Choice value={status} onChange={filter(setStatus)} options={["Customer", "Lead"]} placeholder="All statuses" />
      <Choice value={category} onChange={filter(setCategory)} options={CATEGORIES} placeholder="All categories" />
      <Choice value={grade} onChange={filter(setGrade)} options={GRADES} placeholder="All grades" />
    </div>
    <div className="border border-slate-200 rounded-lg overflow-x-auto bg-white">
      <Table><TableHeader><TableRow className="bg-slate-100">
        {["Status", "Name", "Job / Organisation", "Category", "Phone / Additional", "Location / District / State", "Lead Grade", "Actions"].map(h => <TableHead className="font-bold whitespace-nowrap" key={h}>{h}</TableHead>)}
      </TableRow></TableHeader><TableBody>
        {isLoading ? <TableRow><TableCell colSpan={8} className="text-center py-10"><Loader2 className="w-5 h-5 animate-spin inline" /></TableCell></TableRow>
          : isError ? <TableRow><TableCell colSpan={8} className="text-center py-8">Unable to load contacts. <Button variant="outline" onClick={() => refetch()}>Retry</Button></TableCell></TableRow>
          : !(data?.items || []).length ? <TableRow><TableCell colSpan={8} className="text-center py-8 text-slate-500">No matching contacts</TableCell></TableRow>
          : data.items.map(c => <TableRow key={c.id} data-testid={"crm-row-" + c.id}>
            <TableCell><ContactBadge status={c.contact_status} /></TableCell>
            <TableCell className="font-bold min-w-[135px]">{[c.prefix, c.contact_name].filter(Boolean).join(" ")}{c.source === "whatsapp" && <span className="block text-xs text-emerald-700">WhatsApp</span>}</TableCell>
            <TableCell className="min-w-[125px]">{c.job || "—"}{c.company_name && <div className="text-xs text-slate-500">{c.company_name}</div>}</TableCell>
            <TableCell>{c.category || "Others"}</TableCell>
            <TableCell className="whitespace-nowrap font-medium">{c.phone || "—"}{c.alt_phone && <div className="text-xs text-slate-500">{c.alt_phone}</div>}</TableCell>
            <TableCell className="min-w-[130px]">{[c.location, c.district, c.state].filter(Boolean).join(", ") || "—"}</TableCell>
            <TableCell><GradeBadge grade={c.lead_grade} /></TableCell>
            <TableCell><div className="flex items-center gap-1">
              <Button size="icon" variant="ghost" aria-label="View contact" onClick={() => setDetailId(c.id)}><Eye className="w-4 h-4" /></Button>
              <Button size="icon" variant="ghost" aria-label="Edit contact" onClick={() => { setEditing(c); setDialog(true); }}><Pencil className="w-4 h-4" /></Button>
              {c.phone && <a href={"tel:" + c.phone} aria-label="Call contact" className="p-2 text-slate-600"><Phone className="w-4 h-4" /></a>}
              {mobile(c.phone) && <a href={"https://wa.me/91" + mobile(c.phone)} target="_blank" rel="noreferrer" aria-label="WhatsApp contact" className="p-2 text-emerald-700"><MessageCircle className="w-4 h-4" /></a>}
            </div></TableCell>
          </TableRow>)}
      </TableBody></Table>
    </div>
    <div className="flex items-center justify-between flex-wrap gap-2 text-sm text-slate-600">
      <span>{data?.total || 0} contacts · Page {data?.page || page} of {Math.max(1, data?.pages || 1)}</span>
      <div className="flex gap-2"><Button variant="outline" disabled={page <= 1 || isLoading} onClick={() => setPage(p => p - 1)}>Previous</Button><Button variant="outline" disabled={page >= (data?.pages || 1) || isLoading} onClick={() => setPage(p => p + 1)}>Next</Button></div>
    </div>
    <CustomerDialog open={dialog} onOpenChange={setDialog} editing={editing} />
    <ImportDialog open={importOpen} onOpenChange={setImportOpen} />
    <CustomerProfile id={detailId} onClose={() => setDetailId(null)} onEdit={c => { setDetailId(null); setEditing(c); setDialog(true); }} onOpenTicket={setTicketId} />
    <TicketDetailSheet id={ticketId} onClose={() => setTicketId(null)} />
  </div>;
}

function CustomerProfile({ id, onClose, onEdit, onOpenTicket }) {
  const { data: c } = useQuery({ queryKey: ["crm-customer", id], queryFn: async () => (await api.get(`/crm/customers/${id}`)).data, enabled: !!id });
  return (
    <Sheet open={!!id} onOpenChange={(v) => !v && onClose()}>
      <SheetContent className="w-full sm:max-w-lg overflow-y-auto" data-testid="customer-profile">
        {!c ? <div className="py-20 text-center text-slate-400"><SheetHeader><SheetTitle className="sr-only">Customer</SheetTitle></SheetHeader><Loader2 className="w-5 h-5 animate-spin inline" /></div> : (
          <>
            <SheetHeader><SheetTitle className="font-heading">{[c.prefix, c.contact_name].filter(Boolean).join(" ")}</SheetTitle></SheetHeader>
            <p className="text-sm text-slate-500">{[c.job, c.company_name, c.category].filter(Boolean).join(" · ")}</p><div className="flex gap-2 mt-2"><ContactBadge status={c.contact_status} /><GradeBadge grade={c.lead_grade} /></div><p className="text-sm mt-2">{c.phone}{c.alt_phone ? " / " + c.alt_phone : ""}</p>
            <div className="flex flex-wrap gap-2 mt-3">
              <a href={`tel:${c.phone}`}><Button size="sm" variant="outline" className="h-8"><Phone className="w-3.5 h-3.5 mr-1" />Call</Button></a>
              <a href={mobile(c.phone) ? `https://wa.me/91${mobile(c.phone)}` : undefined} target="_blank" rel="noreferrer"><Button size="sm" variant="outline" className="h-8"><MessageCircle className="w-3.5 h-3.5 mr-1" />WhatsApp</Button></a>
              <a href={`mailto:${c.email}`}><Button size="sm" variant="outline" className="h-8"><Mail className="w-3.5 h-3.5 mr-1" />Email</Button></a>
              <Button size="sm" variant="outline" className="h-8" onClick={() => onEdit(c)}>Edit</Button>
            </div>
            <div className="text-sm text-slate-500 mt-3 flex gap-2"><MapPin className="w-4 h-4 flex-shrink-0" />{[c.location, c.district, c.state, c.address].filter(Boolean).join(', ')}</div>{c.notes && <p className="text-sm mt-3 whitespace-pre-wrap">{c.notes}</p>}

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
