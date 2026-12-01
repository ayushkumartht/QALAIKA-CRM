# 3. Instagram Studio

A separate window (admin only) to see how the brand grows on Instagram, read and answer DMs, and run automatic replies. Open it from the CRM menu: **Instagram ↗**.

It uses Meta's official **Instagram API with Instagram Login** (version v27.0). Your Instagram password is never shared with the CRM.

## What you get

| Tab | What it shows |
|---|---|
| **Growth** | Followers, reach, views, accounts engaged, interactions, engagement rate, link taps, new follows and unfollows (last 28 days). Graphs: followers over time (saved daily by the CRM), daily reach, what people do, top posts by reach. Also DM automation numbers for 30 days. |
| **Brain** | A live map of what the system sees, thinks and does (see below). |
| **Create** | AI writes captions, reel ideas, stories and hashtags. |
| **Reports** | A printable/PDF report and CSV downloads. |
| **Posts** | Latest 12 posts and reels with reach, views, likes, comments, shares, saves and engagement %. Sort by newest, reach, interactions or views. |
| **Inbox** | All DMs and comments in one list. Reply from here. Shows how long you can still reply. |
| **Automations** | Auto-reply rules, on/off switch, templates and a test box. |
| **Setup** | Step-by-step connection guide with copy buttons. |

Data refreshes by itself every 6 hours when you open Growth, and once a day in the background (this also keeps the Instagram login alive). **Sync now** refreshes straight away.

## One-time setup

### 1. Instagram account
Must be a **Business** or **Creator** account (Instagram app → Settings → Account type). Some numbers need **100+ followers**.

### 2. Create the Meta app
1. Go to [developers.facebook.com/apps](https://developers.facebook.com/apps) → **Create app** → *Other* → type *Business*.
2. Add the **Instagram** product → **API setup with Instagram login**.
3. In *App roles*, add the Qalaika Instagram as an **Instagram tester** and accept the invite in the Instagram app (Settings → Website permissions → Apps and websites → Tester invites).

### 3. Add keys in Vercel
Vercel → your project → Settings → Environment Variables, then redeploy.

| Name | Value |
|---|---|
| `IG_APP_ID` | Instagram app ID (from *API setup with Instagram login*) |
| `IG_APP_SECRET` | Instagram app secret (same page) |
| `IG_VERIFY_TOKEN` | Any long secret text you invent |
| `PUBLIC_URL` | Optional. Your site address, e.g. `https://yoursite.vercel.app` |

### 4. Paste two URLs into the Meta app
Open **Instagram Studio → Setup**. It shows the exact URLs for your site:

- **Redirect URL** `…/api/ig/callback` → under *Set up Instagram business login*.
- **Webhook callback URL** `…/api/ig/webhook` → under *Configure webhooks*, with your `IG_VERIFY_TOKEN`. Click Verify and save, then subscribe to **messages** and **comments**.

### 5. Connect
Setup tab → **Connect Instagram** → approve on Instagram. You return to the Studio and the first sync runs.

## Automations

| Trigger | Fires when |
|---|---|
| **DM contains a keyword** | A DM contains one of your words (e.g. *price, kitna*). Choose "contains" or "exactly". |
| **First DM from a new person** | A person messages for the first time (welcome message). |
| **Any other DM** | Fallback if nothing else matched. |
| **Comment → send DM** | Someone comments a keyword (e.g. *LINK*) on a post. Choose a single post or any post. Leave keywords empty to answer every comment on that post. |

Order of checking: keyword rules → welcome (first DM only) → fallback.

In a comment-DM, `{username}` is replaced by the commenter's name.

**Built-in safety rules**

- The same rule answers the same person **at most once every 6 hours**.
- **One private reply per comment** (an Instagram rule).
- The bot ignores your own messages and comments.
- A message may be at most **1000 bytes**.
- **Pause all** stops every automation at once. Nothing is lost.
- The **Test** box shows which rule would answer a message, without sending anything.

Templates included: price enquiry, shipping, welcome, and comment LINK → DM.

## Create (AI content tools)

The **Create** tab writes content in your brand voice. Pick a tool, pick a design (so it uses the real name, artform, fabric and story), choose a tone, add any hint, and press **Write it**:

| Tool | You get |
|---|---|
| **Post captions** | 3 captions in different styles (story-led, short, question), each with a call to action and hashtags |
| **Reel ideas** | 3 ideas with the hook, shots to film, on-screen text and caption |
| **Story sequence** | A 5-slide story that sells softly, with sticker ideas |
| **Hashtag sets** | Niche, medium and broad sets |

Every result has a **Copy** button. Always read before posting. Needs `GROQ_API_KEY`.

## Reports (print, PDF and spreadsheets)

The **Reports** tab makes a clean, one-page style report you can **print or save as PDF** (button at the top right). Choose the last 7, 28 or 90 days.

It contains: followers, reach, views, interactions, engagement rate, link taps, two graphs, the posts of the period with their results, DM and comment automation numbers (how many were answered automatically, by AI, and handed to a person), and the AI summary if one exists.

**Download your data** (CSV, opens in Excel or Google Sheets):

| File | Contains |
|---|---|
| Posts and results | Every synced post with reach, views, likes, comments, shares, saves |
| Follower history | One row per day |
| All DMs and comments | Every message in and out (up to 5000 latest). Private, keep it safe. |
| Automation log | Every decision: what it saw, why, what it sent |

> Reach, views and interactions come from Instagram's last **28 days** (that is what the sync reads). Follower history, posts and automation follow the period you choose.
## Brain (live neural map)

The **Brain** tab is a live picture of the whole automation. A summary strip on top shows messages today, the percentage handled automatically, chats waiting for you and the AI's speed. Below it, a map with three columns:

| Column | Shows |
|---|---|
| **SEES** | DMs, comments and insights coming in from Instagram |
| **THINKS** | Your **Rules**, the **AI brain** (Groq), the **Safety check**, and the **AI analyst** |
| **DOES** | What came out: Rule reply, Comment → DM, AI reply, **Needs you**, Held back, Report + stats |

- Every card shows how many events passed through it in the **last 24 hours**. Thicker lines are busier paths. Click a card to read what it does. A red card means something is waiting for you.
- A **bright dot** travels along the lines every time something **really happens**: a DM arrives, a rule or the AI answers, a chat is handed to you, or the numbers are read. Yellow means held back or handed to you, red means Instagram refused the send.
- **Live thinking** (below the map, with a *Needs attention* filter) lists each event in three lines: **SAW** (what came in), **THOUGHT** (why: which rule matched, or what the AI decided) and **DID** (what was sent), with the time the AI took. The map refreshes every 3 seconds while the tab is open.
- **Try a message** runs a pretend message through the same brain. You see the light travel and the reply it would send. **Nothing is sent and it is not counted.**
- Records are kept for the latest ~800 events.
## AI (Groq)

The **AI** tab adds two things. Both are optional and need `GROQ_API_KEY` (create a key at [console.groq.com/keys](https://console.groq.com/keys), add it in Vercel, redeploy).

### 1. Smart DM replies

Switch on **Let the AI answer DMs automatically**. When no keyword rule matches a DM, the AI writes the reply from:

- your **live designs** (name, price, sizes, colours, stock, story), always up to date
- the **brand notes** you write in the AI tab (delivery, COD, returns, payment, offers, tone)
- the last messages of that chat, so it follows the conversation
- the customer's language (English, Hindi or Hinglish)

**Safety rules built in**

- It never invents prices, stock or policies. If it does not know, it does **not** answer.
- If the customer is upset, asks for a refund, cancellation, exchange, order status, has a payment problem, or asks anything unrelated, the AI stays silent and the chat is marked **Needs you** (red tag, listed first in the Inbox, with the reason). Reply yourself, or press *Mark as handled*.
- It never sends payment links and never asks for card numbers, OTPs or passwords.
- Customers cannot change its rules by typing instructions (it treats customer text as untrusted).
- At most **6 AI replies per person per day**, and a **daily cap** for everyone (default 300). When a cap is reached, chats go to *Needs you* instead.
- Keyword rules always win first. With AI on, the AI greets new people, so the "welcome" rule is skipped.
- Use the **Try it** box to test what the AI would answer. Nothing is sent.

> Customer messages are sent to Groq to write the reply. Mention this in your privacy note if you have one.

### 2. Growth analysis report

On the **Growth** tab, **Write a new report** sends your synced numbers (followers, reach, views, top posts, DM stats) to the AI and shows: a one-line headline, a score out of 10, what worked, what to fix, what your top posts have in common, **5 post ideas with ready captions** (copy button), DM tips and a 7-day plan. A new report is also written **every Monday** by the daily job. The AI only sees numbers and short captions, never your customers' chats.

### Choosing a model

The dropdown lists the models your Groq key can use right now. The default is `openai/gpt-oss-20b` (cheap and fast). Groq's older Llama models (`llama-3.3-70b-versatile`, `llama-3.1-8b-instant`) are listed for shutdown in August 2026, so avoid them. If a model disappears you will see "This Groq model is not available any more": pick another one.

### Cost and limits

Groq has a free tier with strict rate limits and a paid Developer tier. Check your limits in the Groq console. One reply or report costs a tiny fraction of a rupee. The daily cap in the AI tab protects you from surprise bills.

## Limits you cannot change (Instagram's rules)

- You can reply to a DM only within **24 hours of the person's last message**. After that, reply from the Instagram app.
- A comment can get **one** private DM, within **7 days**.
- Only messages received **after connecting** appear in the Inbox. Old chats are not imported.
- Instagram data can be up to **48 hours behind**.
- Follower and unfollow numbers need **100+ followers**.
- While the Meta app is in **Development** mode, automatic replies work only for **app testers** (your own account and people you add). To answer everyone, set the app to **Live** and get **Advanced Access** for `instagram_business_manage_messages` and `instagram_business_manage_comments` through Meta App Review. This can take days.

## Login and token

The Instagram access token is stored **encrypted** (AES-256-GCM). The key comes from `IG_APP_SECRET`, which exists only in Vercel. The token lasts 60 days and renews itself automatically. If the app secret is changed, press **Disconnect** and connect again.

## Reference (official Meta pages)

- [Business Login for Instagram](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/business-login)
- [Account insights](https://developers.facebook.com/documentation/instagram-platform/api-reference/instagram-user/insights)
- [Media insights](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights)
- [Messaging API](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/messaging-api)
- [Private replies](https://developers.facebook.com/docs/instagram-platform/private-replies)
- [Webhooks setup](https://developers.facebook.com/documentation/instagram-platform/webhooks/setup)
- [Conversations API](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/conversations-api)

> **Status:** the whole flow was tested against a simulated Instagram API. It has not yet been run against a real Meta app, so Meta may need small adjustments the first time.
