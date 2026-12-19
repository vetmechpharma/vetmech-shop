// Exercise the built signup form against local fixtures in GitHub's Linux runner.
if (process.env.GITHUB_ACTIONS !== "true" || process.platform !== "linux") process.exit(0);
const http = require("node:http"), fs = require("node:fs"), path = require("node:path");
const {execFile} = require("node:child_process");
const chrome = require("node:util").promisify(execFile);
const dist = path.resolve(process.env.BUILD_PATH || "build");
async function checkForm() {
  const get = id => document.querySelector('[data-testid="'+id+'"]');
  const wait = async fn => {for(let i=0;i<150;i++){if(fn())return;await new Promise(r=>setTimeout(r,80));}throw Error(String(fn));};
  const fill = (id,value) => {const el=get(id);Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),"value").set.call(el,value);el.dispatchEvent(new Event("input",{bubbles:true}));};
  try {
    await wait(()=>get("reg-mobile"));
    fill("reg-mobile","9876543210");
    if(window.direct){await wait(()=>get("reg-mode-password"));get("reg-mode-password").click();}
    else {
      await wait(()=>!get("reg-send-otp").disabled);get("reg-send-otp").click();
      await wait(()=>get("reg-otp"));fill("reg-otp","123456");
      await wait(()=>!get("reg-verify-otp").disabled);get("reg-verify-otp").click();
      await wait(()=>get("reg-mobile-verified"));
    }
    for(const [k,v] of Object.entries({name:"Sample",license:"Sample",password:"SamplePass123","password-confirm":"SamplePass123"}))fill("reg-"+k,v);
    for (const k of ["whatsapp","email","address","state","district","pincode"]) {
      const el=get("reg-"+k);
      if(!el.required || !el.getClientRects().length)throw Error("Required field hidden: "+k);
    }
    if(!get("reg-district").disabled) throw Error("District should require a state");
    const select=(k,v)=>{const el=get("reg-"+k);el.value=v;el.dispatchEvent(new Event("change",{bubbles:true}));};
    select("state","Tamil Nadu");
    await wait(()=>!get("reg-district").disabled);
    select("district","Tiruppur");
    await wait(()=>get("reg-district").value==="Tiruppur");
    select("state","Kerala");
    await wait(()=>!get("reg-district").value);
    if(Array.from(get("reg-district").options).some(o=>o.value==="Tiruppur")) throw Error("Stale district");
    select("state","Tamil Nadu");select("district","Tiruppur");
    for(const [k,v] of Object.entries({whatsapp:"9876543210",email:"sample@example.com",address:"12 Sample Street",pincode:"641601"}))fill("reg-"+k,v);
    await wait(()=>!get("reg-submit").disabled);
    if(document.documentElement.scrollWidth>innerWidth+2)throw Error("overflow "+document.documentElement.scrollWidth+" vs "+innerWidth);
    get("reg-submit").click();
    await wait(()=>get("auth-pw-login"));
    document.body.dataset.result="pass";
  }catch(e){document.body.dataset.result="failure "+e.message;}
}
let direct=false, submitted=false;
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,"http://localhost").pathname;
  if(url==="/admin/reports"){
    res.setHeader("Content-Type","text/html");
    res.setHeader("Content-Security-Policy","default-src 'self' 'unsafe-inline' data: blob:");
    res.end(fs.readFileSync(path.join(dist,"index.html"),"utf8").replace("<head>",'<head><script>localStorage.setItem("vm_admin_token","fixture")</script>'));return;
  }
  if(url.startsWith("/api/")){
    let raw="";req.on("data",b=>raw+=b);req.on("end",()=>{
      const replies={"/api/auth/registration-policy":{allow_without_otp:direct},"/api/auth/otp/request":{sent:true,message:"Test"},"/api/auth/otp/verify":{mobile:"9876543210",verification_token:"fixture"},"/api/auth/register":{registered:true,status:"pending",message:"Test"}};
      replies["/api/auth/admin/me"]={name:"Fixture",role:"super_admin",permissions:["*"]};
      replies["/api/admin/reports/summary"]={total_orders:1,total_value:240,most_reordered:[]};
      if(url.startsWith("/api/admin/reports/business/")) replies[url]={
        sales:240,orders:1,cancelled:0,buyers:1,repeat:0,free:0,registrations:1,chats:1,visitors:2,converted:1,
        pending:1,outstanding:100,target:480,can_edit:true,trend:Array.from({length:6},(_,i)=>({month:"2026-0"+(i+1),sales:240})),
        groups:{Products:[{name:"FixturePack",qty:2,orders:1,sales:240}]},campaigns:[{name:"WinterCampaign",visits:2,converted:1}]};
      if(url==="/api/auth/register"){const body=JSON.parse(raw);submitted=body.district==="Tiruppur"&&body.state==="Tamil Nadu"&&body.address==="12 Sample Street"&&body.email==="sample@example.com"&&body.whatsapp==="9876543210"&&body.pincode==="641601"&&body.registration_mode===(direct?"password":"otp")&&(direct?!body.verification_token:body.verification_token==="fixture");}
      res.setHeader("Content-Type","application/json");res.end(JSON.stringify(replies[url]||{items:[]}));
    });return;
  }
  if(url==="/register"){
    res.setHeader("Content-Type","text/html");
    res.setHeader("Content-Security-Policy","default-src 'self' 'unsafe-inline' data: blob:");
    res.end(fs.readFileSync(path.join(dist,"index.html"),"utf8").replace("</body>","<script>window.direct="+direct+";("+checkForm.toString()+")()</script></body>"));return;
  }
  const file=path.resolve(dist,"."+url);
  if(!file.startsWith(dist+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end();return;}
  res.setHeader("Content-Type",url.endsWith(".js")?"application/javascript":url.endsWith(".css")?"text/css":"application/octet-stream");fs.createReadStream(file).pipe(res);
});
server.listen(0,"127.0.0.1",async()=>{
  try{
    for(const width of [390,1366])for(const mode of [false,true]){
      direct=mode;submitted=false;
      const {stdout}=await chrome("google-chrome",["--headless","--disable-gpu","--no-sandbox","--disable-background-networking","--window-size="+width+",850","--virtual-time-budget=16000","--dump-dom","http://127.0.0.1:"+server.address().port+"/register"],{timeout:35000,maxBuffer:5000000});
      const result=stdout.match(/data-result="([^"]*)"/)?.[1];
      console.log("Signup",width,mode?"password":"OTP",result,submitted);
      if(result!=="pass"||!submitted)throw Error("Signup check failed");
    }
    for(const width of [390,1366]){
      const {stdout}=await chrome("google-chrome",["--headless","--disable-gpu","--no-sandbox","--disable-background-networking","--window-size="+width+",850","--virtual-time-budget=12000","--dump-dom","http://127.0.0.1:"+server.address().port+"/admin/reports"],{timeout:35000,maxBuffer:5000000});
      for(const label of ["FixturePack","WinterCampaign","50.0%","Save target","Export CSV"])if(!stdout.includes(label))throw Error("Analytics missing "+label+" "+width+" "+stdout.replace(/<[^>]+>/g," ").trim().slice(-200));
      console.log("Analytics",width,"pass");
    }
  }catch(e){console.error(e.message.slice(0,350));process.exitCode=1;}finally{server.close();}
});
