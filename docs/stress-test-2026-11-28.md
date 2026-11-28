# TubeOps stress test — 28 Nov 2026

How this was tested:
- Live API fuzzing on www.tubeops.pro (no sign-in).
- UI stress in the local preview: spam sends, a 200,000-character message, script-injection text, the network failing or hanging.
- Four line-by-line code audits: Agents chat, the video pipeline, server APIs, and Studio/Editor/Channels/My Files.

How the findings were checked:
- The most serious findings were re-checked by hand. Where a finding was confirmed by running it, it says **(confirmed)**.
- Everything else was traced through the code by the audits.
- **"Likely"** means it depends on runtime behaviour that couldn't be run.

What was **not** possible: a real signed-in video run (script → voice → scenes → captions → render → thumbnail). That needs a signed-in account.

---

## Critical: fix before anything else

**C1. Anyone can take over a user's account through the "Connect Claude" sign-in (confirmed).**
- Where: `lib/mcp-oauth.js:168-224`, `api/oauth/[...path].js:117-137`, `auth.html:408`.
- Anyone can register a fake "Claude" app with their own redirect address. It costs nothing and is instant.
- They send a user a real tubeops.pro sign-in link. The user signs in on the genuine TubeOps page and is sent to the attacker's address with a "code".
- That code is just base64 text holding the user's full login tokens (access and refresh). The attacker reads it without any key and owns the account.
- Likely also: registering a `javascript:` redirect address runs script on tubeops.pro after sign-in.

**C2. The payment gate can be skipped with `../` in the path: free narration, renders and scripts (confirmed).**
- Where: `lib/studio-gate.js:41-53`, `lib/gate-run.js:64-74, 106-117`.
- `POST /api/gate/faceless?p=x/../media` doesn't match the "paid" rules, so it is forwarded with no plan or credit check.
- It still carries the secret header, and the URL is normalised to `/api/faceless/media` on Railway.
- Works with any signed-in account, no plan needed. The same applies to `render` and `script`.

**C3. Credits reset per server instance (confirmed in code).**
- Where: `lib/usage-store.js:205-245`.
- Without Upstash (your notes say it isn't set up yet), credit counts live in each serverless instance's memory.
- Every cold start or parallel instance starts at 0 used, so a user can spend their monthly credits many times over by sending requests in parallel.

**C4. Every render auto-posts a new PUBLIC YouTube video (confirmed).**
- Where: `dashboard/index.html:14172, 14296-14306`, `lib/youtube.js:236`.
- For anyone who has connected a channel, auto-upload is on by default and privacy defaults to public.
- Re-rendering after a caption change, scene edit, opening clip or "Render again" each posts another copy to their channel.

**C5. Server-run videos with AI scenes always fail at "Joining the scenes failed".**
- Where: `lib/video-run.js:458` vs `lib/scene-agent.js:111`.
- The server expects the compose call to return a finished video, but it now returns a job to wait on.
- Only matters once server runs are switched on (needs Upstash), and by then the credits are spent.

---

## High

### Money and billing

**H1. Anyone can claim another customer's Whop plan by their email.**
- Where: `api/billing/sync.js:110-138`.
- Create a free checkout "intent", then sync with `paidEmail: victim@…`.
- The only guard depends on the same per-instance storage as C3.

**H2. The server checkout link always errors with "key is not defined" (confirmed).**
- Where: `lib/whop-checkout.js:139`.
- Checkout still opens through the fallback link, but the buyer's user id and email never reach Whop.
- So webhooks for someone paying with a different email can't be matched to their account.

**H3. Several paid tools need no plan or credits at all.**
- Where: `lib/gate-run.js:73, 279`.
- These routes are forwarded free to any signed-in account: `tts/generate`, `transcribe`, `ranking`, `commentary`, `reframe`, `faceless/script/section`, `faceless/broll/search`, `download/info`.

**H4. Narration charged twice after a failure.**
- Where: `dashboard/index.html:12789-12797, 10563`.
- A 30-min script is recorded in about 6 parts. If part 4 fails, "Try again" re-records from part 1, so parts 1-3 are paid twice.
- A lost job (Railway restart) is never refunded.

**H5. Failed image or animation jobs are charged and never refunded.**
- Where: `api/generate/image-status.js:55`.
- A FAILED status returns HTTP 500, which the app treats as a network blip, so it retries for about a minute.
- The second pass then re-submits and pays again.

**H6. Free scenes can be farmed.**
- Where: `lib/gate-run.js:237, 291-296`, `api/generate/image.js:85`.
- A failed job refunds credits but keeps the free scene allowance.
- Any request can claim the +2 bonus.
- One free scene can return 4 images.

**H7. Members can open two checkouts by double-clicking.**
- Where: `dashboard/index.html:9205-9245`.
- No double-click guard, so two Whop checkout tabs open and the user can be billed twice.

### Security and privacy

**H8. The server fetches any address you give it (SSRF) (confirmed).**
- Voiceover join (`api/gate/[...path].js:42-58`) takes up to 24 URLs with no host check, no timeout and no size cap per file.
- Voiceover proxy (`:79-95`): the host check is a loose match, so `vidso.evil.com` passes.
- Image save (`lib/image-history.js:22`) fetches any URL.
- Each one returns or stores what it fetched.

**H9. One account's images show to the next account on the same browser (confirmed in code).**
- Where: `lib/image-workspace.js:62-85`.
- The Image Generator cache also writes to a shared "anon" slot and falls back to any user's list.
- Images deleted on another device come back.

**H10. Sign-out leaves the last account's work behind.**
- Where: `dashboard/index.html:7344-7357, 10949`.
- The Editor's saved videos, the Studio draft and the half-done channel setup aren't tied to the account.
- The next person to sign in on that browser sees and can re-render them.

**H11. The YouTube connect link carries the user's login token in the URL.**
- Where: `lib/youtube.js:100-106`.
- It can also be used to link a victim's channel to an attacker's account.

### Video making

**H12. "Back to script" or "Start a new video" mid-run leaves the app stuck on "working" until reload.**
- Where: `dashboard/index.html:12267, 10394`.
- The narration wait never ends, so the chat blocks New video and Studio says "The narration is already being made".
- The paid narration is lost.

**H13. The render can show "Rendering…" forever.**
- Where: `dashboard/index.html:14099-14190`.
- There is no overall deadline and no request timeout. If the render worker dies, the app is stuck "working".

**H14. Reload mid-narration or mid-render loses the paid job.**
- Where: `dashboard/index.html:9771-9772`.
- The job ids are saved but never read back, so the user pays to make it again.

**H15. The previous video's thumbnail and description land on the next video.**
- Where: `dashboard/index.html:10778, 11354`.
- If the old thumbnail is still drawing when you start a new video, its result attaches to the new one.

**H16. An attached opening clip sticks to every later video in the tab.**
- Where: `fvState.openingClip`, never cleared.

**H17. Chinese, Japanese and Thai scripts blow up.**
- Where: `lib/faceless-length.js:27`.
- Words are counted by spaces, so the script looks "too short".
- The app then runs about 8 expansion passes (dozens of AI calls) and under-charges.

**H18. Server runs: one network blip kills a paid run; a stuck job keeps it "running" for 7 days.**
- Where: `lib/runs-api.js`, `lib/video-run.js:324, 510`.

### Agents chat

**H19. One global video across channels.**
- Where: `lib/agents-chat.js:4384, 4138, 1772`.
- Starting a video on channel B wipes channel A's finished video and its log, which were never archived.
- Attaching a clip on B re-renders A's video.
- "Change the title" in a B chat edits A's video.

**H20. Channel A's video card shows in channel B's chat and gets archived with B's chat.**
- Where: `lib/agents-chat.js:3489, 2254`.

**H21. The chat re-renders on every progress tick.**
- Where: `lib/agents-chat.js:3077-3086, 3898`.
- Videos in old chats restart every few seconds while a video is being made.
- The YouTube link field, character description and search boxes lose what you typed.
- The cursor jumps to the end while typing.

**H22. The current chat lives only in the open browser tab (confirmed).**
- Where: `lib/agents-chat.js:1477, 1620` (sessionStorage).
- Close the tab or open TubeOps in another tab and your messages and the Manager's replies in the current chat are gone.

**H23. The Manager's AI call has no timeout (confirmed).**
- If the request hangs, the chat sits on "Reading your message…" forever with no reply.

### Studio and Editor

**H24. Phones can't start a video from Studio (confirmed).**
- Where: `lib/studio-hub.js:413, 625`.
- The only "Generate video" button is in the step rail, which is hidden under 640px.

**H25. My Files delete is one click and permanent, with no confirm (confirmed).**
- Where: `dashboard/index.html:15246`.
- On touch screens the trash icon sits where you tap to open a file. Image Generator deletes work the same way (`lib/image-workspace.js:543`).

---

## Medium

### Agents chat

**M1. No guard on sending while a reply is pending (confirmed).**
- 6 quick messages fire 6 AI calls at once.
- Replies arrive out of order, and the loading line disappears early.

**M2. A 200,000-character junk message became the video topic on the review screen, ready to approve (confirmed).**
- There is no length or sanity check on topics.

**M3. A second thumbnail request while one is drawing is silently dropped.**
- The Manager still says "It's editing the thumbnail now".

**M4. Deleting the active channel merges every channel's messages into one thread.**
- After that, New video can't clear it.

**M5. The Manager is sent the other channel's recent messages as history.**
- Where: `lib/agents-chat.js:4001`.

**M6. A new chat is titled after the previous video's topic.**
- The topic box is never cleared.

**M7. The backup message router (used when the AI is down) misreads real topics (confirmed).**
- "How do bees find their way home?" is treated as "show me the video".
- "The story of closed captions" opens the caption picker.
- "Why is it so cold in Maine?" gets "I can't answer questions".

**M8. A script file dropped on the chat box (not the start screen) fails silently.**
- If there was an older script, it opens the review for that one instead.

**M9. The opening-clip message claims work that may not happen.**
- "Your clip now opens the video" shows even when nothing changes, for example on server videos or after a reload.

**M10. The Manager describes an "Upload to YouTube" button that is hidden.**
- Upload results are wiped by the next redraw.

**M11. Server-made videos can't be edited from the chat.**
- Title, thumbnail, captions, retry and upload all answer "make a video first".
- Server runs also never make a thumbnail or description.
- Only once server runs are on.

**M12. A finished server run re-attaches after "New video" and a reload.**
- Where: `dashboard/index.html:11153`.

### Studio, Editor and Channels

**M13. "Start over" wipes an AI-written script with no confirm.**
- Where: `lib/studio-hub.js:697, 1008`.

**M14. An AI rewrite of a part can land in a different script.**
- Rewrite part 3, click Start over, paste a new script: the old rewrite overwrites the new part 3.
- Where: `dashboard/index.html:11564-11590`.

**M15. Upload accepts any dropped file.**
- A dropped .docx or JPG loads as binary junk into the script.
- Where: `lib/studio-hub.js:748-806`.

**M16. Scripts pasted with single line breaks become one giant part.**
- This applies to Google Docs, Word and .txt.
- AI rewrite then sends the whole script as "one part", and there are no chapters.

**M17. PDF page breaks split parts mid-sentence.**
- Running headers and footers are kept.

**M18. Step 4 "Make the video" shows fake live progress before anything started.**
- There is no way to start from that view.

**M19. Switching or saving a channel mid-run changes the running video's look, voice and size (likely).**

**M20. Channels live only in this browser.**
- A new device starts with no channels and a fresh channel allowance.
- The limit isn't checked on the server.
- Two tabs overwrite each other's channels.

**M21. Hitting the channel limit throws away the finished setup (and clears the current chat).**

**M22. Deleting a channel whose video is still being made hides that video.**
- There is no warning.

**M23. The Editor decodes the whole narration to draw the waveform.**
- That is hundreds of MB for a 20-30 min video. Likely crashes mobile Safari.

**M24. Redraw, Animate and Export stay clickable during a "re-pace" redraw.**
- They spend credits on scenes that are about to be replaced.

**M25. Saved Editor projects (about 1 MB each, 8 kept) can fill browser storage.**
- After that, channel saves fail silently.

### Video making

**M26. Switching Studio projects carries the previous project's scenes into the next one.**
- Its images get drawn over the other project's voice.

**M27. Captions drift on the backup narration path.**
- Word timings are guessed evenly.

**M28. AI scenes are spaced evenly, not by the real word timings.**
- Pictures drift from what's being said in long videos.

**M29. The credit estimate is too low for long animated videos.**
- At 30 min Cinematic it's billed 960 vs 640 estimated, so it runs out mid-animation.

**M30. Unknown job statuses (e.g. "failed") are treated as success.**
- A narration with no voice "succeeds" without a refund.

**M31. "Try again" after the finished MP4 failed to download starts a whole new render.**
- It should re-fetch the existing one.

**M32. Compose and the AI agents have no bounds.**
- `/api/youtube/compose` accepts a segment length of 1e9 ms (an 11-day fal job on your key).
- The Manager accepts an unbounded "context".

### Server

**M33. Plan max length is checked on the length the browser claims.**
- It isn't checked on the actual script, so a 60-min script can be sent as "30 seconds".

**M34. MCP thumbnail credits can be overspent with parallel calls.**

**M35. OAuth codes can be reused within 5 minutes.**
- Refresh tokens last 30 days, can't be revoked, and aren't tied to the app.

**M36. Railway's gate check (as documented) is case-sensitive (likely).**
- So `/api/Faceless/Media` called directly on Railway skips it.

**M37. Comped and paid matching folds Gmail dots and +tags (likely).**
- If email confirmation is off in Supabase, `x.enonforyou@gmail.com` gets the comped Studio plan.

---

## Low

**L1. Open redirect on a bad OAuth request (confirmed).**
- `/api/oauth/authorize?redirect_uri=https://evil.com` (missing fields) redirects there before checking the app.

**L2. Open redirect after YouTube connect.**
- `returnTo=//evil.com` is accepted.

**L3. Malformed form data crashes `/oauth/token` with a 500.**

**L4. The admin key is accepted as a query parameter and compared non-constant-time.**
- Where: `api/billing/diagnose.js`.

**L5. CORS reflects any origin.**
- Fine today because auth uses bearer tokens; it becomes a hole if cookie auth is turned on.

**L6. The narration player keeps playing after New chat with no way to stop it.**
- Clicking the wave on streamed audio may stop it instead of seeking.

**L7. Resumed chats bring back old buttons.**
- "Yes, new video" can restart the old topic.

**L8. The read-only old-chat footer always says "still being made", even after it finished.**

**L9. New video is blocked on every channel while any channel's video runs.**

**L10. Images still uploading are dropped when you click an idea chip.**
- A video pasted in the Title or Thumbnail box becomes the main video's opening clip.

**L11. Concurrent quick caption changes can finish with the wrong captions.**

**L12. Toggling a Studio favourite mid-run can reset the crew and log (likely).**

**L13. Shorts at 15-20 s come out about 24 s.**
- Japanese `。` isn't treated as a sentence end when narration is split.

**L14. Image Generator: new images vanish while the Favourites filter is on.**
- An image whose save failed can't be deleted or favourited.

**L15. Non-Latin video titles are lost.**
- "日本の歴史" saves as "Long-form-video-…" and shows as "Video".

**L16. The Editor timeline toolbar overflows on phones (likely).**

**L17. Studio "Start a new video" says "A finished one stays in My Files" even mid-run.**
- It's thrown away.

**L18. A pasted script's title is its raw first line, e.g. "## Hook".**

**L19. The Studio minute slider sets seconds after a Shorts project (likely).**

**L20. The My Files lightbox shows PDFs as broken images.**

**L21. A YouTube status error puts server text into the page unescaped (low risk).**

---

## Checked and fine

- No script injection in the chat, sidebar, Studio, Channels or channel setup. User and AI text is escaped.
- The live API rejects unsigned requests correctly.
- Bad JSON never crashes an endpoint except L3.
- The Whop webhook signature check is correct.
- With the network down, the chat falls back to the keyword router instead of breaking.
- The server caps Manager messages at 1,000 characters.
- Scanned or empty PDFs get a clear error.
- Redraw and Animate check that the scene still belongs to the open video.

## Couldn't test

A real signed-in video, end to end:
- Script quality, voice, scene timing and captions in the final MP4.
- Thumbnail quality.
- Checkout and plan unlock.
- YouTube upload.

To test these, sign in on the local preview (http://localhost:5173) in the browser pane, and the full pipeline can be run.

---

# Round 2 (after the critical/high fixes went live)

How round 2 was tested:
- Four more line-by-line reviews:
  - a regression check of commit 2a28f05;
  - sign-up, onboarding and the paywall;
  - MCP, YouTube and uploads;
  - performance, memory and multi-tab.
- Probing the live site directly.

## Fixed locally after round 2 (not pushed yet)

- **NEW CRITICAL (confirmed): the signing and encryption key was a constant in the public source.** The live site signs and seals with the built-in fallback `vidso-yt-record-v1`, served at `/lib/youtube.js`.
  - Anyone could forge the new refund handle (free credits) and read connect tickets.
  - Now the key is derived from a server-only secret (the fal key), and production refuses to run on the constant.
  - Old YouTube records still open. Claude connectors made before this must reconnect once.
  - **Also add a random `YOUTUBE_TOKEN_SECRET` on Vercel.**
- **CRITICAL (confirmed): every /signup and Google sign-up went straight to an un-closable paywall.** The sign-up flag was cleared before channel setup could start, and the sign-up ad event never fired.
- **Regressions from 2a28f05:**
  - Off-email Whop claims could never match: plan names were compared as creator vs pro.
  - Apple relay buyers were refused.
  - "Try again" after the render deadline polled the same dead job.
  - Server runs could double-charge (paid POSTs were retried).
  - The server narration deadline was for the whole video, not per part.
  - Text that had been cleared on purpose came back after a redraw.
  - Two tabs overwrote each other's chat and channels.
  - Thumbnail edits turned into new designs.
  - Auto-upload was marked done before it ran.
  - The checkout double-click guard blocked a real retry.
  - The clip message was wrong.
  - "Back to script" stopped a running render.
  - Editor projects could be split across two keys.
  - Unsaved images vanished.
  - `vidso-pi.vercel.app` (the live alias) counted as a preview host.
- The server-video poll never stopped after "New video".

## Still open: high

**R2-1. Paying users see the paywall during slow loads.**
- When `/me` errors (5xx or network), they get the hard paywall.
- Where: `dashboard/index.html:134` plus the stub user at ~7171.

**R2-2. No way to claim a payment made with another email.**
- The `#paywall-paid-email` field the code reads doesn't exist anywhere.

**R2-3. No "Forgot password" anywhere.**

**R2-4. Grants and checkout intents live per server instance without shared storage.**
- Paid status then depends on a live Whop lookup on every load. This needs the KV setting (C3).

**R2-5. Claude (MCP) videos of 10 minutes or more fail.**
- The script is sent as one narration job; Railway refuses over 8,000 characters.
- Where: `lib/vidso-mcp.js:613`.

**R2-6. Server YouTube upload downloads any URL fully into memory before its size check.**
- That is server-side request forgery and can run the function out of memory.
- Where: `lib/youtube.js:706`.

**R2-7. MCP thumbnails can overspend in parallel and are never refunded.**
- Where: `lib/vidso-mcp.js:683`.

**R2-8. A revoked YouTube token never asks the user to reconnect.**
- Status keeps saying "Connected".

**R2-9. The Manager's `upload` action publishes immediately, with no confirmation.**
- Channel, niche and voice text goes unescaped into its prompt, which allows prompt injection from reference titles.

**R2-10. Saved Editor projects can fill the whole browser storage.**
- Each one is up to about 0.8 MB, and 8 are kept.
- After that, channels, chats, the render job id and part ids fail to save, silently.

**R2-11. During a render the whole project list is re-written every 1.5 s, causing jank.**
- The chat is also fully redrawn on every tick: open "Read the script" panels collapse and text selection is lost.

**R2-12. A downloaded MP4 is held in memory and never released.**
- The Editor waveform decodes the whole narration at once, which can crash iOS.

**R2-13. The channel-setup start screen downloads 4 to 8 hero videos on every app load.**
- This happens even while that screen is hidden.

**R2-14. JS and HTML are served `no-store`.**
- About 1 MB of HTML and about 1.2 MB of modules are re-downloaded on every visit.

**R2-15. No anti-framing header or CSP (confirmed).**
- Any site can frame TubeOps (clickjacking).

**R2-16. Login is not rate-limited (likely).**
- 12 rapid wrong-password attempts were all accepted with 401.

**R2-17. The public pixel endpoint accepts unlimited fake sign-up and checkout events.**
- These pollute Meta ad optimisation.

## Still open: medium and low

Sign-up and account:
- The Google Back button leaves the sign-in button stuck.
- Sign-in waits on a deep Whop sync.
- Unpaid users can't close the paywall on `/create`.
- A same-tab checkout loses "pick up where you left off".
- Email-confirmation sign-ups are mishandled.
- Deep links are dropped after sign-in.
- A dead refresh token leaves the app broken instead of signing out.
- An abandoned Claude-connect login hijacks a later normal login.
- In-app browsers (Instagram, TikTok) can't open checkout.
- A user who never paid gets a red "payment not attached".

YouTube and MCP:
- `<` and `>` in titles and descriptions are rejected by YouTube.
- Titles can be over 100 characters.
- Updating a video wipes its schedule and other fields.
- MCP failed media is polled forever.
- Renders are never refunded.
- "10 minutes" becomes 3 minutes in MCP.
- MCP responses are huge.

My Files and images:
- My Files has no paging.
- Image-save leaves duplicates.
- The YouTube record can be duplicated.
- No thumbnail is ever set on YouTube.
- HEIC and SVG uploads.

Playback and layout:
- Studio replaces the playing video on each update.
- Media keeps playing after leaving a panel.
- "New video" breaks the preview loop.
- The iOS 100vh layout puts the bottom of panels under the toolbar.
- Per-call state is expensive.
- Render errors blank a panel.
