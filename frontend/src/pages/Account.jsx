import { useCustomerAuthLinks } from "@/hooks/useCustomerAuthLinks";
import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api, mediaUrl } from "@/lib/api";
import { safeReturnPath } from "@/lib/customerAuth.mjs";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import SEO from "@/components/SEO";
import LedgerView from "@/components/ledger/LedgerView";
import PendingOrderItems from "@/components/public/PendingOrderItems";
import {ledgerDate,ledgerMoney} from "@/lib/ledger.mjs";
import AuthDialog from "@/components/public/AuthDialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { statusMeta, CUSTOMER_CATEGORIES } from "@/lib/constants";
import { User, Package, RotateCcw, LogOut, MapPin, ShoppingCart, Wallet } from "lucide-react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

export default function Account() {
  const { registerLink } = useCustomerAuthLinks();
  const { customer, loading, logout } = useAuth();
  const { state, search } = useLocation();
  const [authOpen, setAuthOpen] = useState(!!state?.showLogin || !!new URLSearchParams(search).get("redirect"));
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const redirect = params.get("redirect") ? safeReturnPath(params.get("redirect")) : null;

  useEffect(() => { if (customer && redirect) navigate(redirect, { replace: true }); }, [customer, redirect, navigate]);

  if (loading) return <div className="vm-container py-20 text-center text-slate-400">Loading...</div>;

  if (!customer) {
    return (
      <div className="min-h-[70vh] grid lg:grid-cols-2">
        <SEO noindex title="My Account" />
        <div className="relative hidden lg:block bg-vm-ink overflow-hidden">
          <img src="https://images.unsplash.com/photo-1732690233982-1d4567384ea1?crop=entropy&cs=srgb&fm=jpg&q=85&w=1200" alt="Laboratory" className="absolute inset-0 w-full h-full object-cover opacity-30" />
          <div className="absolute inset-0 bg-gradient-to-t from-vm-ink via-vm-ink/70 to-vm-ink/30" />
          <div className="relative h-full flex flex-col justify-end p-12 text-white">
            <div className="w-12 h-12 rounded-xl bg-vm-green grid place-items-center font-heading font-extrabold text-xl mb-5">V</div>
            <h2 className="font-heading text-4xl font-bold leading-tight">Your B2B pricing,<br />in one login.</h2>
            <p className="mt-4 text-slate-200 text-lg max-w-md">Access your special rates, quantity offers, order history and one-tap reorder in your VETMECH partner account.</p>
          </div>
        </div>
        <div className="flex items-center justify-center p-8 md:p-14">
          <div className="w-full max-w-sm text-center">
            <User className="w-12 h-12 mx-auto text-vm-green mb-4" />
            <h1 className="font-heading text-3xl font-bold text-vm-ink">Welcome back</h1>
            <p className="text-slate-500 mt-2 text-lg">Sign in with your mobile number and password to view your pricing and orders.</p>
            <Button size="lg" className="mt-6 w-full bg-vm-green hover:bg-vm-greenhover" onClick={() => setAuthOpen(true)} data-testid="account-login-btn">Login</Button>
            <p className="text-sm text-slate-500 mt-4">New customer? <Link to={registerLink} className="text-vm-green font-semibold hover:underline">Create an account</Link></p>
          </div>
        </div>
        <AuthDialog initialMobile={state?.mobile || ""} notice={state?.registrationMessage} open={authOpen} onOpenChange={setAuthOpen} onLoggedIn={() => {}} />
      </div>
    );
  }

  return <Dashboard customer={customer} logout={logout} />;
}

function Dashboard({ customer, logout }) {
  const navigate = useNavigate();
  const { replaceCart, addItem } = useCart();
  const [reorderData, setReorderData] = useState(null);
  const { data: orders, isError, refetch } = useQuery({ queryKey: ["my-orders", customer.id], queryFn: async () => (await api.get("/orders/mine")).data });
  const lastOrder = orders?.[0];

  const doReorder = async (orderId, editMode) => {
    try {
      const { data } = await api.post(`/orders/${orderId}/reorder`);
      if (editMode) {
        setReorderData(data.items);
      } else {
        replaceCart(data.items);
        toast.success(data.skipped ? "Available packs added. Out-of-stock packs were skipped." : "Previous order added to cart");
        navigate("/cart");
      }
    } catch { toast.error("Could not reorder"); }
  };

  return (
    <div className="vm-container py-10">
      <SEO noindex title="My Account" />
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-heading text-3xl font-bold text-vm-ink tracking-tight">Welcome, {customer.name}</h1>
          <p className="text-slate-500 mt-1">{customer.company_name} · {CUSTOMER_CATEGORIES.find((c) => c.value === customer.category)?.label}</p>
          {customer.status === "pending" && (
            <p className="mt-2 inline-block text-xs px-3 py-1 rounded bg-amber-100 text-amber-700" data-testid="account-pending-banner">Account pending approval — your special pricing unlocks once an admin approves your account.</p>
          )}
        </div>
        <Button variant="outline" onClick={logout} data-testid="logout-btn"><LogOut className="w-4 h-4 mr-2" /> Logout</Button>
      </div>

      {/* One-click reorder */}
      {lastOrder && (
        <div className="mt-6 border border-vm-accent/40 bg-vm-bg rounded-lg p-5">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <p className="text-xs uppercase tracking-widest text-vm-accent font-semibold">Last Order · {lastOrder.order_number}</p>
              <p className="text-sm text-slate-600 mt-1">{lastOrder.items.map((l) => `${l.product_name} (${l.qty})`).join(", ")}</p>
            </div>
            <div className="flex gap-2">
              <Button className="bg-vm-green hover:bg-vm-greenhover" onClick={() => doReorder(lastOrder.id, false)} data-testid="reorder-btn"><RotateCcw className="w-4 h-4 mr-2" /> Reorder</Button>
              <Button variant="outline" className="border-vm-green text-vm-green" onClick={() => doReorder(lastOrder.id, true)} data-testid="edit-reorder-btn">Edit & Reorder</Button>
            </div>
          </div>
        </div>
      )}

      <Tabs defaultValue="orders" className="mt-8">
        <TabsList className="flex h-auto w-fit max-w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="orders" data-testid="tab-orders"><Package className="w-4 h-4 mr-1" /> My Orders</TabsTrigger>
          <TabsTrigger value="ledger" data-testid="tab-ledger"><Wallet className="w-4 h-4 mr-1" /> My Ledger</TabsTrigger>
          <TabsTrigger value="missed" data-testid="tab-missed">Missed items</TabsTrigger>
          <TabsTrigger value="profile" data-testid="tab-profile"><User className="w-4 h-4 mr-1" /> Profile</TabsTrigger>
          <TabsTrigger value="addresses" data-testid="tab-addresses"><MapPin className="w-4 h-4 mr-1" /> Addresses</TabsTrigger>
        </TabsList>

        <TabsContent value="orders" className="mt-4 space-y-4">
          {isError ? <p role="alert" className="py-6 text-slate-600">Could not load your orders. <button onClick={() => refetch()} className="text-vm-green underline">Try again</button></p> : orders?.length ? orders.map((o) => (
            <div key={o.id} className="border border-[#E2E8F0] rounded-lg p-4" data-testid={`order-${o.order_number}`}>
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <span className="font-heading font-bold text-vm-green">{o.order_number}</span>
                  <span className="text-xs text-slate-400 ml-3">{new Date(o.created_at).toLocaleDateString()}</span>
                </div>
                <span className={`text-xs font-semibold px-3 py-1 rounded ${statusMeta(o.status).color}`}>{statusMeta(o.status).label}</span>
              </div>
              <div className="mt-3 space-y-1">
                {o.items.map((l) => (
                  <div key={l.variant_id} className="flex justify-between text-sm text-slate-600 gap-3 border-b border-dashed border-[#EEF2F0] last:border-0 py-1.5" data-testid={`order-line-${l.variant_id}`}>
                    <span className="flex-1">
                      <span className="text-vm-ink font-medium">{l.product_name}</span> — {l.pack_size} {l.unit}
                      {l.scheme_label && <span className="ml-1.5 text-[11px] font-bold text-green-700 bg-green-100 border border-green-200 px-1.5 py-0.5 rounded-full">{l.scheme_label}</span>}
                    </span>
                    <span className="text-right whitespace-nowrap">
                      {l.mrp != null && l.unit_price != null && l.mrp > l.unit_price && <span className="text-slate-400 line-through mr-1.5 text-xs">₹{l.mrp}</span>}
                      {l.unit_price != null && <span className="text-vm-ink font-semibold mr-2">₹{l.unit_price}</span>}
                      <span className="text-slate-500">× {l.qty}</span>{l.free_qty ? <span className="text-vm-accent font-medium"> +{l.free_qty} free</span> : ""}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-2 pt-2 border-t border-[#E2E8F0] flex justify-between items-center text-sm">
                <span className="text-slate-500">{o.total_qty || o.items.reduce((a, l) => a + (l.qty || 0), 0)} units{o.total_free ? ` + ${o.total_free} free` : ""}</span>
                <span className="font-heading font-bold text-vm-ink" data-testid={`order-total-${o.order_number}`}>₹{o.items.reduce((a, l) => a + (l.unit_price || 0) * (l.qty || 0), 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}</span>
              </div>
              <div className="mt-3 flex gap-2">
                <Button size="sm" variant="outline" className="border-vm-green text-vm-green" onClick={() => doReorder(o.id, false)} data-testid={`reorder-${o.order_number}`}><RotateCcw className="w-3.5 h-3.5 mr-1" /> Reorder</Button>
              </div>
              {o.invoice&&<p className="mt-3 rounded bg-vm-bg p-3 text-sm" data-testid={`account-invoice-${o.id}`}>Invoice <strong>{o.invoice.invoice_number}</strong> · {ledgerDate(o.invoice.invoice_date)} · <strong>{ledgerMoney(o.invoice.amount_paise)}</strong></p>}
            </div>
          )) : <p className="text-slate-400 py-10 text-center">No orders yet. <Link to="/shop" className="text-vm-green underline">Start ordering</Link></p>}
        </TabsContent>

        <TabsContent value="ledger" className="mt-6"><LedgerView customerId={customer.id}/></TabsContent>
        <TabsContent value="missed" className="mt-6"><PendingOrderItems customer={customer} showEmpty/></TabsContent>

        <TabsContent value="profile" className="mt-4">
          <div className="border border-[#E2E8F0] rounded-lg p-5 grid sm:grid-cols-2 gap-4 text-sm max-w-2xl">
            <div><p className="text-slate-500">Name</p><p className="font-medium text-vm-ink">{customer.prefix} {customer.name}</p></div>
            <div><p className="text-slate-500">Mobile</p><p className="font-medium text-vm-ink">{customer.mobile}</p></div>
            <div><p className="text-slate-500">WhatsApp</p><p className="font-medium text-vm-ink">{customer.whatsapp}</p></div>
            <div><p className="text-slate-500">Company</p><p className="font-medium text-vm-ink">{customer.company_name || "—"}</p></div>
            <div><p className="text-slate-500">Category</p><p className="font-medium text-vm-ink">{CUSTOMER_CATEGORIES.find((c) => c.value === customer.category)?.label}</p></div>
          </div>
        </TabsContent>

        <TabsContent value="addresses" className="mt-4 space-y-3">
          {(customer.addresses || []).map((a) => (
            <div key={a.id} className="border border-[#E2E8F0] rounded-lg p-4 text-sm text-slate-600 max-w-2xl">
              <MapPin className="w-4 h-4 inline mr-1 text-vm-accent" />
              {a.line1}{a.line2 ? `, ${a.line2}` : ""}{a.line3 ? `, ${a.line3}` : ""}, {a.district}, {a.state} - {a.pincode}
            </div>
          ))}
          {(!customer.addresses || customer.addresses.length === 0) && <p className="text-slate-400">No saved addresses.</p>}
        </TabsContent>
      </Tabs>

      {/* Edit & Reorder dialog */}
      <Dialog open={!!reorderData} onOpenChange={(v) => !v && setReorderData(null)}>
        <DialogContent data-testid="edit-reorder-dialog">
          <DialogHeader><DialogTitle className="font-heading">Edit & Reorder</DialogTitle></DialogHeader>
          <p className="text-sm text-slate-500">Schemes are recalculated to current active offers.</p>
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {reorderData?.map((l) => (
              <div key={l.variant_id} className="flex items-center gap-3 border border-[#E2E8F0] rounded p-2">
                <div className="w-10 h-10 bg-[#F8FAF9] rounded p-1">{l.image && <img src={mediaUrl(l.image)} alt="" className="w-full h-full object-contain" />}</div>
                <div className="flex-1 text-sm"><p className="font-medium text-vm-ink">{l.product_name}</p><p className="text-xs text-slate-400">{l.pack_size} · Qty {l.qty}{l.free_qty ? ` +${l.free_qty} free` : ""}</p></div>
              </div>
            ))}
          </div>
          <Button className="w-full bg-vm-green hover:bg-vm-greenhover" onClick={() => { replaceCart(reorderData); setReorderData(null); navigate("/cart"); }}>
            <ShoppingCart className="w-4 h-4 mr-2" /> Add all to cart
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
