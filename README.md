# Kingshot tools

| Address | Tool |
|---|---|
| `/` | Home page |
| `/bear-trap/` | [Bear Trap March Planner](#bear-trap-march-planner) |
| `/buffs/` | [KvK Buffs Planner](#kvk-buffs-planner) |

Hosting and tests are at the end and cover both.

# KvK Buffs Planner

Players say when they can take a kingdom buff during the five days of KvK prep (Monday to Friday). The King turns that into a schedule: 48 half-hour slots a day for each buff, at most one buff per player per day. It needs the server ([deploying](#deploying-with-sign-in-cloudflare-pages--d1)); on plain static hosting its pages only say they can't load.

**Who can do what**

| Who | How they get in | What they can do |
|---|---|---|
| Site admin | Discord, with their ID in `ADMIN_DISCORD_IDS` | Add kingdoms, make a one-time King link, remove a King. Can't see rosters or schedules. |
| King | One-time link `/k/CODE`, then Discord or a password | Everything for their kingdom, including handing over to the next King and adding officers |
| Officer | One-time link `/k/CODE`, then Discord or a password | Roster, links, schedules and sharing |
| Player | Their own link `/b/CODE`, then a PIN | Their own times, and the published schedule |
| Anyone else | `/s/CODE` (expires), or `/buffs/k/<kingdom>` if the King makes it public | See published days: names and times only |

**Trust.** Kingshot has no sign-in other sites can use, so nothing here proves who someone is in the game. The admin sends the first King link through in-game mail to whoever holds the crown, that King passes it on the same way, and vouches for players by sending each one their link in-game. King and officer links work once and last 24 hours. The old King keeps access until the new one accepts. When the crown changes, links the old King made stop working; links made by the admin don't, so a King can't lock the admin out.

**Passwords.** A King or officer without Discord sets a name and password when they open their link, then signs in at `/buffs/` with the kingdom number, name and password. A password belongs to one kingdom, stops working when they lose the role, and never opens the admin pages. Ten wrong tries block the visitor for ten minutes, not the account, so nobody can lock a King out. Changing it signs out every other device. There's no email reset: for a King, the admin sends a new King link; for an officer, the King removes them and sends a new officer link.

**Player links.** Links aren't tappable in the game, so they're eight characters, without 0, O, 1, I or L. The first time, the player enters their alliance and name (matched against the roster, ignoring case and spacing; their Player ID works in place of the name) and chooses a PIN. Any other browser needs the PIN. Five wrong tries lock the link until the King resets it, and 30 wrong links from one visitor block that visitor for ten minutes. A closed link never says whose it is. Links last until the KvK ends, or 24 hours if the King picks that.

**Finding your way around.** A King has four sections, in a bar at the bottom on phones: Schedule, Players, Sharing and Team. Tapping a slot, a player or **More** opens a sheet with everything you can do there. On the day itself, Schedule opens on who to appoint now and who's next, folds away the slots that have passed, and puts free half hours in a row on one line. Players are grouped by alliance, with a dot per day for who has answered, and links already copied on this device are marked.

**A day, start to finish**

1. *Open.* Players tick every half hour they could make, and can switch from the day's default buff. The defaults are Chief Minister on days 1, 2 and 5, Noble Advisor on day 4 and nothing on day 3; the King can change them. Answers can be edited until the schedule is made.
2. *Draft.* **Make the day's schedule** closes answers. Everyone who answered is placed first, at a time they ticked; the matching always fits in as many players as possible. Players who never answered then fill the free slots of the default buff, and are flagged so someone checks with them. Players who said they don't need a buff aren't placed.
3. *Conflicts.* When more players want a set of times than there are slots, no reshuffling can help, so the King sees exactly those players with their private notes and chooses who gets one. Until then, whoever answered first holds the slot. If a time opens up later, it can be given straight to someone who picked it.
4. *Preview and publish.* A draft is private to the King and officers. **Preview and publish** shows the day exactly as players will see it; nothing reaches them until **Publish** on that screen. The King then ticks slots off as they're appointed in the game.

**Changing a schedule by hand** (tap a slot) works before it's made, on a draft and after publishing, where changes show right away:

- *Reorder:* move someone earlier, later or to any time. If the time is taken, the two swap, so nobody loses their slot.
- *Cancel:* the player leaves the day and stays out of a redo until the King puts them back.
- *Type someone in:* an alliance and name go straight into a slot, and onto the roster if they're new. Their link can be made from the same place.
- *Change the day's buff* (under **More**): everyone on the old default keeps their time and gets the new one, answers included. Slots already appointed or past stay, as does anyone whose time is taken on the new buff.

Players moved or cancelled after publishing see what changed on their own page, but nobody gets a message, so the King should tell them. Moving a slot that was ticked as appointed unticks it, because it has to be redone in the game. **Redo the schedule** (under **More**) never moves pinned, appointed or past slots (anything placed by hand is pinned). It turns a published day back into a draft, as does settling a conflict after publishing, so both ask first.

**Data.** The kingdom keeps its King, officers and roster. Links, PINs, answers, notes and schedules belong to one KvK, so the next one starts clean. Passwords, PINs, one-time codes and visitors' IP addresses are only stored as keyed hashes.

Code: `buffs/` (pages), `lib/buffs.js` (API), `lib/schedule.js` (matching), `migrations/0002_buffs.sql` to `0004_schedule_changes.sql`.

# Bear Trap March Planner

A single-page calculator for the Kingshot **Bear Trap** event. It works out how to split your troops across your own rally and your joiner marches to get the most bear damage, and it can measure how strong each rally leader is from your hit list after an event.

Everything runs in the browser. There is no server, no build step and no tracking. Saved accounts live in your own browser's local storage.

## What it does

- **Four tabs, by moment.** **This bear** holds what changes each run: troops, the rallies list and buffs. **Presets** is the plan: numbered formation cards to save in the game. **After** measures leader strengths from your hits. **Setup** holds what you set once: your marches, your rally, the joiner rule, launch pattern and timing, typical leader stats and accounts. On a wide screen the presets stay on the right and the tabs switch the left column; on a phone one tab shows at a time, with the result in a bar at the bottom that opens Presets. Every setting counts: there's no Simple view hiding some of them.
- **Rallies this bear.** One list in launch order: when each rally opens, the leader, what your marches do there (for example "F2 joins at open · cap 70k") and their strength. A switch takes a leader out of this bear: their slot closes up and they wait as a chip under the list, which brings them back at the end. Drag a rally's **⠿** to move it: onto another rally to open together, onto the edge between two for a time of its own, onto a rally with no set time to take it off the timer. The label by your finger says which, and holding near the top or bottom of the screen scrolls. Tap a rally to edit its strength, cap, minimum and Fills early; the open row also has **Earlier**, **Later**, **Same time as above** / **Own time** and **No set time**, for keyboards and one-step moves. Remove has Undo.
- **Info bubbles.** Explanations sit behind a small **i** next to a heading or field instead of in paragraphs between the inputs. Tapping it opens a bubble (a sheet from the bottom on phones) with the details and, where it helps, screenshots of where to find the numbers in the game: Troops Preview, Rally Bonus and My Damage History. Escape or a tap outside closes it.
- **Guide.** One question per screen, with screenshots of where to find each number in the game. Three ways in: **Set up my planner** (once: troops, marches, your rally, your guild's leaders and how strong each one is), **Before a bear** (update troops, who's joining, the opening order, caps this run and buffs) and **After a bear** (the presets you used, filled in from the plan and editable, the buffs that were running, your hits, then each leader's strength). Every answer goes into the same settings the page shows. Most steps can be skipped, and each Skip says what it keeps; Close keeps every step already answered. It opens by itself the first time someone visits (nothing saved yet), and any time from the **Guide** button next to the account picker. After a bear warns when the presets it filled in are likely stale: no plan was saved by Before a bear, or the saved one is more than 20 hours old.

- **Recommended plan.** Decides which leaders to pin a march to (join the moment their rally opens), how many marches should rotate (join whichever rally leaves next with room), and how many troops of each tier go into each preset.
- **Presets.** A card per formation, numbered F1, F2… in the order to save them in the game, with its heroes (a joiner hero first, or none for the shared rotating preset) and each troop count in the game's order (highest tier first, then Infantry, Cavalry, Archers). Tap a count to copy it and paste it into the game's quantity box. Tick **Saved in the game** on each; the ticks stay until the presets change, and ticking one keeps those presets for After. **When the bear starts** lists what each formation does, in time order. The whole set is also there as a table and as text to copy.
- **Plan status.** How many presets, march queues and troops the plan uses, with a warning and the fix when troops stay home.
- **Plans.** At most four: **One joiner preset** (every march apart from your own rally uses the same preset and joins whichever rally has room, so missing a busy leader costs nothing), **Simple** (up to two pinned leaders, everything else rotating, no shared marches), **Simple + shared march** (the same plus one march shared between two leaders) and **Max damage** (whatever does the most damage). Each row says what the plan involves and its damage against the recommended plan. A more complex plan only gets its own row if it beats the simpler ones by more than 0.5%. The planner recommends Simple unless Simple + shared march adds at least 2%, or Max damage adds 3% on top of that. Tap a plan to use its presets instead.
- **Shared marches.** One march can alternate between two leaders whose rallies open far enough apart: join one, come back, join the other. The planner finds these pairs from the launch order, keeping only pairs where the march is back in time to join the next rally at least **Join by** (0:30 by default) before it launches.
- **Formations.** Set how many presets you'll save for bear (up to 8, the game's limit). A preset's heroes can only be out in one march at a time, so your rally, each pinned march and each shared march get a preset of their own and can carry a joiner hero, while rotating marches share one preset and go without heroes (they mostly land in smaller rallies). Fewer formations means fewer pins; plans that need more presets are left out.
- **Caps and minimums.** Joiner caps and minimums, per-leader overrides, and your own march's maximum. Rotating marches skip rallies whose minimum is above their size.
- **Measure leader strengths (After).** Fill in the presets you used (**Fill in this bear's presets** does it from the ones you marked as saved, or the plan showing now), then type your hits into a grid with one row per joining leader (and You) and up to five hits each. It works out each leader's strength relative to your own rally (or to the strongest leader when you didn't lead) and updates the leaders, showing each one's old strength beside the new. Set the buffs that were running during those hits; they can differ from the ones you plan with. Hits can be typed as 10415137, 10,415,137 or 10.4m. A ⚠ marks a leader whose hits fall into far-apart groups (often two presets); all of them are averaged. **Clear all** (click twice) empties the hits and presets for the next event.
- **Projected damage.** Once calibrated from your own rally's hits, the headline shows expected damage per event with a ±5% range, since leaders' own buffs, which joiner hero skills get into each rally, and normal hit-to-hit variation all move the result.

## How to use it

1. **Setup** (once, or run **Guided setup**): march queues (your own rally doesn't use one), how many formations you'll save, whether you lead a rally and your rally's size, strength and Rally Bonus, your guild's joiner cap and minimum, the launch pattern (staggered or all at once) with the first rally time and stagger, and rally timing.
2. **This bear:** your troop counts from Troops Preview; the rallies list (who's in, the order, any cap that changed); the attack and lethality buffs you'll run (None, +10% or +20% each).
3. **Presets:** save each formation in the game under its number, copying the counts, and tick it off.
4. **After** the event: fill in the presets and your hits to update each leader's strength.

**Hits come from times.** The event runs from 30:00 to 0:00 and leaders resend as soon as their march is back, so a rally opens every wait + travel (5:20 by default) and counts if it hits before 0:00. The rallies list is the guild's launch order: each time slot is one stagger (0:45 by default) after the one before, and a leader with no set time is treated as opening at 30:00. Your rally's hits come from your place in it, each leader's from theirs, and a rotating march's from how much time is usually left on a rally when it joins (2:30 by default, about 9 hits). Who leads is decided each run: switching a leader off closes up their slot and the ones after move up; bringing them back adds a slot at the end.

Use **Save as new account** under Setup to keep separate accounts.

## The model

- Damage per march is modelled as leader strength × hits × √troops, **separately for each troop type**. Extra troops of one type in the same march add less and less.
- Each march gets troops roughly in proportion to (hits × strength)². A leader twice as strong gets about four times the troops, never all of them.
- Without caps, every march gets the same mix of troop types. When a march is at its cap, its slots go mostly to archers and cavalry, which hit hardest per troop.
- Troop base attack values come from the community-published base stat tables (T1–T11).
- Attack and lethality bonuses are the rally captain's, from the Rally Bonus screen. **Rally Bonus** (Setup, Your rally, when you lead) are used for your own rally. **Typical leader stats** (Setup) are used for every march you send into someone else's rally; they're prefilled with the average Rally Bonus of eight guild leaders, rounded to 10s (Squads 70/30, Infantry 270/190, Cavalry 270/210, Archers 250/210). Only their balance between troop types matters: they're scaled to the same overall level as yours, so a leader's strength still means per-troop damage compared with your rally. Leaders hit with their own stats, not yours, so a march into another leader's rally gets a mix that suits a typical leader instead of one tilted toward whatever you've upgraded most.
- Assumes you can't put two of your own marches in the same rally.

This is a community model, not official game data. Measure strengths from your own hits and treat small differences between plans (about 1%) as noise.

## Hosting

The Bear Trap planner is one static file, `bear-trap/index.html`, with no build step. It works on any static host.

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
| `SESSION_SECRET` | any long random string, e.g. from `openssl rand -base64 32`. Changing it signs everyone out and voids every password, player PIN and unused King link. |
| `ADMIN_DISCORD_IDS` | optional: Discord user IDs, separated by commas, that may set up kingdoms in the KvK Buffs Planner. Sign in at `/buffs/` to see yours. |

Then re-run the workflow (**Actions → Test and deploy → Run workflow**). On every push to `main`, after the tests pass, it creates the `kingshot-bear-trap` D1 database and Pages project if they don't exist, applies `migrations/`, sets the secrets on the project and deploys. The site appears at `https://kingshot-bear-trap.pages.dev`.

**4. Move kingshot.auberon.ph over (DNS stays where it is)**
1. In **Workers & Pages → kingshot-bear-trap → Custom domains**, add `kingshot.auberon.ph`. Do this first: a CNAME added before this step won't resolve.
2. At your DNS provider, change the `kingshot` record to a CNAME pointing at `kingshot-bear-trap.pages.dev`.
3. Once the custom domain shows **Active**, remove the GitHub Pages job from the workflow and the `CNAME` file, and turn off GitHub Pages.

**Run it locally**
```sh
printf 'SESSION_SECRET=any-long-random-string\nDISCORD_CLIENT_SECRET=your-secret\nADMIN_DISCORD_IDS=your-discord-id\n' > .dev.vars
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

**GitHub Pages:** in **Settings → Pages**, set **Source** to **GitHub Actions**. The workflow publishes the pages on every push to `main`, after the tests pass. The `.nojekyll` file stops GitHub Pages from running Jekyll.

**Any other static host:** serve the files as they are.

## Tests

The tests run in headless Chromium with [Playwright](https://playwright.dev).

KvK Buffs Planner:

- matching: 500 random days against brute force (most players possible, only at ticked times), conflicts reported exactly, the King's choices winning, pinned and past slots staying put
- roles: seeding, handover, expired, cancelled and reused links, officers' limits, kingdoms kept apart
- changes by hand: swaps, cancelling and putting back, changing a day's buff, typing someone in, and what players are told
- passwords: setting, signing in, changing, guessing limits, recovery, and ending with the role
- player links: alliance and name check, PIN, lockout (including many tries at once), resets, guessing limits, expiry, and never naming the player
- every request with 300 players staying within the free plan's 50 database queries
- the pages, end to end against the real server code, on desktop and phone: now and next on the day, runs of free slots, sheets (focus, Escape, notes saved on the way out), picking times by tapping and sliding, and no sideways scrolling at 320px with long names

Bear Trap planner, both the optimizer and the page:

- presets use exactly the troops you have and stay within every cap; low tiers only go in your own rally
- more march queues never lower the most damage possible, and the most-damage plan is the best of every plan once fully optimized
- Plans lists One joiner preset, Simple, Simple + shared march and Max damage without near-duplicates, and the recommendation follows the 2% / 3% rule
- hits come from the event timings; a save from the old Simple view gets every setting counted
- only rotating marches share a preset, every plan fits Formations to use, the plan says which marches go without heroes, and Formations to use stops at 8
- marches into other rallies use the typical leader mix while your rally uses your stats, at the same overall level
- the rallies list: dragging onto a row, between rows and to No set time (mouse at desktop and phone width, touch), a drag that changes nothing, Escape, scrolling at the screen's edge; the launch order with Give a time, Same time as above, Own time, Earlier, Later and No set time (desktop, phone and touch), editing a row without it closing, Add leader, Remove with Undo, saving, and staying in step with the switch (a leader switched off comes off the timer and later slots move up; bringing them back adds a slot at the end)
- the tabs (kept in the address, arrow keys, one at a time on a phone), formation cards (tap to copy, Saved in the game kept until the presets change, After filling in those presets) and the phone bar that opens Presets
- measuring strengths from the hit grid, including old pasted hit lists and shorthand like 10.4m
- no sideways scrolling on a phone, 16px inputs and big enough controls on every tab at 360px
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
