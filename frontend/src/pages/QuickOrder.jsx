import { useCustomerAuthLinks } from "@/hooks/useCustomerAuthLinks";
import LoadError from "@/components/LoadError";
import React, { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api, mediaUrl } from "@/lib/api";
import { useCart } from "@/context/CartContext";
import { useAuth } from "@/context/AuthContext";
import SEO from "@/components/SEO";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Zap, Search, Plus, Minus, ShoppingCart, Lock, Loader2 } from "lucide-react";

function gcdN(a, b) { return b ? gcdN(b, a % b) : a; }
function simplifyRatio(b, f) { if (b > 0 && f > 0) { const g = gcdN(b, f); if (g > 1) return [b / g, f / g]; } return [b, f]; }

function OfferChip({ o }) {
  const isPrice = o.type === "special_price" || o.type === "case_price";
  const label = isPrice ? `${o.min}+ @ ₹${o.special_price}` : `${simplifyRatio(o.buy, o.free).join("+")} free`;
  const cls = isPrice ? "text-orange-700 bg-orange-100 border-orange-200" : "text-green-700 bg-green-100 border-green-200";
  return <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${cls}`}>{label}</span>;
}

function Row({ p, v, addItem, loggedIn }) {
  const [qty, setQty] = useState(v.min_order_qty || 1);
  const photo = v.images?.find(Boolean) || p.image || p.images?.find(Boolean);
  const schemes = v.active_schemes || [];
  const unavailable = p.badges?.out_of_stock || v.stock_status === "out_of_stock";
  const add = () => { if (unavailable) return; addItem(v.id, qty, { name: p.name, pack: v.pack_size }); toast.success(`Added ${qty} × ${p.name}`); };
  return (
    <div className="flex items-center gap-3 py-3 px-3 md:px-4 border-b border-vm-border hover:bg-vm-bg/60 transition-colors" data-testid={`qo-row-${v.id}`}>
      {photo && <img src={mediaUrl(photo)} alt={[p.name, v.pack_size, v.unit].filter(Boolean).join(" ")} loading="lazy" className="w-8 h-8 sm:w-12 sm:h-12 rounded-lg object-contain bg-white shrink-0" />}
      <div className="flex-1 min-w-0">
        <Link to={`/shop/products/${p.slug}`} className="font-medium text-vm-ink hover:text-vm-green truncate block">{p.name}</Link>
        <p className="text-xs text-slate-500">{v.pack_size} {v.unit}{p.brand_name ? ` · ${p.brand_name}` : ""}</p>
        {unavailable && <strong className="text-xs text-red-800">OUT OF STOCK</strong>}
        {/* Mobile: price + offers inline (hidden on desktop where columns show them) */}
        <div className="md:hidden mt-1.5 flex flex-wrap items-center gap-1.5" data-testid={`qo-mobile-offers-${v.id}`}>
          {v.your_price != null ? <span className="text-xs font-semibold text-vm-green">₹{v.your_price}</span>
            : v.login_required ? <span className="text-xs text-slate-500">MRP ₹{v.mrp}</span>
              : <span className="text-xs font-semibold text-vm-ink">₹{v.selling_price}</span>}
          {schemes.map((o, idx) => <OfferChip key={idx} o={o} />)}
        </div>
      </div>
      <div className="text-right w-24 hidden md:block">
        {v.your_price != null ? <span className="font-semibold text-vm-green">₹{v.your_price}</span>
          : v.login_required ? <span className="text-xs text-slate-500">MRP ₹{v.mrp}</span>
            : <span className="font-semibold text-vm-ink">₹{v.selling_price}</span>}
      </div>
      <div className="w-36 text-center hidden md:block">
        {schemes.length ? (
          <div className="flex flex-wrap gap-1 justify-center" data-testid={`qo-offers-${v.id}`}>
            {schemes.map((o, idx) => <OfferChip key={idx} o={o} />)}
          </div>
        ) : <span className="text-slate-300">—</span>}
      </div>
      <div className="flex items-center border border-vm-border rounded-lg overflow-hidden">
        <button className="px-2 py-1.5 text-slate-500 hover:bg-slate-100" onClick={() => setQty((q) => Math.max(1, q - 1))}><Minus className="w-3.5 h-3.5" /></button>
        <Input type="number" value={qty} onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))} className="w-14 h-8 border-0 text-center p-0 focus-visible:ring-0" data-testid={`qo-qty-${v.id}`} />
        <button className="px-2 py-1.5 text-slate-500 hover:bg-slate-100" onClick={() => setQty((q) => q + 1)}><Plus className="w-3.5 h-3.5" /></button>
      </div>
      <Button size="sm" className="bg-vm-green hover:bg-vm-greenhover shrink-0" disabled={unavailable} onClick={add} data-testid={`qo-add-${v.id}`}><ShoppingCart className="w-4 h-4 md:mr-1" /><span className="hidden md:inline">Add</span></Button>
    </div>
  );
}

export default function QuickOrder() {
  const { accountLink } = useCustomerAuthLinks();
  const { addItem, count, setOpen, calc } = useCart();
  const { customer, loading: authLoading } = useAuth();
  const estValue = (calc?.items || []).reduce((a, l) => a + (l.unit_price || 0) * (l.qty || 0), 0);
  const [q, setQ] = useState("");
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["quick-order", customer?.id, customer?.status, customer?.category], enabled: !authLoading, queryFn: async () => (await api.get("/products", { params: { limit: 200 } })).data });

  const rows = useMemo(() => {
    const items = data?.items || [];
    const flat = [];
    items.forEach((p) => (p.variants || []).forEach((v) => flat.push({ p, v })));
    if (!q.trim()) return flat;
    const t = q.toLowerCase();
    return flat.filter(({ p }) => p.name.toLowerCase().includes(t) || (p.brand_name || "").toLowerCase().includes(t));
  }, [data, q]);

  return (
    <div className="vm-container py-8 max-w-5xl pb-28">
      <SEO title="Quick Order" description="Fast bulk ordering — add every product in one scroll." />
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <div className="flex items-center gap-2">
          <div className="w-10 h-10 rounded-xl bg-vm-green/10 grid place-items-center"><Zap className="w-5 h-5 text-vm-green" /></div>
          <div><h1 className="font-heading text-3xl font-bold text-vm-ink">Quick Order</h1><p className="text-slate-500">Add quantities inline — no need to open each product</p></div>
        </div>
        <Button variant="outline" onClick={() => setOpen(true)} data-testid="qo-view-cart"><ShoppingCart className="w-4 h-4 mr-2" /> Cart ({count})</Button>
      </div>

      {!customer && (
        <div className="flex items-center gap-2 text-sm bg-vm-accent/10 border border-vm-accent/30 rounded-lg px-4 py-2.5 mb-4 text-vm-ink" data-testid="qo-login-banner">
          <Lock className="w-4 h-4 text-vm-accent" /> Prices and offers are shown after login. <Link to={accountLink} className="font-semibold text-vm-green hover:underline">Login</Link>
        </div>
      )}

      <div className="relative mb-4">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <Input placeholder="Search products by name or brand..." value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" data-testid="qo-search" />
      </div>

      <div className="bg-white border border-vm-border rounded-xl overflow-hidden">
        <div className="flex items-center gap-3 py-2.5 px-3 md:px-4 bg-vm-bg text-xs font-semibold uppercase tracking-wide text-slate-500 border-b border-vm-border">
          <span className="hidden sm:block w-12"></span><span className="flex-1">Product</span>
          <span className="w-24 text-right hidden md:block">Price</span><span className="w-24 text-center hidden md:block">Offer</span>
          <span className="w-[112px] text-center">Qty</span><span className="w-[68px]"></span>
        </div>
        {isError ? <LoadError onRetry={() => refetch()} /> : isLoading ? <div className="py-16 text-center"><Loader2 className="w-6 h-6 animate-spin inline text-slate-400" /></div>
          : rows.length === 0 ? <div className="py-16 text-center text-slate-400">No products found.</div>
            : <div className="max-h-[65vh] overflow-y-auto">{rows.map(({ p, v }) => <Row key={v.id} p={p} v={v} addItem={addItem} loggedIn={!!customer} />)}</div>}
      </div>

      {count > 0 && (
        <div className="fixed bottom-0 left-0 right-0 z-40 bg-vm-ink text-white shadow-[0_-4px_20px_rgba(0,0,0,0.15)]" data-testid="qo-sticky-bar">
          <div className="vm-container max-w-5xl flex items-center justify-between gap-4 py-3">
            <div className="flex items-center gap-5">
              <div className="flex items-center gap-2">
                <ShoppingCart className="w-5 h-5 text-vm-green" />
                <span className="font-semibold" data-testid="qo-sticky-count">{count} item{count > 1 ? "s" : ""}</span>
              </div>
              {customer && estValue > 0 && (
                <div className="text-sm text-slate-300">Estimated value <span className="font-heading font-bold text-white" data-testid="qo-sticky-value">₹{estValue.toLocaleString("en-IN", { maximumFractionDigits: 0 })}</span></div>
              )}
            </div>
            <Button className="bg-vm-green hover:bg-vm-greenhover shrink-0" onClick={() => setOpen(true)} data-testid="qo-sticky-cart"><ShoppingCart className="w-4 h-4 mr-2" /> Review Cart</Button>
          </div>
        </div>
      )}
    </div>
  );
}
