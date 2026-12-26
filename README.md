# Kingshot Bear Trap March Planner

A single-page calculator for the Kingshot **Bear Trap** event. It works out how to split your troops across your own rally and your joiner marches to get the most bear damage, and it can measure how strong each rally leader is from your hit list after an event.

Everything runs in the browser. There is no server, no build step and no tracking. Saved accounts live in your own browser's local storage.

## What it does

- **Guide.** One question per screen, with screenshots of where to find each number in the game. Three ways in: **Set up my planner** (once: troops, marches, your rally, your guild's leaders and how strong each one is), **Before a bear** (update troops, who's joining, the opening order, caps this run and buffs) and **After a bear** (the presets you used, filled in from the plan and editable, the buffs that were running, your hits, then each leader's strength). Every answer goes into the same settings the page shows. Most steps can be skipped, and each Skip says what it keeps; Close keeps every step already answered. It opens by itself the first time someone visits (nothing saved yet), and any time from the **Guide** button next to the View switch. After a bear warns when the presets it filled in are likely stale: no plan was saved by Before a bear, or the saved one is more than 20 hours old.

- **Recommended plan.** Decides which leaders to pin a march to (join the moment their rally opens), how many marches should rotate (join whichever rally leaves next with room), and how many troops of each tier go into each preset.
- **Presets.** Troop counts per march, in the game's order (highest tier first, then Infantry, Cavalry, Archers), with a Copy button.
- **Plans.** At most four: **One joiner preset** (every march apart from your own rally uses the same preset and joins whichever rally has room, so missing a busy leader costs nothing), **Simple** (up to two pinned leaders, everything else rotating, no shared marches), **Simple + shared march** (the same plus one march shared between two leaders) and **Max damage** (whatever does the most damage). Each row says what the plan involves and its damage against the recommended plan. A more complex plan only gets its own row if it beats the simpler ones by more than 0.5%. The planner recommends Simple unless Simple + shared march adds at least 2%, or Max damage adds 3% on top of that. Tap a plan to use its presets instead.
- **Shared marches (Advanced).** One march can alternate between two leaders whose rallies open far enough apart: join one, come back, join the other. The planner finds these pairs from the launch order, keeping only pairs where the march is back in time to join the next rally at least **Join by** (0:30 by default) before it launches.
- **Formations.** Set how many presets you'll save for bear (up to 8, the game's limit). A preset's heroes can only be out in one march at a time, so your rally, each pinned march and each shared march get a preset of their own and can carry a joiner hero, while rotating marches share one preset and go without heroes (they mostly land in smaller rallies). Fewer formations means fewer pins; plans that need more presets are left out.
- **Caps and minimums.** Joiner caps and minimums, per-leader overrides, and your own march's maximum. Rotating marches skip rallies whose minimum is above their size.
- **Measure leader strengths.** Paste the presets you used, then type your hits into a grid with one row per joining leader (and You) and up to five hits each. It works out each leader's strength relative to your own rally (or to the strongest leader when you didn't lead) and updates the leader list. Set the buffs that were running during those hits; they can differ from the ones you plan with. Hits can be typed as 10415137, 10,415,137 or 10.4m. A ⚠ marks a leader whose hits fall into far-apart groups (often two presets); all of them are averaged. **Clear all** (click twice) empties the hits and presets for the next event.
- **Projected damage.** Once calibrated from your own rally's hits, the headline shows expected damage per event with a ±5% range, since leaders' own buffs, which joiner hero skills get into each rally, and normal hit-to-hit variation all move the result.

## How to use it

1. **Troops:** enter your troop counts from Troops Preview.
2. **Your marches:** march queues (your own rally doesn't use one), how many formations you want to use, whether you lead a rally, when your first rally opens on the event timer, your march maximum if you have one, which low tiers may top up your rally with (only into room left after better troops), and the attack and lethality buffs you'll have running (None, +10% or +20% each).
3. **Leaders you join:** one row per leader with their strength (you = 1.00). Tap **Joining** to switch off anyone not playing. Tick **Full early** if their rally fills before your rotating marches can get in.
4. **How rallies launch:** staggered or all at once, plus the joiner cap and minimum.
5. After the event, use **Measure leader strengths** (Advanced) to update the strengths from your actual hits.

**Simple and Advanced.** Simple shows the essentials. Advanced adds per-leader Min and Cap, the launch order, rally timing, shared marches and strength measuring. Simple ignores the settings it hides, so nothing you can't see changes the result.

**Hits come from times.** The event runs from 30:00 to 0:00 and leaders resend as soon as their march is back, so a rally opens every wait + travel (5:20 by default) and counts if it hits before 0:00. In Advanced, drag rally leaders (and yourself) into the guild's launch order: each row is a time slot one stagger (0:45 by default) after the row above. Drop a leader onto a row to open with the leaders already there, or between rows for a slot of its own; anyone under "Not on the timer" is treated as opening at 30:00. Your rally's hits come from its time (in Simple, from its Opens at field), each leader's from theirs, and a rotating march's from how much time is usually left on a rally when it joins (2:30 by default, about 9 hits). Who leads is decided each run: switching a leader off moves them to **Not joining this event** and the slots after theirs move up; switching them back on adds a slot at the end. Dragging a leader to Not joining switches them off.

Use **Save as new** to keep separate accounts.

## The model

- Damage per march is modelled as leader strength × hits × √troops, **separately for each troop type**. Extra troops of one type in the same march add less and less.
- Each march gets troops roughly in proportion to (hits × strength)². A leader twice as strong gets about four times the troops, never all of them.
- Without caps, every march gets the same mix of troop types. When a march is at its cap, its slots go mostly to archers and cavalry, which hit hardest per troop.
- Troop base attack values come from the community-published base stat tables (T1–T11).
- Attack and lethality bonuses are the rally captain's, from the Rally Bonus screen. **Your stats** (Advanced, section 2, when you lead) are used for your own rally. **Typical leader stats** (Advanced, section 3) are used for every march you send into someone else's rally; they're prefilled with the average Rally Bonus of eight guild leaders, rounded to 10s (Squads 70/30, Infantry 270/190, Cavalry 270/210, Archers 250/210). Only their balance between troop types matters: they're scaled to the same overall level as yours, so a leader's strength still means per-troop damage compared with your rally. Leaders hit with their own stats, not yours, so a march into another leader's rally gets a mix that suits a typical leader instead of one tilted toward whatever you've upgraded most.
- Assumes you can't put two of your own marches in the same rally.

This is a community model, not official game data. Measure strengths from your own hits and treat small differences between plans (about 1%) as noise.

## Hosting

The page is one static file, `index.html`, with no build step. It works on any static host, and keeps everything in the browser's local storage.

Signed out, everything stays in the browser's local storage. Sign-in with Discord, which saves settings across devices, needs the Cloudflare Pages Functions in `functions/` (shared code in `lib/app.js`) and a D1 database. Where the page is served without them (GitHub Pages, opening the file directly), the sign-in button simply doesn't appear.

### Deploying with sign-in (Cloudflare Pages + D1)

The `Test and deploy` workflow does the Cloudflare side by itself once these repository secrets exist. Until then it skips that step and only publishes to GitHub Pages.

**1. Discord app**
1. Go to <https://discord.com/developers/applications> and click **New Application**.
2. Under **OAuth2**, copy the **Client ID**, then **Reset Secret** and copy the **Client Secret**.
3. Under **OAuth2 → Redirects**, add `https://kingshot.auberon.ph/auth/discord/callback` and `https://kingshot-bear-trap.pages.dev/auth/discord/callback` (and `http://localhost:8788/auth/discord/callback` for local testing).

**2. Cloudflare API token**
1. In the Cloudflare dashboard, open **My Profile → API Tokens → Create Token → Create Custom Token**.
2. Permissions: **Account · Cloudflare Pages · Edit** and **Account · D1 · Edit**. Account resources: your account.
3. Copy the token, and your **Account ID** (shown on the account's home page, or under **Workers & Pages** in the right-hand column).

**3. Repository secrets** (**Settings → Secrets and variables → Actions → New repository secret**)

| Secret | Value |
|---|---|
| `CLOUDFLARE_API_TOKEN` | the token from step 2 |
| `CLOUDFLARE_ACCOUNT_ID` | your account ID |
| `DISCORD_CLIENT_ID` | the Client ID from step 1 |
| `DISCORD_CLIENT_SECRET` | the Client Secret from step 1 |
| `SESSION_SECRET` | any long random string, e.g. from `openssl rand -base64 32` |

Then re-run the workflow (**Actions → Test and deploy → Run workflow**). On every push to `main`, after the tests pass, it creates the `kingshot-bear-trap` D1 database and Pages project if they don't exist, applies `migrations/`, sets the two secrets on the project and deploys. The site appears at `https://kingshot-bear-trap.pages.dev`.

**4. Move kingshot.auberon.ph over (DNS stays where it is)**
1. In **Workers & Pages → kingshot-bear-trap → Custom domains**, add `kingshot.auberon.ph`. Do this first: a CNAME added before this step won't resolve.
2. At your DNS provider, change the `kingshot` record to a CNAME pointing at `kingshot-bear-trap.pages.dev`.
3. Once the custom domain shows **Active**, remove the GitHub Pages job from the workflow and the `CNAME` file, and turn off GitHub Pages.

**Run it locally**
```sh
printf 'SESSION_SECRET=any-long-random-string\nDISCORD_CLIENT_SECRET=your-secret\n' > .dev.vars
# put your Client ID into "DISCORD_CLIENT_ID" in wrangler.jsonc (don't commit it)
npm run dev    # http://localhost:8788
```

**How saving works**
- Only the Discord ID and display name are stored, plus the planner settings as one JSON row per player.
- Signed out, the page saves to the browser as before.
- On the first sign-in, this device's settings are uploaded. On a new device with nothing saved, the saved settings are loaded.
- Changes save about 1.5 seconds after you stop editing.
- Every save carries a version number. If another device saved in the meantime, the page asks whether to use the saved settings or keep this device's, instead of silently overwriting either.

### Without sign-in

**GitHub Pages:** in **Settings → Pages**, set **Source** to **GitHub Actions**. The workflow publishes `index.html` on every push to `main`, after the tests pass. The `.nojekyll` file stops GitHub Pages from running Jekyll.

**Any other static host:** serve `index.html`.

## Tests

The tests open `index.html` in headless Chromium with [Playwright](https://playwright.dev) and check both the optimizer and the page:

- presets use exactly the troops you have and stay within every cap; low tiers only go in your own rally
- more march queues never lower the most damage possible, and the most-damage plan is the best of every plan once fully optimized
- Plans lists One joiner preset, Simple, Simple + shared march and Max damage without near-duplicates, and the recommendation follows the 2% / 3% rule
- hits come from the event timings; Simple view hides advanced settings
- only rotating marches share a preset, every plan fits Formations to use, the plan says which marches go without heroes, and Formations to use stops at 8
- marches into other rallies use the typical leader mix while your rally uses your stats, at the same overall level
- the launch order: dragging onto a row, between rows and off the timer (desktop and phone width), arrow keys, saving, and staying in step with Joining (an unticked leader comes off the timer and later slots move up; ticking them again adds a slot at the end)
- measuring strengths from the hit grid, including old pasted hit lists and shorthand like 10.4m
- no sideways scrolling on a phone
- the guide: each path from start to finish, troops required on a new account, what Skip does on each step (no leaders drops the leader steps, skipped presets start everyone equal), guessing against a baseline when not leading, presets prefilled from the plan, buffs during the measured bear kept apart from planned buffs, Close and Escape, and the phone layout
- sign-in: Discord login and its state check, signed session cookies that can't be forged, settings saved with versions so a stale device can't overwrite a newer save, each player seeing only their own settings, and the page uploading, saving and asking when both copies changed
- a full recalculation of a heavy setup stays under a second, and picking a plan reuses the last search

Run them locally:

```sh
npm ci
npx playwright install chromium
npm test
```

GitHub runs them on every push and pull request (`.github/workflows/test-and-deploy.yml`). On `main`, the site is only published if they pass; failed runs keep screenshots and traces as a `test-results` artifact for a week.
