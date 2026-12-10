# Context Collector, version 0.4.0 (milestone M4: pick the starting message)

Collects the context of an AI chat so you can continue the work in another AI.
This version reads a whole chat and turns it into a short, clear Markdown brief that
another AI can pick up from, using rules and sentence ranking (no AI, no account,
nothing sent anywhere). You can collect the whole chat, or start from a message you pick.
Dumping into another chat box and the Quick Check screen arrive in later milestones.

## New in this version: start from a message you pick
- **On the page:** open the floating button and choose **Collect from a message**, or in the side
  panel choose **From a message I pick** and click **Pick on the page**. A dark bar appears at the
  top. Double-click any message, yours or the AI's. It gets a blue outline and a "Start here" label.
  Double-click another message to move it. Then click **Collect from here**, or **Pick another**,
  or **Cancel** (Esc also cancels). Double-clicking does nothing special unless picking is on.
- **From a list:** in the side panel choose **From a message I pick**, then **Show the list**. Every
  message is listed with its number, who wrote it and a short preview. Click one: the page scrolls
  to it and highlights it. The list and the page always agree on the chosen message.
- The brief then keeps that message and everything after it in detail, and summarises everything
  before it. The header says "from message #N". With **Full transcript** it simply starts at that message.
- If the same text appears more than once (for example several "ok" messages), the extension tells
  them apart by the messages around them and by where they sit in the chat.

## What the brief contains
Sections with nothing to say are left out. Every item points to its message, like [#12].
- **How to respond:** tells the next AI to summarise its understanding first, to ask you
  (at most 3 short questions) if anything is unclear, and not to redo finished work.
- **Goal**, **Instructions you gave at the start** (kept close to the original, since they
  decide how the AI behaves), **Constraints and preferences**, **Decisions made**,
  **Tried / rejected** (failures and corrections).
- **Earlier conversation (summary)**, **Latest code** (only the newest version of each piece
  of code, saying which versions it replaced).
- **Style guide:** how the first AI answered (length, headings, tone, language), measured
  from its replies, plus a short sample reply at the bigger sizes.
- **Known gaps:** attached files or images that cannot be carried over, and anything that
  was shortened.
- **Recent messages**, **Open questions** (what the last AI reply is waiting for) and
  **Where we left off / next step**.
- A short chat is kept whole instead of being summarised. If you paste a brief into a new
  chat and collect again, the new brief builds on it instead of shortening it twice.
- English and Hinglish are both understood. A Hinglish chat tells the next AI to answer in the
  same mix.

## Sizes (starting values, to be tuned on your chats)
Compact is about 1,500 tokens, Balanced about 4,000 and Detailed about 8,000 at most.
The extension uses the size you choose: it keeps more detail when there is room and less when
the chat is long. Choose **Full transcript, no shortening** under "How to shorten the chat" to
get every message as plain Markdown instead.

## Please read: how sure am I?
- The brief logic is tested on invented chats and on two of your real chats (a ChatGPT and a
  Gemini chat, read from PDF with OCR). It is rule-based, so it is good, not perfect.
- The site readers have still NOT been tried on the live sites (see the notes in the
  version 0.2.0 guide). Please test them first: if a site cannot be read, run **Site check**
  and send me the report.

## Install in Chrome (version 114 or newer)
1. Unzip the download. You get a folder called `context-collector`.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. If an older version is installed, click **Remove** on it. Then click **Load unpacked** and
   choose the `context-collector` folder (the one that contains `manifest.json`).
4. Pin **Context Collector** from the puzzle-piece icon. Open (or reload) a chat on a
   supported site: Claude, ChatGPT, Gemini, Grok, DeepSeek, Perplexity or Copilot.

## Test checklist for this milestone
Use a real chat of 12 or more messages. If something fails, tell me the step, the site, the
size you chose and any red error text from the extension's card on `chrome://extensions`.

First check these still work: **Collect whole chat** (floating button and side panel) produces a brief,
and the brief reads well (Goal, Decisions, Where we left off).

Then, on each site you can try (Claude, ChatGPT, Gemini first):
1. Floating button, **Collect from a message**. A bar appears at the top. Move the pointer over the
   chat: messages get a dashed outline. Double-click a message in the middle of the chat.
   Check: the message gets a solid blue outline and "Start here", the page does NOT select a word,
   and the bar shows the start of your message.
2. Double-click a different message (try an AI reply this time). The outline moves.
3. Click **Collect from here**. The page scrolls while the chat is read, then the bar says it copied a
   brief "starting at message #N". Paste it: it should start from your message, with an
   "Earlier conversation (summary)" before it.
4. Start again and press **Esc**. The bar and outline disappear.
5. Side panel: choose **From a message I pick**, then **Show the list**. Check the list is complete
   (first and last messages, numbers, previews) and that clicking an item scrolls to it and
   highlights it on the page. Then **Collect from this message**.
6. In the side panel, **Pick on the page**, double-click a message on the page: it should also appear
   selected in the side panel (and in the list if you opened it).
7. On a very long chat, pick a message far up, scroll away, then collect. It should still start from
   the message you picked.
8. Try **Full transcript** with a picked message: the transcript should start at that message.

If a site misbehaves (the wrong message gets picked, the outline is in the wrong place, double-click
does something odd on the site), tell me the site and what you saw.

## Privacy
Everything is stored in this browser on this device. This version makes no network requests.
The brief contains short excerpts of your messages, so treat it like the chat itself.

## Folder map
- `manifest.json`: description and permissions (storage, side panel, clipboard).
- `background/`: the background service worker (builds and saves the brief, opens panels).
- `content/`: scripts that run on chat pages. `readers/` has one small file per site, `selection.js`
  handles picking and highlighting a message.
- `core/trimmer/`: the smart trimmer. `index.js` builds the brief, `patterns-en.js` and
  `patterns-hinglish.js` are the phrase lists, `text.js` ranks sentences, `code-tracker.js`
  keeps the latest code, `style.js` describes the AI's style.
- `sidepanel/`, `settings/`: the side panel and the settings page.
- `core/`, `shared/`: history, titles, transcript, storage and theme helpers.
- `tests/`: `node --test` runs the logic tests (Node 20 or newer). `tests/browser/check.mjs`
  is a developer-only browser check that needs Playwright.
