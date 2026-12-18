import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useNavigate, Link } from "react-router-dom";
import { api, apiError } from "@/lib/api";
import SEO from "@/components/SEO";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import PasswordInput from "@/components/PasswordInput";
import { passwordError, safeReturnPath } from "@/lib/customerAuth.mjs";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { CUSTOMER_CATEGORIES, PREFIXES, INDIAN_STATES } from "@/lib/constants";
import { CheckCircle2, Loader2, ShieldCheck, ChevronDown } from "lucide-react";

const empty = { prefix: "Dr.", name: "", mobile: "", whatsapp: "", email: "", company_name: "", address: "", pincode: "", district: "", state: "", category: "doctor", license_number: "", password: "" };

const LICENSE_REQUIRED = ["doctor", "agency", "medical_shop", "distributor"];

export default function Register() {
  const loc = useLocation();
  const navigate = useNavigate();
  const redirect = safeReturnPath(new URLSearchParams(loc.search).get("redirect"), null);
  const [form, setForm] = useState({ ...empty, mobile: loc.state?.mobile || "" });
  const { data: policy, refetch: refetchPolicy } = useQuery({
    queryKey: ["registration-policy"],
    queryFn: async () => (await api.get("/auth/registration-policy")).data,
    staleTime: 0, refetchOnWindowFocus: true, retry: 1,
  });
  const [mode, setMode] = useState("otp");
  const allowWithout = policy?.allow_without_otp === true;
  const direct = allowWithout && mode === "password";
  const [loading, setLoading] = useState(false);
  const loginPath = redirect ? `/account?redirect=${encodeURIComponent(redirect)}` : "/account";
  const [confirmPassword, setConfirmPassword] = useState("");
  const [otpStep, setOtpStep] = useState("mobile");
  const [otp, setOtp] = useState("");
  const [devOtp, setDevOtp] = useState("");
  const [verification, setVerification] = useState(null);
  const [otpLoading, setOtpLoading] = useState(false);
  const [error, setError] = useState("");
  const [otpError, setOtpError] = useState("");
  const verified = verification?.mobile === form.mobile && !!verification?.token;
  const set = (k, v) => {
    setForm((f) => ({ ...f, [k]: v }));
    if (k === "mobile") { setVerification(null); setOtpStep("mobile"); setOtp(""); setDevOtp(""); setOtpError(""); }
  };

  const sendOtp = async () => {
    if (form.mobile.length !== 10) { setError("Enter a valid 10-digit mobile number"); return; }
    const mobile = form.mobile;
    setOtpLoading(true); setError(""); setOtpError("");
    try {
      const { data } = await api.post("/auth/otp/request", { mobile });
      setOtpStep("otp"); setOtp(""); setDevOtp(data.dev_otp || "");
      toast.success(data.message);
    } catch (e) { setOtpError(apiError(e)); }
    finally { setOtpLoading(false); }
  };

  const verifyOtp = async () => {
    setOtpLoading(true); setError(""); setOtpError("");
    try {
      const { data } = await api.post("/auth/otp/verify", { mobile: form.mobile, otp });
      setVerification({ mobile: data.mobile, token: data.verification_token });
      setOtp(""); setDevOtp(""); toast.success("Mobile number verified. Complete your account details.");
    } catch (e) { setOtpError(apiError(e)); }
    finally { setOtpLoading(false); }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (loading) return;
    if (!direct && !verified) { setError("Verify your mobile number before creating an account"); return; }
    if (!form.name.trim()) return toast.error("Please enter your name");
    if (form.mobile.length !== 10) return toast.error("Enter a valid 10-digit mobile");
    if (LICENSE_REQUIRED.includes(form.category) && !form.license_number.trim()) return toast.error("License Number is required for your selected category");
    if (passwordError(form.password)) { setError(passwordError(form.password)); return; }
    if (form.password !== confirmPassword) { setError("Passwords do not match"); return; }
    setLoading(true); setError("");
    try {
      const { data } = await api.post("/auth/register", { ...form, registration_mode: direct ? "password" : "otp", verification_token: direct ? undefined : verification?.token }, { timeout: 30000 });
      navigate(loginPath, { replace: true, state: { showLogin: true, mobile: form.mobile, registrationMessage: data.message } });
    } catch (e) {
      if (e.response?.status === 409) {
        navigate(loginPath, { replace: true, state: { showLogin: true, mobile: form.mobile, registrationMessage: "This mobile number is already registered. Sign in with your password." } });
      } else {
        if (direct && e.response?.status === 403) { setMode("otp"); refetchPolicy(); }
        setError(!e.response ? "We couldn't confirm registration. Try logging in with your mobile number and password before submitting again." : apiError(e));
      }
    } finally { setLoading(false); }
  };

  return (
    <main className="min-h-[70vh] bg-slate-50 px-3 py-6 sm:px-6 sm:py-10">
      <SEO noindex title="Create Account" />
      <div className="mx-auto max-w-3xl bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <div className="border-t-4 border-red-700 p-5 sm:p-8 pb-4">
          <h1 className="font-heading text-2xl sm:text-3xl font-bold text-vm-ink">Create your account</h1>
          <p className="text-slate-600 mt-2">Register with VETMECH to access your customer account.</p>
          <p className="mt-3 text-sm">Already registered? <Link to={loginPath} state={{showLogin:true,mobile:form.mobile}} className="font-semibold text-red-700 hover:underline">Sign in</Link></p>
        </div>
        <div className="px-5 pb-6 sm:px-8 sm:pb-8">
          <form onSubmit={submit}>
          <div className="border border-slate-200 bg-slate-50 rounded-xl p-4 sm:p-5 mb-6 space-y-3">
            <div className="flex items-center gap-2 font-heading font-bold text-vm-ink"><ShieldCheck className="w-5 h-5 text-red-700" /> Mobile number &amp; verification</div>
            {allowWithout && <fieldset className="space-y-2">
              <legend className="sr-only">Choose registration method</legend>
              {[["otp", "Verify with WhatsApp OTP"], ["password", "Continue without OTP"]].map(([value, label]) => (
                <label key={value} className={`flex items-center gap-3 bg-white rounded-lg border p-3 text-sm font-medium cursor-pointer ${mode === value ? "border-red-700 text-red-800" : "border-slate-200 text-slate-700"}`}>
                  <input className="accent-red-700 w-4 h-4" type="radio" name="registration-mode" value={value} checked={mode === value} disabled={loading || otpLoading} onChange={() => { setMode(value); setError(""); setOtpError(""); }} data-testid={`reg-mode-${value}`} />{label}
                </label>
              ))}
            </fieldset>}
            <Label htmlFor="reg-mobile">Mobile number *</Label>
            <div className="flex flex-col sm:flex-row gap-2"><Input className="h-12 min-w-0 text-base" id="reg-mobile" type="tel" autoComplete="tel-national" inputMode="numeric" value={form.mobile}
              onChange={(e) => set("mobile", e.target.value.replace(/\D/g, ""))} required pattern="[0-9]{10}" maxLength={10}
              placeholder="10-digit mobile" disabled={otpLoading || loading} data-testid="reg-mobile" />
              {!direct && !verified && <Button className="h-12 shrink-0" type="button" variant="outline" onClick={sendOtp} disabled={otpLoading || form.mobile.length !== 10} data-testid="reg-send-otp">
                {otpLoading && <Loader2 className="w-4 h-4 animate-spin" />}{otpStep === "otp" ? "Resend OTP" : "Send OTP"}</Button>}
            </div>
            {direct ? <p className="text-sm text-amber-800">No OTP required. Set a password below. Your mobile will remain unverified and our team will approve your account before you order.</p> : verified ? <p className="text-sm text-green-700 flex gap-2 items-center" data-testid="reg-mobile-verified"><CheckCircle2 className="w-4 h-4" /> Mobile verified</p> : otpStep === "otp" ? <>
              <p className="text-sm text-slate-500">Enter the 6-digit registration code sent to your mobile on WhatsApp. Valid for 10 minutes.</p>
              <Label htmlFor="reg-otp">Registration OTP</Label>
              <div className="flex gap-2"><Input className="h-12 text-base min-w-0" id="reg-otp" inputMode="numeric" autoComplete="one-time-code" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))} maxLength={6} placeholder="6-digit code" data-testid="reg-otp" />
                <Button className="h-12" type="button" onClick={verifyOtp} disabled={otpLoading || otp.length !== 6} data-testid="reg-verify-otp">Verify</Button></div>
              {devOtp && <p className="text-sm bg-white p-2 rounded" data-testid="reg-demo-otp">Demo registration code: <strong>{devOtp}</strong>. No message was sent.</p>}
            </> : <p className="text-sm text-slate-500">Use a mobile number with WhatsApp to receive your registration code.</p>}
            {otpError && <div role="alert" className="text-sm text-red-700 bg-red-50 rounded p-3">{otpError}{allowWithout && !direct && <button type="button" className="block mt-2 font-semibold underline" onClick={() => { setMode("password"); setOtpError(""); }}>Continue without OTP</button>}</div>}
          </div>

          <h2 className="font-heading text-lg font-semibold mb-4">Your account details</h2>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <Label>Prefix</Label>
              <Select value={form.prefix} onValueChange={(v) => set("prefix", v)}><SelectTrigger className="mt-1 h-12 text-base" data-testid="reg-prefix"><SelectValue /></SelectTrigger>
                <SelectContent>{PREFIXES.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent></Select>
            </div>
            <div><Label htmlFor="reg-name">Full Name *</Label><Input id="reg-name" autoComplete="name" required value={form.name} onChange={(e) => set("name", e.target.value)} className="mt-1 h-12 text-base" data-testid="reg-name" /></div>
            <div>
              <Label>Customer Category *</Label>
              <Select value={form.category} onValueChange={(v) => set("category", v)}><SelectTrigger className="mt-1 h-12 text-base" data-testid="reg-category"><SelectValue /></SelectTrigger>
                <SelectContent>{CUSTOMER_CATEGORIES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent></Select>
            </div>
            {LICENSE_REQUIRED.includes(form.category) && (
              <div className="sm:col-span-2"><Label htmlFor="reg-license">License Number *</Label><Input id="reg-license" required value={form.license_number} onChange={(e) => set("license_number", e.target.value)} className="mt-1 h-12 text-base" placeholder="Drug / Trade license number" data-testid="reg-license" /></div>
            )}
            <div className="space-y-2"><Label htmlFor="reg-password">Password *</Label><PasswordInput id="reg-password" required minLength={8} className="h-12 text-base" autoComplete="new-password" value={form.password} onChange={(e) => set("password", e.target.value)} placeholder="At least 8 characters" data-testid="reg-password" />
              <p className="text-sm text-slate-500">Use at least 8 characters. You will sign in with this password.</p></div>
            <div className="space-y-2"><Label htmlFor="reg-password-confirm">Confirm password *</Label><PasswordInput id="reg-password-confirm" label="confirmation password" required autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Enter your password again" data-testid="reg-password-confirm" /></div>
          </div>

          <details onInvalid={(event) => { event.currentTarget.open = true; }} className="mt-5 border border-slate-200 rounded-xl p-4">
            <summary className="cursor-pointer font-semibold text-vm-ink flex items-center justify-between">Contact &amp; business details (optional) <ChevronDown className="w-4 h-4" /></summary>
            <div className="mt-4 grid sm:grid-cols-2 gap-4">
            <div><Label>WhatsApp Number</Label><Input value={form.whatsapp} onChange={(e) => set("whatsapp", e.target.value.replace(/\D/g, ""))} maxLength={10} className="mt-1 h-12 text-base" placeholder="Same as mobile if blank" data-testid="reg-whatsapp" /></div>
            <div><Label>Email</Label><Input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} className="mt-1 h-12 text-base" data-testid="reg-email" /></div>
            <div><Label>Company Name</Label><Input value={form.company_name} onChange={(e) => set("company_name", e.target.value)} className="mt-1 h-12 text-base" data-testid="reg-company" /></div>
            <div className="sm:col-span-2"><Label>Address</Label><Textarea value={form.address} onChange={(e) => set("address", e.target.value)} className="mt-1 min-h-[72px] text-base" data-testid="reg-address" /></div>
            <div><Label>Pincode</Label><Input value={form.pincode} onChange={(e) => set("pincode", e.target.value.replace(/\D/g, ""))} maxLength={6} className="mt-1 h-12 text-base" data-testid="reg-pincode" /></div>
            <div><Label>District</Label><Input value={form.district} onChange={(e) => set("district", e.target.value)} className="mt-1 h-12 text-base" data-testid="reg-district" /></div>
            <div>
              <Label>State</Label>
              <Select value={form.state} onValueChange={(v) => set("state", v)}><SelectTrigger className="mt-1 h-12 text-base" data-testid="reg-state"><SelectValue placeholder="Select state" /></SelectTrigger>
                <SelectContent>{INDIAN_STATES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select>
            </div>
            </div>
          </details>
          {error && <p role="alert" className="text-sm text-red-700 bg-red-50 p-3 rounded-md mt-4">{error}</p>}
          <Button type="submit" className="mt-6 w-full h-12 text-base font-semibold bg-red-700 hover:bg-red-800" disabled={loading || otpLoading || (!direct && !verified)} data-testid="reg-submit">
            {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />} Create Account
          </Button>
          </form>
        </div>
      </div>
    </main>
  );
}
