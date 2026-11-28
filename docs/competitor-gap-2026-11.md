# TubeOps vs vidIQ and VidRush: tool gap report

28 November 2026. Web research on vidIQ (vidiq.com) and VidRush (vidrush.ai), compared against the TubeOps code on `preview/agent-mode`.

Sources: the competitors' own sites, pricing pages, help docs, changelogs and MCP pages (about 110 pages read), plus Trustpilot, G2, Capterra, the Chrome Web Store, the app stores, Product Hunt, launch trackers and 2025-2026 review blogs. Reddit blocks crawlers, so Reddit opinion here comes second-hand through review sites. Several reviewers are affiliates or competitors (1of10, OutlierKit, Kavel, Cliptude, Alan Spicer), and their views are weighted accordingly. Anything marked *unverified* could not be confirmed on a page the vendor owns.

**Summary.** vidIQ and VidRush sit on opposite sides of TubeOps:

- **vidIQ** is a research and optimisation tool. It knows what is working on YouTube but cannot make a long-form video. Its AI video tops out at 15-second clips, and it cannot upload a new long-form video.
- **VidRush** is a long-form video factory. It knows nothing about YouTube: no research, no analytics, no titles or tags in the app, and no upload.
- **TubeOps** already makes and packages the video, which is the part vidIQ lacks. It also has titles, upload and channel setup, which VidRush lacks.

What TubeOps is missing is mostly on vidIQ's side: what to make next (outliers, ideas, competitors), how a video did (analytics and retention), and getting it onto YouTube on a schedule. Most of this can be built on the YouTube Data and Analytics APIs, which are free, plus the LLM calls TubeOps already makes.

---

## 0. The three products at a glance

| | vidIQ | VidRush | TubeOps |
|---|---|---|---|
| What it is | YouTube research, SEO and coaching, with a browser extension and mobile app | AI long-form documentary maker built on stock footage | Agent crew that makes a long-form faceless video from a topic |
| Makes a full long-form video | No (1-15 s AI clips only) | Yes, 6-60 min | Yes, 3-30 min |
| Research and analytics | Deep: its own index of 135M+ channels, plus your channel through OAuth | None | None |
| YouTube upload | Shorts and metadata edits only; no new long-form uploads | None (download and upload by hand) | Built, but switched off in the app |
| Price to start | Free; Boost $19/mo; Max $49/mo | $99/mo (no free plan or trial) | Plus $49/mo |
| Cost per finished minute | n/a | about $1.80-2.20 on Starter | about $1.30 on Plus (300 credits ÷ 8 per minute = 37 min) |
| Ratings | Trustpilot 3.6 (1,381 reviews); G2 4.5; Chrome 4.5 (about 3M users); iOS 4.8 | Trustpilot 4.3 (54 reviews); no G2 reviews; small Product Hunt launch | n/a |
| Main complaints | Billing and cancellation, credits running out fast, inflated scores, generic AI output | Off-topic or repeated footage, robotic audio on long videos, laggy editor, refunds | n/a |

---

## 1. vidIQ tools TubeOps does not have

vidIQ's plans:

- **Free:** 150 AI credits a month.
- **Boost:** $19/mo or $199/yr, 2,000 credits.
- **Max:** $49/mo or $468/yr, 6,000 credits, plus "Max Mode" AI and about 11 hours of clipping a month.
- **Coaching:** $319/mo for VIP; the Race to 4K offer is $199.50 for the first month, then $399/mo.
- **Enterprise:** $99 per user per month (minimum 5 users), or $229 per user per month with a strategist.

Credits run out quickly. An AI Coach message costs 10, 25 or 50 credits, a thumbnail 22, and clipping 9 per input minute. Credits do not roll over.

Data sources (from vidIQ's permissions and MCP pages):

- **Your own channel:** read through YouTube OAuth, using both the Analytics scope and the account-management scope.
- **Everyone else's channels:** vidIQ's own index of public data. vidIQ says this index does not use the YouTube Data API, which suggests it is crawled.
- **AI:** third-party models it does not name. The only one named is Google's "Nano Banana" for thumbnails.

### 1a. Research and ideas: TubeOps has none of this

| vidIQ tool | What it does | Plan | What users say |
|---|---|---|---|
| **Outliers** (long-form and Shorts) | Finds videos beating their own channel's normal views. Filters for outlier score, views per hour (VPH), channel size, date and length. Can search for similar thumbnails. | Free shows 6-8 results; paid is unlimited | One of the best-liked 2025 additions |
| **Daily Ideas** | Video ideas from your own history and from similar channels, each with a predicted-views bucket and suggested titles. Refreshes daily. | Free 3 a day; paid 50 a day | Often praised; some find the ideas generic |
| **Create hub** (10 idea modules) | Modules include start from your idea, emerging trends, ideas mined from your comments, reinventing viral videos, evergreen topics, content gaps (high demand, low competition), doubling down on your top videos, and videos sending you traffic | Some modules are paid | Not reviewed separately |
| **Blueprints** | Saved idea plans | Free saves 3 | n/a |
| **Remix** (extension) | Hover any video on YouTube and get your own version: title, description, tags and thumbnail | 3 credits | n/a |
| **Keyword Research and Keyword Inspector** | Estimated search volume, competition, a 0-100 score, related terms and questions, trend over time, side-by-side comparison | Free 3 results; paid unlimited | Its best-praised area; the most common complaint is that volumes are estimates that don't match YouTube Studio |
| **Trending / Rising Keywords, Most Viewed, Trending Videos** | Rising searches every 6-24 hours; videos with the highest VPH by country and category | Free is limited | n/a |
| **Trend Alerts** | Email when videos on tracked keywords or channels cross a VPH threshold | Paid (limits unverified) | n/a |
| **Competitors** | Track rival channels' growth, top videos by VPH and top keywords | 3 / 20 / 50 channels by plan | Consistently praised; seen as a strength over TubeBuddy |
| **Subscriber Analysis** | Which other channels your subscribers watch | Boost+ | Thin data on small channels |
| **Niche Finder, channel name generator, name checker** (free tools) | Low-competition niches; brandable names and handle availability | Free | n/a |
| **Home Feed insight cards** | Daily cards: title and thumbnail tips, missing tags or descriptions, niche outliers, traffic from related videos | Free is 12 hours delayed | n/a |

### 1b. Analytics, optimisation and coaching: TubeOps has none of this

| vidIQ tool | What it does | Plan | What users say |
|---|---|---|---|
| **AI Coach** (web, extension, mobile) | Chat that reads your channel (views, average view %, watch time, subscribers, best and worst videos) to diagnose drops, review packaging and plan. Fast, Deep Thinking and Max Mode | 10 / 25 / 50 credits a message | Mixed: good for beginners, but generic and burns credits |
| **Channel Audit** | 30/60/90-day review of VPH, engagement, subscriber growth, watch time, retention, traffic sources, end-screen and card CTR, underperformers and posting schedule | Free is partial | Generally liked |
| **Optimize** (relaunched July 2026) | Scores every existing video 0-100 for title, thumbnail and SEO. Analyses the visuals, audio and editing for retention. Suggests fixes and **pushes approved changes to YouTube** | Free 1 video; Boost+ unlimited | Too new for many reviews |
| **Optimize Score in Studio, SEO Scorecard, 15-point checklist** | Pre-publish readiness score (title 48%, thumbnail 48%, the rest small) and a controversial-keyword check | Free | Reviewers warn the scores are inflated and don't track results |
| **Real-Time Stats** | Views for the last 60 minutes, 48 hours and 7 days; progress to 4,000 watch hours | Free | n/a |
| **Best Time to Post** | Suggested publish day and time from when your audience is active | Boost+ | Useful but basic |
| **Video Scorecard, VPH and outlier badges, Advanced Video Filters** (extension) | Stats on every YouTube page; filter YouTube by VPH or outlier score | Free | The long-standing favourite |
| **Achievements, CSV export, Weight Class, calculators** | Milestones; exports; channel size versus keyword competition; earnings and engagement calculators | Free | n/a |
| **Human coaching** | A coach, audit, growth plan and recorded video critiques | $199-399/mo | Mixed on value |
| **A/B tests** (thumbnail and title) | Enterprise only; everyone else is pointed to YouTube's own Test & Compare | Enterprise | A common reason people choose TubeBuddy instead |

### 1c. Packaging tools TubeOps lacks or only partly has

TubeOps already has titles, descriptions, tags, chapters, thumbnails and a thumbnail judge.

| vidIQ tool | What it does | Plan | TubeOps today |
|---|---|---|---|
| **Thumbnail Preview / Compare in Search** | Shows your title and thumbnail in mock YouTube home, search, suggested, mobile and TV layouts, next to real competing thumbnails | Free | Missing |
| **Title Score / Title Analyzer** | Live 1-100 score as you type | 3 credits per title run | Missing on purpose: our own study found nobody can call a breakout from the title (`lib/title-agent.js`). Reviewers say vidIQ scores everything 90+. |
| **Thumbnail Maker likeness and face swap; layered edits** | Your face in the thumbnail; text, image and sticker layers; natural-language edits | 22 credits | Partly: we have a prompt or your own image, but no layer editor and no face |
| **Metadata translation** | Titles and descriptions in other languages | Boost+: 500 | Missing |
| **Magic Fill** | Fills title, description and tags on the YouTube upload page | Credits | Our Publish agent does this inside TubeOps |
| **Hashtag and hook generators, tag score, tag extractor** | Small generators | Free | Hooks are built into the Script agent; hashtags and tag scores are missing (and low value) |

### 1d. Creation, distribution and platform

| vidIQ tool | What it does | Plan | TubeOps today |
|---|---|---|---|
| **AI Clipping with direct Shorts and Reels publishing** | Finds moments in a long video, reframes them, captions in 11 languages, and **publishes and schedules Shorts and Reels** | 9 credits per input minute; Max up to 11 h | We have Clipping, Ranking and Reframe, but no publishing and no "Shorts from this video" step |
| **AI Video Generator** | 1-15 s text-to-video clips | 20 credits per second | We already do more (AI scenes plus MiniMax animation) |
| **Script Writer** | 5-30 min scripts with 3 concept options and version history | 1 credit per minute | We do more (13 formats, retention rules, hook scoring); we lack **version history** |
| **Browser extension** (Chrome, Edge, Firefox) | Stats on every YouTube page, Remix, upload-page tools | Free core | Missing |
| **Mobile app** (iOS 4.8 from about 20K ratings; Android about 6.8M installs) | Coach, ideas, analytics, notifications | Free plus in-app purchases | Missing |
| **MCP server** (52-79 tools) plus ChatGPT and Claude apps, an open-source Agent Skills pack and a Slack app | Research, analytics, packaging, comment replies, video edits, and **social posting to YouTube, Instagram, TikTok, X, Facebook and Bluesky** | All plans | We have an MCP server too, but it covers making videos only: no research or analytics tools |
| **Comment tools** | Comment insights, AI reply drafts, publishing replies (MCP) | 1 credit per reply | Missing |
| **Instagram and TikTok research** | Reel analyzer and ideas (May 2026); TikTok research through MCP | All plans | Missing; not core for long-form |
| **Academy, masterclasses, #RaceTo4k, Discord (about 20K members)** | Education and community | Free / Boost+ | Missing |

---

## 2. VidRush tools TubeOps does not have

VidRush's plans:

- **Tiers:** Starter $99, Creator $239, Pro $639, Scale $1,750, Studio $4,990 a month. Yearly costs 10× the monthly price.
- **Credits:** 2K, 6K, 18K, 50K and 150K a month. Every plan has the same features.
- **Cost per minute:** 25.6-44 credits, depending on the model and reasoning level.
- **Rollover:** up to 50% of unused credits.
- **Trial:** none.

Voices come from ElevenLabs and Cartesia, footage from Storyblocks, web crawling and Creative Commons or public-domain archives. VidRush does not name its image, video and LLM models.

| VidRush tool | What it does | What users say | TubeOps today |
|---|---|---|---|
| **Real-footage sourcing and compliance** | Licensed Storyblocks B-roll plus web and CC/public-domain clips matched to the narration. Includes a source blacklist (30 entries), Content ID whitelisting for your channel, and an auto-built CC attribution list for the description | Good when footage exists; off-topic or repeated clips and stray logos otherwise | We have Pexels stock and YouTube-sourced B-roll (Pro+) but **no licensed footage library, attribution list or source controls**. We lead with AI scenes instead. |
| **Style training from a reference video** | Paste a YouTube video and VidRush learns its editing, script and thumbnail style: pacing, B-roll mix, hook, on-screen text, transitions, CTAs and colour | Praised for consistency | Partly: `lib/reference-agent.js` reads a channel's latest 15 titles only, with no transcript or frames |
| **Up to 60-minute videos** | 6-60 min (V2 is 10-30) | n/a | We cap at 30 min (Studio and Agency) |
| **Deep Video V2** (16 Nov 2026) | 2D animation, 3D reconstruction, maps, diagrams and templates; 8 formats; prompts can @-mention up to 50 media files | Too new | Missing: **maps, diagrams and data graphics**; adding your own media to a video |
| **Persona I and AI Avatar** | AI presenter hosting long-form videos; custom avatar from one photo; sponsor **ad-roll insertion** markers | Strong launch buzz, no reviews yet | Missing; our Manager tells users "avatars or a face on screen" can't be done |
| **Talking Head** | Upload your own recording (up to 2 h); it cuts dead air and adds B-roll and captions | n/a | Missing (the Manager says we can't add the user's own footage) |
| **Voice Studio** | Design a voice from a text description; instant clone from 10 s to 3 min of audio; text-to-speech with delivery tags | Clone is liked; long-video audio sometimes "goes robotic" | Missing: **voice cloning and voice design**. We have the ElevenLabs library with genre matching |
| **Bring your own voiceover** | Upload MP3 or WAV narration | Users dislike paying full price anyway | Missing (we accept your own script, not your own audio) |
| **Classic timeline editor** | Text, stock elements, transitions, Storyblocks music and SFX, CTA animations (subscribe button, chapter titles), speed and freeze, **colour grade**, per-track volume, **version history** and "Restore AI draft" | Laggy on 30+ min projects | We have a scene editor and a multi-track editor; missing: colour grade, SFX library, CTA animations, version history |
| **Rush Agent** (chat editing) | Select a range and ask it to replace footage, regenerate narration, change the voice, or lip-sync | Docs admit long edits are unreliable | Partly: our Manager opens the scene editor and re-renders, but can't change one range by chat |
| **Smart transitions and themes** | About 70% hard cuts and 30% animated; 5 motion-graphic themes; blocklist for effects you don't want | n/a | Partly (video tools on Pro+) |
| **Quote before generating** | Exact credit cost and settings before you commit | Praised | Unclear; we show an estimate, but not a quote screen |
| **Input checks** | Warns about low footage, a length or point-count mismatch, or blocked topics before you spend | n/a | Partly |
| **Thumbnail references with outlier scores, face swap, up to 6 variations, layered editor** | Picks high-performing thumbnails on your topic as references | n/a | We have a director and judge but **no reference set from real outliers** and no layer editor |
| **Teams** | Workspaces with up to 15 seats, roles, shared credits, view-only sharing | n/a | Missing (we have channels, not seats) |
| **Media library with Google Drive import** | Workspace file store | n/a | We have My Files; no Drive import |
| **German and Spanish (beta)** | Per-profile language | DE and ES need manual review | Missing (English only) |
| **Community** | Discord, public roadmap, feedback board, changelog | Support is the most praised part | Missing |

**What VidRush lacks**, all confirmed in its docs: YouTube upload or scheduling, analytics, niche or outlier or keyword research, in-app titles, descriptions or tags, channel name, banner or logo help, Shorts, clipping or vertical video, translation or dubbing, A/B tests, a REST API and a mobile app.

---

## 3. What TubeOps does that they don't

**vs vidIQ**
- **Makes the whole long-form video:** script, voice, AI scenes, captions, music and render, from one prompt. vidIQ stops at scripts and 15 s clips.
- **A native agent crew.** The Manager runs the Script, Title, Thumbnail, Voice, Scene, Editor and Publish agents inside the app. vidIQ's "agents" run in the user's own Claude or ChatGPT.
- **Scene editor and multi-track editor**, 140 AI art styles, MiniMax scene animation and a consistent main character.
- **Channel setup:** brand profiles (genre, style, narrator, captions, length), AI channel naming with first episodes, banners, and a niche picker with pay tiers.
- **Long-form upload** with description, tags and chapters already built (`lib/youtube.js`, `lib/publish-agent.js`). It is switched off, but vidIQ can't upload long-form at all.
- **An MCP server that makes complete videos** (`longform_make_video`). vidIQ's MCP has B-roll and compose calls but no long-form pipeline.
- Commentary, downloader, reframe and ranking tools.

**vs VidRush**
- **Titles, descriptions, tags and chapters in the app** (Title and Publish agents). VidRush has only a free title tool.
- **YouTube upload** (built). VidRush has none.
- **Shorts, clipping, ranking and 16:9-to-9:16 reframe.** VidRush makes 16:9 long-form only.
- **AI-drawn scenes in 140 styles with a consistent character**, so we don't depend on stock footage existing. This is VidRush's biggest complaint, and it also makes channels look less alike.
- **Channel naming, first episodes, banner and niche picker.**
- **Cheaper:** $49 versus $99 to start, and about $1.30 versus about $2 per finished minute.

**vs both**
- **Research-backed formats and honesty:**
  - 13 script formats from a transcript study of 21 breakout videos.
  - A title agent built on our study of 3,071 videos that refuses to fake view predictions.
  - Per-genre thumbnail recipes with a judge model.
  - This is a good counter to vidIQ's inflated scores, which reviewers criticise.
- **Simpler billing:** credits roll over a month. vidIQ's billing and cancellation is its top complaint on Trustpilot.

---

## 4. How each missing tool would fit, what it needs, and its size

**Sizes:**
- **S:** under a week.
- **M:** 1-3 weeks.
- **L:** 3+ weeks, or a new data pipeline.

**Data sources these rely on:**
- **YouTube Data API v3.**
  - Free, 10,000 quota units a day per project by default; more on request through the API audit form.
  - Costs: `videos.list`, `channels.list`, `playlistItems.list` and `commentThreads.list` are 1 unit each. `search.list` is 100. An upload is about 1,600; check the current quota calculator.
- **YouTube RSS feeds** (`feeds/videos.xml?channel_id=`).
  - Free with no quota, latest 15 videos per channel. `lib/reference-agent.js` already uses them.
  - RSS plus `videos.list` in batches of 50 can track thousands of channels for a few hundred units a day.
- **YouTube Analytics API.**
  - Free. Needs the `yt-analytics.readonly` scope added to the current YouTube scopes in `lib/youtube.js`, which don't include it today.
  - Gives views, watch time, average view %, the **audience retention curve** (`audienceWatchRatio` by `elapsedVideoTimeRatio`), traffic sources, subscribers, countries and devices.
  - Impressions and click-through rate come from the **YouTube Reporting API's reach reports**: daily bulk files, about two days behind (verify before building).
- **Google OAuth verification.**
  - Adding a scope means re-verifying the consent screen; the YouTube scopes are "sensitive".
  - Separately, API uploads from an unaudited project are **locked to private** until the YouTube API Services audit passes. That audit gates any auto-publish feature.
- **Search volume.** Google publishes none for YouTube. Options:
  - The YouTube autocomplete endpoint (unofficial).
  - The Google Trends API (alpha since 2025, limited access).
  - A paid provider such as DataForSEO (YouTube SERP and keyword data, priced per request).
- **AI.** The fal `any-llm` calls already in use: Claude Sonnet 4.5 with a Gemini 2.5 Flash fallback, for text and vision. That is cents per call.
- **Media.** ElevenLabs for voice clone, voice design and dubbing; the Nano Banana Pro and MiniMax models already in use.

| # | Missing tool | Where it fits in TubeOps | What it needs | Size |
|---|---|---|---|---|
| A | **Outliers for faceless niches** | New **Research** page in the sidebar. Manager action `research`. Studio step 0, "Pick the topic". Each result has "Make a video like this". | A curated index of faceless channels per niche, seeded from the 134-channel study and grown from user reference channels. RSS plus `videos.list` daily; outlier score = views ÷ the channel's median at the same age. A KV or Supabase table. A few hundred quota units a day. | M |
| B | **Daily ideas per channel** | Replace the static idea chips in the Agents composer (`IDEAS`/`MORE_IDEAS` in `agents-chat.js`) and the first episodes in `channel-creator.js` | A's outliers filtered by the channel profile's niche and genre. One LLM call turns them into new angles, never copies. Optional comment mining (`commentThreads.list`). | S once A exists |
| C | **Competitor watchlist and trend alerts** | Channels page: a "Channels like mine" list per profile. Optional weekly email or in-app note from the Manager. | The same index as A. The channels come from the reference agent. Per-video VPH from a daily snapshot. Email through the existing mailer, or in-app only. | M |
| D | **Performance and retention review** (a vidIQ Channel Audit plus Coach, aimed at faceless video) | New Review step after Publish in Studio. A "How did it do?" card under each published video in the chat. A Performance tab on Channels. A new **Analyst** agent in the crew, so the Manager can answer "why did this flop?" | The Analytics API scope and re-verification. Retention curve mapped onto our own script sections and scenes (we know every line's timestamp), so the agent can say "viewers left at 2:10 during section 3" and fix the next script. Reach reports for CTR. | L |
| E | **Retention check before publishing** | Script step and the finished-video card. Already **sold** on the Studio and Agency pricing cards ("Retention score on long-form", `lib/pricing.js`), but no code reads the `retention_score` flag. | Rules we already have (`retention.js`, `viral-playbook.js` `scoreHook`, scene pace) turned into a check: how fast the hook pays off, how often it re-hooks, the longest still scene, intro length against the title promise. LLM pass for weak spots. Later calibrated with D's real retention data. | S-M |
| F | **Auto-publish, scheduling and a content calendar** ("autopilot") | Turn the Publish step back on. Add `publishAt` scheduling, a calendar view on Channels, and Manager actions `schedule` and `series` (make N episodes a week). Set the YouTube "altered or synthetic content" flag on upload. | Existing upload code, plus the YouTube API audit (otherwise uploads stay private). Best posting time from the channel's Analytics (top countries and when its past videos picked up views). A queue: the Upstash/Railway run work already planned. Neither competitor has this natively. | M (plus audit wait) |
| G | **Thumbnail and title preview** | Thumbnail step and the finished-video card: "See it on YouTube". Your thumbnail and title in a home, search, suggested and mobile mock-up, between real thumbnails from the niche. | A's outliers for the competing thumbnails, or `search.list` for the topic (100 units). Pure front-end mock-up. | S |
| H | **Packaging check** (title and thumbnail together) | Thumbnail agent's judge step: an extra pass that checks against the niche's outliers and explains, rather than scoring. "Readable at phone size, text repeats the title, subject too small." | Existing `runThumbnailJudge` plus outlier references from A. Deliberately no 0-100 "views" score, in line with our title study and the complaints about vidIQ. | S |
| I | **Thumbnails from real outliers, with layer edits** | Thumbnail Generator: "Use top thumbnails in this niche as reference"; a simple text and image layer editor | A for references (as VidRush does). The Nano Banana Pro edit endpoint already used. Canvas layer UI. | M |
| J | **Translate a video into other languages** | A Manager action `translate` (currently listed as "can't do"). A per-channel "Languages" setting. A Publish step that adds translated titles and descriptions. | We own the script, so translate it with the LLM, then re-voice, re-caption and re-render. This is cleaner than dubbing audio. Translated titles and descriptions go up through the Data API's `localizations`. Extra audio tracks can't be uploaded through the API, so either use a separate language channel or upload the track in Studio. ElevenLabs multilingual voices. Credits as for a new cut, minus scenes. Neither competitor dubs. | M |
| K | **Style clone from a reference video** | Channel setup and the "+" menu's YouTube link: "Make my videos like this one". Fills script format, pacing, scene pace, captions, art style and thumbnail recipe. | Upgrade the reference agent to read the transcript (we have yt-dlp and captions) and a few frames (vision LLM). Map them onto our own settings (`script-formats.js`, `genre-kit.js`, `visual-styles.js`). | M |
| L | **Voice clone and voice design** | Voice step and channel setup: "Use my voice" or "Describe a voice" | ElevenLabs Instant Voice Clone and Voice Design APIs, with rights confirmation. Our ElevenLabs plan's custom-voice slots. | S-M |
| M | **Auto Shorts from each long-form video, with publishing** | After render: a "Make 3 Shorts" button and a Manager action. Publish them with the long-form video and link back to it. | Existing Clipping, Ranking and Reframe tools and captions; Shorts upload uses the same API. | S |
| N | **Keyword and search-demand research** | Research page tab; suggestions in the Title agent | Autocomplete plus Google Trends, or a paid provider. Low value for faceless long-form, which grows mostly from browse and suggested traffic, and vidIQ's own volumes are widely doubted. | M-L |
| O | **Maps, diagrams and number graphics in scenes** | Scene agent: a scene type for map, timeline or stat | Templated motion graphics rendered with fal ffmpeg or a Remotion-style renderer. VidRush V2 just launched this. | M-L |
| P | **Videos up to 60 min** | Length chips and entitlements | Raise `max_video_length_seconds`; test render times and narration drift. | S-M |
| Q | **Bring your own voiceover or footage** | "+" menu: attach audio or clips | Align the script to uploaded audio (transcription already exists). Clips go onto the scene timeline. | M |
| R | **AI host or avatar** | A style option in Visuals | Lip-sync and avatar model (on fal). Expensive per minute, and it doesn't suit the faceless position. | L |
| S | **Teams and seats** | Account: invite members to share credits and channels | Supabase roles; Whop seat add-on | M |
| T | **Version history and a cost quote before rendering** | Scene editor ("Restore AI draft") and the new-video confirm card | Store versions of the scene project; show the credit quote from `studio-credits.js` before starting | S |
| U | **Comment insights and reply drafts** | Review step: "What viewers asked", which feeds ideas (B) | `commentThreads.list` (1 unit) plus an LLM; posting replies needs the force-ssl scope | S-M |
| V | **Browser extension or mobile app** | n/a | Big separate products; skip for now | L |

---

## 5. The 10 worth building first

Ranked for a faceless long-form creator, whose questions are what to make, whether it will hold viewers, and how to get it out on schedule. The order also takes into account what is already half built, and what is a gap at both competitors.

1. **Outliers for faceless niches (A).** This is the single most-praised research tool at vidIQ, and VidRush has nothing like it. It feeds items 2, 3, 7 and 9. It also builds on our own 3,071-video study. **M.** Research page, Manager `research` action.
2. **Daily ideas per channel (B).** Replaces the static idea chips with "this is breaking out in your niche this week, here is your angle". vidIQ's Daily Ideas are its second most-liked feature. **S** once item 1 is in. Agents composer, channel creator.
3. **Retention check before publishing (E).** **S-M.** Script step and the finished-video card. Three reasons:
   - It is already on the Studio and Agency pricing cards with no code behind it.
   - The rules already exist in the repo.
   - Retention is the metric faceless creators care most about.
4. **Auto-publish with scheduling and a content calendar (F).** Neither competitor can schedule long-form uploads, and it delivers the landing page's "Let agents run your YouTube channel". Start the YouTube API audit now, because it is the slow part. **M plus the audit.** Publish step, Channels calendar, Manager `schedule` and `series` actions.
5. **Performance and retention review with an Analyst agent (D).** **L.** Studio Review step, Channels Performance tab, the Analyst agent.
   - It closes the loop from publishing to learning, and makes the agents get better on each channel.
   - vidIQ's Channel Audit and Coach are generic. Ours can tie drop-offs to the exact script line and scene, because we made the video.
6. **Thumbnail and title preview (G).** Both competitors offer this free, users like it, and it is cheap to build. **S.** Thumbnail step.
7. **Competitor watchlist and trend alerts (C).** vidIQ's Competitors tab is consistently praised. Ours reuses item 1's index, and alerts can come from the Manager in the chat. **M.** Channels page.
8. **Translate a video into other languages (J).** Neither competitor does this. We already own the script, voice and captions, so it is a re-voice rather than a dub, and every video can become 2-5 language versions. The Manager's prompt currently tells users it can't be done. **M.** Manager `translate`, channel Languages setting.
9. **Style clone from a reference video (K).** VidRush's best-liked consistency feature. Our reference agent reads only 15 titles today, and reading the transcript and frames makes "make it like this channel" real. **M.** Channel setup, "+" menu.
10. **Auto Shorts from each long-form video (M).** Uses the clipping, ranking, reframe and caption tools we already have. Shorts drive discovery for new faceless channels, vidIQ just made this a headline feature, and VidRush can't do it at all. **S.** Finished-video card.

**Next in line:**
- Packaging check (H) and outlier thumbnail references (I), cheap once item 1 is in.
- Voice clone and design (L).
- Version history and a cost quote (T).
- 60-minute videos (P).
- Maps and diagrams (O), as VidRush V2 makes it a selling point.

**Not now:**
- Keyword volume (N): disputed accuracy, and little value for browse-driven faceless channels.
- Avatars (R): off-position for a faceless product, and expensive.
- Extension and mobile app (V).
- Teams (S), until agencies ask for it.

### Suggested shape

These items fit the crew model without a new product area:

- **A new Research agent** for items 1, 2 and 7: outliers, ideas and competitors.
- **A new Analyst agent** for items 3 and 5: the retention check and performance review.
- **The Publish agent gains** scheduling, the calendar, Shorts and translations (items 4, 8 and 10).

The Manager gets the new actions `research`, `ideas`, `review`, `schedule`, `series` and `translate`. Studio gets a step 0 ("Pick the topic") and a Review step after Publish. Channels gets "Channels like mine", Performance and Calendar tabs. All of it uses the same small grey type and red accent as the rest of the app.

---

## 6. Things worth fixing on the way

- **Pricing promises with no code behind them.** `lib/pricing.js` sells several features through flags in `lib/entitlements.js`, but no code outside those two files reads them:
  - "Retention score on long-form" (`retention_score`)
  - "High-volume publishing workflow" (`high_volume_workflow`)
  - "Custom brand kit" (`custom_brand_kit`)
  - "Multi-channel management" (`multi_channel_management`)

  The channel count itself is enforced through `channelLimit`. Either build them (items 3 and 4 cover the first two) or reword the cards.
- **The style count is inconsistent.** The pricing cards say "67 visual styles", while the Manager prompt says 140 art styles.
- **Monetisation safety.**
  - YouTube's July 2025 "inauthentic content" policy targets mass-produced, repetitive videos. Reviewers flag this as the main risk for VidRush buyers.
  - YouTube-sourced B-roll (yt-dlp, Pro+) carries Content ID and reused-content risk.
  - When upload is switched back on, set YouTube's synthetic-content disclosure and consider a "sources" line in the description, like VidRush's attribution list.

---

## 7. Key sources

**vidIQ**
- Pages: vidiq.com/pricing, /plans, /features (outliers, daily-ideas, competitors, optimize, channel-audit, script-writer, clipping, trend-alerts, best-time-to-post), /mcp, /claude, /agent-skills, /compare/vidiq-vs-tubebuddy.
- Help articles: support.vidiq.com "Features & Credits by Plan", "vidIQ MCP", "What YouTube permissions does vidIQ need".
- Blog: the Summer 2025 and Fall 2025 Drop posts, and the vidIQ for Instagram post.
- Code: github.com/vid-io/vidiq-mcp.
- Reviews and listings: Trustpilot, G2, GetApp and the Chrome Web Store.
- Third-party write-ups:
  - 1of10 (a competitor)
  - alanspicer.com (an ex-vidIQ affiliate)
  - facelessfuel (an affiliate)
  - OutlierKit (a competitor)
  - Activepieces
  - Ahrefs on YouTube keyword tools

**VidRush**
- Site: vidrush.ai, /pricing, /mcp.
- Docs (docs.vidrush.ai): pricing-overview, credit-systems, generation-model, deep-video-v2, persona-i, talking-head, voice-studio, brand-profiles, editing-script-style, compliance-footage-sourcing, thumbnail-generator, video-editor-*, rush-agent, mcp, faq.
- Reviews and listings: Trustpilot, kavel.ai/blog/vidrush-review (a competitor), creatoraidaily.com, aimiracle.ai, cliptude.com (a competitor), toolscopia.com.
- Launch and funding: the Creators Toolbox V2 launch post, the doomers.ai Persona I launch page, Seedtable funding data.

The full research notes, with every tool, credit cost and source URL (about 90 vidIQ tools and 45 VidRush tools), are in this session's shared notes folder as `vidiq-research.md` and `vidrush-research.md`.
