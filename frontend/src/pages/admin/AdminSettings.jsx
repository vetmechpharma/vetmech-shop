import { companyAddress } from "@/lib/searchAppearance.mjs";
import { corporateContent } from "@/components/corporate/content";
import React, { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, apiError, absoluteApiUrl } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import Brand from "@/components/corporate/Brand";
import ImageUpload from "@/components/admin/ImageUpload";
import { toast } from "sonner";
import { Loader2, Save, Plus, X } from "lucide-react";

function useSettingForm(id) {
  const { data, refetch } = useQuery({ queryKey: ["admin-setting", id], queryFn: async () => (await api.get(`/admin/settings/${id}`)).data });
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (data) setForm(data); }, [data]);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const save = async () => {
    setSaving(true);
    try { await api.put(`/admin/settings/${id}`, form); toast.success("Settings saved"); refetch(); }
    catch (e) { toast.error(apiError(e)); }
    setSaving(false);
  };
  return { form, set, setForm, save, saving };
}

const Wrap = ({ title, subtitle, children, onSave, saving }) => (
  <div>
    <div className="flex items-center justify-between mb-6">
      <div><h1 className="font-heading text-2xl font-bold text-vm-ink">{title}</h1>{subtitle && <p className="text-slate-500 text-sm">{subtitle}</p>}</div>
      <Button className="bg-vm-green hover:bg-vm-greenhover" onClick={onSave} disabled={saving} data-testid="save-settings">{saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />} Save</Button>
    </div>
    <div className="bg-white border border-[#E2E8F0] rounded-lg p-6 max-w-3xl space-y-4">{children}</div>
  </div>
);
const F = ({ label, value, onChange, textarea, ...p }) => (
  <div><Label>{label}</Label>{textarea ? <Textarea value={value || ""} onChange={(e) => onChange(e.target.value)} {...p} /> : <Input value={value || ""} onChange={(e) => onChange(e.target.value)} {...p} />}</div>
);

export function CompanySettings() {
  const { form, set, save, saving } = useSettingForm("company");
  const social = form.social || {};
  const setSocial = (k, v) => set("social", { ...social, [k]: v });
  return (
    <Wrap title="Company Settings" subtitle="Business identity & contact info" onSave={save} saving={saving}>
      <F label="Company Name" value={form.name} onChange={(v) => set("name", v)} />
      <F label="Tagline" value={form.tagline} onChange={(v) => set("tagline", v)} />
      <div><p className="text-sm font-medium mb-2">Official website and admin logo</p><Brand to="/admin" /></div>
      <F label="Address" value={companyAddress(form.address) ? form.address : ""} onChange={(v) => set("address", v)} textarea />
      {!companyAddress(form.address) && <p role="status" className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">Enter your full business contact address. It will appear on your website and in the company information supplied to Google.</p>}
      <div className="grid sm:grid-cols-2 gap-4">
        <F label="Support phone" value={form.support_phone} onChange={(v) => set("support_phone", v)} />
        <F label="Sales phone" value={form.phone} onChange={(v) => set("phone", v)} />
        <F label="WhatsApp Number (with country code)" value={form.whatsapp} onChange={(v) => set("whatsapp", v)} />
        <F label="Alternate email" value={form.alternate_email} onChange={(v) => set("alternate_email", v)} />
        <F label="Company email" value={form.email} onChange={(v) => set("email", v)} />
        <F label="GST Number" value={form.gst_number} onChange={(v) => set("gst_number", v)} />
      </div>
      <F label="Business Hours" value={form.business_hours} onChange={(v) => set("business_hours", v)} />
      <div className="grid sm:grid-cols-2 gap-4">
        {["facebook", "instagram", "linkedin", "youtube"].map((s) => <F key={s} label={s.charAt(0).toUpperCase() + s.slice(1)} value={social[s]} onChange={(v) => setSocial(s, v)} />)}
      </div>
    </Wrap>
  );
}

export function WhatsAppSettings() {
  const { form, set, save, saving } = useSettingForm("whatsapp");
  const nums = form.admin_numbers || [];
  const [testNum, setTestNum] = useState("");
  const [testing, setTesting] = useState(false);

  const { data: status } = useQuery({
    queryKey: ["wa-status"],
    queryFn: async () => (await api.get("/admin/whatsapp/status")).data,
    refetchInterval: 15000,
  });

  const live = !!(form.api_key && form.session_id);
  const webhookUrl = absoluteApiUrl(`/whatsapp/webhook${form.webhook_token ? `?token=${encodeURIComponent(form.webhook_token)}` : ""}`);
  const connected = status?.connected;
  const sendOnly = status?.status === "send_only";
  const dot = status?.status === "error" ? "bg-red-500" : sendOnly ? "bg-sky-500" : connected ? "bg-green-500" : "bg-amber-500";
  const statusLabel = !status ? "Checking…" : !status.configured ? "Not configured" : sendOnly ? "Active (send-only key)" : status.status || (connected ? "connected" : "disconnected");

  const sendTest = async () => {
    if (!testNum.trim()) return toast.error("Enter a number to test");
    setTesting(true);
    try {
      const { data } = await api.post("/admin/whatsapp/test", { to: testNum });
      if (data.status === "sent") toast.success(`Test sent (id ${data.message_id || "ok"})`);
      else if (data.status === "simulated") toast.info("Simulated — add API Key + Session and Save first");
      else toast.error(`Failed: ${data.error || "unknown"}`);
    } catch (e) { toast.error(apiError(e)); }
    setTesting(false);
  };

  return (
    <Wrap title="WhatsApp Settings" subtitle="wa.animitra.in API configuration & live session status" onSave={save} saving={saving}>
      <div className="rounded-lg border p-4 flex items-center justify-between flex-wrap gap-3" data-testid="wa-status-card">
        <div className="flex items-center gap-3">
          <span className={`w-3 h-3 rounded-full ${dot} ${connected ? "" : "animate-pulse"}`} />
          <div>
            <p className="font-heading font-semibold text-vm-ink">Session: <span className="capitalize" data-testid="wa-status-label">{statusLabel}</span></p>
            <p className="text-xs text-slate-500">{status?.phone ? `Number: +${status.phone}${status.name ? " · " + status.name : ""}` : status?.note ? status.note : status?.error ? status.error : live ? "Waiting for session…" : "Add API Key + Session ID below to go live"}</p>
          </div>
        </div>
        <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${live ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"}`}>{live ? "LIVE MODE" : "SIMULATED"}</span>
      </div>

      {status?.has_qr && status?.qr && (
        <div className="rounded-lg border border-vm-green/30 bg-vm-green/5 p-4 text-center" data-testid="wa-qr-card">
          <p className="text-sm font-medium text-vm-ink mb-2">Session needs linking — open WhatsApp → Linked Devices → Link a device, and scan:</p>
          <img src={status.qr} alt="WhatsApp QR" className="w-48 h-48 mx-auto rounded bg-white p-2 border" />
          {status.pairing_code && <p className="text-xs mt-2 text-slate-600">Or enter pairing code: <b className="font-mono">{status.pairing_code}</b></p>}
        </div>
      )}

      <div className="grid sm:grid-cols-2 gap-4">
        <F label="API Base URL" value={form.api_url} onChange={(v) => set("api_url", v)} placeholder="https://wa.animitra.in" data-testid="wa-api-url" />
        <F label="API Key" value={form.api_key} onChange={(v) => set("api_key", v)} type="password" data-testid="wa-api-key" />
        <F label="Session" value={form.session_id} onChange={(v) => set("session_id", v)} placeholder="primary" data-testid="wa-session" />
      </div>

      <div>
        <Label>Admin Notification Numbers</Label>
        {nums.map((n, i) => (
          <div key={i} className="flex gap-2 mt-2"><Input value={n} onChange={(e) => set("admin_numbers", nums.map((x, xi) => xi === i ? e.target.value : x))} data-testid={`wa-admin-num-${i}`} /><Button variant="ghost" size="icon" onClick={() => set("admin_numbers", nums.filter((_, xi) => xi !== i))}><X className="w-4 h-4" /></Button></div>
        ))}
        <Button variant="outline" size="sm" className="mt-2" onClick={() => set("admin_numbers", [...nums, ""])} data-testid="wa-add-num"><Plus className="w-4 h-4 mr-1" /> Add Number</Button>
      </div>

      <div><Label>OTP Template</Label><Input value={form.otp_template || ""} onChange={(e) => set("otp_template", e.target.value)} /></div>

      <p className="text-xs bg-slate-50 border border-slate-200 text-slate-600 rounded p-2.5">Order / status / dispatch / out-of-stock messages are edited under <b>Communications → Message Templates</b>. Save your API Key &amp; Session here first, then send a test below.</p>

      <div className="rounded-lg border border-[#E2E8F0] p-4 space-y-2">
        <Label>Incoming Message Webhook</Label>
        <p className="text-xs text-slate-500">Paste this URL into your wa.animitra.in <b>Webhooks</b> page. Incoming customer replies auto-create/append CRM tickets (type "WhatsApp").</p>
        <div className="flex gap-2">
          <Input readOnly value={webhookUrl} className="font-mono text-xs bg-slate-50" data-testid="wa-webhook-url" onFocus={(e) => e.target.select()} />
          <Button variant="outline" onClick={() => { navigator.clipboard.writeText(webhookUrl); toast.success("Webhook URL copied"); }} data-testid="wa-webhook-copy">Copy</Button>
        </div>
        <F label="Webhook Secret (required for incoming messages)" value={form.webhook_token} onChange={(v) => set("webhook_token", v)} data-testid="wa-webhook-token" placeholder="Enter a strong secret and copy the updated webhook URL" />
      </div>

      <div>
        <Label>Send Test Message</Label>
        <div className="flex gap-2 mt-1">
          <Input placeholder="9198xxxxxxxx" value={testNum} onChange={(e) => setTestNum(e.target.value)} data-testid="wa-test-num" />
          <Button variant="outline" onClick={sendTest} disabled={testing} data-testid="wa-test-send">{testing && <Loader2 className="w-4 h-4 mr-2 animate-spin" />} Send Test</Button>
        </div>
      </div>
    </Wrap>
  );
}

export function SmtpSettings() {
  const { form, set, save, saving } = useSettingForm("smtp");
  return (
    <Wrap title="Email / SMTP Settings" subtitle="Configure SMTP to send real emails" onSave={save} saving={saving}>
      <p className="text-xs bg-slate-50 border border-slate-200 text-slate-600 rounded p-2.5">Add your SMTP host, port and login to send real emails. Use port <b>587</b> (STARTTLS) or <b>465</b> (SSL). Edit the email content under <b>Communications → Email Templates</b>.</p>
      <div className="grid sm:grid-cols-2 gap-4">
        <F label="SMTP Host" value={form.host} onChange={(v) => set("host", v)} placeholder="smtp.gmail.com" />
        <F label="SMTP Port" value={form.port} onChange={(v) => set("port", v)} placeholder="587" />
        <F label="Username" value={form.username} onChange={(v) => set("username", v)} />
        <F label="Password" value={form.password} onChange={(v) => set("password", v)} type="password" />
        <F label="Sender Name" value={form.sender_name} onChange={(v) => set("sender_name", v)} />
        <F label="Sender Email" value={form.sender_email} onChange={(v) => set("sender_email", v)} />
        <F label="Admin Email" value={form.admin_email} onChange={(v) => set("admin_email", v)} />
      </div>
      <div className="flex items-center justify-between border border-[#E2E8F0] rounded-md px-3 py-2">
        <div><Label>CC Admin on customer emails</Label><p className="text-xs text-slate-500">Send a copy of order & registration emails to the Admin Email (OTP emails excluded).</p></div>
        <Switch checked={!!form.cc_admin} onCheckedChange={(v) => set("cc_admin", v)} data-testid="smtp-cc-admin" />
      </div>
    </Wrap>
  );
}

const DEFAULT_MENU = [
  { label: "Home", url: "/" },
  { label: "About Us", url: "/about" },
  { label: "Quality", url: "/quality" },
  { label: "News", url: "/news" },
  { label: "Gallery", url: "/gallery" },
  { label: "Careers", url: "/careers" },
  { label: "Contact", url: "/contact" },
];

export function MenuSettings() {
  const { form, set, save, saving } = useSettingForm("menu");
  const items = form.items || [];
  const upd = (i, k, v) => set("items", items.map((it, ii) => ii === i ? { ...it, [k]: v } : it));
  const move = (i, dir) => { const j = i + dir; if (j < 0 || j >= items.length) return; const c = [...items]; [c[i], c[j]] = [c[j], c[i]]; set("items", c); };
  return (
    <Wrap title="Menu Builder" subtitle="Arrange the website header menu & add custom links (Products and Quick Order stay pinned)" onSave={save} saving={saving}>
      {items.length === 0 && <Button variant="outline" onClick={() => set("items", DEFAULT_MENU)} data-testid="menu-load-default">Load Default Menu</Button>}
      <div className="space-y-2">
        {items.map((it, i) => (
          <div key={i} className="flex items-center gap-2 border border-[#E2E8F0] rounded-md p-2" data-testid={`menu-item-${i}`}>
            <div className="flex flex-col text-xs">
              <button type="button" onClick={() => move(i, -1)} className="text-slate-400 hover:text-vm-green leading-none">▲</button>
              <button type="button" onClick={() => move(i, 1)} className="text-slate-400 hover:text-vm-green leading-none">▼</button>
            </div>
            <Input value={it.label || ""} onChange={(e) => upd(i, "label", e.target.value)} placeholder="Label" className="w-40" data-testid={`menu-label-${i}`} />
            <Input value={it.url || ""} onChange={(e) => upd(i, "url", e.target.value)} placeholder="/path or https://..." className="flex-1" data-testid={`menu-url-${i}`} />
            <label className="flex items-center gap-1 text-xs text-slate-500 whitespace-nowrap"><input type="checkbox" checked={!!it.external} onChange={(e) => upd(i, "external", e.target.checked)} /> New tab</label>
            <Button variant="ghost" size="icon" onClick={() => set("items", items.filter((_, ii) => ii !== i))}><X className="w-4 h-4" /></Button>
          </div>
        ))}
      </div>
      <Button variant="outline" size="sm" onClick={() => set("items", [...items, { label: "New Link", url: "/" }])} data-testid="menu-add"><Plus className="w-4 h-4 mr-1" /> Add Menu Item</Button>
    </Wrap>
  );
}

const EMAIL_TEMPLATE_KEYS = [
  { key: "welcome", label: "Welcome (on registration)" },
  { key: "otp", label: "OTP / Verification code" },
  { key: "order_received", label: "Order Received" },
  { key: "order_status", label: "Order Status Update" },
];

export function EmailTemplates() {
  const { form, set, save, saving } = useSettingForm("email_templates");
  const tmpls = form.templates || {};
  const upd = (key, field, v) => set("templates", { ...tmpls, [key]: { ...(tmpls[key] || {}), [field]: v } });
  return (
    <Wrap title="Email Templates" subtitle="Content of automated emails (sent alongside WhatsApp)" onSave={save} saving={saving}>
      <p className="text-xs bg-slate-50 border border-slate-200 text-slate-600 rounded p-2.5">Placeholders: <b>{"{name}"}</b>, <b>{"{order}"}</b>, <b>{"{items}"}</b>, <b>{"{otp}"}</b>, <b>{"{status_message}"}</b>. Leave blank to use the built-in default.</p>
      {EMAIL_TEMPLATE_KEYS.map(({ key, label }) => (
        <div key={key} className="border border-[#E2E8F0] rounded-md p-3 space-y-2" data-testid={`email-tmpl-${key}`}>
          <p className="font-heading font-semibold text-vm-ink text-sm">{label}</p>
          <Input placeholder="Subject line" value={tmpls[key]?.subject || ""} onChange={(e) => upd(key, "subject", e.target.value)} data-testid={`email-subject-${key}`} />
          <Textarea rows={3} placeholder="Email body" value={tmpls[key]?.body || ""} onChange={(e) => upd(key, "body", e.target.value)} data-testid={`email-body-${key}`} />
        </div>
      ))}
    </Wrap>
  );
}

export function SeoSettings() {
  const { form, set, save, saving } = useSettingForm("seo");
  return (
    <Wrap title="SEO Settings" subtitle="Default SEO metadata" onSave={save} saving={saving}>
      <F label="Default SEO Title" value={form.default_title} onChange={(v) => set("default_title", v)} />
      <F label="Default Meta Description" value={form.default_description} onChange={(v) => set("default_description", v)} textarea />
      <F label="Default Keywords" value={form.default_keywords} onChange={(v) => set("default_keywords", v)} />
      <ImageUpload label="Default OG Image" value={form.default_og_image} onChange={(v) => set("default_og_image", v)} />
      <F label="Robots" value={form.robots} onChange={(v) => set("robots", v)} placeholder="index, follow" />
      <div className="border-t pt-4 mt-2">
        <p className="text-sm font-semibold text-vm-ink mb-1">Analytics &amp; Search Console</p>
        <p className="text-xs text-slate-400 mb-3">Paste IDs from Google. Leave blank to disable.</p>
      </div>
      <F label="Google Analytics ID (GA4)" value={form.ga_id} onChange={(v) => set("ga_id", v)} placeholder="G-XXXXXXXXXX" />
      <F label="Google Tag Manager ID" value={form.gtm_id} onChange={(v) => set("gtm_id", v)} placeholder="GTM-XXXXXXX" />
      <F label="Search Console Verification" value={form.gsc_verification} onChange={(v) => set("gsc_verification", v)} placeholder="google-site-verification token" />
      <div className="border-t pt-4 mt-2 text-sm" data-testid="seo-feed-links">
        <p className="font-semibold text-vm-ink mb-2">Automatic files</p>
        <ul className="space-y-1 text-slate-600">
          <li>Sitemap: <a className="text-vm-green break-all hover:underline" href="https://vetmechpharma.in/sitemap.xml" target="_blank" rel="noreferrer">https://vetmechpharma.in/sitemap.xml</a></li>
          <li>Robots: <a className="text-vm-green break-all hover:underline" href="https://vetmechpharma.in/robots.txt" target="_blank" rel="noreferrer">https://vetmechpharma.in/robots.txt</a></li>
          <li>Google Merchant Feed (MRP): <a className="text-vm-green break-all hover:underline" href="https://vetmechpharma.in/api/feed/google.xml" target="_blank" rel="noreferrer">/api/feed/google.xml</a></li>
        </ul>
        <p className="text-[11px] text-slate-400 mt-2">These update automatically as you add products, categories and news.</p>
      </div>
    </Wrap>
  );
}

export function HomepageSettings() {
  const { form, set, save, saving } = useSettingForm("homepage");
  const { data: prods } = useQuery({ queryKey: ["hp-products"], queryFn: async () => (await api.get("/admin/products", { params: { limit: 200 } })).data });
  const content = corporateContent(form);
  const setSection = (section, key, value) => set("corporate", { ...form.corporate, [section]: { ...content[section], [key]: value } });
  const featIds = form.featured_product_ids || [];
  return <Wrap title="Corporate Homepage" subtitle="Edit the public corporate website" onSave={save} saving={saving}>
    <h3 className="font-heading font-bold text-vm-ink">Hero Banner</h3>
    <F label="Banner Label" value={content.hero.eyebrow} onChange={v => setSection("hero", "eyebrow", v)} />
    <F label="Hero Title" value={content.hero.title} onChange={v => setSection("hero", "title", v)} textarea />
    <F label="Hero Description" value={content.hero.text} onChange={v => setSection("hero", "text", v)} textarea />
    <ImageUpload label="Hero Image" value={content.hero.image} onChange={v => setSection("hero", "image", v)} />
    <hr/><h3 className="font-heading font-bold text-vm-ink">Company Introduction</h3>
    <F label="Section Label" value={content.intro.eyebrow} onChange={v => setSection("intro", "eyebrow", v)} />
    <F label="Introduction Title" value={content.intro.title} onChange={v => setSection("intro", "title", v)} textarea />
    <F label="Introduction Text" value={content.intro.text} onChange={v => setSection("intro", "text", v)} textarea />
    <hr/><h3 className="font-heading font-bold text-vm-ink">Our Approach</h3>
    <F label="Approach Title" value={content.science.title} onChange={v => setSection("science", "title", v)} textarea />
    <F label="Approach Text" value={content.science.text} onChange={v => setSection("science", "text", v)} textarea />
    <ImageUpload label="Approach Image" value={content.science.image} onChange={v => setSection("science", "image", v)} />
    <hr/><h3 className="font-heading font-bold text-vm-ink">Featured Portfolio Products</h3>
    <p className="text-xs text-slate-500">Choose the products shown on the corporate homepage. The portfolio displays product information and pack sizes.</p>
    <div className="grid sm:grid-cols-2 gap-1 max-h-52 overflow-y-auto border rounded-md p-2">
      {(prods?.items || []).map(p => <label key={p.id} className="flex items-center gap-2 text-sm py-0.5"><input type="checkbox" checked={featIds.includes(p.id)} data-testid={`feat-${p.id}`} onChange={e => set("featured_product_ids", e.target.checked ? [...featIds, p.id] : featIds.filter(x => x !== p.id))}/>{p.name}</label>)}
    </div>
  </Wrap>;
}

export function WebsiteSettings() {
  const { form, set, save, saving } = useSettingForm("website");
  return (
    <Wrap title="Website Settings" subtitle="Footer, catalog & general" onSave={save} saving={saving}>
      <F label="Footer About Text" value={form.footer_about} onChange={(v) => set("footer_about", v)} textarea />
      <hr />
      <h3 className="font-heading font-bold text-vm-ink">Product Catalog (floating download button)</h3>
      <p className="text-xs text-slate-500 -mt-2">Upload your master catalog PDF. A floating "Download Catalog" button appears on every page when set.</p>
      <ImageUpload label="Catalog PDF" value={form.catalog_url} onChange={(v) => set("catalog_url", v)} isPdf accept="application/pdf" />
      <F label="Button Label" value={form.catalog_label} onChange={(v) => set("catalog_label", v)} placeholder="Download Catalog" />
      <hr />
      <F label="Checkout Terms & Conditions (shown in the checkout popup)" value={form.terms_text} onChange={(v) => set("terms_text", v)} textarea />
    </Wrap>
  );
}
