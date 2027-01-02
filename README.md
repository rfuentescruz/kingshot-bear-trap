# Kingshot tools

| Address | Tool |
|---|---|
| `/` | Home page |
| `/bear-trap/` | [Bear Trap March Planner](#bear-trap-march-planner) |
| `/buffs/` | [KvK Buffs Planner](#kvk-buffs-planner) |
| `/rallies/` | [KvK Rally Command](#kvk-rally-command) |

Hosting and tests are at the end. They cover every tool.

# KvK Buffs Planner

KvK prep runs for five days, Monday to Friday. Players say when they can take a kingdom buff, and the King turns their answers into a schedule. Each buff has 48 half-hour slots a day, and each player gets at most one buff per day. The planner needs the server ([deploying](#deploying-with-sign-in-cloudflare-pages--d1)). On plain static hosting, its pages only say they can't load.

**Who can do what**

| Who | How they get in | What they can do |
|---|---|---|
| Site admin | Discord, with their ID in `ADMIN_DISCORD_IDS` | Add kingdoms, make a one-time King link, remove a King. Can't see rosters or schedules. |
| King | One-time link `/k/CODE`, then Discord or a password | Everything for their kingdom, including handing over to the next King and adding officers |
| Officer | One-time link `/k/CODE`, then Discord or a password | Roster, links, schedules and sharing |
| Player | Their own link `/b/CODE`, then a PIN | Their own times, and the published schedule |
| Anyone else | `/s/CODE` (expires), or `/buffs/k/<kingdom>` if the King makes it public | See published days: names and times only |

**Trust.** Kingshot has no sign-in that other sites can use, so nothing here can prove who someone is in the game. Instead, trust passes through in-game mail. The admin mails the first King link to whoever holds the crown. That King passes it on the same way, and vouches for players by mailing each one their link.

King and officer links work once and last 24 hours. The old King keeps access until the new one accepts. When the crown changes, links the old King made stop working. Links the admin made keep working, so a King can't lock the admin out.

**Passwords.** A King or officer without Discord sets a name and password when they open their link. They then sign in at `/buffs/` with the kingdom number, their name and the password. A password belongs to one kingdom. It stops working when they lose the role, and it never opens the admin pages.

After ten wrong tries, the planner blocks that visitor for ten minutes. It doesn't block the account, so nobody can lock a King out. Changing the password signs out every other device. There's no email reset. Instead, the admin sends a King a new King link, and the King removes an officer and sends them a new officer link.

**Player links.** Players can't tap links in the game, so each link is short enough to type: eight characters, without 0, O, 1, I or L. The first time, the player enters their alliance and name, and chooses a PIN. The planner matches the name against the roster, ignoring case and spacing, and accepts their Player ID in place of the name. Any other browser asks for the PIN.

Five wrong PINs lock the link until the King resets it. A visitor who tries 30 wrong links is blocked for ten minutes. A closed link never says whose it is. Links last until KvK ends, or for 24 hours if the King picks that.

**Finding your way around.** A King has four sections: Schedule, Players, Sharing and Team. On phones they sit in a bar at the bottom. Tap a slot, a player or **More** to open a sheet with everything you can do there.

On the day itself, Schedule opens on who to appoint now and who's next. It folds away the slots that have passed, and shows free half hours in a row on one line. Players are grouped by alliance. A dot for each day shows who has answered, and links already copied on this device are marked.

**A day, start to finish**

1. *Open.* Players tick every half hour they could make. They can also switch from the day's default buff. Chief Minister is the default on days 1, 2 and 5, Noble Advisor on day 4, and day 3 has none. The King can change these. Players can edit their answers until the schedule is made.
2. *Draft.* **Make the day's schedule** closes answers. The planner places everyone who answered first, at a time they ticked, and always fits in as many players as possible. Players who never answered then fill the free slots of the default buff. They're flagged, so someone checks with them. Players who said they don't need a buff aren't placed.
3. *Conflicts.* Sometimes more players want a set of times than there are slots, and no reshuffling can help. The King then sees exactly those players, with their private notes, and chooses who gets a slot. Until the King chooses, whoever answered first holds the slot. If a time opens up later, the King can give it straight to someone who picked it.
4. *Preview and publish.* Only the King and officers can see a draft. **Preview and publish** shows the day exactly as players will see it. Nothing reaches players until you tap **Publish** on that screen. The King then ticks off slots as they're appointed in the game.

**Changing a schedule by hand.** Tap a slot to change it. This works before the schedule is made, on a draft, and after publishing, where changes show right away.

- *Reorder:* move someone earlier, later or to any time. If the time is taken, the two players swap, so nobody loses their slot.
- *Cancel:* the player leaves the day. A redo leaves them out until the King puts them back.
- *Type someone in:* enter an alliance and name to put them straight into a slot. New names go onto the roster too, and you can make their link from the same place.
- *Change the day's buff* (under **More**): everyone on the old default buff keeps their time and moves to the new one, answers included. Slots already appointed or past stay as they are, and so does anyone whose time is taken on the new buff.

When the King moves or cancels players after publishing, they see the change on their own page. Nobody gets a message, so the King should tell them. Moving a slot that was ticked as appointed unticks it, because it has to be redone in the game.

**Redo the schedule** (under **More**) never moves pinned, appointed or past slots. Anything placed by hand counts as pinned. A redo turns a published day back into a draft, and so does settling a conflict after publishing, so both ask first.

**Data.** The kingdom keeps its King, officers and roster. Links, PINs, answers, notes and schedules belong to one KvK, so the next one starts clean. Passwords, PINs, one-time codes and visitors' IP addresses are only stored as keyed hashes.

Code: `buffs/` (pages), `lib/buffs.js` (API), `lib/schedule.js` (matching), `migrations/0002_buffs.sql` to `0004_schedule_changes.sql`.

# KvK Rally Command

Rally leaders in the Castle Battle hit hardest when they all land in the same second. This tool works out when each one has to open, tracks enemy rallies the same way, and shows everything that's on its way on one shared board. It lives at `/rallies/`.

**Boards and links.** Anyone can make a board. There's no sign-in. A board has two links, both `/r/CODE`:

| Link | What it can do |
|---|---|
| Commander | Call rallies, track enemies, edit leaders, groups and settings, and replace either link |
| Watch | See the clock and the incoming rallies |

Whoever has a link is trusted with it. If one leaks, replace it under **Settings**; the old one stops working at once. Boards nobody has changed for 90 days are deleted.

**In a battle.** Everything happens on the board. Nothing sends you to another page.

- **Enemy opened** shows two timers, one for the rally and one for the march after it. The rally timer starts at 5:00 with that tap. Match it to the game with −10, −1, +1 and +10 or by typing over it, then tap **Post and copy**. That puts it on the board and copies its ETA for chat. Nobody else sees the rally before that. The name and the march time can wait, and an enemy you've named before is one tap in the same panel.
- **March times come later.** The game only shows how long an enemy marches once they've set off. Until someone enters it, the march timer is empty and the board says it's unknown. A rally that's still waiting shows the time until they march with a `+`, because they can't hit sooner than that. Once they set off, the row asks commanders to **Enter march time** and shows everyone else a `?`. It never says they've hit. The time is kept for that enemy's next rally on the same target.
- **Call a rally** opens with the group you called last already picked, leaving out anyone whose rally is out. **Call and copy** puts it on the board and copies the opening times for chat. The same panel ticks people one by one, and opens or lands at a set time. Settings decides which delays it offers: 15 and 30 seconds to begin with, and 20, 45 and 60 if you want them.
- **Waiting or On the way.** A rally that's still waiting is hollow and can be called off. One on its way is filled in.
- **Tap a rally** to correct it, take someone out of a call, or cancel it. Corrections reach the team when you save them.
- **Copy enemy ETAs** copies when they hit, as in `14:10:00 (in 3:42) - Vex`. The clock time stays right however late someone reads it. The time in brackets counts from when it was copied. People with the watch link can use it too.
- **Each enemy rally has its own copy button**, for commanders and people with the watch link. It copies `Vex - marches in 3:42. ETA 14:10:34 UTC`. The ETA says `TBD` until someone syncs the march timer, and saving that copies the new one.

**Towers** are off until you turn them on under Settings. Each target then gets a tab on the board that shows its next hit. You launch on the target you're looking at, and march times are kept for each target.

**Leaders** holds our leaders with their groups, and the enemy leaders seen so far. Tap leaders, then tap the group they move to, or drag them with a mouse. A leader is in one group at a time. **Settings** holds the links, the towers, the delays and the board's name. Phones have a tab for the board and for each of these. On a computer, they sit beside the board.

**Over the game.** On one phone, the board can float over Kingshot. The site can be added to the home screen (`rallies/app.webmanifest`), and the **KvK Rally** icon opens the board you used last. On a Pixel with Android 17, hold the icon and tap **Bubble**. On a Samsung, open it, go to your recent apps, tap its icon and choose **Open in pop-up view**. iPhones don't allow it, so there the icon only saves a step. Settings has these steps too, and people with the watch link find them under the board.

A small window switches to the **mini view** by itself. It shows the clock, the next enemy hit, when your next rally opens and a line for each rally, with **Call a rally** and **Enemy opened** below. The board can't know who's holding the phone, so each leader picks their name there once. **Full board** leaves it for now, and **Show the mini view** in Settings turns it on in a window of any size.

**The sums** (`rallies/core.js`)
- `lands = opens + 5:00 + march time`. The leader with the longest march opens first, at the time you picked. Everyone else opens later by the difference.
- Relative times round up to the next whole second, so every opening time can be read off the UTC clock.
- **All land** works the other way round, from the landing time back.
- An enemy rally lands when the timer on it runs out, plus that leader's march time. Until someone enters that, the board only says when they march or how long ago they set off. Once they have, typing the time left on their march gives the march time, and it's kept for their next rally. That also covers a leader who has teleported since.
- A leader has one rally per target at a time. Calling or tracking them again replaces the last one. Calls leave out anyone who already has a rally out. Two commanders who spot the same enemy rally don't add it twice.
- If you correct a march time, rallies already on their way move with it.

**Colors.** Enemies are red and ours are blue, in names and timers alike. Shapes say it too: theirs are diamonds and ours are circles. Settings has **Auto**, **Light** and **Dark**, and two color blind modes. **Red-green** makes enemies orange and ours sky blue. **Blue-yellow** makes them pink-red and teal. Each choice stays on the device that made it, and people with the watch link find them under the board. The colors were checked with a simulation of each kind of color blindness (Machado 2009). Check again if you change them.

**Typing times.** Phone number pads have no colon, so times fill in from the right as you type: `37` becomes 0:37, `120` becomes 1:20 and `437` becomes 4:37. A time of day fills in from the left, so `140530` becomes 14:05:30.

**The clock** follows the server, not the phone. Every answer from the server carries its time, and the page trusts the quickest one. It checks again every two minutes, and right away if the phone's clock is changed or the phone wakes up. No timer counts down by itself. Each one is worked out from that clock every second, so small errors never add up.

**Timers tick together.** Every rally opens on a whole second, so all the timers change with the UTC clock. An enemy rally counts from the second you tapped in, so it can run up to a second ahead of your tap and never behind it.

**Join FAE!** Every few minutes, or when you come back to a board, a small acorn knight flies in for eight seconds and asks people to join. He only uses empty space between the rallies and the buttons; when there isn't any, a small label says **Join FAE!** instead. He never comes while a form is open, or while a rally opens or lands within 20 seconds. Change `AD` in `rallies/app.js` to say something else, or empty its `lines` to turn it off. Don't load an ad network's script on a board: it would see the board's link.

**Idle pages.** The page works once a second, only redraws what you can see, and stops while nobody can see it, as when its bubble is closed.

An open connection is free on Cloudflare, but every question a page asks counts towards the daily limit. A page nobody can see asks nothing. A page is quiet when nobody has touched it and nothing on the board has changed for 10 minutes. It then asks every 10 minutes instead of about 90 times an hour, and news still arrives at once over the connection. Without that connection, it asks every 30 seconds instead of every 5. After 3 quiet hours with no rally on the board, the page disconnects and says so. A tap anywhere or coming back to the page reconnects it. The times are at the top of the shared board's part in `rallies/store.js`.

**Live updates.** The board is one JSON row in D1 with a version number, and each change is made to the newest version. A small Worker in `live/` passes each new version on to everyone who has the board open, over WebSockets. If the Worker isn't there or the connection drops, pages ask for the board every 5 seconds instead. Workers' free plan allows 100,000 requests a day. Over a 5-hour battle, that's about 25 people the slow way and about 200 with live updates. Changes made offline are sent when the connection is back.

# Bear Trap March Planner

This planner is a calculator for the Kingshot **Bear Trap** event. It works out how to split your troops between your own rally and the marches you send into other rallies, to get the most bear damage. After an event, it can also measure how strong each rally leader is from your hits.

Everything runs in the browser. There's no server, no build step and no tracking. Saved accounts live in your own browser's local storage.

## What it does

- **Four tabs, by moment.** The tabs follow when you need them:
  - **This bear** holds what changes each run: troops, the rallies list and buffs.
  - **Presets** is the plan, as numbered formation cards to save in the game.
  - **After** measures leader strengths from your hits.
  - **Setup** holds what you set once: your marches, your rally, the joiner rule, the launch pattern and timing, typical leader stats and accounts.

  On a wide screen, the presets stay on the right and the tabs switch the left column. On a phone, one tab shows at a time, and a bar at the bottom shows the result and opens Presets. Every setting counts, so no view hides any of them.
- **Mini view.** In a small window, such as an Android pop-up window over the game, the planner switches to a mini view by itself. It has three tabs in the order you work: **1 · Troops** (with the screenshot reader), **2 · Leaders** (the rallies list, with Add leader) and **3 · Presets** (the formation cards, folding open one at a time; ticking one as saved opens the next). **Full planner** opens the whole page. On a phone, **Mini view** at the top switches to it by hand, for pop-up windows that don't switch by themselves. The planner remembers your choice for that kind of window.
- **On your home screen.** The planner can be added to your home screen as an app. On Android it then appears in the share menu: take a screenshot in the game, tap **Share** on its preview and pick **Bear Trap**. The planner opens and reads it. Screenshots you paste or drop onto the page are read the same way. The planner works out which screen each one is; for screenshots of different screens, or of a Rally Bonus, it asks what to fill in. A small service worker (`bear-trap/sw.js`) receives the shared screenshots and does nothing else, so the planner is never cached.
- **Rallies this bear.** One list shows every rally in the order it opens. Each row has the opening time, the leader, what your marches do there (for example "F2 joins at open · cap 70k") and the leader's strength.
  - Turn the switch off for a leader who sits this bear out. Their slot closes up, and their name waits below the list. Tap the name to bring them back at the end.
  - Drag a rally's **⠿** to move it. Drop it onto another rally to open together, or onto the edge between two to give it its own time. Drop it onto a rally with no set time to take it off the timer. A label by your finger says which one you'll get. Hold near the top or bottom of the screen to scroll.
  - Tap a rally to edit its strength, cap, minimum and Fills early. The open row also has **Earlier**, **Later**, **Same time as above** or **Own time**, and **No set time**, for keyboards and one-step moves. Remove has Undo.
- **Info bubbles.** Tap the small **i** next to a heading or field for the explanation, so the page isn't full of paragraphs. The bubble opens as a sheet from the bottom on phones. Where it helps, it shows screenshots of where to find the numbers in the game: Troops Preview, Rally Bonus and My Damage History. Press Escape or tap outside to close it.
- **Guide.** The guide asks one question per screen, with screenshots of where to find each number in the game. It has three paths:
  - **Set up my planner** runs once. It covers troops, marches, your rally, your guild's leaders and how strong each one is.
  - **Before a bear** updates troops, who's joining, the opening order, this run's caps and buffs.
  - **After a bear** fills in the presets you used from the plan, for you to check. It then asks about the buffs that were running and your hits, and works out each leader's strength.

  Every answer goes into the same settings the page shows. You can skip most steps, and each Skip says what it keeps. Close keeps every step you've already answered. The guide opens by itself on someone's first visit, when nothing is saved yet. After that, it opens from the **Guide** button next to the account picker. After a bear warns you when the presets it filled in are likely out of date: either Before a bear saved no plan, or the saved plan is more than 20 hours old.

- **Recommended plan.** The planner decides which leaders to pin a march to, so it joins the moment their rally opens. It decides how many marches rotate, joining whichever rally leaves next with room. It also decides how many troops of each tier go into each preset.
- **Presets.** Each formation gets a card, numbered F1, F2… in the order to save them in the game. A card says which heroes to use: a joiner hero first, or none for the shared rotating preset. It lists each troop count in the game's order, with the highest tier first, then Infantry, Cavalry and Archers.
  - Tap a count to copy it, then paste it into the game's quantity box.
  - Tick **Saved in the game** on each card. The ticks stay until the presets change. Ticking a card also keeps those presets for After.
  - **When the bear starts** lists what each formation does, in time order.
  - You can also see the whole set as a table, or copy it as text.
- **Plan status.** This line shows how many presets, march queues and troops the plan uses. When troops stay home, a warning says how to fix it.
- **Plans.** The planner offers up to four plans:
  - **One joiner preset:** every march except your own rally uses the same preset and joins whichever rally has room. Missing a busy leader then costs nothing.
  - **Simple:** up to two pinned leaders, with everything else rotating and no shared marches.
  - **Simple + shared march:** the same, plus one march shared between two leaders.
  - **Max damage:** whatever does the most damage.

  Each row says what the plan involves and compares its damage with the recommended plan. A more complex plan only gets its own row if it beats the simpler ones by more than 0.5%. The planner recommends Simple. It recommends Simple + shared march only if that adds at least 2%, and Max damage only if that adds another 3%. Tap a plan to use its presets instead.
- **Shared marches.** One march can take turns between two leaders whose rallies open far enough apart. It joins one rally, comes back, then joins the other. The planner finds these pairs from the launch order. It keeps a pair only if the march gets back in time to join the next rally at least **Join by** before it launches (0:30 by default).
- **Formations.** Set how many presets you'll save for bear, up to the game's limit of 8. A hero can only be in one march at a time. So your rally, each pinned march and each shared march get their own preset, with a joiner hero. Rotating marches all use one preset and go without heroes, which is fine because they mostly land in smaller rallies. With fewer formations, the plan pins fewer leaders. The planner leaves out plans that need more presets than you'll save.
- **Caps and minimums.** You can set the guild's joiner cap and minimum, a different cap or minimum for single leaders, and your own rally's maximum. Rotating marches skip rallies whose minimum is above their size.
- **Measure leader strengths (After).** First fill in the presets you used. **Fill in this bear's presets** does it from the ones you ticked as saved, or from the plan showing now. Then type your hits into the grid. It has one row for each joining leader and one for You, with up to five hits each.
  - The planner works out each leader's strength compared with your own rally. If you didn't lead, it compares them with the strongest leader instead. It updates the leaders and shows each one's old strength beside the new one.
  - Set the buffs that were running during those hits. They can differ from the buffs you plan with.
  - You can type a hit as 10415137, 10,415,137 or 10.4m.
  - A ⚠ means a leader's hits are far apart, often from two different presets. The planner averages all of them.
  - **Clear all** empties the hits and presets for the next event. Click it twice to confirm.
- **Read a screenshot (experimental).** Instead of typing numbers in, you can pick screenshots from the game:
  - **Troops:** your Troops Preview screen, on the All tab. The planner works out each troop's tier from its name, such as Supreme for T9.
  - **Your Rally Bonus** (Setup): the Squad Bonus (via Captain) list.
  - **Typical leader stats** (Setup): one Rally Bonus screenshot from each leader. The planner averages them and rounds to 10s.
  - **My Damage History** (After): one or more screenshots of your hits. The planner matches each hit to a leader by name.

  Before you pick, a short guide shows which screenshots to take, with the game's own screens as examples. Tick **Go straight to picking next time** to skip it. When nothing can be read, **Which screenshots?** brings it back.

  Everything read goes into a list to check before it changes anything. On a phone and in the mini view, the list fills the whole window. Readings that look right need no taps. The first reading the planner isn't sure about opens right in the list, with the part of the screenshot it came from, why it needs a check, and its number. **Looks right**, or **Next** on the keyboard, confirms it and opens the next one. After **Use these**, a note by the button says what changed, with **Undo**. On My Damage History, the hits to check come first, and the hits that read fine fold away. Damage numbers are read in more than one way, and if the readings disagree, you tap the one that matches the picture. Screenshots that overlap, from scrolling, give each row once. Crops and any screen size work, as long as each label stays next to its number. If nothing can be read, the dialog asks whether the screenshot is cropped.

  The reading happens on your device with [Tesseract.js](https://github.com/naptha/tesseract.js), so screenshots are never uploaded. The first use downloads about 6 MB, and the browser keeps it after that.
- **Projected damage.** Once your own rally's hits calibrate it, the headline shows the expected damage per event with a ±5% range. The range is there because the leaders' own buffs, the joiner hero skills that get into each rally, and normal variation between hits all move the result.

## How to use it

1. **Setup** (once, or use **Guided setup**): enter your march queues and how many formations you'll save. Your own rally doesn't use a march queue. Say whether you lead a rally, and if you do, enter its size, strength and Rally Bonus. Then set your guild's joiner cap and minimum, the launch pattern (staggered or all at once) with the first rally time and stagger, and the rally timing.
2. **This bear:** enter your troop counts from Troops Preview. Update the rallies list: who's in, the order, and any cap that changed. Pick the attack and lethality buffs you'll use: None, +10% or +20% each.
3. **Presets:** save each formation in the game under its number, copying the counts, and tick it off.
4. **After** the event: fill in the presets and your hits to update each leader's strength.

**Hits come from times.** The event runs from 30:00 to 0:00. Leaders resend as soon as their march is back, so each leader opens a rally every wait + travel (5:20 by default). A rally counts if it hits before 0:00.

The rallies list is the guild's launch order. Each time slot opens one stagger (0:45 by default) after the one before. A leader with no set time counts as opening at 30:00. Your place in the list sets your rally's hits, and each leader's place sets theirs. A rotating march's hits depend on how much time a rally usually has left when it joins (2:30 by default, about 9 hits).

Who leads changes each run. When you switch a leader off, their slot closes up and the ones after move up. When you bring them back, they get a slot at the end.

To keep separate accounts, use **Save as new account** under Setup.

## The model

- The planner models damage per march as leader strength × hits × √troops, **separately for each troop type**. Each extra troop of one type in the same march adds less than the one before.
- Each march gets troops roughly in proportion to (hits × strength)². A leader twice as strong gets about four times the troops, but never all of them.
- Without caps, every march gets the same mix of troop types. When a march is at its cap, its slots go mostly to archers and cavalry, which hit hardest per troop.
- Troop base attack values come from the base stat tables the community publishes (T1–T11).
- The attack and lethality bonuses that count are the rally captain's, from the Rally Bonus screen.
  - The planner uses your **Rally Bonus** (Setup, Your rally, when you lead) for your own rally.
  - It uses **Typical leader stats** (Setup) for every march you send into someone else's rally. They start as the average Rally Bonus of eight guild leaders, rounded to 10s: Squads 70/30, Infantry 270/190, Cavalry 270/210, Archers 250/210.
  - Only the balance between troop types matters in typical leader stats. The planner scales them to the same overall level as yours, so a leader's strength still means damage per troop compared with your rally.
  - Leaders hit with their own stats, not yours. So a march into another leader's rally gets a mix that suits a typical leader. It isn't tilted toward whatever you've upgraded most.
- The planner assumes you can't send two of your own marches into the same rally.

This is a community model, not official game data. Measure strengths from your own hits, and treat small differences between plans (about 1%) as noise.

## Hosting

The Bear Trap planner is one static file, `bear-trap/index.html`, with no build step. It works on any static host. Screenshot reading also needs the files in `bear-trap/ocr/`: Tesseract.js 5.1.1 and its English data, both under the Apache 2.0 licence. The test screenshots are in `tests/fixtures/`. The damage history ones use made-up names: two are real screenshots with the names painted over and the avatars blurred, and the others are a stand-in screen.

Signed out, everything stays in the browser's local storage. Signing in with Discord saves settings across devices. Sign-in needs the Cloudflare Pages Functions in `functions/` (shared code in `lib/app.js`) and a D1 database. Without them, for example on GitHub Pages or when you open the file directly, the sign-in button doesn't appear.

### Deploying with sign-in (Cloudflare Pages + D1)

Once these repository secrets exist, the `Test and deploy` workflow sets up the Cloudflare side by itself. Until then, it skips that step and only publishes to GitHub Pages.

**1. Discord app**
1. Go to <https://discord.com/developers/applications> and click **New Application**.
2. Under **OAuth2**, copy the **Client ID**, then **Reset Secret** and copy the **Client Secret**.
3. Under **OAuth2 → Redirects**, add `https://kingshot.auberon.ph/auth/discord/callback` and `https://kingshot-bear-trap.pages.dev/auth/discord/callback` (and `http://localhost:8788/auth/discord/callback` for local testing).

**2. Cloudflare API token**
1. In the Cloudflare dashboard, open **My Profile → API Tokens → Create Token → Create Custom Token**.
2. Permissions: **Account · Cloudflare Pages · Edit**, **Account · D1 · Edit** and **Account · Workers Scripts · Edit**. The last one is for KvK Rally Command's live updates. Without it, everything still deploys, and boards refresh every 5 seconds. Account resources: your account.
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

Then run the workflow again (**Actions → Test and deploy → Run workflow**). It runs on every push to `main` after the tests pass. It creates the `kingshot-bear-trap` D1 database and Pages project if they don't exist, applies `migrations/`, publishes the live-updates Worker (`kingshot-live`), sets the secrets on the project and deploys. The site appears at `https://kingshot-bear-trap.pages.dev`.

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
- Every save carries a version number. If another device saved in the meantime, the page asks whether to use the saved settings or keep this device's. It never overwrites either one without asking.

### Without sign-in

**GitHub Pages:** in **Settings → Pages**, set **Source** to **GitHub Actions**. The workflow publishes the pages on every push to `main` after the tests pass. The `.nojekyll` file stops GitHub Pages from running Jekyll.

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

KvK Rally Command:

- timing: 500 random groups always land in the same second, landing at a set time, midnight, and times typed the way number pads allow
- changes: tracking twice, calling again, correcting a march time, undo, towers, and sending every change twice without harm
- boards: commander and watch links, changes made at the same moment, replaced links, guessing limits, and old boards being deleted
- live updates on Cloudflare's local runtime (`wrangler pages dev`): a call shows up for someone else without their page asking for it, and replacing a link doesn't lock out whoever replaced it
- the page, end to end on desktop and phone: from an empty board to a copied call, lining up an enemy's timer before anyone else sees it, both timers, a march time nobody knows yet, light and dark, the color blind modes, picking the delays, the mini view at three window sizes, the home screen icon, the clock when the phone's own is wrong or gets changed, every timer ticking together, a hidden page doing nothing, a quiet page asking less and then pausing, typing times without a colon, two commanders tracking the same rally, a rally spotted late, waiting and on its way, a tab for each target, planning a call, taking someone out, moving leaders, going offline and back, a phone whose clock is wrong, the clock staying in sight, and no sideways scrolling at 360px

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
- the mini view (tabs, Next, folding formation cards, Full planner and Mini view), the manifest and its share target, a screenshot shared through the service worker end to end, and dropped screenshots sorted by screen
- reading screenshots, with the real OCR: troops at small, large and cropped sizes, Rally Bonus with a misread % fixed, typical stats averaged with a repeated screenshot counted once, overlapping damage screenshots giving each hit once, every misread damage number flagged, checking them one by one in the list, with Next on the keyboard, Undo after Use these, and the cropped-screenshot message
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

GitHub runs them on every push and pull request (`.github/workflows/test-and-deploy.yml`). On `main`, the site is only published if they pass. A failed run keeps screenshots and traces as a `test-results` artifact for a week.
