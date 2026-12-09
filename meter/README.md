# Claude Meter

See your Claude subscription usage **next to how far through each period you are**, on a dashboard you can open anywhere, phone included.

> 5-hour session: **Used 60% · Time 40%** → *Using faster than time by 20 pts. At this rate you'll run out at 6:24 pm, 1h 40m before reset.*

```
Chrome on your PC                    Cloudflare (free)                 Any browser
┌──────────────────┐   numbers only  ┌───────────────────┐   key-locked  ┌───────────┐
│ Claude Meter      │ ─────────────▶ │ Worker + storage  │ ◀──────────── │ Dashboard │
│ extension         │  every 5 min   │ "claude-meter"    │               │ phone/PC  │
└──────────────────┘                 └───────────────────┘               └───────────┘
```

- **Extension** (`extension/`): a small Chrome add-on. It reads the usage figures claude.ai already shows you, using your existing sign-in. Only the percentages and reset times are sent on; your login never leaves Chrome. Its toolbar icon shows your 5-hour % coloured by pace: green under, amber on, orange over, red at the limit.
- **Worker** (`src/index.js`): a tiny always-on web program on Cloudflare. It stores the latest numbers and about a week of history, behind two keys: a *write key* for the extension and a *read key* for you.
- **Dashboard** (`public/`): one card per meter showing a usage bar with a moving "time so far" line, an under/on/over pace label, when you'd run out at this rate, an even-spend budget, the reset time, and a small chart.

---

## Setting it up: everything you need to do

About 15 minutes, once. No terminal and nothing to install except the extension. Do the parts in order.

### Part 1: Put the dashboard online (Cloudflare, about 8 clicks)

This links Cloudflare to this GitHub repo, so the dashboard goes live, and updates itself every time a change is pushed. It's the same arrangement MegaNet uses.

1. In Chrome, go to **https://dash.cloudflare.com** and sign in (pick your Google account).
2. In the left menu, click **Compute (Workers)**, then **Workers & Pages**. On older layouts it's just **Workers & Pages**.
3. Click the blue **Create** (or **Create application**) button.
4. Choose **Import a repository** (it may say *Import an existing Git repository*).
5. Pick **GitHub**, then the account **cdomotor-g**, then the repository **claude**.
   - If `claude` isn't listed, click **+ Add account** / **Configure GitHub**. On the GitHub page that opens, under *Repository access*, tick **claude** (or *All repositories*) and click **Save**. Then return to Cloudflare.
6. Click **Next** / **Begin setup** and fill in:
   | Box | Type exactly |
   |---|---|
   | **Project name** | `claude-meter` |
   | **Build command** | *(leave empty)* |
   | **Deploy command** | `npx wrangler deploy` |
   | **Advanced settings → Path / Root directory** | `meter` |

   The project name **must** be `claude-meter`, or the build fails.
7. Click **Create and deploy** (or **Deploy**). Wait 1–2 minutes until it says **Success** or shows a green tick.
8. Find your web address on that page. It looks like **`https://claude-meter.<something>.workers.dev`** (the `<something>` part is the same as in your MegaNet address). Copy it somewhere handy; Part 3 needs it.

> ✅ Check: open that address. You should see the Claude Meter page saying *"Not set up yet. Open /setup…"* — that's right, don't open /setup yet.

### Part 2: Install the extension in Chrome (about 6 clicks)

**First, get the `extension` folder onto your PC.** A ready copy is already at
**`C:\Users\camer\github\claude-meter-extension`**. If that folder isn't there, or you're on another PC:
1. Go to **https://github.com/cdomotor-g/claude**, click the green **Code** button, then **Download ZIP**.
2. Open your Downloads folder, right-click the ZIP and choose **Extract All… → Extract**.
3. The folder you need is `claude-main\meter\extension`.

**Then load it:**
1. In Chrome's address bar, type **`chrome://extensions`** and press Enter.
2. Turn on **Developer mode** with the switch in the **top-right** corner.
3. Click **Load unpacked** (top-left).
4. Browse to the extension folder above, click it once, then click **Select Folder**.
5. A **Claude Meter** card appears. Close the tab.
6. Click the **puzzle-piece** icon to the right of Chrome's address bar, then the **pin** next to *Claude Meter*, so its icon stays visible.

> ✅ Check: the Claude Meter icon is on your toolbar. It may show a grey **!** for now; that's expected until Part 3.

Chrome may show a *"Disable developer mode extensions"* bubble when it starts. Click the **×** to close it, but **don't** click *Disable*.

### Part 3: Make your keys (1 page visit)

1. Make sure you're **signed in to claude.ai** in this same Chrome.
2. Open **your address from Part 1 with `/setup` on the end**, e.g. `https://claude-meter.<something>.workers.dev/setup`.
3. Within a few seconds, the orange box turns **green**: *"Chrome extension connected and first sync done."*
   - If it stays orange: click the Claude Meter toolbar icon → **Options**, paste the **Dashboard URL** and **Write key** shown on the setup page, and click **Save and sync**.
4. **Save the dashboard link** from that page (the one with `?k=` in it) somewhere safe, such as your password manager or a private note. The page only shows it **once**.
5. Click **Open my dashboard**. Your bars should be there.

> ✅ Check: the toolbar icon now shows a number (your 5-hour %), and the dashboard says *"Synced just now"*.

### Part 4: Put it on your iPhone (4 taps)

1. Send yourself the dashboard link (the one with `?k=`), for example in a note or email to yourself, and open it in **Safari**.
2. Tap the **Share** button (the square with an arrow).
3. Scroll down and tap **Add to Home Screen**, then **Add**.
4. Open it from the new home-screen icon. The key travels with the icon (as `#k=…` at the end of the address, a part that is never sent to the server).

If the phone ever shows **Enter your dashboard key**, paste the part after `k=` from your dashboard link (copy it, don't retype it from a photo: `l`, `1`, `O` and `0` look alike). It then stays in the address, so Add to Home Screen works from there too.

**Done.** From now on the extension syncs every 5 minutes while Chrome is open on your PC.

---

## Everyday use

| You see | Meaning |
|---|---|
| 🟢 **Under pace** | You've used less than the share of time gone. Room to spare. |
| 🟡 **On pace** | Within ±5 points of time. Spending evenly. |
| 🟠 **Over pace** | Using faster than time. You'll run out early if you keep going like this. |
| 🔴 **Limit reached** | Wait for the reset time shown. |
| Orange *"Last sync was … ago"* banner | Chrome on your PC is closed or signed out of claude.ai. The time lines still move live. |
| Grey *"Using the backup source"* banner | The usage page couldn't be read, so figures come from your last Claude Code turn and may lag. |
| Grey **!** on the toolbar icon | Last sync failed. Click the icon to see why, then **Sync now**. |

## When something goes wrong

- **Lost the dashboard link or write key.** Keys are only shown once. To make new ones: in Cloudflare, go to **Storage & Databases → Workers KV → claude-meter → KV Pairs**, delete the entry named **`keys`**, then open `/setup` again. Re-do Part 3 and Part 4.
- **Cloudflare build failed.** Open the Worker → **Deployments** / **Builds** → the failed build → **View logs**, and paste the error into Claude Code.
- **The extension stops working after an update here.** Go to `chrome://extensions` and click the **↻ reload** arrow on the Claude Meter card. If you use the Download ZIP copy, download and extract it again first.
- **Numbers look wrong.** Open the dashboard's **Raw data** section, copy it, and give it to Claude Code.

## Good to know

- **Unofficial data source.** Anthropic doesn't publish an API for subscription meters, so the extension reads the same data claude.ai's Usage page uses. If Anthropic changes it, syncing fails and the dashboard shows the data as stale until it's fixed.
- **Privacy.** This repo is public, but it holds no keys or usage data. Keys live only in Cloudflare's storage, in your browser, and in the link you saved. The dashboard can't be read without the key.
- **Free-tier limits.** Cloudflare's free storage allows 1,000 writes a day, and each sync is one write. That's why the shortest check interval is 3 minutes; the default of 5 minutes is about 288 writes a day.
- **Projections** assume you keep using at your average rate so far in that period.

## For developers (and Claude Code)

```bash
cd meter
npm install
npm test           # pace maths tests
npx wrangler dev   # run the Worker locally; visit /setup first
```

Pushes to `main` that touch `meter/` deploy automatically through Cloudflare's GitHub link, and GitHub runs the tests. `public/pace.js` and `extension/pace.js` must stay identical (a test checks this). See `HANDOVER.md` for where things stand.
