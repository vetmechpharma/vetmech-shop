import Relationships from "./Relationships";
import LoadError from "@/components/LoadError";
import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, apiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import PasswordInput from "@/components/PasswordInput";
import { passwordError } from "@/lib/customerAuth.mjs";
import { Label } from "@/components/ui/label";
import StateDistrictFields from "@/components/admin/StateDistrictFields";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Loader2, Eye, Plus, Check, X, Ban, RotateCw, KeyRound, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { CUSTOMER_CATEGORIES, CUSTOMER_STATUSES, customerStatusMeta, statusMeta, PREFIXES } from "@/lib/constants";
import { exportRows } from "@/lib/exportUtils";
import {Link,useSearchParams} from "react-router-dom";

export default function AdminCustomers() {
  const qc = useQueryClient();
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState("all");
  const [q, setQ] = useState("");
  const [params] = useSearchParams();
  const [detailId, setDetailId] = useState(params.get("customer_id") || null);
  const [addOpen, setAddOpen] = useState(false);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-customers", category, status, q],
    queryFn: async () => (await api.get("/admin/customers", { params: { category: category !== "all" ? category : undefined, status: status !== "all" ? status : undefined, q: q || undefined, limit: 100 } })).data,
  });
  const { data: pending } = useQuery({ queryKey: ["cust-pending-count"], queryFn: async () => (await api.get("/admin/customers-pending-count")).data });

  const invalidate = () => { qc.invalidateQueries({ queryKey: ["admin-customers"] }); qc.invalidateQueries({ queryKey: ["cust-pending-count"] }); qc.invalidateQueries({ queryKey: ["admin-customer"] }); };

  return (
    <div>
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <div><h1 className="font-heading text-2xl font-bold text-vm-ink">Customers</h1><p className="text-slate-500 text-sm">Registrations, approvals & accounts{pending?.count ? ` · ${pending.count} pending approval` : ""}</p></div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" asChild><Link to="/admin/pricing-settings">Registration settings</Link></Button>
          <Button variant="outline" size="sm" onClick={() => exportRows((data?.items || []).filter(c=>!c.do_not_contact).map((c) => ({ Name: c.name, Company: c.company_name, Mobile: c.mobile, Category: c.category, Status: c.status_label, Orders: c.order_count })), "vetmech-customers", "csv")}>Export CSV</Button>
          <Button size="sm" className="bg-vm-green hover:bg-vm-greenhover" onClick={() => setAddOpen(true)} data-testid="add-customer-btn"><Plus className="w-4 h-4 mr-1" /> Add Customer</Button>
        </div>
      </div>

      <Relationships />
      {/* Status tabs */}
      <div className="flex gap-2 mb-4 flex-wrap">
        {[{ value: "all", label: "All" }, ...CUSTOMER_STATUSES].map((s) => (
          <button key={s.value} onClick={() => setStatus(s.value)} data-testid={`status-tab-${s.value}`}
            className={`text-sm px-3 py-1.5 rounded-full border transition-colors ${status === s.value ? "bg-vm-green text-white border-vm-green" : "bg-white text-slate-600 border-[#E2E8F0] hover:border-vm-accent"}`}>
            {s.label}{s.value === "pending" && pending?.count ? ` (${pending.count})` : ""}
          </button>
        ))}
      </div>

      <div className="flex gap-2 mb-4">
        <Input placeholder="Search name, mobile, company, email..." value={q} onChange={(e) => setQ(e.target.value)} className="w-64" data-testid="customer-search" />
        <Select value={category} onValueChange={setCategory}><SelectTrigger className="w-48" data-testid="customer-category-filter"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">All Categories</SelectItem>{CUSTOMER_CATEGORIES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent></Select>
      </div>

      <div className="border border-[#E2E8F0] rounded-lg overflow-x-auto bg-white">
        <Table>
          <TableHeader><TableRow className="bg-vm-bg"><TableHead>Name</TableHead><TableHead>Company</TableHead><TableHead>Mobile</TableHead><TableHead>Category</TableHead><TableHead>Status</TableHead><TableHead className="text-center">Orders</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
          <TableBody>
            {isError ? <TableRow><TableCell colSpan={7}><LoadError onRetry={() => refetch()} /></TableCell></TableRow> : isLoading ? <TableRow><TableCell colSpan={7} className="text-center py-10"><Loader2 className="w-5 h-5 animate-spin inline text-slate-400" /></TableCell></TableRow>
              : (data?.items || []).length === 0 ? <TableRow><TableCell colSpan={7} className="text-center py-10 text-slate-400">No customers found.</TableCell></TableRow>
              : data.items.map((c) => {
                const sm = customerStatusMeta(c.status);
                return (
                  <TableRow key={c.id} className={c.do_not_contact?"bg-red-100":""} data-testid={`customer-row-${c.id}`}>
                    <TableCell className="font-medium text-vm-ink"><Link className="hover:text-vm-green" to={`/admin/customers/${encodeURIComponent(c.id)}/360`}>{c.prefix} {c.name}</Link></TableCell>
                    <TableCell className="text-sm">{c.company_name || "—"}</TableCell>
                    <TableCell className="text-sm">{c.mobile}{c.registration_method === "password_only" && <span className="block text-xs text-amber-800 font-semibold">Mobile unverified</span>}</TableCell>
                    <TableCell className="text-sm">{CUSTOMER_CATEGORIES.find((x) => x.value === c.category)?.label}</TableCell>
                    <TableCell><span className={`text-xs px-2 py-0.5 rounded ${sm.color}`}>{sm.label}</span>{c.do_not_contact&&<span className="ml-2 text-xs text-red-800 font-bold">DO NOT CONTACT</span>}</TableCell>
                    <TableCell className="text-center">{c.order_count}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {c.status === "pending" && <StatusBtn cid={c.id} action="approve" invalidate={invalidate} icon={Check} cls="text-green-600" title={c.registration_method === "password_only" ? "Approve unverified registration after reviewing customer details" : "Approve"} />}
                      {c.status === "pending" && <StatusBtn cid={c.id} action="reject" invalidate={invalidate} icon={X} cls="text-red-500" title="Reject" />}
                      {c.status === "active" && <StatusBtn cid={c.id} action="suspend" invalidate={invalidate} icon={Ban} cls="text-amber-600" title="Suspend" />}
                      {(c.status === "suspended" || c.status === "rejected") && <StatusBtn cid={c.id} action="reactivate" invalidate={invalidate} icon={RotateCw} cls="text-green-600" title="Reactivate" />}
                      <Button variant="ghost" size="icon" onClick={() => setDetailId(c.id)} aria-label={`View ${c.name}`} data-testid={`view-customer-${c.id}`}><Eye className="w-4 h-4" /></Button>
                      <Button variant="outline" size="sm" asChild><Link to={`/admin/customers/${encodeURIComponent(c.id)}/360`} data-testid={`customer-360-${c.id}`}>360 view</Link></Button>
                      <Button variant="outline" size="sm" asChild><Link to={`/admin/ledger?customer_id=${encodeURIComponent(c.id)}`} data-testid={`ledger-link-${c.id}`}>Ledger</Link></Button>
                      <DeleteCustomerAction customer={c} onDeleted={invalidate} />
                    </TableCell>
                  </TableRow>
                );
              })}
          </TableBody>
        </Table>
      </div>

      <Sheet open={!!detailId} onOpenChange={(v) => !v && setDetailId(null)}>
        <SheetContent className="w-full sm:max-w-lg overflow-y-auto"><CustomerDetail id={detailId} onChange={invalidate} onClose={() => setDetailId(null)} /></SheetContent>
      </Sheet>
      <AddCustomerDialog open={addOpen} onOpenChange={setAddOpen} onCreated={invalidate} />
    </div>
  );
}

function StatusBtn({ cid, action, invalidate, icon: Icon, cls, title }) {
  const m = useMutation({
    mutationFn: async () => (await api.post(`/admin/customers/${cid}/${action}`)).data,
    onSuccess: () => { invalidate(); toast.success(`Customer ${action}d`); },
    onError: (e) => toast.error(apiError(e)),
  });
  return <Button variant="ghost" size="icon" className={cls} title={title} onClick={() => m.mutate()} disabled={m.isPending} data-testid={`cust-${action}-${cid}`}><Icon className="w-4 h-4" /></Button>;
}

function DeleteCustomerAction({ customer, onDeleted, testid }) {
  const [open, setOpen] = useState(false);
  const remove = useMutation({
    mutationFn: async () => (await api.delete(`/admin/customers/${customer.id}`)).data,
    onSuccess: () => { setOpen(false); onDeleted(); toast.success("Customer moved to Deleted"); },
    onError: (e) => toast.error(apiError(e)),
  });
  if (customer.status === "deleted") return null;
  return <AlertDialog open={open} onOpenChange={setOpen}>
    <AlertDialogTrigger asChild><Button variant="ghost" size="sm" className="text-red-600 hover:bg-red-50 hover:text-red-700"
      aria-label={`Delete ${customer.name}`} data-testid={testid || `delete-customer-${customer.id}`}><Trash2 className="w-4 h-4" /> Delete</Button></AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader><AlertDialogTitle>Delete {customer.name}?</AlertDialogTitle>
        <AlertDialogDescription><span className="block mb-3 font-medium text-slate-700">{customer.prefix} {customer.name} · {customer.mobile}</span>
          This customer will be moved to the Deleted tab and will no longer be able to sign in. Existing orders and order history will be kept.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter><AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
        <AlertDialogAction className="bg-red-600 hover:bg-red-700" disabled={remove.isPending} data-testid={`confirm-delete-customer-${customer.id}`}
          onClick={(event) => { event.preventDefault(); remove.mutate(); }}>{remove.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />} Delete customer</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}

function CustomerDetail({ id, onChange, onClose }) {
  const qc = useQueryClient();
  const { data: c } = useQuery({ queryKey: ["admin-customer", id], queryFn: async () => (await api.get(`/admin/customers/${id}`)).data, enabled: !!id });
  const [pwd, setPwd] = useState("");
  const [pwdOpen, setPwdOpen] = useState(false);

  const changeCat = useMutation({
    mutationFn: async (category) => (await api.post(`/admin/customers/${id}/change-category`, { category })).data,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin-customer", id] }); onChange(); toast.success("Category updated"); },
    onError: (e) => toast.error(apiError(e)),
  });
  const resetPwd = useMutation({
    mutationFn: async () => (await api.post(`/admin/customers/${id}/reset-password`, { password: pwd })).data,
    onSuccess: () => { setPwd(""); setPwdOpen(false); qc.invalidateQueries({ queryKey: ["admin-customer", id] }); onChange(); toast.success("Password reset"); },
    onError: (e) => toast.error(apiError(e)),
  });

  if (!c) return <div className="py-20 text-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin inline" /></div>;
  const sm = customerStatusMeta(c.status);
  return (
    <>
      <SheetHeader><SheetTitle className="font-heading flex items-center gap-2">{c.prefix} {c.name}<span className={`text-xs px-2 py-0.5 rounded ${sm.color}`}>{sm.label}</span></SheetTitle></SheetHeader>
      <div className="mt-4 space-y-4 text-sm">
        <div className="bg-vm-bg rounded-lg p-3">
          <p>{c.company_name}</p>
          <p className="text-slate-500">{c.mobile}{c.email ? ` · ${c.email}` : ""}</p>
          <p className="text-slate-500 mt-1">{c.address}{c.district ? `, ${c.district}` : ""}{c.state ? `, ${c.state}` : ""}{c.pincode ? ` - ${c.pincode}` : ""}</p>
        </div>
        {c.has_password === false && <p className="bg-amber-50 text-amber-800 border border-amber-200 rounded-lg p-3">This customer needs a password to sign in. Use Reset Password to set one.</p>}
        <Button variant="outline" asChild><Link to={`/admin/ledger?customer_id=${encodeURIComponent(c.id)}`}>View ledger & opening balance</Link></Button>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label className="text-xs">Customer Category</Label>
            <Select value={c.category} onValueChange={(v) => changeCat.mutate(v)}><SelectTrigger className="mt-1" data-testid="detail-change-category"><SelectValue /></SelectTrigger>
              <SelectContent>{CUSTOMER_CATEGORIES.map((x) => <SelectItem key={x.value} value={x.value}>{x.label}</SelectItem>)}</SelectContent></Select>
          </div>
          <div className="flex items-end gap-2">
            <Dialog open={pwdOpen} onOpenChange={setPwdOpen}>
              <Button variant="outline" size="sm" onClick={() => setPwdOpen(true)} data-testid="detail-reset-pw"><KeyRound className="w-4 h-4 mr-1" /> Reset Password</Button>
              <DialogContent className="max-w-sm"><DialogHeader><DialogTitle>Set new password</DialogTitle></DialogHeader>
                <PasswordInput aria-label="New customer password" autoComplete="new-password" value={pwd} onChange={(e) => setPwd(e.target.value)} placeholder="At least 8 characters" data-testid="detail-pw-input" />
                <p className="text-sm text-slate-500">Use at least 8 characters. Share the new password securely with the customer.</p>
                <DialogFooter><Button className="bg-vm-green hover:bg-vm-greenhover" onClick={() => resetPwd.mutate()} disabled={resetPwd.isPending || !!passwordError(pwd)} data-testid="detail-pw-save">Save</Button></DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        <div className="flex gap-2 flex-wrap">
          {c.status === "pending" && <StatusBtnWide cid={id} action="approve" onChange={onChange} label="Approve" cls="bg-vm-green hover:bg-vm-greenhover text-white" />}
          {c.status === "pending" && <StatusBtnWide cid={id} action="reject" onChange={onChange} label="Reject" cls="border border-red-300 text-red-600" />}
          {c.status === "active" && <StatusBtnWide cid={id} action="suspend" onChange={onChange} label="Suspend" cls="border border-amber-300 text-amber-700" />}
          {(c.status === "suspended" || c.status === "rejected") && <StatusBtnWide cid={id} action="reactivate" onChange={onChange} label="Reactivate" cls="bg-vm-green hover:bg-vm-greenhover text-white" />}
          <DeleteCustomerAction customer={c} testid="detail-delete" onDeleted={() => { onChange(); onClose(); }} />
        </div>

        {c.frequent_products?.length > 0 && (
          <div><p className="font-medium text-vm-ink mb-1">Frequently Ordered</p>{c.frequent_products.map((p, i) => <div key={i} className="flex justify-between text-slate-600 border-b border-slate-50 py-1"><span>{p.name}</span><span>{p.qty}</span></div>)}</div>
        )}
        <div>
          <p className="font-medium text-vm-ink mb-1">Order History ({c.orders?.length || 0})</p>
          {(c.orders || []).map((o) => (
            <div key={o.id} className="flex justify-between items-center border border-[#E2E8F0] rounded p-2 mb-2">
              <div><span className="font-medium text-vm-green">{o.order_number}</span><br /><span className="text-xs text-slate-400">{new Date(o.created_at).toLocaleDateString()} · {o.total_qty} qty</span></div>
              <span className={`text-xs px-2 py-0.5 rounded ${statusMeta(o.status).color}`}>{statusMeta(o.status).label}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function StatusBtnWide({ cid, action, onChange, label, cls }) {
  const m = useMutation({
    mutationFn: async () => (await api.post(`/admin/customers/${cid}/${action}`)).data,
    onSuccess: () => { onChange(); toast.success(`Customer ${action}d`); },
    onError: (e) => toast.error(apiError(e)),
  });
  return <Button size="sm" className={cls} onClick={() => m.mutate()} disabled={m.isPending} data-testid={`detail-${action}`}>{label}</Button>;
}

const emptyC = { prefix: "Dr.", name: "", mobile: "", whatsapp: "", email: "", company_name: "", address: "", pincode: "", district: "", state: "", category: "doctor", status: "active", password: "" };
function AddCustomerDialog({ open, onOpenChange, onCreated }) {
  const [form, setForm] = useState(emptyC);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const create = useMutation({
    mutationFn: async () => (await api.post("/admin/customers", form)).data,
    onSuccess: () => { onCreated(); onOpenChange(false); setForm(emptyC); toast.success("Customer created"); },
    onError: (e) => toast.error(apiError(e)),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader><DialogTitle className="font-heading">Add Customer</DialogTitle></DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div><Label className="text-xs">Prefix</Label><Select value={form.prefix} onValueChange={(v) => set("prefix", v)}><SelectTrigger className="mt-1"><SelectValue /></SelectTrigger><SelectContent>{PREFIXES.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent></Select></div>
          <div><Label className="text-xs">Name *</Label><Input value={form.name} onChange={(e) => set("name", e.target.value)} className="mt-1" data-testid="add-name" /></div>
          <div><Label className="text-xs">Mobile *</Label><Input value={form.mobile} onChange={(e) => set("mobile", e.target.value.replace(/\D/g, ""))} maxLength={10} className="mt-1" data-testid="add-mobile" /></div>
          <div><Label className="text-xs">WhatsApp</Label><Input value={form.whatsapp} onChange={(e) => set("whatsapp", e.target.value.replace(/\D/g, ""))} maxLength={10} className="mt-1" /></div>
          <div><Label className="text-xs">Email</Label><Input value={form.email} onChange={(e) => set("email", e.target.value)} className="mt-1" /></div>
          <div><Label className="text-xs">Company</Label><Input value={form.company_name} onChange={(e) => set("company_name", e.target.value)} className="mt-1" /></div>
          <div className="col-span-2"><Label className="text-xs">Address</Label><Textarea value={form.address} onChange={(e) => set("address", e.target.value)} className="mt-1" /></div>
          <div><Label className="text-xs">Pincode</Label><Input value={form.pincode} onChange={(e) => set("pincode", e.target.value.replace(/\D/g, ""))} maxLength={6} className="mt-1" /></div>
          <StateDistrictFields idPrefix="add-customer" state={form.state} district={form.district}
            onChange={(state, district) => setForm(f => ({ ...f, state, district }))} />
          <div><Label className="text-xs">Category</Label><Select value={form.category} onValueChange={(v) => set("category", v)}><SelectTrigger className="mt-1" data-testid="add-category"><SelectValue /></SelectTrigger><SelectContent>{CUSTOMER_CATEGORIES.map((x) => <SelectItem key={x.value} value={x.value}>{x.label}</SelectItem>)}</SelectContent></Select></div>
          <div><Label className="text-xs">Status</Label><Select value={form.status} onValueChange={(v) => set("status", v)}><SelectTrigger className="mt-1" data-testid="add-status"><SelectValue /></SelectTrigger><SelectContent>{CUSTOMER_STATUSES.filter((s) => s.value !== "deleted").map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent></Select></div>
          <div className="col-span-2 space-y-2"><Label className="text-xs">Password *</Label><PasswordInput autoComplete="new-password" value={form.password} onChange={(e) => set("password", e.target.value)} placeholder="At least 8 characters" /></div>
        </div>
        <DialogFooter><Button className="bg-vm-green hover:bg-vm-greenhover" onClick={() => create.mutate()} disabled={create.isPending || !!passwordError(form.password) || !form.name.trim() || form.mobile.length !== 10} data-testid="add-customer-save">{create.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />} Create</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
