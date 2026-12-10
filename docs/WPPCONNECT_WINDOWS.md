# Windows WPPConnect connector — CRM pilot

Opt-in for the existing CRM chat popup, not the registration OTP or automated
order/dispatch notification provider. No change to the existing Baileys API.
Use only an authorized test number and opted-in contacts. Unofficial WhatsApp
clients may stop working or result in account restrictions.

## Backend (deploy branch to staging first)
Set the following in private backend/.env (never commit actual credentials):
```dotenv
WPP_CRM_ENABLED=false
WPP_CRM_BRIDGE_KEY=GENERATE_A_RANDOM_32_BYTE_HEX_SECRET
WPP_CRM_SESSION=ANIMITRA-TEST
```
Generate a unique key locally (e.g. python -c "import secrets; print(secrets.token_hex(32))").
After the backend is running, set WPP_CRM_ENABLED=true and restart it.
This opts CRM manual text messages into the queue, not other notification flows.
The claim/result endpoints authenticate only with X-WPP-Bridge-Key. The
Windows agent polls HTTPS; no firewall opening, public tunnel or inbound
connection to Windows is required. Staff permissions and Do Not Contact
checks are inherited from the CRM. Pending messages expire after 24 hours;
a claim with no result becomes uncertain after 120 seconds (never auto-resend).
Only one agent and one session are supported for this pilot.

## Windows
1. Pair the selected session in the local WPPConnect manager.
2. Obtain its session bearer token locally using the server Swagger generate-token
   endpoint. Do not copy the WPPConnect administrative secret to the website.
3. Copy agent.mjs to a private local directory. Create agent.env in that
   directory with WPP_SHOP_URL=https://vetmechpharma.in (or staging origin),
   WPP_CRM_BRIDGE_KEY (same backend secret), WPP_CRM_SESSION (same session),
   WPP_SESSION_TOKEN (local bearer token), and WPP_LOCAL_HOOK_KEY (a different
   randomly generated 32-byte hex secret). Restrict the file to the Windows
   account running the agent. Never upload the actual file.
4. Run from the local directory:
```powershell
& 'C:\ANIMitra\WPPConnect\.runtime\node-v22.22.2-win-x64\node.exe' --env-file=agent.env agent.mjs
```
5. For incoming messages, add the exact URL
   http://127.0.0.1:21466/incoming/<WPP_LOCAL_HOOK_KEY> to WPPConnect's
   private WEBHOOK_ALLOWED_URLS and configure the matching session webhook
   to use that URL. Restart WPPConnect only when safe. Disable webhook
   autoDownload/readMessage if desired in its local src/config.ts and rebuild;
   the agent relays only text/captions and attachment flags, not binary data.
   Do not enable this for unrelated WhatsApp sessions.

## Validation
Run node --test tools/wpp-windows/agent.test.mjs and compile Python.
Verify unauthorized agent calls are rejected, the CRM displays online and
connected, a consented test contact's outbound text moves queued -> sending ->
sent, and an inbound reply appears only for a uniquely matched active contact.
Confirm unknown and blocked numbers are ignored and the PC offline queue works.
A send timeout is uncertain, not safe to retry automatically. Incoming relay
currently requires both services online; no durable incoming replay, media
transfer, delivery/read receipts or Windows autostart are implemented.
Disable WPP_CRM_ENABLED to stop new queue claims and restore the old CRM sender.
Review any queued/uncertain messages before re-enabling the connector.
