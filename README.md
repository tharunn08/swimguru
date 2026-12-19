# Swim Guru

Swimming academy, pool and competition platform: a public website for families (find academies and pools, compare programmes
and fees, book free trials, enrol and pay online, follow meets, results and rankings, buy swim gear) and role-based portals for
the Super Admin, academy staff and coaches, meet officials and the store manager.

## Run it

Requires **Node.js 22.13 or newer** (uses the built-in SQLite, so there is nothing to compile).

```bash
npm install
npm start            # http://localhost:3000 (website) and http://localhost:3000/app (portals)
npm test             # API and page tests
npm run seed         # wipe the local database and reload the demo data
```

The first local start loads demo data. Every demo login uses the password `password`:

| Login | Role |
|---|---|
| admin@swimmeet.local | Super Admin (platform, academies, store, meets, users) |
| academy@swimmeet.local | Academy Admin of Lanefour Aquatics |
| coach3@swimmeet.local | Academy coach (attendance for their batches) |
| store@swimmeet.local | Store Manager |
| operator@, referee@, clerk@, judge@, timer@swimmeet.local | Meet officials |
| coach@swimmeet.local, coach2@swimmeet.local | Club coaches |
| parent@swimmeet.local, swimmer@swimmeet.local | Family logins |

A live site (`ADMIN_EMAIL` and `ADMIN_PASSWORD` set) never gets demo logins. On its first start it loads the showcase
content once (four demo academies, the store catalogue with stand-in photos, one finished and one upcoming meet) so the
website is not empty; set `SEED_CONTENT=0` to start completely empty. Replace or delete the demo records in the portals.

## Website (server-rendered, `server/site/`)

| Page | Path |
|---|---|
| Home, About, Contact, For academies, Policies | `/`, `/about`, `/contact`, `/for-academies`, `/policies/{shipping,returns,privacy,terms}` |
| Find academies and pools, academy details, programmes | `/academies`, `/academies/:slug`, `/programmes` |
| Competitions, competition details and entry | `/competitions`, `/competitions/:id` (entries go through `/app#/entries`) |
| Results (live while racing, printable), rankings | `/results`, `/results/:id`, `/rankings` |
| Store, product, cart, checkout, confirmation, tracking | `/store`, `/store/:slug`, `/cart`, `/checkout`, `/order/:number`, `/track` |

Self-hosted fonts (Barlow Condensed, Schibsted Grotesk), no build step, works without JavaScript except cart and checkout.
`sitemap.xml` and `robots.txt` are generated. Stand-in photographs are Unsplash images credited in the footer; upload your
own from the portals (academy cover, pool photos, product photos).

## Portals (`/app`, single-page app in `public/`)

| Portal | Screens |
|---|---|
| Super Admin | Platform overview, academies (approve, feature, create with admin login), enquiries, payments, audit log, settings, users & clubs |
| Academy Admin | Overview, students & memberships (confirm, record payment, renew, CSV), attendance, batches, programmes, pools, coaches, fees, enquiries, public page |
| Academy coach | Attendance on a phone: pick batch and date, tap P / L / A |
| Store Manager | Overview, orders (pack, ship with tracking, deliver, cancel, packing slip), products (photos, sizes, stock), inventory, returns & refunds, sales report, categories |
| Families | Classes & fees (pay online, attendance), online enrolment, my orders, event entries, certificates |
| Meet officials | Unchanged: meet manager, lane timekeeper, referee, clerk, stroke judge, reports, certificates |

## Roles

| Role | Device | What they can do |
|---|---|---|
| Meet Director (`admin@`) | Laptop | Everything, including competition setup, users and teams |
| Results Operator (`operator@`) | Laptop | Entries, heat allocation / upload, results, marking events official. No system setup |
| Meet Referee (`referee@`) | Tablet / mobile | Approve or reject stroke judges' DQs, override any time with a reason, sign off events |
| Clerk of Course (`clerk@`) | Tablet / mobile | Scratch swimmers or mark DNS before the race |
| Lane Timekeeper (`timer@` = lane 4, `timer1@`…`timer8@`) | Mobile | Start/stop watch and submit times for their assigned lane only |
| Stroke Judge (`judge@`) | Mobile | Report infractions by lane; they stay pending until the referee decides |
| Club Admin (registers the club) | Laptop / mobile | Their club's details, coach logins, swimmers (add, approve, Excel upload), event and relay entries |
| Coach (`coach@`, `coach2@`) | Laptop / mobile | Their club's swimmers and progress, pre-meet entries, relay entries and relay orders |
| Swimmer / Parent (`swimmer@`, `parent@`) | Mobile | Register, see progress, enter events, print own certificates |
| Spectator | Mobile | No login: heat sheets, live results and reports |

The director (or operator) assigns lanes to timekeepers in Meet manager → Timekeeper lanes. Every time submission, change,
override, DQ and scratch is written to a change log (Meet manager → Change log, and on the referee screen).

## Modules

| Module | Server | Screen |
|---|---|---|
| Accounts, roles, clubs, club registration | `server/modules/auth.js` | `public/js/modules/auth.js`, `users.js`, `club.js` |
| Swimmers & progress | `server/modules/swimmers.js` | `public/js/modules/swimmers.js` |
| Competition configuration | `server/modules/competitions.js` | `public/js/modules/config.js` |
| Event entries & entry conditions | `server/modules/entries.js` | `public/js/modules/entries.js` |
| Meet manager, timekeeping, live results | `server/modules/meet.js` | `meet.js`, `timekeeper.js`, `live.js` |
| Officials (lanes, clerk, DQs, relay orders, change log) | `server/modules/officials.js` | `referee.js`, `clerk.js`, `judge.js`, `race-picker.js` |
| Excel upload (swimmers, heat lists) | `server/modules/imports.js` | shared upload dialog in `public/js/ui.js` |
| Reports | (uses results API) | `public/js/modules/reports.js` |
| Certificates | `server/modules/certificates.js` | `public/js/modules/certificates.js` |

Each server module is an Express router registered in `server/index.js`; each screen is registered in `public/js/app.js` with the roles allowed to open it.

## Feature notes

**Clubs** – a club registers itself at `#/register-club` (club name, code, city, phone and the Club Admin login). New clubs wait for the
Meet Director's approval in Users & teams. Approved clubs appear in the swimmer registration form ("Club you represent"); swimmers who pick a
club are approved by that club's admin. The Club Admin manages the club under **My club**: club details, coach logins, Excel upload of swimmers,
and event entries for the club's swimmers. Swimmers and parents can also enter events themselves when the competition allows self-entry.

**Club Excel upload** – the template has a **Swimmers** sheet and a **Club** sheet. Club admins update their club's details and add or update
their swimmers. The Meet Director can upload a whole club at once: the Club sheet creates or updates the club (approved), creates a Club Admin
login from Club Admin Email, and swimmers with an empty Team column join that club.

**Competition setup** – type (in-house, club, state, invitation), venue and dates, entry window, pool length/unit/width/depth, number of lanes,
age groups (age taken on a set date), events (single or bulk across age groups and genders, day/session, optional qualifying time),
entry conditions (max events per swimmer, max per day, max per team per event, min/max age, own age group only, own gender only,
seed time required, qualifying time enforced, self-entry allowed), and team points per place for individual and relay events.

**Heats** – automatic allocation (fastest swimmers in the last heat and centre lanes, at least 3 in the first heat), manual heat/lane changes
(swap if taken), or upload a heat list from Excel (download the current list, fill Heat and Lane, upload; preview shows problems before import).

**Times** are shown as mm:ss.hh (minutes:seconds.hundredths, e.g. 01:05.32); 01:05:32 and 65.32 are accepted as input too.

**Results** – entered by timekeepers or management; places, tie handling and team points are recalculated on every save and pushed live
to the public results page (Server-Sent Events). Management marks events official, which locks them for timekeepers.

**Excel upload of swimmers** – download the template, fill one row per swimmer, preview errors, import. Existing swimmers (same name and DOB)
are updated. Swimmer/parent emails create logins with temporary passwords shown once after import.

**Reports** – event-wise results, heat sheets with a write-in column for times, and team points / medal tally. Print or save as PDF.

**Certificates** – six built-in designs (Classic, Gold medal, Ocean wave, Modern bold, Champion ribbon, Simple & clean), fully editable
(colours, texts with placeholders, logo, A4/Letter, portrait/landscape). Batch print for top N or all finishers, with a different design per place.
**Pre-printed stock** mode prints only name, event, place, time (and optionally competition, date) at positions you set in millimetres;
upload a scan of the blank certificate to line them up on screen and print an alignment test on plain paper first.

## Going live

Environment variables for a live site:

| Variable | Example | Why |
|---|---|---|
| `SITE_URL` | `https://swimguru.in` | Canonical links, sitemap and links in emails |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | `rzp_live_...` | Online payments (store orders and membership fees). Without them the site offers cash on delivery / pay at the academy |
| `RAZORPAY_WEBHOOK_SECRET` | any long random string | Razorpay → Webhooks → `https://swimguru.in/api/payments/webhook`, events `payment.captured`, `payment.failed` |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `MAIL_FROM` | `smtp.hostinger.com` / `465` / mailbox / password / `Swim Guru <no-reply@swimguru.in>` | Order, enquiry and membership emails. Without them emails are written to the log |
| `UPLOAD_DIR` | `/home/<user>/swimguru-data/uploads` | Uploaded photos. Defaults to an `uploads` folder next to `DB_FILE` |
| `NODE_ENV` | `production` | Marks login cookies secure (HTTPS only) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | your email / a strong password | Your Meet Director login. Created on start if missing (a new, empty database gets no demo data) |
| `RESET_ADMIN_PASSWORD` | `1` | Set for one restart to reset a forgotten director password to ADMIN_PASSWORD, then remove it |
| `DB_FILE` | `/home/<user>/swimguru-data/swimmeet.db` | Keeps the database outside the deployed folder so redeploys don't wipe it |

Entry file: `server/index.js`. Node.js 22.13+ or 24. Back up the `DB_FILE` folder (database and uploads) regularly.

## Deploy on Hostinger (from GitHub)

Works on Hostinger **Node.js Web App** hosting (Business / Cloud plans) or a VPS.

1. hPanel → **Websites → Add website → Node.js Apps → Import Git repository** → pick `tharunn08/swimguru`, branch `main`.
2. Build settings:

   | Setting | Value |
   |---|---|
   | Framework | Express / Other |
   | Node.js version | **22.x** (22.13+) or **24.x** |
   | Root directory | `/` |
   | Install command | `npm ci` (or `npm install`) |
   | Build command | *(leave empty: no build step)* |
   | Entry file | `server/index.js` |

3. **Environment variables** (see `.env.example`): `NODE_ENV=production`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and
   `DB_FILE` pointing **outside** the app folder, e.g. `/home/<user>/swimguru-data/swimmeet.db`. Hostinger sets `PORT`.
4. Deploy. Open `https://<your-domain>/api/health` and check `director_login_exists: true` and `demo_logins: false`.
5. Every push to `main` redeploys (enable auto-deploy in hPanel). The database is kept because it lives outside the deployed folder.

Notes:
- No native modules: SQLite is Node's built-in `node:sqlite`, so nothing to compile on the server.
- `data/`, `*.db`, `.env` and `node_modules/` are git-ignored. Never commit the live database or secrets.
- HTTPS: enable the free SSL in hPanel. The app trusts the proxy, so secure cookies work.
- GitHub Actions (`.github/workflows/ci.yml`) runs `npm test` on Node 22 and 24 for every push and pull request.

### Local development

```bash
cp .env.example .env   # optional; or just run with defaults
npm install
npm start              # http://localhost:3000 with demo data
npm test
```
