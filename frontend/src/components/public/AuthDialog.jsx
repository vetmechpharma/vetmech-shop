import { useCustomerAuthLinks } from "@/hooks/useCustomerAuthLinks";
import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, apiError } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import PasswordInput from "@/components/PasswordInput";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Loader2, ArrowRight } from "lucide-react";

export default function AuthDialog({ open, onOpenChange, onLoggedIn, initialMobile = "", notice }) {
  const { registerLink } = useCustomerAuthLinks();
  const { loginWithToken } = useAuth();
  const navigate = useNavigate();
  const [mobile, setMobile] = useState(initialMobile);
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [recover, setRecover] = useState(false);
  const close = () => { setRecover(false); onOpenChange(false); setPassword(""); setError(""); };
  const login = async (event) => {
    event.preventDefault();
    if (loading) return;
    setLoading(true); setError("");
    try {
      const { data } = await api.post("/auth/login/password", { mobile, password });
      loginWithToken(data.token, data.customer);
      if (data.status === "pending") toast.info("Logged in. Your account is pending approval — special pricing unlocks once approved.");
      else toast.success(`Welcome back, ${data.customer?.name || ""}`);
      onLoggedIn?.(data.customer);
      close();
    } catch (e) { setError(apiError(e)); }
    finally { setLoading(false); }
  };

  return <Dialog open={open} onOpenChange={(value) => { if (!value) close(); else onOpenChange(true); }}>
    <DialogContent className="max-w-sm" data-testid="auth-dialog">
      <DialogHeader>
        <DialogTitle className="font-heading text-vm-ink">{recover ? "Reset your password" : "Welcome to Partner Shop"}</DialogTitle>
        <DialogDescription>{recover ? "Use your verified mobile number." : notice || "Sign in with your registered mobile number and password."}</DialogDescription>
      </DialogHeader>
      {recover ? <Recovery key={mobile} initial={mobile} back={() => setRecover(false)} done={number => { setMobile(number); setPassword(""); setError(""); setRecover(false); toast.success("Password updated. Sign in again."); }} /> : <>
      <form onSubmit={login} className="space-y-4 pt-2">
        <div className="space-y-2"><Label htmlFor="customer-login-mobile">Mobile number</Label>
          <Input id="customer-login-mobile" type="tel" inputMode="numeric" autoComplete="tel-national" value={mobile}
            onChange={(e) => setMobile(e.target.value.replace(/\D/g, ""))} required pattern="[0-9]{10}" maxLength={10}
            placeholder="10-digit mobile" data-testid="auth-pw-mobile" /></div>
        <div className="space-y-2"><Label htmlFor="customer-login-password">Password</Label>
          <PasswordInput id="customer-login-password" value={password} onChange={(e) => setPassword(e.target.value)} required
            autoComplete="current-password" placeholder="Your password" data-testid="auth-pw-password" /></div>
        {error && <p role="alert" className="text-sm text-red-700 bg-red-50 p-3 rounded-md">{error}</p>}
        <Button type="submit" disabled={loading} className="w-full bg-vm-green hover:bg-vm-greenhover" data-testid="auth-pw-login">
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />} Sign in
        </Button>
      </form>
      <button className="text-sm font-semibold text-red-700" type="button" onClick={() => { setPassword(""); setRecover(true); }}>Forgot password?</button>
      <p className="text-sm text-center text-slate-500 border-t pt-4">New customer? <button type="button" className="text-vm-green font-semibold hover:underline"
        onClick={() => { close(); navigate(registerLink); }} data-testid="auth-goto-register">Create an account</button></p>
      </>}
    </DialogContent>
  </Dialog>;
}

function Recovery({initial,back,done}) {
  const [number,setNumber]=useState(initial), [sent,setSent]=useState(false), [code,setCode]=useState("");
  const [password,setPassword]=useState(""), [repeat,setRepeat]=useState(""), [busy,setBusy]=useState(false);
  const [message,setMessage]=useState(""), [error,setError]=useState("");
  async function run(confirm) {
    if(busy)return;
    if(confirm && password!==repeat){setError("Passwords do not match");return;}
    setBusy(true); setError("");
    try {
      if(confirm){await api.post("/auth/recovery/confirm",{mobile:number,code,password}); done(number);}
      else {const r=await api.post("/auth/recovery/request",{mobile:number});setSent(true);setCode("");setMessage(r.data.message);}
    } catch(e){setError(apiError(e));} finally {setBusy(false);}
  }
  return <form className="space-y-3" onSubmit={e=>{e.preventDefault();run(sent);}}>
    <label className="block">Mobile number<Input required type="tel" autoComplete="tel-national" pattern="[0-9]{10}" maxLength={10} value={number} disabled={busy} onChange={e=>{setNumber(e.target.value.replace(/\D/g,""));setSent(false);setCode("");setMessage("");setError("");}}/></label>
    {message&&<p role="status" className="text-sm">{message}</p>}
    {sent&&<>
      <label className="block">WhatsApp code<Input required autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e=>setCode(e.target.value)}/></label>
      <button type="button" disabled={busy} className="text-sm underline" onClick={()=>run(false)}>Resend code</button>
      <Label htmlFor="reset-new" className="block">New password</Label><PasswordInput id="reset-new" required minLength={8} autoComplete="new-password" placeholder="At least 8 characters" value={password} onChange={e=>setPassword(e.target.value)}/>
      <Label htmlFor="reset-repeat" className="block">Confirm password</Label><PasswordInput required id="reset-repeat" autoComplete="new-password" value={repeat} onChange={e=>setRepeat(e.target.value)}/>
    </>}
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    <Button className="w-full" disabled={busy}>{busy?"Please wait…":sent?"Reset password":"Send reset code"}</Button>
    <div className="flex justify-between text-sm"><button type="button" disabled={busy} onClick={back}>Back to sign in</button><a className="underline" href="/contact">Contact VETMECH</a></div>
  </form>;
}
