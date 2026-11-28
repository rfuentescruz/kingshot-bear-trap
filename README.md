# Kingshot Bear Trap March Planner

A single-page calculator for the Kingshot **Bear Trap** event. It works out how to split your troops across your own rally and your joiner marches to get the most bear damage, and it can measure how strong each rally leader is from your hit list after an event.

Everything runs in the browser. There is no server, no build step and no tracking. Saved accounts live in your own browser's local storage.

## What it does

- **Best plan.** Decides which leaders to pin a march to (join the moment their rally opens), how many marches should rotate (join whichever rally leaves next with room), and how many troops of each tier go into each preset.
- **Presets.** Troop counts per march, in the game's order (highest tier first, then Infantry, Cavalry, Archers), with a Copy button.
- **Other plans.** Close alternatives ranked by damage. Tap one to use its presets instead. Plans that need the same effort and land within 0.5% of each other are listed once.
- **Shared marches (Advanced).** One march can alternate between two leaders whose rallies open far enough apart: join one, come back, join the other. The planner finds these pairs from the launch order and only uses an extra shared march if it adds at least 2%.
- **Formations.** Set how many presets you want to use for bear. If a plan needs more, marches of similar weight share one preset.
- **Caps and minimums.** Joiner caps and minimums, per-leader overrides, and your own march's maximum. Rotating marches skip rallies whose minimum is above their size.
- **Measure leader strengths.** Paste the presets you used and your hits after a bear, and it works out each leader's strength relative to your own rally and updates the leader list.
- **Projected damage.** Once calibrated from your own rally's hits, the headline shows expected damage per event with a ±5% range, since leaders' own buffs, which joiner hero skills get into each rally, and normal hit-to-hit variation all move the result.

## How to use it

1. **Troops:** enter your troop counts from Troops Preview.
2. **Your marches:** march queues (your own rally doesn't use one), how many formations you want to use, whether you lead a rally, when your first rally opens on the event timer, your march maximum if you have one, which low tiers may top up your rally with (only into room left after better troops), and the attack and lethality buffs you'll have running (None, +10% or +20% each).
3. **Leaders you join:** one row per leader with their strength (you = 1.00). Untick **Joining** for anyone not playing. Tick **Full early** if their rally fills before your rotating marches can get in.
4. **How rallies launch:** staggered or all at once, plus the joiner cap and minimum.
5. After the event, use **Measure leader strengths** (Advanced) to update the strengths from your actual hits.

**Simple and Advanced.** Simple shows the essentials. Advanced adds per-leader Min and Cap, the launch order, rally timing, shared marches and strength measuring. Simple ignores the settings it hides, so nothing you can't see changes the result.

**Hits come from times.** The event runs from 30:00 to 0:00 and leaders resend as soon as their march is back, so a rally opens every wait + travel (5:20 by default) and counts if it hits before 0:00. In Advanced, drag rally leaders (and yourself) into the guild's launch order: each opens one stagger (0:45 by default) after the one above, ticked "with above" ones share a slot, and anyone below the line is treated as opening at 30:00. Your rally's hits come from its time (in Simple, from its Opens at field), each leader's from theirs, and a rotating march's from how much time is usually left on a rally when it joins (3:30 by default, about 7 hits).

Use **Save as new** to keep separate accounts.

## The model

- Damage per march is modelled as leader strength × hits × √troops, **separately for each troop type**. Extra troops of one type in the same march add less and less.
- Each march gets troops roughly in proportion to (hits × strength)². A leader twice as strong gets about four times the troops, never all of them.
- Without caps, every march gets the same mix of troop types. When a march is at its cap, its slots go mostly to archers and cavalry, which hit hardest per troop.
- Troop base attack values come from the community-published base stat tables (T1–T11). Attack and lethality bonuses come from your stats screen.
- Assumes you can't put two of your own marches in the same rally.

This is a community model, not official game data. Measure strengths from your own hits and treat small differences between plans (about 1%) as noise.

## Hosting

The page is one static file, `index.html`, with no build step. It works on any static host, and keeps everything in the browser's local storage.

Sign-in and saved settings need the Cloudflare Pages Functions in `functions/` (shared code in `lib/app.js`). When the page is served without them (GitHub Pages, opening the file directly), the sign-in button simply doesn't appear.

### With sign-in (Cloudflare Pages + D1)

Players sign in with Discord. Only their Discord ID and display name are stored, plus their planner settings as one JSON row in D1. Everything fits in Cloudflare's free plan, and the domain's DNS stays where it is: a subdomain only needs a CNAME.

**1. Create the Discord app**
1. Go to <https://discord.com/developers/applications> and click **New Application**.
2. Under **OAuth2**, copy the **Client ID** and reset/copy the **Client Secret**.
3. Under **OAuth2 → Redirects**, add `https://kingshot.auberon.ph/auth/discord/callback` and `https://kingshot-bear-trap.pages.dev/auth/discord/callback`. For local testing, also add `http://localhost:8788/auth/discord/callback`.

**2. Create the database and the Pages project**
```sh
npm install
npx wrangler login
npx wrangler d1 create kingshot-bear-trap        # copy the database_id it prints into wrangler.jsonc
# put the Discord Client ID into "DISCORD_CLIENT_ID" in wrangler.jsonc, commit both
npx wrangler pages project create kingshot-bear-trap --production-branch main
npx wrangler pages secret put DISCORD_CLIENT_SECRET --project-name kingshot-bear-trap
openssl rand -base64 32 | npx wrangler pages secret put SESSION_SECRET --project-name kingshot-bear-trap
npm run deploy                                    # applies migrations/ to D1, then deploys
```
The site is then live at `https://kingshot-bear-trap.pages.dev`.

To deploy on every push instead, connect the repository in **Workers & Pages → kingshot-bear-trap → Settings → Builds** with build command `npm run build` and output directory `public`. Run `npx wrangler d1 migrations apply kingshot-bear-trap --remote` yourself whenever a new file appears in `migrations/`.

**3. Point kingshot.auberon.ph at it (DNS stays where it is)**
1. In **Workers & Pages → kingshot-bear-trap → Custom domains**, add `kingshot.auberon.ph`. Do this first: a CNAME added before this step won't resolve.
2. At your DNS provider, change the `kingshot` record to a CNAME pointing at `kingshot-bear-trap.pages.dev`.
3. Once the custom domain shows **Active**, turn off GitHub Pages for the repository and delete the `CNAME` file.

**Run it locally**
```sh
printf 'SESSION_SECRET=any-long-random-string\nDISCORD_CLIENT_SECRET=your-secret\n' > .dev.vars
npm run dev    # http://localhost:8788
```

**How saving works**
- Signed out, the page saves to the browser as before.
- On the first sign-in, this device's settings are uploaded. On a new device with nothing saved, the saved settings are loaded.
- Changes save about 1.5 seconds after you stop editing.
- Every save carries a version number. If another device saved in the meantime, the page asks whether to use the saved settings or keep this device's, instead of silently overwriting either.

### Without sign-in

**GitHub Pages:** in **Settings → Pages**, choose **Deploy from a branch**, branch `main`, folder `/ (root)`. The `.nojekyll` file stops GitHub Pages from running Jekyll on the repository.

**Any other static host:** serve `index.html`.
