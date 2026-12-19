from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics as fm
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.utils import simpleSplit
from pathlib import Path
import math
for a,b in [('Reg','segoeui'),('Bold','seguisb'),('Heavy','segoeuib'),('Ser','georgia'),('Mono','consola'),('MB','consolab')]:
    fm.registerFont(TTFont(a,'C:/Windows/Fonts/'+b+'.ttf'))
out='output/pdf/SEctOr-developer-handbook.pdf'
c=canvas.Canvas(out,pagesize=A4,pageCompression=1)
c.setTitle('SEctOr | Developer handbook');c.setAuthor('SEctOr engineering'); c.setSubject('Product, design, architecture and first contribution')
W,H=A4;L=42;R=W-L;D=R-L
ink='#122744';body='#2E415A';gray='#526783';blue='#224DBB';ice='#E9F0FF';paper='#F6F8FC';edge='#D8E0ED';teal='#09625C';mint='#E4F5F0';white='#FFFFFF';gold='#92520D';cream='#FFF2DE'
def box(x,t,w,h,col,rad=0):
    c.setFillColor(HexColor(col));c.roundRect(x,H-t-h,w,h,rad,fill=1,stroke=0)
def line(x,t,x2,t2,col=edge,lw=.65):
    c.setLineWidth(lw);c.setStrokeColor(HexColor(col));c.line(x,H-t,x2,H-t2)
def txt(x,t,s,size=11,f='Reg',co=ink,a='left'):
    c.setFillColor(HexColor(co));c.setFont(f,size)
    w=fm.stringWidth(s,f,size)
    left=x if a=='left' else x-w if a=='right' else x-w/2
    if left < -0.1 or left+w>W+.1: print('OVERFLOW',s)
    c.drawString(left,H-t-size*.8,s)
def wrap(s,w,size=11,f='Reg'):
    return simpleSplit(s,f,size,w)
def para(x,t,s,w,size=11,f='Reg',co=body,lh=15.7):
    for q in wrap(s,w,size,f):
        if fm.stringWidth(q,f,size)>w+.4: print('LONG',q)
        txt(x,t,q,size,f,co); t+=lh
    return t
def link(n,x,t,w,h):c.linkRect('',f'p{n}',(x,H-t-h,x+w,H-t),relative=0,thickness=0)
def book(n,s):
    c.bookmarkPage(f'p{n}');c.addOutlineEntry(f'{n:02}   {s}',f'p{n}',0)
def logo(x,t,co):
    for i,k in enumerate([8,15,21]):box(x+i*6,t+21-k,4,k,co,1)
def arrow(x,y,x2,y2,col=blue):
    line(x,y,x2,y2,col,1.25);angle=math.atan2(y2-y,x2-x)
    for ad in [-.55,.55]:line(x2,y2,x2-5*math.cos(angle+ad),y2-5*math.sin(angle+ad),col,1.2)
def page(i,group,title,sub):
    global n,y
    n=i;book(i,title);logo(L,26,blue);txt(L+26,28,'SEctOr',15,'Heavy')
    txt(L+95,32,'DEVELOPER HANDBOOK',8.8,'Bold',gray)
    txt(R,32,'CONTENTS    /    02',9,'MB',blue,'right');link(2,R-105,20,105,32)
    line(L,59,R,59)
    txt(L,78,f'{n:02}   /   '+group.upper(),9.6,'MB',teal)
    size=min(27, D/fm.stringWidth(title,'Ser',1))
    txt(L,98,title,size,'Ser'); y=para(L,141,sub,D,12,'Reg',gray,17)+15
def finish(src):
    global y
    print(n,round(y))
    if y>762: print('TOO LOW',n)
    line(L,771,R,771);txt(L,782,'SOURCE',8.5,'MB',teal)
    for i,s in enumerate(src.split('|')):
        txt(L+48,781+i*13,s,8.5,'Mono',gray)
        for q in s.split('  /  '):
            if not Path(q).exists():print('PATH?',q)
    txt(R,783,str(n).zfill(2),13,'MB',blue,'right');c.showPage()
def head(s):
    global y
    txt(L,y+3,s,14.2,'Heavy');y+=26
def p(s):
    global y
    y=para(L,y,s,D)+10
def step(num,title,desc):
    global y
    box(L,y,27,25,ice,6);txt(L+13.5,y+7,str(num).zfill(2),11,'MB',blue,'center')
    txt(L+39,y,title,11.9,'Bold');y=para(L+39,y+18,desc,D-39,10.7,'Reg',body,14.9)+13
def note(title,s,kind=0):
    global y
    tint,co=[(ice,blue),(mint,teal),(cream,gold)][kind]
    h=37+15*len(wrap(s,D-30,10.7))
    box(L,y+2,D,h,tint,7);txt(L+14,y+12,title.upper(),9,'MB',co)
    para(L+14,y+29,s,D-30,10.7,'Reg',ink,15);y+=h+14
def code(s):
    global y
    lines=s.split('|');h=22+len(lines)*15
    box(L,y,D,h,ink,7)
    for i,q in enumerate(lines):txt(L+14,y+11+i*15,q,10.1,'Mono','#F2F7FF')
    y+=h+(7 if n==7 else 14)
def table(labels,rows,widths,mono=False):
    global y
    ws=widths+[D-sum(widths)]
    for a,row in enumerate([labels]+rows):
        cells=row.split('|');assert len(cells)==len(ws)
        fonts=['Bold' if a==0 else ('MB' if mono else 'Bold') if i==0 else 'Reg' for i in range(len(ws))]
        sz=9.5 if a==0 else 10.25
        h=max(len(wrap(s,w-19,sz,f)) for s,w,f in zip(cells,ws,fonts))*14+(9 if n in (6,8,12,18,22) else 12)
        box(L,y,D,h,ink if not a else (paper if a%2 else white))
        x=L
        for j,(s,w,f) in enumerate(zip(cells,ws,fonts)):
            para(x+9,y+(4 if n in (6,8,12,18,22) else 5.5),s,w-19,sz,f,white if not a else (blue if j==0 else body),14);x+=w
        y+=h;line(L,y,R,y)
    y+=14
def flow(items):
    global y
    gap=19;w=(D-gap*(len(items)-1))/len(items)
    for i,v in enumerate(items):
        x=L+i*(w+gap);t,d=v.split('|')
        box(x,y,w,58,mint if i==len(items)-1 else ice,7)
        txt(x+w/2,y+12,t,11,'Bold',teal if i==len(items)-1 else blue,'center')
        txt(x+w/2,y+32,d,9,'Reg',ink,'center')
        if i<len(items)-1:arrow(x+w+3,y+29,x+w+gap-3,y+29)
    y+=76

book(1,'Developer handbook')
box(0,0,W,H,ink);box(0,0,W,8,'#80DACA')
logo(L,48,'#98E9D7');txt(L+28,48,'SEctOr',21,'Heavy',white)
txt(R,56,'ENGINEERING   /   01',10,'MB','#AFC6E4','right')
txt(L,144,'Developer',53,'Ser',white);txt(L,205,'handbook',53,'Ser',white)
para(L,300,'A step-by-step guide to the NGO platform, from the first website check to a verified change.',456,17,'Reg','#CEDDEF',25)
line(L,403,R,403,'#486484');txt(L,423,'ONE REQUEST THROUGH THE SYSTEM',10,'MB','#99E5D5')
for i,(t,d) in enumerate([('Website','React'),('API','Fastify'),('Queue','Redis'),('Worker','Chromium')]):
    x=L+i*133
    box(x,469,111,71,'#213D65' if i<3 else '#9CE7D9',8)
    txt(x+13,484,t,14,'Bold',white if i<3 else ink)
    txt(x+13,509,d,10,'Mono','#C7DAF8' if i<3 else ink)
    if i<3:arrow(x+114,504,x+129,504,'#9CE7D9')
line(L+454,540,L+454,575,'#92B6E6',1.3);line(L+454,575,L+188,575,'#92B6E6',1.3)
arrow(L+188,575,L+188,542,'#92B6E6')
txt(L+321,587,'Saved report in PostgreSQL',11,'Reg','#BED2EF','center')
txt(L,700,'SOURCE SNAPSHOT',9.5,'MB','#99E5D5');txt(L,721,'fix/free-starter-ready    /    e3ffdf3',12,'Mono',white)
txt(L,774,'19 December 2026',11,'Reg','#C4D7EE')
txt(R,774,'Open contents   >',11,'Bold',white,'right');link(2,R-115,755,115,42);c.showPage()

page(2,'Orientation','Choose your starting point','Read in order for a first walkthrough. Select a chapter below to jump in. The Contents link on every page brings you back here.')
entries=[('Product and pricing',['A first customer journey','Plans and capabilities']),('System and setup',['Architecture map','Repository and tools','Run the stack locally']),('The web application',['Frontend and routing','Design system and states']),('Server and storage',['Backend request handling','Identity and permissions','Data model']),('Workflows in detail',['Seven-check audit','Full report pipeline','WordPress change','Content and campaigns','Connected services']),('Developer practice',['API quick reference','First code change','Tests and debugging','Deployment and recovery','Learning path'])]
j=3
for i,(section,rows) in enumerate(entries):
    col=i%2; band=i//2; x=L+col*263;top=193+[0,144,285][band]
    txt(x,top,section,13,'Heavy',ink)
    for k,entry in enumerate(rows):
        yy=top+27+27*k;txt(x,yy,str(j).zfill(2),10.5,'MB',blue);txt(x+26,yy,entry,10.8,'Reg',body)
        line(x,yy+19,x+241,yy+19);link(j,x,yy-3,240,24);j+=1
y=666
note('How to use the examples','All paths start at the repository root. The examples use fictional data. The guide describes source behavior at the stated commit. Provider access, deployment health and real delivery require separate checks.',1)
finish('README.md  /  PROJECT.md  /  CLAUDE.md')
page(3,'Product','What the customer is trying to do','Imagine a communications officer at a small NGO. A director asks why their website is hard to find and what the team can do about it this week.')
step(1,'Get an answer before creating an account','The officer enters a public website address. SEctOr returns seven checks, a score and explanations. The public result is temporary. The service records usage events including the audited URL.')
step(2,'Save the work for the organization','Signup can carry the site address forward. The first signed-in audit can run automatically. A saved result has findings and a timestamp that the team can revisit on the Website page.')
step(3,'Choose a specific improvement','A missing organization description in machine-readable page data is a candidate for the supported WordPress fix. A weak heading structure needs manual editing. The interface should explain the difference.')
step(4,'Get a report a director can read','With a paid plan and verified ownership, the team can request a deeper crawl and download a PDF. The report states what was checked and recommends actions in priority order.')
step(5,'Keep communicating after the fix','Growth adds a second workflow. Staff enter source facts, write or generate a draft, check consent, approve a version and plan a publication date. The team still controls publication.')
head('Who makes each decision?')
p('The organization owner manages access. Staff work on permitted tasks. Viewers read authorized records. SEctOr operations staff handle invoices and activation separately from the NGO workspace.')
note('A useful first question','When a feature seems missing, identify the organization, role, plan and setup state before treating it as a bug.',1)
finish('docs/product/product.md  /  apps/api/test/starter-journey.test.ts|apps/web/src/app/signup/page.tsx  /  apps/web/src/app/audits/page.tsx')

page(4,'Product','What each plan unlocks','The organization owns the plan. The same user interface can show different tools because permissions, verified ownership and provider setup also matter.')
table('Plan|Price before GST|What the team can use',[
'Free|INR 0|Public website check, saved workspace audits and manual guidance.',
'Starter|INR 1,999 once|One organization website, verified report and supported WordPress structured-data fix with restore.',
'Growth|INR 5,999/month|Starter tools plus content, three seats, calendar, campaigns, peer comparison and eligible research history.',
'Pro|INR 12,999/month|Waitlist. Adds assisted Postiz draft handoff when connected. No current fixed drafting cap.',
'Max|INR 21,999/month|Waitlist. Includes the Ad Grants entitlement. Live monitoring remains unavailable.'],[76,122])
head('How a purchase works')
p('A request saves the buyer’s details for operations. Operations contacts the buyer, checks the organization, issues an invoice, reconciles payment and activates access. A form submission alone cannot change the plan.')
flow(['Request|Saved lead','Invoice|Ops checks price','Payment|Reconciled','Activation|Access changes'])
p('For an eligible same-organization upgrade, the one-time Starter credit reduces the first monthly Growth base price from INR 5,999 to INR 4,000. The Growth payment must fall within 30 elapsed days of Starter payment. Annual billing is excluded.')
note('Two different questions','hasFeature checks plan eligibility. The capabilities API reports what is ready, configured, awaiting setup, unavailable or locked. A configured key still needs a successful provider call.')
finish('packages/shared/src/plans.ts  /  packages/shared/src/readiness.ts|apps/api/src/lib/plan-invoicing.ts  /  docs/plans/starter-audit-offer-2026-12-17.md')

page(5,'Architecture','One product, three processes','SEctOr is a modular monolith. Teams share one codebase, common business rules and one primary database. Web, API and background work run in separate processes.')
def node(x,t,w,title,caption,clr=ice):
    box(x,t,w,55,clr,7);txt(x+w/2,t+11,title,11.8,'Heavy',ink,'center');txt(x+w/2,t+31,caption,9.4,'Reg',body,'center')
t=y
box(L,t,D,268,paper,10)
node(57,t+18,131,'Browser','User and session',white);node(231,t+18,132,'Next.js','Pages on port 3000');node(405,t+18,132,'Fastify','API on port 4000')
arrow(188,t+46,230,t+46);line(121,t+73,121,t+92,blue,1.2);line(121,t+92,439,t+92,blue,1.2);arrow(439,t+92,439,t+74)
txt(280,t+78,'Browser calls the API with a cookie',9.2,'Bold',blue,'center')
node(405,t+121,132,'PostgreSQL','Records and reports',mint);node(231,t+121,132,'Redis','BullMQ job queue',cream);node(57,t+121,131,'Worker','Chromium and PDF')
arrow(502,t+73,502,t+120);line(471,t+73,471,t+107,blue,1.2);line(471,t+107,297,t+107,blue,1.2);arrow(297,t+107,297,t+120);arrow(230,t+148,189,t+148)
line(121,t+176,121,t+205,teal,1.2);line(121,t+205,472,t+205,teal,1.2);arrow(472,t+205,472,t+177,teal)
txt(297,t+212,'Worker saves results for the API to read',9.3,'Bold',teal,'center')
txt(297,t+242,'In production, Caddy routes the web and API hosts separately.',9.3,'Reg',gray,'center')
y=t+286
head('Two request patterns')
p('Immediate work. The API calls the crawler library directly for a quick audit and returns the result in that same HTTP request. An audit worker also exists, but these routes do not wait on that queue.')
p('Background work. The API records a full report, enqueues its identifiers and replies with HTTP 202. A worker collects evidence, generates the file and saves the result. The web app checks for completion.')
note('Why separate the worker?','A browser crawl can take minutes. Isolating it keeps browser memory and slow sites away from ordinary account and editing requests. The report worker runs one report at a time per process.',1)
finish('apps/api/src/app.ts  /  services/workers/src/index.ts  /  infra/Caddyfile|docs/decisions/ADR-0001-modular-monolith.md  /  docker-compose.yml')

page(6,'Architecture','Where the code lives','A monorepo keeps several applications and libraries in one Git repository. pnpm links local packages. Turborepo runs their build, test and development scripts.')
table('Start here|Responsibility and main tools',[
'apps/web|Next.js 14 App Router and React 18. Renders pages, handles forms and sends browser requests.',
'apps/api|Fastify 5 on Node.js. Zod validates request shapes. Route modules enforce the business rules.',
'packages/db|Drizzle ORM maps TypeScript objects to PostgreSQL tables. The tenant wrapper keeps organization queries together.',
'packages/shared|Plans, readiness, network checks and scoring utilities used across processes.',
'services/crawler|Undici fetches public responses. Cheerio reads the returned HTML for audits and comparisons.',
'services/workers|BullMQ and Redis run background jobs. Playwright controls Chromium. Lighthouse and axe-core collect diagnostics.',
'packages/connectors|Adapters for services such as email, WordPress and Postiz. Keep vendor details behind these boundaries.',
'packages/ai|Provider abstraction for language-model assistance. Manual drafts remain available without a model.',
'packages/ad-grants|Rules and gateway interfaces for grants checks. Provider availability is a separate concern.',
'packages/skills|Loads domain guidance from Markdown files under the root skills directory.'],[153],True)
head('What else belongs to this repository?')
p('The WordPress plugin is PHP code under plugins/wordpress. The infra directory contains proxy and deployment support. The docs directory holds product decisions, operating procedures and proposals.')
note('Reading order','Start with the current code and tests. Consult docs/decisions for rationale. Check proposal status before assuming an idea in docs/plans is available to customers.')
finish('package.json  /  pnpm-workspace.yaml  /  turbo.json  /  README.md|packages/skills/src/index.ts  /  services/workers/package.json')

page(7,'Local development','Run a local workspace','Use a current Node.js 20 or newer installation, the repository’s pnpm 9.12.0 and Docker Compose. Run these PowerShell commands from the repository root.')
step(1,'Check the tools and prepare the environment','Keep any existing .env. Enter the values below before starting the services.')
code('node --version|pnpm --version|docker compose version|if (!(Test-Path .env)) { Copy-Item .env.example .env }')
p('Set POSTGRES_PASSWORD and a matching DATABASE_URL for the local database. Set REDIS_URL and keep CREDENTIAL_ENCRYPTION_KEY stable. A fresh key is 32 random bytes encoded as base64. Reuse the original key for an existing workspace.')
step(2,'Install and start the dependencies','Use a fresh local database for onboarding. For existing data, review migration 0010 and back up before proceeding. Never run the test suite against customer data.')
code('pnpm install --frozen-lockfile|docker compose up -d postgres redis|pnpm db:migrate|pnpm dev')
step(3,'Verify in a second terminal','Open http://localhost:3000 and use localhost consistently. The API defaults to port 4000. Expect a healthy database and a ready migration status.')
code('curl.exe http://localhost:4000/health|curl.exe http://localhost:4000/health/ready')
note('Optional local demos','With the stack running, use pnpm demo:seed on an explicit loopback database and open /demo. For full reports, install the worker browser with pnpm --filter @sector/workers exec playwright install chromium.',1)
finish('README.md  /  .env.example  /  apps/api/src/env.ts|packages/db/src/migrate.ts  /  docs/runbooks/pilot-onboarding.md')
page(8,'Frontend','Follow a click through React','Start at apps/web/src/app. A folder with page.tsx defines a screen. Shared controls, the signed-in shell and the API helper live under apps/web/src/lib.')
table('Browser route|What to inspect',[
'/ and /pricing|The public page renders AuditForm and the plan offers. The form sends the visitor’s URL to the public endpoint.',
'/signup and /login|Create an organization or start a session. A website carried through signup can trigger the first saved audit.',
'/dashboard|Overview loads organization results and chooses a next step. Read the empty and error states separately.',
'/audits|The Website screen owns quick checks, change history, full reports and the embedded research panel.',
'/content, /calendar|Content Studio manages drafts and consent. The calendar manages dates and assignments.',
'/campaigns|Prepare posts from existing assets. Monthly packs require a separate pilot flag.',
'/account and /plan|Organization settings, invitations, usage, plan comparisons and connection readiness.'],[146],True)
head('Example · Opening an existing audit')
flow(['AppShell|Current user','Audits|History list','api<T>()|Fetch details','AuditMap|Render findings'])
p('Workspace wraps signed-in routes with AppShell. The page uses the selected ID to request GET /audits/:id. The helper includes the session cookie and turns unsuccessful responses into ApiError. useGuard can send an expired session to login. The page stores the selected audit and findings together.')
note('Practical debugging','If the page loads but a panel stays empty, inspect the API response for that panel. HTTP 200 for a Next.js page only proves that the page was delivered.')
finish('apps/web/src/app/audits/page.tsx  /  apps/web/src/lib/ui.tsx|apps/web/src/lib/api.ts  /  apps/web/src/lib/workspace.tsx  /  apps/web/src/app/AuditForm.tsx')

page(9,'Frontend','Design for one next action','A communications officer should be able to identify the next useful task on a phone. Use the current design system as a starting point and verify the actual CSS before changing a token.')
head('An example of the information hierarchy')
t=y;box(L,t,D,138,'#F5F6F4',8);box(L+12,t+10,114,118,'#0F3326',7)
txt(L+25,t+24,'SEctOr',13,'Heavy',white)
txt(L+25,t+55,'Overview',9.6,'Reg','#DDECE5');box(L+20,t+74,97,24,'#245341',5)
txt(L+26,t+80,'Website',10,'Bold',white)
box(L+138,t+10,D-150,118,white,7)
txt(L+153,t+22,'Example finding',9,'Bold',gray)
txt(L+153,t+42,'Add your organization details',15,'Heavy','#171A19')
txt(L+153,t+67,'Check the name and website before making a change.',10,'Reg',body)
box(L+153,t+89,122,27,'#0B6B48',6);txt(L+214,t+97,'Review change',10,'Bold',white,'center')
txt(L+291,t+96,'See manual steps',10,'Bold',teal)
y=t+146;txt(L,y,'Illustrative layout for a connected, eligible site. It is not a capture of a live account.',9.2,'Reg',gray);y+=26
table('Decision|Implementation guidance',[
'Navigation|Use the plan-aware app shell. On small screens the sidebar becomes a drawer. Keep the current location visible.',
'Type and color|Public Sans for interface text, Newsreader for report display. Use pine for primary actions, amber for attention and red for a failure.',
'Action order|Put the finding first. Explain its effect. Show one main button and keep manual help nearby.',
'Accessibility|Use real buttons, labels and headings. Restore focus after dialogs. Combine status color with words. Check keyboard and zoom.'],[124])
head('Design the states before adjusting spacing')
p('Sketch loading, first use, partial results, failure, success and read-only access. A failed request needs an explanation and a retry. A missing result cannot establish that all checks passed.')
note('Design source','layout.tsx loads theme.css after globals.css. For example, --pine resolves to --brand (#0B6B48). Check both light and dark values before changing an alias.',1)
finish('apps/web/DESIGN.md  /  apps/web/src/app/globals.css  /  apps/web/src/app/theme.css|apps/web/src/lib/ui.tsx  /  apps/web/src/app/layout.tsx')

page(10,'Backend','How Fastify handles a request','The API validates requests, checks permissions and controls data changes. A route combines an HTTP method and a path. A handler is the function that produces its response.')
step(1,'Start with the composition root','apps/api/src/index.ts creates the server. buildApp in app.ts registers cookies, allowed browser origins, route limits, the error handler and feature modules. It can accept test doubles for external dependencies.')
step(2,'Find the route and its guards','In routes/org-audits.ts, GET /audits requires authentication. POST /audits also needs an owner or staff role. A paid endpoint can add requireFeature. Read the preHandler list before editing business logic.')
step(3,'Validate the input and resolve the organization','Zod checks submitted fields. Authenticated code gets the organization from request.auth. Each organization query uses scopedDb. A website audit checks the saved website before the crawler is called.')
step(4,'Do the work and return a precise result','A saved audit creates an audit row and findings, then returns 201. Starting a background report returns 202. A plan denial or an invalid website should take an explicit error path.')
head('A representative read handler')
code('app.get("/audits", { preHandler: authenticate }, async (request) => {|  const db = scopedDb(request.auth!.organizationId)|  return db.audits.list()|})')
p('This abbreviated TypeScript example follows the existing route. The exclamation mark signals that authentication already established the context. The runtime guard supplies that guarantee.')
note('Error handling','Return an actionable message for expected failures. The central error handler logs unexpected details on the server and sends a generic 500 response to the browser.',2)
finish('apps/api/src/index.ts  /  apps/api/src/app.ts|apps/api/src/routes/org-audits.ts  /  apps/api/src/auth/plan.ts')

page(11,'Backend','Who can read or change a record?','A tenant is one customer organization. A session identifies the user. Membership connects that user to an organization and supplies the role used on each request.')
flow(['Login|Check password','Cookie|Opaque token','Membership|Org and role','Scoped data|Allowed rows'])
head('What happens at login')
p('The server checks an Argon2 password hash. It puts a random session token in the HttpOnly sector_session cookie and stores a SHA-256 hash of the token in PostgreSQL. The session lifetime is 30 days. HTTPS controls the Secure cookie setting.')
p('For a protected route, the middleware resolves a valid session and exactly one membership. With zero or multiple memberships, authentication fails. The current product does not offer a workspace switcher for one identity with many memberships.')
table('Decision|Example',[
'Identity|No valid session means the user must sign in again.',
'Role|Owner and staff can run organization audits. A viewer can read authorized history. Invitations require the owner.',
'Plan|A Growth organization can create content. A Starter organization has website tools but no content entitlement.',
'Prerequisite|An eligible paid organization must also prove ownership of the saved website for a full report.',
'Tenant|A valid report ID belonging to another organization must never return that organization’s document.'],[108])
note('Two login limits','The branch exempts the local loopback dev script from the per-client login rate limit. The separate per-account failed-login counter still applies. Development behavior is a poor proxy for production throttling.',2)
finish('apps/api/src/auth/session.ts  /  apps/api/src/auth/middleware.ts|apps/api/src/auth/login-limit.ts  /  apps/api/src/routes/auth.ts')

page(12,'Storage','Read the data model','PostgreSQL keeps durable product state. Drizzle defines the TypeScript mapping. Read schema.ts for structure, then tenant-scope.ts for the queries a feature may perform.')
head('How identity reaches a finding')
flow(['users|A person','memberships|Role and org','organizations|Plan and ID','audits|Saved checks'])
p('One audit has many findings. Each finding stores the audit ID, organization ID, check identifier, weight, pass flag and detail. A finding can lead to a change record in remediation_logs. A full report has its own lifecycle and storage.')
table('Area|Tables to follow',[
'Account|organizations, organization_profiles, users, memberships, sessions, invitations and password_reset_tokens.',
'Audit and ownership|audits, findings, site_verifications, platform_connections and remediation_logs.',
'Full reports|reports stores state, summary JSON, HTML and PDF bytes. Query the appropriate download endpoint only when needed.',
'Research|research_audits, research_findings and review_edits support reviewed findings. reference_sources is a shared library.',
'Communications|brand_kits, consent_records, content_assets and calendar_items. Campaign groups and pack tables track the pilot.',
'Operations|plan_requests, security_event_log and funnel_events serve distinct billing, event and measurement purposes.'],[128])
head('When changing the schema')
p('Review the approved requirement and affected queries. Generate a migration, inspect the SQL and rehearse both a fresh database and an upgrade. A TypeScript change by itself cannot update an existing database.')
note('Common mistake','A filter on a record ID alone does not establish access. Start organization work from scopedDb with the authenticated organization ID.',1)
finish('packages/db/src/schema.ts  /  packages/db/src/tenant-scope.ts|packages/db/src/content-packs.ts  /  packages/db/drizzle/meta/_journal.json')
page(13,'Workflow 01','How the seven checks add up','The quick audit inspects the returned HTML and selected text files. Sites that assemble content in JavaScript can look sparse to this crawler. Treat the score as evidence about these checks only.')
table('Check ID|Points|What the crawler looks for',[
'schema|20|Recognized JSON-LD, including organization, article or FAQ data embedded in the page.',
'robots_txt_ai_block|15|Whether rules in robots.txt allow the checked AI crawlers to reach the homepage.',
'llms_txt|5|The presence of the site’s llms.txt resource.',
'heading_hierarchy|15|Exactly one H1 and at least one H2 heading.',
'faq_pairs|20|Recognizable question and answer patterns.',
'front_loaded_stat|15|An early numerical fact in the page content.',
'freshness|10|A date, update label or other recognized freshness signal.'],[155,58],True)
head('Worked example · A score of 65')
p('Suppose the site fails schema and heading hierarchy. It loses 20 and 15 points. The remaining five checks total 65. If the only change is a passing schema check, the next score is 85.')
for label,value in [('First run',65),('After recheck',85)]:
    txt(L,y+1,label,10.5,'Bold');box(L+94,y+3,D-157,9,ice,4);box(L+94,y+3,(D-157)*value/100,9,teal if value==85 else blue,4)
    txt(R,y,f'{value} / 100',10.5,'MB',ink,'right');y+=25
y+=5
p('The service reports response time separately. Neither a fast response nor a high score proves search ranking, traffic growth or donor conversion.')
note('Trace the request','POST /audit returns a public result. POST /audits uses the saved organization website and persists results. Both call runAudit. Check which URL the form submitted before investigating missing history.',1)
finish('services/crawler/src/audit.ts  /  apps/api/src/routes/audit.ts|apps/api/src/routes/org-audits.ts  /  apps/api/src/lib/funnel.ts')

page(14,'Workflow 02','How a full report becomes a PDF','A full report can take several minutes. A durable report record lets a user leave the page, return and retrieve the result after the worker finishes.')
step(1,'Verify the correct site','The user saves the website and proves ownership through the supported WordPress, homepage tag or DNS method. The API checks that the stored verification matches the current host.')
step(2,'Reserve a report','POST /reports checks write access, the full_report entitlement and ownership. Admission prevents overlapping reports and applies a daily limit of ten. A new record starts as queued.')
step(3,'Pass identifiers to Redis','BullMQ receives the report ID and organization ID. The API returns 202 on acceptance. A queue submission failure records a failed report and returns 503. A 202 response alone cannot establish completion.')
step(4,'Collect evidence in the worker','The report worker runs Chromium through a guarded proxy. It crawls up to 20 pages, checks links and gathers accessibility evidence. Lighthouse runs on the homepage and may also run on a second key page when time allows.')
step(5,'Create the deliverables','The worker builds prioritized actions, renders HTML, generates a PDF and stores the summary, HTML and PDF bytes in PostgreSQL. The processing budget is eight minutes. Review coverage notes when checks could not finish.')
step(6,'Return the right version to the right organization','The web page polls while a report is queued or running. A completed report exposes its saved HTML and PDF through organization-scoped routes. A failed report needs a clear explanation.')
note('Diagnose a stuck report','For queued jobs inspect Redis, the worker process and queue name. For running jobs inspect worker stage logs, Chromium availability and site reachability. Check the saved status before resubmitting.',2)
finish('apps/api/src/routes/reports.ts  /  apps/api/src/lib/report-queue.ts|services/workers/src/report/run.ts  /  services/workers/src/report/collect.ts')

page(15,'Workflow 03','A reversible WordPress change','The supported live change writes organization information as JSON-LD, a machine-readable block of data. The companion plugin manages that block. Other findings have manual instructions.')
flow(['Proposal|Read current site','Review|Compare values','Apply|Write once','Recheck|Record outcome'])
step(1,'Connect an authorized website','The site administrator installs the SEctOr Companion plugin. The organization connects its own site using an application password. The API protects stored connection credentials using the configured encryption key.')
step(2,'Read before writing','GET /findings/:id/proposal loads the saved finding and checks the website target against the connection. Review the previous value, proposed organization data and existing SEO plugins before approving.')
step(3,'Approve exactly what was reviewed','The client submits the current approval token to POST /findings/:id/remediate in apply mode. If the proposal changed, the user must review it again. A change record prevents duplicate attempts for that finding.')
step(4,'Check both storage and public output','The server compares the stored value and reruns the public check. A verified change and an applied but unverified change have different outcomes. Caches may delay detection. Inspect the result before attempting another write.')
step(5,'Restore only when the current value still matches','A confirmed restore uses the saved previous value. If another person changed the plugin value, stop and review. A stale restore must never overwrite their work.')
note('Practice on staging','Test a missing block, an existing block and a third-party edit between review and restore. Preserve before and after evidence. Never run the exercise against a customer site without authorization.',2)
finish('apps/api/src/routes/remediation.ts  /  apps/api/src/remediation/fixes.ts|plugins/wordpress/sector-companion/sector-companion.php')

page(16,'Workflow 04','From source facts to an approved post','Growth teams can prepare content manually. Model-assisted drafting depends on provider configuration. The same review and export rules apply to both paths.')
head('Example · A programme update')
p('A register contains 84 visits to a learning centre. It does not establish that 84 different children attended. Save the source fact and use the word “visits” unless the author can substantiate a distinct count.')
flow(['Source facts|Record evidence','Draft|Write or generate','Approve|Check revision','Export|Check consent'])
table('Action|What the API checks or records',[
'Create|Supply a title, content, facts and declared people or an explicit declaration that nobody is identified. A new asset uses allowance.',
'Edit|A revision number helps detect another editor’s changes. A stale save needs a refresh and review.',
'Approve|A writer checks a draft and approves a version. Send the reviewed revision to detect conflicts.',
'Export|The draft must be approved. Check applicable, active consent for declared beneficiaries. A revoked or wrong-scope consent must not unlock export.',
'Plan a campaign|Use an existing asset to create calendar entries for chosen channels. Planning a date does not publish a message.'],[119])
head('Monthly allowance and pilot packs')
p('Growth includes 15 new pieces per calendar month in India time. Manual and generated pieces share the counter. Editing or downloading again does not use another slot.')
p('The separate monthly pack pilot groups seven deliverables under one brief. Versions, reviews and manual delivery records track the handoff. Rendering finished media and sending files remain human tasks in this pilot.')
finish('apps/api/src/routes/content.ts  /  apps/api/src/routes/campaigns.ts|apps/api/src/routes/calendar.ts  /  docs/plans/monthly-content-packs-runbook.md')

page(17,'Integrations','What runs without a provider?','Start with GET /organization/capabilities. A plan can allow a feature while the current organization still needs a connection, a verified website or an enabled service.')
table('Service|Behavior at this snapshot',[
'Ask SEctOr|The assistant route matches topics and returns plan-aware guidance and links. It can work without an AI key.',
'AI writing|Generation needs the configured provider and model. Manual drafting, approval and export have their own paths.',
'Brand & Peers|An eligible owner or staff member can compare the saved site with one or two public peers. This is independent of the research queue.',
'Website research|Previously released findings appear under Website. New scans need a research queue. The default server does not supply one.',
'Email|Resend needs a verified sender and configuration. Test reset, invite and invoice delivery separately with approved inboxes.',
'Postiz|Authorized Pro and Max workspaces can send approved content as drafts after connection and checks. Publication remains manual.',
'Google Ad Grants|The worker schedules a sweep using an unavailable gateway. Stored alerts cannot establish current account health.',
'Eligibility PDF|The organization report uses saved data and the full-report feature gate. Treat the document as a product output, never official certification.'],[126])
head('Three states that users often confuse')
p('Locked means the plan excludes the feature. Needs setup means the user or operations team can complete a prerequisite. Unavailable means the service itself cannot currently perform the requested work.')
note('Troubleshooting example','If a Max customer cannot start a new research scan, check research.requestsAvailable. Raising the plan again cannot supply a missing queue.',1)
finish('apps/api/src/routes/capabilities.ts  /  packages/shared/src/readiness.ts|apps/api/src/routes/assistant.ts  /  apps/api/src/routes/competitors.ts')
page(18,'Reference','API routes by task','Paths use the API origin, locally http://localhost:4000. Replace :id with a real ID returned to the current organization. The list is a working selection of endpoints.')
table('Method and path|What it does',[
'GET /auth/me|Read identity, organization, role, plan and website.',
'POST /auth/login|Validate the submitted email and password and set the session cookie.',
'POST /auth/logout|Delete the session and clear the cookie. A successful response has no body.',
'GET /organization/capabilities|Read workflow readiness and feature access.',
'POST /audit|Run a public check with a URL.',
'POST /audits|Run and save a check of the organization’s website.',
'GET /audits/:id|Retrieve a saved audit and its findings.',
'POST /site-verification/check|Check ownership evidence for the saved site.',
'POST /reports|Request asynchronous processing of a full report.',
'GET /reports/:id/pdf|Retrieve the completed PDF as binary content.',
'GET /findings/:id/proposal|Preview a supported WordPress change.',
'POST /findings/:id/remediate|Get manual steps or apply a reviewed change.',
'POST /remediations/:id/restore|Confirm restoration of the previous managed value.',
'GET /content/workspace|Load content assets, brand kit and consent records.',
'POST /content/:id/approve|Approve an eligible draft revision.',
'POST /content/:id/export|Export after checking approval and applicable consent.'],[216],True)
note('Read the response code first','200 or 201 indicates a successful read or creation. 202 means accepted. 204 has no body. A PDF needs a binary download path because the normal api<T> helper expects JSON.')
finish('apps/api/src/routes/auth.ts  /  apps/api/src/routes/reports.ts|apps/api/src/routes/content.ts  /  apps/web/src/lib/api.ts')

page(19,'Developer practice','Your first change, step by step','Practice task for a new contributor. Show how many checks need attention beside the selected saved result. Use an existing field and keep the database unchanged.')
step(1,'Locate the screen and the response','Open apps/web/src/app/audits/page.tsx. Follow the history selection to GET /audits/:id. Inspect the findings returned by org-audits.ts. The passed field already carries the signal you need.')
step(2,'Write the behavior before editing','Use one line of plain text beside the selected result. An absent or incomplete result is pending or incomplete. A complete audit with two failures reads “2 checks need attention.” Use the singular for one.')
head('Example logic for a count')
code('type Check = { checkId: string, passed: boolean }|function countFailures(rows: Check[]) {|  return rows.filter(row => !row.passed).length|}')
p('This function counts failures only. First verify the seven expected check IDs occur exactly once in the current result. Keep incomplete data out of the success branch. Format the count at the view boundary.')
step(3,'Render from the selected result','Derive the count during rendering. Avoid a second copy of the same data in React state. Switch between two audits and make sure the label follows the selected finding list.')
step(4,'Prove that the change stays small','Cover zero, one and many failures plus a missing check. Inspect narrow screens and keyboard navigation. Confirm a viewer can read the count without seeing a change action.')
note('Review question','Could the new text accidentally claim success while data is loading? If the answer is yes, fix the state handling before polishing the label.',1)
finish('apps/web/src/app/audits/page.tsx  /  apps/web/src/lib/ui.tsx|apps/api/src/routes/org-audits.ts  /  services/crawler/src/audit.ts')

page(20,'Developer practice','Test the right layer','Use a disposable local database environment for tests. Several integration suites clear fixture tables. Confirm the database destination before starting.')
head('Start narrow, then run the repository checks')
code('pnpm --filter @sector/api exec vitest run test/starter-journey.test.ts|pnpm --filter @sector/web test|pnpm --filter @sector/shared test|pnpm exec turbo run typecheck lint test build --concurrency=1')
p('The Starter journey test exercises Fastify and PostgreSQL, including purchase state, verification, report handling, change and restore. It uses a mock WordPress server and injected queue. A real plugin, browser crawl and inbox each need a separate check.')
table('Symptom|First checks',[
'401 after login|Use localhost consistently. Inspect the cookie, allowed origin and session. Check that the account has one membership.',
'403 on a feature|Read the returned error code. Check role, plan, organization and prerequisites such as site ownership.',
'409 on a save|The revision may have changed or another job may already be active. Reload the current record before trying again.',
'429 on an action|Respect the retry window. Identify the affected endpoint and whether a per-account or per-client limit applies.',
'500 on one module|Inspect server logs with the request ID. Compare the active migration journal with the source branch.',
'503 while queuing|Verify Redis and queue submission. A job already accepted but stuck in queued state needs worker checks.'],[134])
note('Minimum test coverage for a protected change','Exercise the happy path, an expected failure, a forbidden role and an ID from a second organization. Confirm the denied request leaves the original record unchanged.',2)
finish('apps/api/test/starter-journey.test.ts  /  apps/api/vitest.config.ts|packages/db/src/test-db.ts  /  .github/workflows/ci.yml')

page(21,'Operations','Deploy and recover safely','The Compose topology places Caddy in front of the web and API processes. PostgreSQL holds durable business records. Redis coordinates jobs. A dedicated worker hosts the report browser.')
step(1,'Prepare a matching release','Read the deployment runbook. Set the public application and API URLs, configure the real proxy hostnames, verify private service connectivity and retain the correct encryption key. Avoid exposing database or queue ports publicly.')
step(2,'Rehearse the data upgrade','Make and verify a restorable backup. Compare pending migrations and stop old writers before a tier migration. Migration 0010 maps legacy Starter to Growth, Growth to Pro and Pro to Max. Record the old totals for comparison.')
step(3,'Check two different health signals','After the approved migration and restart, check both routes. The basic route runs a database query. The readiness route also checks committed migrations. Neither route proves that a browser or email provider works.')
code('GET /health        200   database reachable|GET /health/ready  200   no pending migrations|GET /health/ready  503   pending migrations or database problem')
step(4,'Smoke-test a real workflow in staging','Use an authorized test organization and website. Check signup, a saved audit, a verified report and a real PDF. For WordPress, verify the public output and restore it. Confirm reset, invite and operations emails separately.')
step(5,'Hold traffic if the release fails','Keep incompatible writers stopped. Compare logs with the deploy checklist. Use the documented restore procedure with the matching application revision. Recheck tier assignments, history, keys and sample downloads before reopening.')
note('Data handling','Keep customer identifiers, tokens, environment files and rendered reports out of shared diagnostics. Retain only the redacted evidence needed for the incident.',2)
finish('docker-compose.yml  /  apps/api/src/routes/health.ts  /  packages/db/src/migrations.ts|docs/runbooks/deployment-runbook.md  /  docs/runbooks/uptime-and-backups.md')

page(22,'Onboarding','A path for every developer','These are suggested practice assignments. Choose one by familiarity with the system. Each ends with something another developer can inspect.')
table('Experience|Start with|Show your reviewer',[
'New to web apps|Read pages 3, 5 and 7. Run a local demo and inspect a saved audit in the browser network panel.|Explain which request returns the page and which one returns findings.',
'Junior developer|Read pages 8, 9, 13 and 19. Implement the finding count exercise on a branch.|Show the complete, empty, loading and error states with focused tests.',
'Mid-level developer|Read pages 10 to 16. Trace a report from a request through the worker and database.|Explain one failed run and add a regression test without a live provider.',
'Senior or lead|Read pages 11, 12, 17 and 21. Review the tenant boundary and upgrade process.|Rehearse an upgrade and recovery against synthetic organizations. Document what remains unverified.'],[109,194])
head('Terms you will encounter')
table('Term|Meaning in this project',[
'API|The HTTP interface the browser uses to request data or actions.',
'Tenant|One NGO workspace and its organization-owned records.',
'Entitlement|Access included with a plan. Roles and setup can further restrict it.',
'Queue|A list of work items that a worker processes separately from HTTP requests.',
'Migration|A versioned database change applied in a defined order.',
'ADR|An architecture decision record describing why the team chose an approach.'],[108])
note('A good handoff','Explain the task in the user’s words, trace the request to storage, state who is allowed to perform it and demonstrate what happens when a dependency fails.',1)
finish('docs/decisions/ADR-0001-modular-monolith.md  /  docs/runbooks/go-live-checklist.md|docs/decisions/ADR-0007-browser-in-worker-for-reports.md  /  CLAUDE.md')
c.save()
