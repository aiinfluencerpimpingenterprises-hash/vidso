/**
 * Channel creator: one box ("What's your channel about?"), then four short
 * steps: topic, style, narrator, captions. It is the first thing a new account
 * sees and also how another channel is added. Only choices everyone needs are
 * on the page; the rest is under "More options".
 *
 * Setup is free. "Create video" asks for a plan, then starts the first video.
 */

import { bindPhoneHero, isPhone, phoneBgHtml, phoneButtonsHtml, phoneCardsHtml, phoneSheetsHtml, setPhoneCat, PHONE_CATS, PHONE_ICONS } from './phone-hero.js'
import { lengthOptions } from './agents-chat.js'
import { VISUAL_STYLES, SCENE_PACES, visualStyleById, styleSample } from './visual-styles.js'
import { GENRES, genreById, fallbackChannel } from './onboarding.js'
import { rankedNiches, nicheById, customNiche } from './niches.js'
import { aspectForLength, clampDurationId } from './entitlements.js'
import { MIN_SCRIPT_WORDS, normalizeProfile, scriptEstimate, scriptProblem, nearestDuration } from './channel-kit.js'
import { voiceGroupFor, voiceGroup, rankVoices, bestForIds, captionLookFor, voiceGender } from './genre-kit.js'
import { documentaryQuote, qualityOptions, planForVideo, videoCost } from './setup-costs.js'
import { planDisplayName } from './entitlements.js'
import { bannerSrc, bannerTrimAttr, trimBanners } from './banner-trim.js'
import { documentaryFormat, isDocumentary } from './documentary.js'
/** 12400000 → "12.4M": how a niche's top views are shown. */
const shortViews = (n) => { const x = Number(n) || 0; return x >= 1e9 ? +(x / 1e9).toFixed(1) + 'B' : x >= 1e6 ? +(x / 1e6).toFixed(1) + 'M' : x >= 1e3 ? Math.round(x / 1e3) + 'K' : String(x) }

/** Which genre (art styles, captions, angle) suits each kind of channel from genre-kit. */
const GROUP_GENRE = { mystery: 'mystery', history: 'history', education: 'education', story: 'storytelling', kids: 'kids', psychology: 'education', finance: 'documentary' }
/** True when the channel's words say what kind of channel it is (not just the default). */
const topicGroupKnown = (c) => voiceGroupFor({ genre: 'kids', niche: c.nicheId, about: c.about }) === voiceGroupFor({ genre: '', niche: c.nicheId, about: c.about })

export const CREATOR_STEPS = [
  { id: 'topic', name: 'Topic', say: 'We named your channel. Rename it if you like, then pick a first video.' },
  { id: 'style', name: 'Style', say: 'Every scene is drawn in this style. The best fits for your channel come first.' },
  { id: 'voice', name: 'Narrator', say: 'Press play to hear a voice. This narrator reads every video.' },
]

/** The plan's longest video in seconds (Infinity when there is no cap). */
const lenCap = () => { try { const c = Number(window.fvDurationCap?.()); return Number.isFinite(c) && c > 0 ? c : Infinity } catch (_) { return Infinity } }

/** A stable hue for a voice avatar, from its name. */
export function hueFor(name = '') {
  let h = 0
  for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) % 360
  return h
}

const CSS = `
.cc{--cc-ink:#f4f4f2;--cc-mute:rgba(244,244,242,.6);--cc-line:rgba(255,255,255,.1);position:relative;color:var(--cc-ink);font-family:Inter,system-ui,-apple-system,sans-serif;min-height:calc(100dvh - 72px)}
/* Same heading face as the landing page (home/index.html): Lora, regular, warm white. */
.cc-display{font-family:Lora,Georgia,'Times New Roman',serif;font-weight:400;letter-spacing:-.025em;line-height:1.04;color:#f6f3ee}
.cc-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:44px;padding:0 20px;border-radius:999px;border:0;background:#262628;color:var(--cc-ink);font:inherit;font-size:.9rem;font-weight:500;cursor:pointer;white-space:nowrap}
.cc-btn:hover{background:#303033}
.cc-btn.is-primary{background:#fff;color:#111;border-color:#fff}
.cc-btn.is-primary:hover{background:#ececec}
.cc-btn:disabled{opacity:.4;cursor:not-allowed}
.cc-btn:focus-visible,.cc-topic:focus-visible,.cc-style:focus-visible,.cc-voice:focus-visible,.cc-chip:focus-visible{outline:2px solid #fff;outline-offset:2px}
/* hero: plain background, medium-weight title with a white Manager in it, lots of air (like Grok Bot) */
.cc-hero{position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;gap:26px;padding:84px 20px 64px;text-align:center}
/* Start screen = the landing hero: genre scene behind, four video tiles over the prompt box. */
.cc-banner.is-hero{height:calc(100dvh + var(--app-chrome-h, 0px));-webkit-mask-image:linear-gradient(#000 70%,transparent);mask-image:linear-gradient(#000 70%,transparent)}
.cc-banner.is-hero::after{background:radial-gradient(ellipse 48% 42% at 50% 46%,rgba(0,0,0,.72),transparent 100%)}
.cc-hero:has(.cc-cats){min-height:calc(100dvh - var(--app-chrome-h, 64px) - 90px);justify-content:center;padding-top:40px;padding-bottom:40px}
.cc-hero:has(.cc-cats) h1{max-width:11.5em;font-size:clamp(2.8rem,6.2vw,5.6rem);line-height:1.04}
.cc-cats{display:flex;align-items:flex-end;justify-content:center;gap:8px;width:min(720px,100%);margin:14px auto -16px}
.cc-cat{position:relative;flex:1 1 0;min-width:0;height:58px;display:flex;align-items:flex-end;padding:0;overflow:hidden;border-radius:14px;border:1px solid rgba(255,255,255,.12);background:#141416;cursor:pointer;transition:height .3s cubic-bezier(.2,.8,.2,1),flex-grow .3s cubic-bezier(.2,.8,.2,1),border-color .2s}
.cc-cat video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;pointer-events:none}
.cc-cat::after{content:"";position:absolute;inset:0;background:linear-gradient(to top,rgba(0,0,0,.45),transparent 60%);pointer-events:none}
.cc-cat span{position:relative;z-index:1;margin:6px;padding:3px 9px;border-radius:999px;background:rgba(0,0,0,.55);color:rgba(255,255,255,.85);font-size:11.5px;font-weight:500}
.cc-cat:hover{border-color:rgba(255,255,255,.28)}
.cc-cat.is-on{height:68px;flex-grow:1.22;border:2px solid #fff;box-shadow:0 0 0 4px rgba(255,255,255,.12)}
.cc-cat.is-on span{background:#fff;color:#111}
.cc-pill{display:inline-flex;align-items:center;gap:8px;height:34px;padding:0 5px 0 6px;border-radius:999px;background:#18181a;font-size:.86rem;color:rgba(255,255,255,.72);white-space:nowrap}
.cc-pill b{color:#fff;font-weight:500}
.cc-pill .ag-blob{width:24px;height:24px;flex:0 0 24px}
.cc-pill i{display:grid;place-items:center;width:24px;height:24px;border-radius:50%;background:#262628;font-style:normal;font-size:.72rem;color:#fff}
.cc-hero h1{margin:4px 0 0;font-size:clamp(2.6rem,5.4vw,4.6rem);display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:.22em;color:#f6f3ee;text-wrap:balance}
.cc-hero h1 .ag-blob{width:.95em;height:.95em;flex:0 0 .95em}
.cc-lead{margin:-8px 0 8px;max-width:620px;font-size:clamp(1rem,1.5vw,1.18rem);line-height:1.6;color:rgba(255,255,255,.5);font-weight:400}
.cc-box{display:flex;align-items:flex-end;gap:12px;width:min(720px,100%);padding:12px 12px 12px 20px;border-radius:30px;background:#18181a;border:1px solid rgba(255,255,255,.06);text-align:left}
.cc-box-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:10px}
.cc-box textarea{width:100%;box-sizing:border-box;min-height:52px;background:transparent;border:0;color:var(--cc-ink);font:inherit;font-size:1.05rem;line-height:1.45;resize:none;padding:6px 8px}
#panel-create .cc textarea:focus,#panel-create .cc input:focus{outline:none!important;box-shadow:none!important}
.cc-box:focus-within{border-color:rgba(255,255,255,.18)}
.cc-tools{display:flex;gap:6px;padding:0 4px}
.cc-tools .cc-chip svg{flex:0 0 auto}
.cc-ref-row{display:flex;gap:6px;align-items:center;padding:0 4px}
.cc-ref-row input{flex:1;min-width:0;height:36px;box-sizing:border-box;padding:0 14px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:#111113;color:var(--cc-ink);font:inherit;font-size:.88rem}
.cc-ref-row .cc-chip{height:36px}
.cc-refcard{display:flex;flex-direction:column;align-items:center;gap:6px;max-width:720px;margin-top:-6px}
.cc-refcard .cc-manager p{background:#18181a;backdrop-filter:none}
.cc-trend{display:flex;flex-wrap:wrap;justify-content:center;gap:6px 16px;max-width:760px;line-height:1.5;margin-top:-8px;font-size:.84rem;color:rgba(255,255,255,.4)}
.cc-trend button{background:none;border:0;padding:0;color:rgba(255,255,255,.62);font:inherit;cursor:pointer}
.cc-trend button:hover,.cc-trend button.is-on{color:#fff}
.cc-trend button:focus-visible{outline:2px solid #fff;outline-offset:2px;border-radius:4px}
.cc-next{flex:0 0 auto;height:48px;padding:0 22px;border-radius:999px;border:0;background:#fff;color:#111;font:inherit;font-size:1rem;font-weight:500;cursor:pointer;white-space:nowrap}
.cc-next:disabled{background:#fff;color:#111;opacity:.4;cursor:not-allowed}
.cc-next:focus-visible{outline:2px solid #fff;outline-offset:3px}
.cc-chips{display:flex;gap:6px;flex-wrap:wrap}
.cc-why{margin:2px 0 8px;color:rgba(245,245,244,.5);font-size:.75rem;line-height:1.4}
.cc-chip{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 12px;border-radius:999px;border:1px solid var(--cc-line);background:rgba(255,255,255,.05);color:var(--cc-ink);font:inherit;font-size:.78rem;cursor:pointer}
.cc-chip:hover{background:rgba(255,255,255,.1)}
.cc-chip.is-on{background:#fff;color:#111;border-color:#fff}
.cc-chip.is-locked{opacity:.55;border-style:dashed}
.cc-chip em{font-style:normal;opacity:.55}
.cc-skip{background:none;border:0;color:rgba(255,255,255,.45);font:inherit;font-size:.84rem;cursor:pointer}
.cc-skip:hover{color:#fff}
/* steps */
.cc-page{display:grid;grid-template-columns:minmax(0,1fr) 240px;gap:28px;max-width:1240px;margin:0 auto;padding:10px 6px 40px}
.cc-crumb{display:flex;align-items:center;gap:6px;font-size:.84rem;color:var(--cc-mute);margin-bottom:18px}
.cc-crumb button{background:none;border:0;color:var(--cc-mute);font:inherit;cursor:pointer;padding:0}
.cc-crumb button:hover{color:var(--cc-ink)}
.cc-head{display:flex;align-items:center;gap:22px;margin-bottom:30px}
.cc-avatar{width:88px;height:88px;flex:0 0 88px;border-radius:50%;background:#222 center/cover;border:2px solid rgba(255,255,255,.14)}
/* Banner behind the channel header: a looping scene for the channel's genre, fading into the page. */
.cc-banner{position:absolute;left:-32px;right:-32px;top:calc(-28px - var(--app-chrome-h, 0px));height:calc(min(460px,62vh) + var(--app-chrome-h, 0px));overflow:hidden;z-index:0;pointer-events:none;-webkit-mask-image:linear-gradient(#000 35%,transparent);mask-image:linear-gradient(#000 35%,transparent)}
.cc-banner video{position:absolute;inset:0;display:block;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .45s ease}
.cc-banner video.is-on{opacity:.4}
.cc-banner.is-hero video.is-on{opacity:.78}
html body .cc-hero .cc-sub{color:rgba(255,255,255,.84)}
.cc-banner::after{content:"";position:absolute;inset:0;background:linear-gradient(to right,rgba(11,11,12,.55),rgba(11,11,12,.1) 55%,rgba(11,11,12,.35))}
.cc-page{position:relative;z-index:1}
/* Avatar and name are editable: pencil badges like a profile page. */
.cc-ava{position:relative;flex:0 0 auto}
.cc-ava .cc-avatar{width:112px;height:112px;flex-basis:112px;border:3px solid rgba(255,255,255,.12);box-shadow:0 12px 34px rgba(0,0,0,.5)}
.cc-pen{display:inline-grid;place-items:center;width:30px;height:30px;border-radius:50%;background:rgba(30,30,33,.92);border:1px solid rgba(255,255,255,.16);color:rgba(255,255,255,.8);cursor:pointer;flex:0 0 auto;transition:background .15s,color .15s}
.cc-pen:hover{background:#fff;color:#111}
.cc-pen svg{width:14px;height:14px}
.cc-ava .cc-pen{position:absolute;right:0;bottom:2px;width:34px;height:34px}
.cc-ava input[type=file]{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
.cc-name-row{display:flex;align-items:center;gap:10px;min-width:0}
.cc-name-row .cc-name{width:auto;min-width:4ch;max-width:100%;field-sizing:content}
.cc-name{display:block;width:100%;background:transparent;border:0;border-bottom:1px dashed transparent;color:var(--cc-ink);font-size:clamp(1.9rem,4vw,2.9rem);padding:0 0 2px;margin:0}
.cc-name:hover{border-bottom-color:rgba(255,255,255,.25)}
.cc-name:focus{border-bottom-color:rgba(255,255,255,.6)}
.cc-prompt{margin-top:6px;font-size:.8rem;color:var(--cc-mute)}
.cc-prompt b{display:block;color:var(--cc-ink);font-weight:500;font-size:.9rem;margin-top:1px}
.cc-h2{margin:0 0 14px;font-size:clamp(1.4rem,2.6vw,1.9rem)}
.cc-card{border-radius:22px;background:#18181a;border:1px solid var(--cc-line);padding:12px}
.cc-card textarea{width:100%;box-sizing:border-box;background:transparent;border:0;color:var(--cc-ink);font:inherit;font-size:1rem;resize:none;min-height:52px;padding:4px 6px}
.cc-topics{display:flex;flex-direction:column;gap:6px;margin-top:12px}
.cc-topic{display:flex;align-items:center;gap:12px;width:100%;padding:13px 16px;border-radius:16px;border:1px solid var(--cc-line);background:#18181a;color:var(--cc-ink);font:inherit;font-size:.92rem;text-align:left;cursor:pointer}
.cc-topic:hover{background:#1f1f22}
.cc-topic i{flex:0 0 18px;width:18px;height:18px;border-radius:5px;border:1.5px solid rgba(255,255,255,.35);display:grid;place-items:center;font-style:normal;font-size:.7rem}
.cc-topic.is-on{border-color:#fff;background:#1f1f22}
.cc-topic.is-on i{background:#fff;border-color:#fff;color:#111}
.cc-more{display:flex;justify-content:flex-end;margin-top:8px}
.cc-style[hidden]{display:none}
.cc-styles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.cc-style{position:relative;display:flex;flex-direction:column;gap:8px;padding:8px;border-radius:16px;border:2px solid transparent;background:#18181a;color:var(--cc-ink);font:inherit;font-size:.88rem;font-weight:500;text-align:left;cursor:pointer}
.cc-style img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:10px;display:block;background:#111}
.cc-style.is-on{border-color:#fff}
.cc-check{position:absolute;top:14px;right:14px;width:22px;height:22px;border-radius:6px;background:#fff;color:#111;display:grid;place-items:center;font-size:.8rem;font-weight:600}
.cc-voices{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.cc-voice{position:relative;display:flex;flex-direction:column;gap:10px;padding:12px;border-radius:16px;border:2px solid transparent;background:#18181a;color:var(--cc-ink);font:inherit;text-align:left;cursor:pointer;min-width:0}
.cc-voice.is-on{border-color:#fff}
.cc-voice-top{display:flex;align-items:center;gap:10px;min-width:0}
.cc-face{width:38px;height:38px;flex:0 0 38px;border-radius:50%}
.cc-voice-top b{display:block;font-size:.95rem;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cc-voice-top span{display:block;font-size:.74rem;color:var(--cc-mute);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-transform:capitalize}
.cc-voice-play{display:flex;align-items:center;gap:8px}
.cc-play{flex:0 0 28px;width:28px;height:28px;border-radius:50%;border:0;background:#fff;color:#111;display:grid;place-items:center;cursor:pointer}
.cc-play:focus-visible{outline:2px solid #fff;outline-offset:2px}
.cc-wave{flex:1;height:22px;display:flex;align-items:center;gap:2px;min-width:0;overflow:hidden}
.cc-wave i{flex:1 0 2px;max-width:3px;border-radius:2px;background:rgba(255,255,255,.28);transform-origin:center;transition:background .12s}
/* While a voice plays, the bars pulse and fill in white as the clip goes. */
.cc-wave.is-playing i{animation:ccBar .8s ease-in-out infinite}
.cc-wave i.on{background:#fff}
@keyframes ccBar{0%,100%{transform:scaleY(.45)}50%{transform:scaleY(1)}}
@media (prefers-reduced-motion:reduce){.cc-wave.is-playing i{animation:none}}
.cc-sec{margin-top:26px}
.cc-sec h3{margin:0 0 10px;font-size:1rem;font-weight:500}
.cc-sec p{margin:-4px 0 10px;font-size:.84rem;color:var(--cc-mute)}
.cc-tabs{display:inline-flex;gap:4px;padding:4px;border-radius:999px;background:#18181a;margin-bottom:14px}
.cc-tab{height:36px;padding:0 16px;border-radius:999px;border:0;background:transparent;color:var(--cc-mute);font:inherit;font-size:.88rem;font-weight:500;cursor:pointer}
.cc-tab.is-on{background:#fff;color:#111}
.cc-tab:focus-visible,.cc-mode:focus-visible,.cc-cap:focus-visible{outline:2px solid #fff;outline-offset:2px}
.cc-own input{width:100%;box-sizing:border-box;background:transparent;border:0;border-bottom:1px solid var(--cc-line);color:var(--cc-ink);font:inherit;font-size:1rem;font-weight:500;padding:6px 6px 10px;margin-bottom:6px}
.cc-own textarea{min-height:220px}
.cc-modes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.cc-mode{display:flex;flex-direction:column;gap:4px;padding:14px;border-radius:16px;border:2px solid transparent;background:#18181a;color:var(--cc-ink);font:inherit;text-align:left;cursor:pointer}
.cc-mode b{font-size:.95rem}
.cc-mode span{font-size:.8rem;color:var(--cc-mute)}
.cc-mode.is-on{border-color:#fff}
.cc-char{display:flex;gap:10px;align-items:center}
.cc-char input{flex:1;min-width:0;height:44px;box-sizing:border-box;padding:0 14px;border-radius:999px;border:1px solid var(--cc-line);background:#18181a;color:var(--cc-ink);font:inherit;font-size:.9rem}
.cc-char-on{display:flex;gap:12px;align-items:center;padding:10px;border-radius:16px;background:#18181a}
.cc-char-on img{width:64px;height:64px;border-radius:12px;object-fit:cover;background:#111}
.cc-caps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.cc-cap{position:relative;display:flex;flex-direction:column;gap:8px;padding:8px;border-radius:16px;border:2px solid transparent;background:#18181a;color:var(--cc-ink);font:inherit;font-size:.88rem;font-weight:500;text-align:left;cursor:pointer}
.cc-cap.is-on{border-color:#fff}
.cc-cap-frame{position:relative;aspect-ratio:16/9;border-radius:10px;overflow:hidden;background:#111 center/cover;container-type:size}
.cc-cap-frame::after{content:"";position:absolute;inset:45% 0 0;background:linear-gradient(180deg,transparent,rgba(0,0,0,.6))}
.cc-cap-frame b{position:absolute;z-index:1;left:4%;right:4%;bottom:10%;text-align:center;line-height:1.1;font-weight:600}
.cc-rail{position:sticky;top:8px;align-self:start;display:flex;flex-direction:column;gap:18px}
.cc-steps{display:flex;flex-direction:column;gap:2px;position:relative}
.cc-step{display:flex;align-items:center;gap:12px;padding:8px 6px;border:0;background:none;color:var(--cc-mute);font:inherit;text-align:left;cursor:pointer;border-radius:10px}
.cc-step:disabled{cursor:default}
.cc-step i{width:30px;height:30px;flex:0 0 30px;border-radius:50%;display:grid;place-items:center;font-style:normal;font-size:.8rem;font-weight:600;background:#222;border:1px solid var(--cc-line);color:var(--cc-ink)}
.cc-step small{display:block;font-size:.68rem;letter-spacing:.06em;text-transform:uppercase}
.cc-step span{font-size:.88rem;font-weight:500;color:var(--cc-ink)}
.cc-step.is-on i{background:#fff;color:#111;border-color:#fff;box-shadow:0 0 0 4px rgba(255,255,255,.15)}
.cc-step.is-done i{background:rgba(74,222,128,.18);color:#4ade80;border-color:transparent}
.cc-nav{display:flex;gap:8px}
.cc-nav .cc-btn.is-primary{flex:1}
.cc-note{font-size:.78rem;color:var(--cc-mute);line-height:1.4}
.cc-loading{display:flex;flex-direction:column;gap:6px}
.cc-loading div{height:46px;border-radius:12px;background:linear-gradient(90deg,#18181a 0%,#222225 50%,#18181a 100%);background-size:200% 100%;animation:ccShine 1.2s linear infinite}
@keyframes ccShine{to{background-position:-200% 0}}
@media (max-width:1000px){.cc-page{grid-template-columns:minmax(0,1fr)}.cc-rail{position:static;order:-1}.cc-steps{flex-direction:row;overflow-x:auto}.cc-step small{display:none}.cc-voices{grid-template-columns:repeat(2,minmax(0,1fr))}.cc-styles{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:640px){.cc-cats{gap:6px}.cc-cat{height:48px;border-radius:12px}.cc-cat.is-on{height:56px;flex-grow:1.12}.cc-cat span{font-size:10.5px;padding:2px 7px;margin:4px}.cc-ava .cc-avatar{width:76px;height:76px;flex-basis:76px}.cc-ava .cc-pen{width:28px;height:28px}.cc-banner{height:360px;top:calc(-16px - var(--app-chrome-h, 0px));left:-12px;right:-12px}.cc-hero{padding:32px 6px 40px;gap:16px}.cc-box{flex-direction:column;align-items:stretch;border-radius:22px}.cc-next{width:100%}.cc-head{gap:12px}.cc-avatar{width:64px;height:64px;flex-basis:64px}}
@media (prefers-reduced-motion:reduce){.cc-loading div{animation:none}}
/* ── New look (Nov 2026): plain dark page, Inter headings, blue accent, like the Agents page ── */
.cc{--cc-ink:#ededec;--cc-mute:#8d8d8b;--cc-line:rgba(255,255,255,.09)}
.cc-hero .hero-pin{display:none!important}
.cc-display{font-family:Inter,system-ui,-apple-system,sans-serif;font-weight:500;letter-spacing:-.02em;line-height:1.15;color:#ededec}
.cc-hero{gap:20px;padding:64px 16px 48px}
.cc-hero h1,.cc-hero:has(.cc-cats) h1{font-size:28px;max-width:none}
.cc-cats{gap:6px;width:min(620px,100%);margin:6px auto -10px}
.cc-cat{height:48px;border-radius:10px;border-color:rgba(255,255,255,.1)}
.cc-cat.is-on{height:56px;border:1px solid var(--acc);box-shadow:0 0 0 3px rgba(var(--glow),.18)}
.cc-cat.is-on span{background:var(--acc);color:var(--acc-ink)}
.cc-box{width:min(620px,100%);border-radius:18px;padding:10px 10px 10px 16px;background:#1c1c1d;border-color:rgba(255,255,255,.12)}
.cc-box textarea{font-size:15px}
.cc-next{height:36px;padding:0 15px;border-radius:9px;font-size:13.5px;font-weight:500;background:var(--acc);color:var(--acc-ink);border:1px solid var(--acc)}
.cc-next:disabled{background:var(--acc);color:var(--acc-ink);opacity:.4}
.cc-btn{height:36px;padding:0 15px;border-radius:9px;font-size:13.5px;font-weight:500}
.cc-btn.is-primary{background:var(--acc);color:var(--acc-ink);border:1px solid var(--acc)}
.cc-btn.is-primary:hover{background:var(--acc-hi);color:var(--acc-ink)}
.cc-chip{height:28px;padding:0 10px;border-radius:8px;font-size:12.5px}
.cc-chip.is-on{background:#ededec;color:#111;border-color:#ededec}
.cc-tab{height:30px;padding:0 13px;border-radius:8px;font-size:13px}
.cc-tab.is-on{background:#3b3b3c;color:#ededec}
.cc-crumb{font-size:14px;margin-bottom:14px} .cc .cc-crumb button{padding:4px 0;color:rgba(255,255,255,.7)}
.cc-head{gap:16px;margin-bottom:22px}
.cc-avatar{width:64px;height:64px;flex-basis:64px}
.cc-name{font-size:24px!important}
.cc-prompt{font-size:12px}.cc-prompt b{font-size:13px}
.cc-card{border-radius:14px;background:#1a1a1b}
.cc-card textarea{font-size:14px}
.cc-topic{padding:10px 13px;border-radius:11px;font-size:13.5px;background:#1a1a1b}
.cc-topic.is-on{border-color:var(--acc);background:rgba(var(--glow),.08)}
.cc-style,.cc-voice,.cc-mode{border-radius:12px;background:#1a1a1b}
.cc-style.is-on,.cc-voice.is-on,.cc-mode.is-on{border-color:var(--acc)}
.cc-check{background:var(--acc);color:var(--acc-ink)}
.cc-play{background:var(--acc);color:var(--acc-ink);box-shadow:0 0 0 1px var(--acc)}
.cc-sec{margin-top:22px}
.cc-sec p{font-size:12.5px}
.cc-step{gap:10px;padding:6px}
.cc-step i{width:24px;height:24px;flex-basis:24px;font-size:11px;font-weight:500}
.cc-step small{font-size:10.5px;letter-spacing:.04em}
.cc-step span{font-size:13px;font-weight:500}
.cc-step.is-on i{background:var(--acc);color:var(--acc-ink);border-color:var(--acc);box-shadow:0 0 0 3px rgba(var(--glow),.18)}
.cc h2,.cc-sec h2,.cc-sec h3{font-family:Inter,system-ui,sans-serif!important;font-weight:500!important;font-size:18px!important;letter-spacing:-.01em}
.cc-topic.is-on i{background:var(--acc);border-color:var(--acc);color:var(--acc-ink)}
/* ── Simple setup: black and white, except the narrators' circles and the style and caption previews. ── */
.cc .cc-next,.cc .cc-btn.is-primary{background:var(--acc,#F5F2EC);border-color:var(--acc,#F5F2EC);color:#0d0d0c;font-weight:600}
.cc .cc-next:disabled{background:var(--acc,#F5F2EC);color:#0d0d0c}
.cc .cc-btn.is-primary:hover,.cc .cc-next:hover:not(:disabled){background:var(--acc-hi,#fff)}
.cc .cc-display,.cc h2.cc-h2{font-family:Lora,Georgia,'Times New Roman',serif!important;font-weight:400!important;text-transform:none;letter-spacing:-.02em!important;line-height:1.12!important;color:#f6f3ee}
.cc h2.cc-h2{font-size:clamp(28px,2.4vw,34px)!important}
/* The main page: the landing page's heading font, and a roomier start box */
.cc .cc-hero h1.cc-display,.cc .cc-gal h2.cc-display{letter-spacing:-.025em!important;line-height:1.04!important}
.cc .cc-hero:has(.cc-cats) h1.cc-display{font-size:clamp(40px,5.2vw,76px);max-width:none;padding-bottom:.06em}
.cc .cc-gal h2.cc-display{font-size:clamp(28px,2.8vw,42px)!important}
/* Sections under the box: nearly full width, four large channel cards and three large video cards a row */
.cc .cc-gal{max-width:1760px;padding:8px clamp(8px,5.2vw - 32px,72px) 60px}
.cc .cc-gal-h,.cc .cc-gal>h2{margin-bottom:28px}
.cc .cc-seeall{display:inline-flex;align-items:center;gap:8px;font-size:15.5px} .cc-seeall svg{width:17px;height:17px}
.cc .cc-hgrid{grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin:0}
.cc .cc-hcard{border-radius:18px}
.cc .cc-hpic{border-radius:14px}
.cc .cc-hcard.is-new .cc-hpic{flex:1;aspect-ratio:auto;border:1px solid rgba(255,255,255,.16)}
.cc .cc-hpic i{width:58px;height:58px} .cc .cc-hpic i svg{width:22px;height:22px}
.cc .cc-hpic.is-ban{aspect-ratio:2.2;margin-bottom:20px;overflow:visible;background:none}
.cc .cc-hpic.is-ban>img:first-child{border-radius:14px;object-position:70% 50%;background:#201f1d;transition:opacity .25s}
.cc .cc-hpic .cc-hava{left:8px;bottom:-20px;width:82px;height:82px;border-width:3px}
.cc .cc-hmeta{padding:12px 10px 11px}
.cc .cc-hmeta b{font-size:15.5px} .cc .cc-hmeta small{font-size:13.5px}
.cc .cc-gal-card{padding:7px;border-radius:18px}
.cc .cc-gal-card img{border-radius:13px}
.cc .cc-gal-t{gap:13px;padding:13px 8px 9px}
.cc .cc-gal-t i{width:38px;height:38px}
.cc .cc-gal-t b{font-size:15.5px} .cc .cc-gal-t small{font-size:13.5px;margin-top:3px}
@media (max-width:1100px){.cc .cc-hgrid{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:760px){.cc .cc-hgrid{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.cc .cc-hpic .cc-hava{width:56px;height:56px;bottom:-16px}.cc .cc-hpic.is-ban{margin-bottom:16px}.cc .cc-hpic i{width:46px;height:46px}.cc .cc-hmeta{padding:9px 7px 8px}.cc .cc-hmeta b{font-size:14px;max-width:100%}.cc .cc-hmeta small{font-size:12px}.cc .cc-gal-h,.cc .cc-gal>h2{margin-bottom:18px}}
.cc .cc-hero .cc-sub{margin-top:-4px;font-size:17px}
.cc .cc-hero .cc-cats,.cc .cc-hero .cc-box{width:min(780px,100%)}
.cc .cc-hero .cc-cat{height:62px}
.cc .cc-hero .cc-cat.is-on{height:72px}
.cc .cc-hero .cc-box{padding:16px 16px 16px 20px;border-radius:22px}
.cc .cc-hero .cc-box textarea{min-height:96px;font-size:17px}
.cc .cc-hero .cc-tools .cc-chip{height:34px;padding:0 13px;font-size:13.5px}
.cc .cc-hero .cc-next{height:44px;padding:0 20px;border-radius:11px;font-size:15px}
@media (max-width:640px){.cc .cc-hero .cc-sub{font-size:15px}.cc .cc-hero .cc-cat{height:50px}.cc .cc-hero .cc-cat.is-on{height:58px}.cc .cc-hero .cc-box{padding:14px}.cc .cc-hero .cc-tools{padding:0}}
.cc-hero[data-ph]>*{position:relative}
@media (max-width:640px){
.cc .cc-hero[data-ph]{min-height:0;justify-content:flex-start;gap:0;margin:0 2px;padding:34px 0 30px}
.cc .cc-hero[data-ph]>.ph-bg{position:absolute;inset:calc(-16px - var(--app-chrome-h,56px)) -14px auto;height:calc(400px + var(--app-chrome-h,56px))}
.cc .cc-hero[data-ph] :is(.cc-cats,.cc-sub,.cc-tools .cc-chip,.cc-next-t),.cc-banner.is-hero{display:none}
.cc .cc-hero[data-ph]:has(.cc-cats) h1.cc-display{margin:30px 0 0;font-size:clamp(31px,9.2vw,40px);line-height:1.1!important}
.cc .cc-hero[data-ph] .cc-box{position:relative;display:block;width:100%;margin:26px 0 0;padding:10px;border-radius:24px;border-color:rgba(255,255,255,.07);background:#262628;box-shadow:0 0 0 4px rgba(255,255,255,.045)}
.cc .cc-hero[data-ph] .cc-box textarea{min-height:56px;padding:4px 6px;font-size:16px;line-height:1.4}
.cc .cc-hero[data-ph] .cc-box-main{gap:8px}
.cc .cc-hero[data-ph] .cc-ref-row{flex-wrap:wrap;padding:0}
.cc .cc-hero[data-ph] .cc-ref-row input{flex:1 1 100%;font-size:16px}
.cc .cc-hero[data-ph] .cc-tools{align-items:center;gap:8px;padding:0}
.cc .cc-hero[data-ph] .cc-next{position:absolute;right:10px;bottom:10px;display:grid;place-items:center;width:36px;height:36px;padding:0;border-radius:50%}
.cc .cc-hero[data-ph] .ph-next-i{display:block}
.cc .cc-hero[data-ph] :is(.cc-refcard,.cc-hero>.cc-skip){margin-top:16px}
.cc .cc-gal{padding:8px 0 40px;margin:0 2px}
.cc .cc-gal h2.cc-display{font-size:25px!important}
.cc .cc-gal>h2{margin-bottom:18px;text-align:center}
.cc .cc-gal-card{padding:6px 6px 0;border-color:rgba(255,255,255,.07);background:rgba(255,255,255,.05)}
.cc .cc-gal-card img{aspect-ratio:337/220;border-radius:11px}
.cc .cc-gal-t{gap:11px;padding:10px 7px}.cc .cc-gal-t i{width:36px;height:36px}.cc .cc-gal-t b{font-size:15px}.cc .cc-gal-t small{margin-top:1px;font-size:13px}
}
.cc .cc-cat.is-on{border-color:var(--acc,#F5F2EC);box-shadow:0 0 0 4px rgba(255,255,255,.12)}
.cc .cc-cat.is-on span{background:#111;color:#fff}
.cc .cc-topic.is-on,.cc .cc-style.is-on,.cc .cc-voice.is-on,.cc .cc-mode.is-on,.cc .cc-cap.is-on{border-color:var(--acc,#F5F2EC)!important}
.cc .cc-check,.cc .cc-topic.is-on i{background:var(--acc,#F5F2EC)!important;border-color:var(--acc,#F5F2EC)!important;color:#0d0d0c!important}
/* Like Higgsfield: the steps start level with the cards and stay in view; the buttons stay at the bottom of the screen */
@media (min-width:1001px){
html:has(#panel-create.active .cc-page) .content{padding-bottom:0}
.cc .cc-page{padding-bottom:24px}
.cc .cc-rail{position:relative;top:auto;align-self:stretch;min-height:calc(100dvh - var(--app-chrome-h,44px) - 62px);gap:0}
.cc .cc-steps{position:sticky;top:calc(var(--app-chrome-h,44px) + 28px);margin:236px 0 28px}
.cc .cc-foot{position:sticky;bottom:24px;margin-top:auto}
}
.cc-foot{display:flex;flex-direction:column;justify-content:flex-end;gap:10px}
.cc-foot .cc-skip{align-self:flex-start;padding:0;text-align:left}
.cc .cc-step.is-on i{background:var(--acc,#F5F2EC);border-color:var(--acc,#F5F2EC);color:#0d0d0c}
.cc .cc-step.is-done i{background:rgba(255,255,255,.14);border-color:transparent;color:#f4f4f3}
.cc-gal{position:relative;z-index:1;max-width:1180px;margin:0 auto;padding:8px 20px 64px}
.cc-gal h2{margin:0 0 18px;font-size:clamp(22px,2.4vw,30px)}
.cc-gal-h{display:flex;align-items:center;justify-content:space-between;gap:16px;margin:0 0 18px} .cc-gal-h h2{margin:0}
.cc-seeall{border:0;background:none;padding:6px 0;color:#f3ece1;font:inherit;font-size:13.5px;font-weight:500;cursor:pointer} .cc-seeall:hover{opacity:.75}
.cc-hgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:14px;margin-bottom:26px}
.cc-hcard{display:flex;flex-direction:column;padding:5px;border:1px solid var(--cc-line);border-radius:14px;background:#161615;color:inherit;font:inherit;text-align:left;cursor:pointer;min-width:0;transition:border-color .15s}
.cc-hcard:hover{border-color:rgba(255,255,255,.28)}
.cc-hcard:focus-visible,.cc-seeall:focus-visible{outline:2px solid #fff;outline-offset:2px}
.cc-hpic{position:relative;display:grid;place-items:center;aspect-ratio:16/9;border-radius:10px;overflow:hidden;background:#201f1d}
.cc-hpic>img:first-child{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.cc-hpic .cc-hava{position:absolute;left:10px;bottom:10px;width:46px;height:46px;border-radius:50%;border:2px solid #161615;object-fit:cover}
.cc-hpic i{display:grid;place-items:center;width:40px;height:40px;border-radius:50%;border:1px solid rgba(255,255,255,.2);background:#2a2927;color:#f3ece1} .cc-hpic i svg{width:16px;height:16px}
.cc-hmeta{display:flex;align-items:baseline;justify-content:space-between;gap:10px;padding:10px 8px 7px;min-width:0}
.cc-hmeta b{font-weight:500;font-size:13.5px;color:#f3ece1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cc-hmeta small{flex:none;font-size:11.5px;color:var(--cc-mute)}
@media (max-width:520px){.cc-hgrid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.cc-hmeta{flex-direction:column;gap:2px}}
.cc-gal-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
.cc-gal-card{display:flex;flex-direction:column;padding:6px;border:1px solid var(--cc-line);border-radius:16px;background:#161615;color:inherit;font:inherit;text-align:left;cursor:pointer;min-width:0;transition:border-color .15s}
.cc-gal-card:hover{border-color:rgba(255,255,255,.28)}
.cc-gal-card:focus-visible{outline:2px solid #fff;outline-offset:2px}
.cc-gal-card img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:11px;background:#1f1e1c}
.cc-gal-t{display:flex;align-items:center;gap:11px;padding:11px 8px 7px;min-width:0}
.cc-gal-t i{width:30px;height:30px;flex:none;border-radius:50%;background:#2a2927 center/cover}
.cc-gal-t>span{min-width:0}
.cc-gal-t b{display:block;font-weight:500;font-size:14px;color:#f3ece1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cc-gal-t small{display:block;margin-top:2px;font-size:12px;color:var(--cc-mute)}
@media (max-width:900px){.cc-gal-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}}
@media (max-width:520px){.cc-gal-grid{grid-template-columns:minmax(0,1fr)}}
.cc-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.cc-bwrap{position:relative}
.cc .cc-bchip{display:inline-flex;align-items:center;gap:8px;height:34px;padding:0 12px;border-radius:9px;background:#262624;border:1px solid transparent;color:#f3ece1;font-size:13px}
.cc .cc-bchip svg{width:15px;height:15px;color:rgba(255,255,255,.55)}
.cc .cc-bchip:hover,.cc .cc-bchip.is-open{border-color:rgba(255,255,255,.22)}
.cc-pop{position:absolute;left:0;top:calc(100% + 6px);z-index:20;min-width:250px;padding:8px;border-radius:12px;background:#1f1e1c;border:1px solid rgba(255,255,255,.12);box-shadow:0 14px 40px rgba(0,0,0,.55)}
.cc-pop h4{display:flex;justify-content:space-between;gap:12px;margin:2px 6px 8px;font:400 12px/1.3 Inter,system-ui,sans-serif!important;color:var(--cc-mute)}
.cc-pop h4 b{font-weight:500;color:#f3ece1}
.cc-prow{display:flex;align-items:center;gap:12px;width:100%;padding:9px 10px;border:0;border-radius:8px;background:none;color:#f3ece1;font:inherit;font-size:13.5px;text-align:left;cursor:pointer}
.cc-prow:hover,.cc-prow:focus-visible{background:rgba(255,255,255,.07);outline:none}
.cc-prow.is-on{background:rgba(255,255,255,.1)}
.cc-prow>span{flex:1;min-width:0} .cc-prow b{display:block;font-weight:500} .cc-prow small{display:block;margin-top:2px;font-size:12px;color:var(--cc-mute)}
.cc-prow em{font-style:normal;font-size:12px;color:var(--cc-mute);white-space:nowrap}
.cc-pop.is-len{min-width:270px;padding:10px 12px 12px}
.cc-pop input[type=range]{display:block;width:100%;height:28px;margin:0;accent-color:#f5f2ec;cursor:pointer}
.cc-plink{margin-top:6px;border:0;background:none;padding:0;color:var(--cc-mute);font:inherit;font-size:12px;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.cc-plink:hover{color:#fff}
@media (max-width:520px){.cc-pop{position:fixed;left:16px;right:16px;top:auto;bottom:16px;min-width:0}}
.cc-sub{margin:-10px 0 0;max-width:34em;color:var(--cc-mute);font-size:15px;line-height:1.5;text-wrap:balance}
.cc-lead{margin:-4px 0 18px;color:var(--cc-mute);font-size:13.5px;line-height:1.5}
.cc-about{margin:4px 0 0;color:var(--cc-mute);font-size:13px;line-height:1.4;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cc-mode b{display:flex;justify-content:space-between;gap:10px}
.cc-mode b small{font-weight:400;font-size:12px;color:var(--cc-mute);white-space:nowrap}

`

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const PLAY = '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>'
const PAUSE = '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>'

export function initChannelCreator({ root, getUser } = {}) {
  if (!root) return null
  if (!document.getElementById('cc-style')) {
    const el = document.createElement('style')
    el.id = 'cc-style'
    el.textContent = CSS
    document.head.appendChild(el)
  }
  const state = () => { try { return window.fvAgentsState?.() || null } catch (_) { return null } }
  const fresh = () => ({ genre: '', about: '', nicheId: '', name: '', topics: [], topic: '', style: '', voiceId: '', durationId: 'long_600', aspect: '16:9', kind: 'ai', angle: '', mode: 'cheapest', pace: 'normal', captions: '', scriptMode: 'write', ownTitle: '', ownText: '', charDesc: '', charUrl: '', reference: null, avatar: '', made: '', episodeOf: '', voiceName: '', voiceLabel: '' })
  let c = fresh()
  let screen = 'hero' // 'hero' | 'topic' | 'style' | 'voice' | 'captions'
  let showAll = false // every caption look instead of the short list
  let busy = false
  let from = '' // where to go back to when the user leaves
  let audio = null
  let playing = ''
  let charBusy = false
  let refOpen = false
  let refBusy = false
  let waitingForPlan = false
  let autoBusy = false
  let autoWhy = '' // why "Let agent choose" picked the idea in the box: its niche's top videos (and real footage)
  const nicheLists = {} // type → ranked ideas from /api/youtube/niches, best first
  const nicheNext = {} // type → which ranked idea comes next
  /** The ranked channel ideas for a type (shared ranking, kept 3 days on the server); null if they don't come in time. */
  async function rankedIdeas(type) {
    if (nicheLists[type]) return nicheLists[type]
    try {
      const r = await Promise.race([fetch('/api/youtube/niches?type=' + encodeURIComponent(type)).then((x) => (x.ok ? x.json() : null)), new Promise((res) => setTimeout(() => res(null), 15000))])
      if (Array.isArray(r?.ideas) && r.ideas.some((x) => x.top?.length)) return (nicheLists[type] = r.ideas)
    } catch (_) {}
    return null
  }
  // Start screen, like the landing page: four channel types with a scene each, and proven ideas the
  // Manager can drop in ("Let agent choose").
  const HERO_CATS = [
    { id: 'history', name: 'History', idea: 'Channel about how ordinary people lived in ancient Rome' },
    { id: 'education', name: 'Education', idea: 'Channel that explains how everyday things really work' },
    { id: 'kids', name: 'Kids', idea: 'Channel about animals and how they live', tile: 'hero-kids' },
    { id: 'storytelling', name: 'Storytelling', idea: 'Channel with dark fantasy tales told like epics' },
    // Real footage instead of drawn scenes (lib/documentary.js): picking it skips the style step.
    { id: 'documentary', name: 'Documentary', idea: 'Channel about the events that shaped the 20th century', tile: 'hero-documentary' },
  ]
  // The phone carousel: the landing page's four, plus Documentary (its picture and film are the banner's).
  const R2 = 'https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/'
  const APP_CATS = PHONE_CATS // the five channel types, Documentary included, as on the landing page
  const HERO_IDEAS = {
    education: ['Channel that explains how everyday things really work', 'Channel about the psychology behind everyday habits', 'Channel explaining how money, banks and the economy actually work', 'Channel about the science of the human body', 'Channel about how giant engineering projects get built'],
    history: ['Channel about how ordinary people lived in ancient Rome', 'Channel about the strangest events in medieval history', 'Channel about the rise and fall of great empires', 'Channel about the battles that changed history', 'Channel about forgotten civilisations and what happened to them'],
    documentary: ['Channel about the events that shaped the 20th century', 'Channel about the space race and the people behind it', 'Channel about the Great Depression and how people survived it', 'Channel about famous ships, wrecks and voyages', 'Channel about the wars that redrew the map'],
    kids: ['Channel about animals and how they live', 'Channel that teaches numbers and letters with fun characters', 'Channel with gentle bedtime stories', 'Channel that answers the questions kids always ask', 'Channel about dinosaurs for curious kids'],
    storytelling: ['Channel about the rise and fall of famous companies', 'Channel retelling Greek myths as epic stories', 'Channel with dark fantasy tales told like epics', 'Channel about the lives of history\'s most ruthless rulers', 'Channel telling true survival stories'],
  }
  // Shown under the start box (where Higgsfield shows its own films): a video idea in each look.
  // Picking one fills in the channel idea, its type and its style. They are ideas, not finished videos.
  const STARTERS = [
    { title: 'Why Your Body Hates Being Tickled', type: 'education', style: 'bold_stick', about: 'Channel explaining the weird science behind everyday things' },
    { title: 'What If You Fell Into a Black Hole?', type: 'education', style: 'paint_stick', about: 'Channel about wild what-if questions in space and science' },
    { title: 'Why Vikings Never Wore Horned Helmets', type: 'history', style: 'story_stick', about: 'Channel busting the biggest myths about history' },
    { title: 'Apollo 11: The Landing That Almost Failed', type: 'documentary', style: 'doc_footage', about: 'Channel about the true stories behind famous moments, with real archive footage' },
    { title: 'Why It Sucked to Be a Roman Soldier', type: 'history', style: 'round_cartoon', about: 'Channel about what life was really like for ordinary people in history' },
    { title: 'What Happens Inside a Lightning Strike', type: 'education', style: 'glow_flat', about: 'Channel explaining how nature and science really work' },
    { title: 'What If the Earth Stopped Spinning?', type: 'education', style: 'real_3d', about: 'Channel about big what-if scenarios for our planet' },
    { title: 'Every Office Worker Ever', type: 'storytelling', style: 'paint_cartoon', about: 'Channel of funny relatable stories about everyday life' },
    { title: 'The House at the End of Maple Street', type: 'mystery', style: 'creepy_cartoon', about: 'Channel telling scary stories and creepy true tales' },
    { title: 'How One Company Bought the World', type: 'documentary', style: 'bold_cartoon', about: 'Channel about the rise and fall of famous companies' },
    { title: 'The Man Who Sold the Eiffel Tower', type: 'storytelling', style: 'marker_board', about: 'Channel about the greatest scams and con artists in history' },
    { title: 'The Curse of the Drowned King', type: 'storytelling', style: 'grim_fantasy', about: 'Channel telling dark legends and myths as epic stories' },
    { title: 'The Lighthouse Keeper\'s Last Night', type: 'storytelling', style: 'dark_fantasy', about: 'Channel telling eerie legends and folk tales as epic stories' },
    { title: 'A Day in a Medieval Village', type: 'history', style: 'paper_diorama', about: 'Channel about how ordinary people lived in the Middle Ages' },
    { title: 'How Your Brain Decides in Seven Seconds', type: 'education', style: 'collage', about: 'Channel about the psychology behind everyday decisions' },
    { title: 'The $2 Billion Mistake', type: 'education', style: 'stickman_cartoon', about: 'Channel explaining how money, banks and big business really work' },
    { title: 'Counting to Ten With Forest Friends', type: 'kids', style: 'kids_book', about: 'Channel that teaches numbers and letters with friendly animals' },
    { title: 'The Last Voyage of the Longship', type: 'history', style: 'mannequin', about: 'Channel about the voyages and battles that changed history' },
    { title: 'What Sleep Does to Your Memory', type: 'education', style: 'pencil', about: 'Channel about the science of the human body and mind' },
    { title: 'How Volcanoes Wake Up', type: 'kids', style: 'clay', about: 'Channel that answers the big questions kids ask about nature' },
    { title: 'The Queen Who Outlived Her Kingdom', type: 'history', style: 'watercolor', about: 'Channel about the lives of history\'s most remarkable rulers' },
  ]
  const heroCat = () => (HERO_CATS.some((x) => x.id === c.genre) ? c.genre : HERO_CATS[0].id)
  let refErr = ''
  let charErr = ''

  function play(src, id) {
    if (audio && playing === id && !audio.paused) { audio.pause(); playing = ''; return render() }
    try { audio?.pause() } catch (_) {}
    audio = new Audio(src)
    playing = id
    audio.onended = () => { playing = ''; render() }
    // Fill the bars in as the clip plays, without redrawing the page.
    audio.ontimeupdate = () => {
      const bars = root.querySelectorAll(`[data-cc-wave="${window.CSS.escape(id)}"] i`)
      if (!bars.length || !audio.duration) return
      const upto = Math.round((audio.currentTime / audio.duration) * bars.length)
      bars.forEach((b, k) => b.classList.toggle('on', k < upto))
    }
    audio.play().catch(() => { playing = ''; render() })
    render()
  }

  const subLine = () => (c.kind === 'doc' ? 'Real archive footage and photos, narrated. Type your idea and we’ll set up the rest.' : 'Pick a type and type your idea. We’ll set up the rest with you.')
  /** Documentary is a kind of video as well as a type of channel: real footage, widescreen, nothing animated. */
  function setKind(kind) {
    c.kind = kind === 'doc' ? 'doc' : 'ai'
    if (c.kind === 'doc') {
      c.style = 'doc_footage'
      c.mode = 'cheapest'
      c.charUrl = ''
      const f = documentaryFormat({ style: c.style, aspect: c.aspect, durationId: c.durationId })
      c.aspect = f.aspect
      c.durationId = f.durationId
    } else if (isDocumentary(c.style)) c.style = ''
  }

  // ── screens ──
  function heroHtml() {
    const tiles = onScreen() && !isPhone()
    return `<section class="cc-hero" data-ph="${heroCat()}">${phoneBgHtml()}
      ${phoneCardsHtml(heroCat(), APP_CATS)}
      <h1 class="cc-display">Create your faceless channel</h1>
      <p class="cc-sub">${subLine()}</p>
      <div class="cc-cats" role="radiogroup" aria-label="Channel type">${HERO_CATS.map((x) => `<button type="button" class="cc-cat${heroCat() === x.id ? ' is-on' : ''}" role="radio" aria-checked="${heroCat() === x.id}" data-cc-cat="${x.id}"><video muted loop playsinline${tiles ? ' autoplay' : ''} preload="${tiles ? 'auto' : 'none'}" poster="${x.id === 'documentary' ? 'https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/TubeOps%20documentary%20upload/tubeops-cloudflare-upload/site/img/hero-documentary-tile.jpg' : `https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/img/${x.tile || `hero-${x.id}-tile`}.jpg`}" ${tiles ? 'src' : 'data-src'}="${x.id === 'documentary' ? 'https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/TubeOps%20documentary%20upload/tubeops-cloudflare-upload/site/vid/hero-documentary-tile.mp4' : `https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/vid/${x.tile || `hero-${x.id}-tile`}.mp4`}" aria-hidden="true"></video><span>${x.name}</span></button>`).join('')}</div>
      <form class="cc-box" data-cc-about-form>
        <div class="cc-box-main">
          <label class="sr-only" for="cc-about">What is the channel about?</label>
          <textarea id="cc-about" rows="2" maxlength="300" placeholder="${esc((HERO_CATS.find((x) => x.id === heroCat()) || HERO_CATS[0]).idea)}">${esc(c.about)}</textarea>
          ${refOpen ? `<div class="cc-ref-row"><label class="sr-only" for="cc-ref">YouTube channel link</label><input id="cc-ref" data-cc-ref-in type="url" inputmode="url" placeholder="youtube.com/@channel you want to be like" autocomplete="off"><button type="button" class="cc-chip is-on" data-cc-ref-go${refBusy ? ' disabled' : ''}>${refBusy ? 'Reading…' : 'Read channel'}</button><button type="button" class="cc-chip" data-cc-ref-close aria-label="Close">✕</button></div>${refErr ? `<div class="cc-note" style="padding:0 6px">${esc(refErr)}</div>` : ''}` : ''}
          ${autoWhy ? `<p class="cc-why">${esc(autoWhy)}</p>` : ''}
          <div class="cc-tools">${phoneButtonsHtml()}<button type="button" class="cc-chip${c.reference ? ' is-on' : ''}" data-cc-ref-open><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1 1"/><path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1-1"/></svg>Reference</button><button type="button" class="cc-chip" data-cc-auto${autoBusy ? ' disabled' : ''}><svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l1.9 5.6L19.5 9.5l-5.6 1.9L12 17l-1.9-5.6L4.5 9.5l5.6-1.9z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/></svg>${autoBusy ? 'Choosing…' : 'Let agent choose'}</button></div>
        </div>
        <button type="submit" class="cc-next" data-cc-next ${c.about.trim().length >= 3 && !busy ? '' : 'disabled'} aria-label="${busy ? 'Thinking' : 'Next'}"><span class="cc-next-t">${busy ? 'Thinking…' : 'Next →'}</span><span class="ph-next-i">${PHONE_ICONS.up}</span></button>
        ${phoneSheetsHtml(heroCat(), APP_CATS)}
      </form>
      ${c.reference ? `<div class="cc-refcard"><p class="cc-note">${esc(`We read ${c.reference.title || 'that channel'}: ${c.reference.summary || 'got it.'} Check the description above.`)}</p><button type="button" class="cc-skip" data-cc-ref-clear>Remove reference</button></div>` : ''}
      ${from ? '<button type="button" class="cc-skip" data-cc-leave>Not now</button>' : ''}
    </section>
    <div data-cc-home>${homeHtml()}</div>
    <section class="cc-gal" aria-label="Ideas to start from">
      <h2 class="cc-display">Ideas to start from</h2>
      <div class="cc-gal-grid">${STARTERS.map((x, i) => `<button type="button" class="cc-gal-card" data-cc-starter="${i}"><img src="${esc(styleSample(x.style))}" alt="" loading="lazy"><span class="cc-gal-t"><i style="background-image:url('https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/img/genres/${esc(x.type)}.jpg')" aria-hidden="true"></i><span><b>${esc(x.title)}</b><small>${esc(genreById(x.type)?.name || '')} · ${esc(visualStyleById(x.style)?.name || '')}</small></span></span></button>`).join('')}</div>
    </section>`
  }

  const user = () => { try { return getUser?.() || null } catch (_) { return null } }
  const hasPlan = () => { try { return !!window.fvHasPlan?.() } catch (_) { return false } }
  /** The first video's length and credits (a pasted script sets its own length). */
  const ownScript = () => c.scriptMode === 'own' && scriptEstimate(c.ownText).words >= MIN_SCRIPT_WORDS
  const lengthId = () => (ownScript() ? nearestDuration(scriptEstimate(c.ownText).seconds).id : clampDurationId(c.durationId))
  const lengthSeconds = () => Number((/_(\d+)$/.exec(lengthId()) || [])[1]) || 600
  const tier = () => { try { return String(window.fvTier?.() || '') } catch (_) { return '' } }
  const credits = () => (isDocumentary(c.style) ? documentaryQuote({ seconds: lengthSeconds(), tier: tier() }).total : videoCost({ seconds: lengthSeconds(), mode: c.mode, pace: c.pace, character: !!c.charUrl, style: c.style }))
  const costLine = () => {
    const cost = credits()
    const plan = hasPlan() ? '' : ` Included in ${planDisplayName(planForVideo({ seconds: lengthSeconds(), credits: cost }))} and up.`
    // A documentary's price is a ceiling: at most a third of its shots are drawn.
    if (isDocumentary(c.style)) return documentaryQuote({ seconds: lengthSeconds(), tier: tier() }).line + plan
    return `Uses about ${cost.toLocaleString('en-US')} credits${hasPlan() ? '.' : `, included in ${planDisplayName(planForVideo({ seconds: lengthSeconds(), credits: cost }))} and up.`}`
  }
  const lead = () => `<p class="cc-lead" role="status">${esc(screen === 'topic' && busy ? (c.kind === 'doc' ? 'Looking at what went viral and checking the archives for real footage…' : 'Looking at what went viral and finding video ideas…') : CREATOR_STEPS.find((x) => x.id === screen)?.say || '')}</p>`

  /** Under the start box, once there is a channel: your channels, with "See all". Each channel's videos are on its own page. */
  function bindHome() {
    root.querySelectorAll('[data-cc-see]').forEach((b) => b.addEventListener('click', () => { try { window.switchPanel?.(b.dataset.ccSee, null) } catch (_) {} ; if (b.dataset.ccSee === 'brand') { try { window.brandStudio?.list?.() } catch (_) {} } }))
    root.querySelectorAll('[data-cc-chan]').forEach((b) => b.addEventListener('click', () => { try { window.switchPanel?.('brand', null) } catch (_) {} ; try { window.brandStudio?.openChannel?.(b.dataset.ccChan) } catch (_) {} }))
    root.querySelector('[data-cc-newchan]')?.addEventListener('click', () => { if (window.fvChannelsFull?.()) return; toTop(); root.querySelector('#cc-about')?.focus() })
  }
  /** Channels and videos load after the page draws; fill the sections in without touching the box. */
  let homeWas = ''
  function refreshHome() {
    const el = root.querySelector('[data-cc-home]')
    if (!el) return
    const html = homeHtml()
    if (html === homeWas && el.innerHTML) return
    homeWas = html
    el.innerHTML = html
    trimBanners(el)
    bindHome()
  }
  window.addEventListener('vidso:chats', refreshHome)
  window.matchMedia?.('(max-width:640px)').addEventListener?.('change', () => { if (screen === 'hero' && onScreen()) { c.about = root.querySelector('#cc-about')?.value ?? c.about; render() } })
  ;[600, 1800, 4000].forEach((ms) => setTimeout(refreshHome, ms))
  function homeHtml() {
    if (from === '' && document.documentElement.classList.contains('setup-run')) return ''
    const a = window.agentsChat
    let chans = []
    try { chans = a?.profiles?.list?.() || [] } catch (_) {}
    if (!chans.length) return ''
    const pic = (p) => styleSample((visualStyleById(p.visualStyle) || visualStyleById(c.style) || VISUAL_STYLES[0]).id, p.genre)
    const plus = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>'
    const head = (title, to) => `<div class="cc-gal-h"><h2 class="cc-display">${title}</h2><button type="button" class="cc-seeall" data-cc-see="${to}">See all<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button></div>`
    return `<section class="cc-gal" aria-label="My channels">${head('My channels', 'brand')}
        <div class="cc-hgrid">
          <button type="button" class="cc-hcard is-new" data-cc-newchan><span class="cc-hpic"><i>${plus}</i></span><span class="cc-hmeta"><b>Create new channel</b></span></button>
          ${chans.slice(0, 7).map((p) => `<button type="button" class="cc-hcard" data-cc-chan="${esc(p.id)}"><span class="cc-hpic is-ban"><img src="${esc(bannerSrc(p.bannerUrl) || pic(p))}" alt=""${bannerTrimAttr(p.bannerUrl)}><img class="cc-hava" src="${esc(p.avatarUrl || pic(p))}" alt=""></span><span class="cc-hmeta"><b title="${esc(p.name)}">${esc(p.name)}</b><small>${esc(genreById(p.genre)?.name || nicheById(p.niche)?.name || '')}</small></span></button>`).join('')}
        </div></section>`
  }

  /** The steps for this channel: a documentary has no style to pick (it is real footage), an episode only a topic. */
  const stepList = () => (c.episodeOf ? CREATOR_STEPS.slice(0, 1) : c.kind === 'doc' ? CREATOR_STEPS.filter((x) => x.id !== 'style') : CREATOR_STEPS)
  function railHtml() {
    const i = stepList().findIndex((x) => x.id === screen)
    const canNext = screen === 'topic' ? (c.scriptMode === 'own' ? !scriptProblem(scriptEstimate(c.ownText)) : c.topic.trim().length >= 4) : screen === 'style' ? !!c.style : true
    // A new video for a channel that exists: its style and narrator are set, so the topic is the only step.
    const steps = stepList()
    const last = i === steps.length - 1
    return `<aside class="cc-rail" aria-label="Steps">
      <nav class="cc-steps">${steps.map((x, k) => `<button type="button" class="cc-step${k === i ? ' is-on' : ''}${k < i ? ' is-done' : ''}" data-cc-step="${x.id}" ${k <= i ? '' : 'disabled'} aria-current="${k === i ? 'step' : 'false'}"><i>${k < i ? '✓' : k + 1}</i><div><small>Step ${k + 1}</small><span>${esc(x.name)}</span></div></button>`).join('')}</nav>
      <div class="cc-foot">
      ${last ? `<div class="cc-note">${esc(costLine())}</div>${hasPlan() && !c.episodeOf ? '<button type="button" class="cc-skip" data-cc-finish="only">Only create the channel</button>' : ''}` : ''}
      <div class="cc-nav"><button type="button" class="cc-btn" data-cc-back aria-label="Back">←</button>${last ? `<button type="button" class="cc-btn is-primary" data-cc-finish="make">Create video</button>` : `<button type="button" class="cc-btn is-primary" data-cc-next-step ${canNext ? '' : 'disabled'}>Next</button>`}</div>
      </div>
    </aside>`
  }

  function headHtml() {
    const g = genreById(c.genre) || GENRES[0]
    return `<div class="cc-crumb"><button type="button" data-cc-hero>‹ ${c.episodeOf ? 'Channels' : 'Start'}</button><span>/</span><span>${esc(c.name || 'New channel')}</span></div>
      <div class="cc-head"><div class="cc-ava"><div class="cc-avatar"${c.avatar || c.genre ? ` style="background-image:url('${c.avatar ? c.avatar : `https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/img/genres/${esc(g.id)}.jpg`}')"` : ''} aria-hidden="true"></div>
          <label class="cc-pen" title="Change channel picture"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg><span class="sr-only">Change channel picture</span><input type="file" accept="image/*" data-cc-ava-file></label></div>
        <div style="min-width:0;flex:1"><div class="cc-name-row"><label class="sr-only" for="cc-name">Channel name</label><input id="cc-name" class="cc-name cc-display" data-cc-name maxlength="40" placeholder="New channel" value="${esc(c.name)}" autocomplete="off"><button type="button" class="cc-pen" data-cc-name-pen title="Rename channel"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg><span class="sr-only">Rename channel</span></button></div>
          <p class="cc-about" title="${esc(c.about)}">${esc(c.about)}</p></div></div>`
  }

  // The video's shape, length, quality and pace sit as small chips in the topic box; each opens a short menu.
  let pop = '' // which chip's menu is open: 'aspect' | 'len' | 'mode' | 'pace'
  const BAR_ICO = {
    aspect: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="6" width="18" height="12" rx="2"/></svg>',
    len: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
    mode: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9z"/></svg>',
    pace: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5l7 7-7 7M13 5l7 7-7 7"/></svg>',
  }
  function optsBar({ length = true } = {}) {
    const lens = lengthOptions(lenCap())
    const open = lens.filter((o) => !o.locked)
    const cur = lens.find((o) => o.id === c.durationId) || open[open.length - 1] || lens[0]
    const at = Math.max(0, open.findIndex((o) => o.id === cur?.id))
    const locked = lens.find((o) => o.locked)
    const modes = qualityOptions({ pace: c.pace, style: c.style })
    const mode = modes.find((m) => m.id === c.mode) || modes[0]
    const chip = (id, label) => `<button type="button" class="cc-chip cc-bchip${pop === id ? ' is-open' : ''}" data-cc-pop="${id}" aria-haspopup="true" aria-expanded="${pop === id}">${BAR_ICO[id]}${esc(label)}</button>`
    const row = (attr, v, on, name, note = '', end = '') => `<button type="button" class="cc-prow${on ? ' is-on' : ''}" ${attr}="${esc(v)}" data-cc-popitem role="menuitemradio" aria-checked="${on}"><span><b>${esc(name)}</b>${note ? `<small>${esc(note)}</small>` : ''}</span>${end ? `<em>${esc(end)}</em>` : ''}</button>`
    const menus = {
      // A documentary is widescreen long-form or a vertical Short up to 90 seconds (lib/documentary.js).
      aspect: `<div class="cc-pop" role="menu" aria-label="Aspect ratio"><h4>Aspect ratio</h4>${row('data-cc-aspect', '16:9', c.aspect === '16:9', '16:9', 'Wide, for YouTube videos')}${row('data-cc-aspect', '9:16', c.aspect === '9:16', '9:16', isDocumentary(c.style) ? 'Tall, for Shorts up to 90 seconds' : 'Tall, for Shorts')}</div>`,
      len: `<div class="cc-pop is-len" aria-label="Length"><h4>Length<b data-cc-lenlabel>${esc(cur?.label || '')}</b></h4><input type="range" min="0" max="${Math.max(0, open.length - 1)}" step="1" value="${at}" data-cc-lenrange aria-label="Video length">${locked ? `<button type="button" class="cc-plink" data-cc-len-locked>Longer videos need the ${esc(locked.unlock)} plan</button>` : ''}</div>`,
      mode: `<div class="cc-pop" role="menu" aria-label="Quality"><h4>Quality<b>credits for 10 min</b></h4>${modes.map((m) => row('data-cc-vmode', m.id, m.id === mode.id, m.name, m.note, m.credits.toLocaleString('en-US'))).join('')}</div>`,
    }
    // A documentary is real footage: there is nothing to animate.
    const ids = ['aspect', ...(length ? ['len'] : []), ...(c.kind === 'doc' ? [] : ['mode'])]
    const label = { aspect: c.aspect, len: cur?.label || '', mode: mode.name }
    return ids.map((id) => `<span class="cc-bwrap">${chip(id, label[id])}${pop === id ? menus[id] : ''}</span>`).join('')
  }

  function topicHtml() {
    const own = c.scriptMode === 'own'
    const est = scriptEstimate(c.ownText)
    const tabs = `<div class="cc-tabs" role="tablist"><button type="button" role="tab" class="cc-tab${own ? '' : ' is-on'}" aria-selected="${!own}" data-cc-mode="write">Write it for me</button><button type="button" role="tab" class="cc-tab${own ? ' is-on' : ''}" aria-selected="${own}" data-cc-mode="own">I have a script</button></div>`
    if (own) {
      return `${headHtml()}
      <h2 class="cc-h2 cc-display">${c.episodeOf ? 'New episode' : 'Your first video'}</h2>${tabs}
      <div class="cc-card cc-own">
        <label class="sr-only" for="cc-own-title">Working title</label><input id="cc-own-title" data-cc-own-title maxlength="120" placeholder="Working title (optional)" value="${esc(c.ownTitle)}" autocomplete="off">
        <label class="sr-only" for="cc-own-text">Your script</label><textarea id="cc-own-text" data-cc-own-text placeholder="Paste the narration. Blank lines split it into sections; ## Heading lines name them.">${esc(c.ownText)}</textarea>
        <div class="cc-bar">${optsBar({ length: false })}<span class="cc-note" data-cc-est style="margin-left:6px;align-self:center">${esc(est.label || `At least ${MIN_SCRIPT_WORDS} words. Length follows your script.`)}</span></div>
      </div>`
    }
    return `${headHtml()}
      <h2 class="cc-h2 cc-display">${c.episodeOf ? 'Choose the topic of this episode' : 'Choose the topic of the first episode'}</h2>${c.episodeOf ? '' : lead()}${tabs}
      <div class="cc-card">
        <label class="sr-only" for="cc-topic">First video topic</label>
        <textarea id="cc-topic" rows="2" maxlength="200" placeholder="What is the first video about?" data-cc-topic-in>${esc(c.topic)}</textarea>
        <div class="cc-bar">${optsBar()}</div>
      </div>
      ${busy ? '<div class="cc-topics cc-loading" aria-label="Writing topics">' + '<div></div>'.repeat(4) + '</div>' : `<div class="cc-topics" role="radiogroup" aria-label="Suggested topics">${c.topics.map((t) => `<button type="button" class="cc-topic${c.topic === t ? ' is-on' : ''}" role="radio" aria-checked="${c.topic === t}" data-cc-topic="${esc(t)}"><i>${c.topic === t ? '✓' : ''}</i>${esc(t)}</button>`).join('')}</div>
      <div class="cc-more"><button type="button" class="cc-skip" data-cc-regen>↻ Suggest new topics</button></div>`}`
  }

  function styleHtml() {
    const sug = genreById(c.genre)?.styles || []
    const list = [...sug.map(visualStyleById).filter(Boolean), ...VISUAL_STYLES.filter((x) => !sug.includes(x.id))].filter((x) => !isDocumentary(x.id))
    return `${headHtml()}
      <h2 class="cc-h2 cc-display">Pick a style</h2>${lead()}
      <div class="cc-styles" role="radiogroup" aria-label="Video style">${list.map((x) => `<button type="button" class="cc-style${c.style === x.id ? ' is-on' : ''}" role="radio" aria-checked="${c.style === x.id}" data-cc-style="${esc(x.id)}"><img src="${esc(styleSample(x.id, c.genre))}" alt="" loading="lazy">${c.style === x.id ? '<span class="cc-check" aria-hidden="true">✓</span>' : ''}${esc(x.name)}</button>`).join('')}</div>`
  }

  function capStyleFor(l) {
    const size = Number(l.size) || 64
    const w = l.stroke ? ((Number(l.strokeW) || 3) / 10.8).toFixed(3) + 'cqh' : ''
    const stroke = w ? [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => `calc(${x} * ${w}) calc(${y} * ${w}) 0 ${l.stroke}`).join(',') : ''
    const shadow = l.shadow || !l.stroke ? '0 2px 8px rgba(0,0,0,.85)' : ''
    // Twice the real size: at thumbnail scale the true size is a few pixels and can't be read.
    return `font-family:'${l.font}',Impact,sans-serif;font-size:${Math.min(22, (size / 10.8) * 2).toFixed(2)}cqh;color:${l.base || '#fff'};text-shadow:${[stroke, shadow].filter(Boolean).join(',') || 'none'}`
  }
  const SHORT = 6
  const shortList = (list) => (showAll ? [...list] : list.slice(0, SHORT))
  const allButton = (n, what) => (showAll || n <= SHORT ? '' : `<div class="cc-more"><button type="button" class="cc-skip" data-cc-all>See all ${n} ${what}</button></div>`)
  function captionsHtml() {
    let looks = []
    try { looks = window.fvCaptionLooks?.() || [] } catch (_) {}
    const key = voiceGroupFor({ genre: c.genre, niche: c.nicheId, about: c.about })
    const cur = c.captions || (looks.some((l) => l.id === captionLookFor(key)) ? captionLookFor(key) : '') || genreById(c.genre)?.captions || looks[0]?.id
    const shortLooks = shortList([...looks.filter((l) => l.id === cur), ...looks.filter((l) => l.id !== cur)])
    const img = styleSample(c.style || (genreById(c.genre) || GENRES[0]).styles[0], c.genre)
    return `${headHtml()}
      <h2 class="cc-h2 cc-display">Pick captions</h2>${lead()}
      <div class="cc-caps" role="radiogroup" aria-label="Caption style">${shortLooks.map((l) => `<button type="button" class="cc-cap${cur === l.id ? ' is-on' : ''}" role="radio" aria-checked="${cur === l.id}" data-cc-cap="${esc(l.id)}"><span class="cc-cap-frame" style="background-image:url('${esc(img)}')"><b style="${capStyleFor(l)}">Your <span style="color:${esc(l.hl)}">captions</span> here</b></span>${cur === l.id ? '<span class="cc-check" aria-hidden="true">✓</span>' : ''}${esc(l.name)}</button>`).join('')}</div>
      ${allButton(looks.length, 'caption styles')}`
  }

  /** Narrator cards with a play button, shared by both setups. */
  function voiceCards(list, best, key) {
    const wave = (id) => { let h = hueFor(id); return Array.from({ length: 34 }, (_, k) => { h = (h * 9301 + 49297) % 233280; return `<i style="height:${30 + (h % 70)}%;animation-delay:-${((k * 7) % 11) * 0.07}s"></i>` }).join('') }
    return list.map((v) => {
      const on = c.voiceId === v.id
      const sub = [best.has(v.id) ? 'Best for ' + voiceGroup(key).label : '', voiceGender(v), v.accent].filter(Boolean).join(' · ') || v.desc
      return `<div class="cc-voice${on ? ' is-on' : ''}" role="radio" aria-checked="${on}" tabindex="0" data-cc-voice="${esc(v.id)}">
          ${on ? '<span class="cc-check" aria-hidden="true">✓</span>' : ''}
          <div class="cc-voice-top"><span class="cc-face" style="background:radial-gradient(circle at 35% 30%,hsl(${hueFor(v.name || v.id)} 80% 72%),hsl(${(hueFor(v.name || v.id) + 40) % 360} 70% 42%))" aria-hidden="true"></span><div style="min-width:0"><b>${esc(v.name || v.label)}</b><span>${esc(sub || '')}</span></div></div>
          ${v.preview ? `<div class="cc-voice-play"><button type="button" class="cc-play" data-cc-play="${esc(v.preview)}" data-id="${esc(v.id)}" aria-label="${playing === v.id ? 'Pause' : 'Play'} ${esc(v.name || v.label)}">${playing === v.id ? PAUSE : PLAY}</button><span class="cc-wave${playing === v.id ? ' is-playing' : ''}" data-cc-wave="${esc(v.id)}" aria-hidden="true">${wave(v.id)}</span></div>` : ''}
        </div>`
    }).join('')
  }
  function voiceHtml() {
    const st = state()
    // Best-fitting narrators for this kind of channel first, the best one picked already.
    const key = voiceGroupFor({ genre: c.genre, niche: c.nicheId, about: c.about })
    const raw = st?.voices || []
    const list = rankVoices(raw, key)
    const best = new Set(bestForIds(raw, key))
    if (!c.voiceId && list[0]) c.voiceId = list[0].id
    return `${headHtml()}
      <h2 class="cc-h2 cc-display">Pick a narrator</h2>${lead()}
      ${list.length ? `<div class="cc-voices" role="radiogroup" aria-label="Narrator">${voiceCards(list, best, key)}</div>` : `<div class="cc-card"><p class="cc-note" style="margin:0">${esc(st?.voiceState === 'error' ? 'The voices didn’t load. Continue with the default narrator and pick another any time under Channels.' : 'Loading voices…')}</p>${st?.voiceState === 'error' ? '<button type="button" class="cc-btn" style="margin-top:12px" data-cc-voiceretry>Try again</button>' : ''}</div>`}`
  }

  /** Came back (a refresh, or a closed tab) with "Create video" already pressed: show the plans again. */
  function showPlans() {
    if (!waitingForPlan || screen !== stepList()[stepList().length - 1].id || !onScreen() || hasPlan()) return
    window.requireActivePlan?.({ reason: 'create_video', sub: plansLine() })
  }
  const plansLine = () => `${c.name || 'Your channel'} is ready. ${isDocumentary(c.style) ? 'Its first video costs ' + costLine().replace(/^At most/, 'at most') : 'Its first video uses' + costLine().slice(4)}`

  // One banner element survives re-renders. Each category's video is made once and
  // kept in it, so switching is a cross-fade instead of a fresh download.
  const BANNER = { education: 'education', history: 'history', kids: 'kids', storytelling: 'storytelling', mystery: 'mystery', documentary: 'documentary' }
  const HERO_PRELOAD = ['history', 'education', 'kids', 'storytelling']
  const still = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  /** 4K where the screen can show it; smaller screens and slow or metered connections get 1080p. */
  const wants4k = () => {
    const c = navigator.connection || {}
    return window.innerWidth * (window.devicePixelRatio || 1) > 2000 && !c.saveData && !/2g|3g/.test(c.effectiveType || '')
  }
  let bannerEl = null
  /** The Create screen is drawn at app start while hidden: its videos only load once it's on screen. */
  const onScreen = () => !!root.closest('.panel')?.classList.contains('active')
  function bannerVideo(id) {
    let v = bannerEl.querySelector(`video[data-cat="${id}"]`)
    if (v) return v
    v = document.createElement('video')
    v.dataset.cat = id
    v.muted = true; v.loop = true; v.playsInline = true
    v.setAttribute('muted', ''); v.setAttribute('playsinline', '')
    v.preload = 'none'
    // Only the picked scene's video is loaded (banner() below): four in 4K would be about 26 MB. The others show their picture first.
    const own = HERO_PRELOAD.includes(id)
    // Documentary's banner is the Apollo launch scene the landing page uses, uploaded in its own folder.
    if (id === 'documentary') {
      v.poster = 'https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/TubeOps%20documentary%20upload/tubeops-cloudflare-upload/site/img/bg-documentary.jpg'
      if (!still()) v.dataset.src = 'https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/TubeOps%20documentary%20upload/tubeops-cloudflare-upload/site/vid/bg-documentary.mp4'
      bannerEl.appendChild(v)
      return v
    }
    v.poster = own ? `https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/site/img/bg-${id}.jpg` : `https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/img/hero-${id}.jpg`
    if (!still()) v.dataset.src = own ? `https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/site/vid/bg-${id}${wants4k() ? '-4k' : ''}.mp4` : `https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/vid/hero-${id}.mp4`
    bannerEl.appendChild(v)
    return v
  }
  function banner() {
    const id = BANNER[c.genre] || (screen === 'hero' ? HERO_CATS[0].id : 'storytelling')
    if (!bannerEl) {
      bannerEl = document.createElement('div')
      bannerEl.className = 'cc-banner'
      bannerEl.setAttribute('aria-hidden', 'true')
    }
    bannerEl.dataset.cat = id
    // Phones' start screen shows the cards instead of this (lib/phone-hero.js), so nothing is loaded for it.
    if (screen === 'hero' && isPhone()) { bannerEl.querySelectorAll('video').forEach((v) => v.pause()); return bannerEl }
    const on = bannerVideo(id)
    // On the start screen, the other categories' pictures are ready, so a click shows the new scene at once.
    if (screen === 'hero' && onScreen()) HERO_PRELOAD.forEach((x) => bannerVideo(x))
    bannerEl.querySelectorAll('video').forEach((v) => {
      const active = v === on
      v.classList.toggle('is-on', active)
      if (active && onScreen() && !v.getAttribute('src') && v.dataset.src) v.src = v.dataset.src
      if (active && onScreen()) { const p = v.play && v.src && v.play(); if (p && p.catch) p.catch(() => {}) } else if (!v.paused) { const off = v; setTimeout(() => { if (!off.classList.contains('is-on')) off.pause() }, 450) }
    })
    return bannerEl
  }

  // The setup in progress is kept in this browser, so a refresh lands back on the same step.
  const DRAFT = 'vidso_cc_draft'
  const who = () => { const u = user(); return String(u?.email || u?.id || '').toLowerCase() }
  /** Nothing answered yet: there is no setup to keep. */
  const pristine = () => screen === 'hero'
  /** Keep the picked narrator's name with the draft: after a refresh the voices aren't loaded yet. */
  function noteVoice() {
    const v = c.voiceId && (state()?.voices || []).find((x) => x.id === c.voiceId)
    if (v) { c.voiceName = v.name || v.label || ''; c.voiceLabel = v.label || v.name || '' }
    else if (!c.voiceId) { c.voiceName = ''; c.voiceLabel = '' }
  }
  function saveDraft() {
    try {
      noteVoice()
      if (pristine()) { localStorage.removeItem(DRAFT); return }
      localStorage.setItem(DRAFT, JSON.stringify({ c, screen, wait: waitingForPlan, who: who(), t: Date.now() }))
    } catch (_) {}
  }
  function readDraft() {
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT) || 'null')
      if (!d || Date.now() - (d.t || 0) > 3 * 864e5 || !d.c || !CREATOR_STEPS.some((x) => x.id === d.screen)) return null
      // Another account's half-done setup is never picked up.
      if ((d.who || '') !== who()) return null
      return d
    } catch (_) { return null }
  }

  function render() {
    saveDraft()
    const keep = banner()
    keep.classList.toggle('is-hero', screen === 'hero')
    root.innerHTML = `<div class="cc">${screen === 'hero' ? heroHtml() : `<div class="cc-page"><main>${screen === 'topic' ? topicHtml() : screen === 'style' ? styleHtml() : screen === 'voice' ? voiceHtml() : captionsHtml()}</main>${railHtml()}</div>`}</div>`
    if (keep) {
      root.querySelector('.cc').prepend(keep)
      const v = keep.querySelector('video.is-on'); const pr = v && v.src && v.play && v.play(); if (pr && pr.catch) pr.catch(() => {})
    }
    bind()
  }

  // ── actions ──
  /** Ask the channel agent for a name and first topics; null when it can't. */
  async function askChannel() {
    const g = genreById(c.genre) || GENRES[0]
    const n = c.nicheId ? nicheById(c.nicheId) : null
    // The agent first looks up what went viral (YouTube API) and, for a documentary, how much real footage each idea has,
    // so it can take 20 to 35 seconds: wait 45 before falling back to the ready-made ideas.
    const style = c.kind === 'doc' ? 'doc_footage' : c.style || ''
    try { return await Promise.race([window.fvSetupChannel?.({ genre: c.kind === 'doc' ? 'documentary' : c.genre && c.genrePicked ? g.id : '', about: c.about, niche: n?.name || '', reference: c.reference?.titles || [], ...(style ? { style } : {}) }), new Promise((r) => setTimeout(() => r(null), 45000))]) } catch (_) { return null }
  }
  async function suggest() {
    const mine = c
    busy = true
    render()
    const out = await askChannel()
    if (c !== mine) return false
    applyChannel(out)
    busy = false
    return true
  }
  function applyChannel(out) {
    const n = c.nicheId ? nicheById(c.nicheId) : null
    const fb = fallbackChannel({ about: c.about, ideas: n?.ideas || [] })
    if (!c.name || c.name === fb.name) c.name = out?.name || c.name || fb.name
    c.topics = out?.topics?.length ? out.topics : fb.topics
    // The first tile (History) is only lit, not chosen, so unless a tile was clicked, the topic decides:
    // the channel agent's genre first, else the kind of channel the words describe ("heists" -> Mystery).
    if (!c.genrePicked) {
      const fromTopic = GROUP_GENRE[voiceGroupFor({ genre: '', niche: c.nicheId, about: c.about })]
      c.genre = genreById(out?.genre)?.id || (topicGroupKnown(c) ? fromTopic : '') || c.genre || 'education'
    }
    if (!c.genre) c.genre = genreById(out?.genre)?.id || 'education'
    if (!c.topics.includes(c.topic)) c.topic = c.topics[0] || c.topic
  }
  const madeFor = () => [c.about.trim(), c.genre, c.reference?.title || ''].join('|')
  async function toTopic() {
    screen = 'topic'
    showAll = false
    // A type clicked on the start screen (or read from a reference link) shapes the whole channel. With neither,
    // the idea decides (applyChannel): the tile that starts lit must not turn "how black holes work" into History.
    const clicked = c.genrePicked && !c.genreAuto
    const byTopic = !clicked && !c.reference
    if (clicked) c.genre = heroCat()
    // Back to the start and Next again without changing the idea: nothing to make again.
    if (c.made === madeFor() && c.topics.length) return render()
    if (c.made) Object.assign(c, { name: '', topics: [], topic: '', style: '', voiceId: '', captions: '', ...(c.reference ? {} : { angle: '' }) })
    if (byTopic && (c.genreAuto || !c.genre)) c.genre = HERO_CATS[0].id
    c.genrePicked = !byTopic
    if (!(await suggest())) return
    // Decided now: "Suggest new topics" keeps it, and a new idea decides again.
    c.genrePicked = true
    c.genreAuto = !clicked
    c.made = madeFor()
    fillDefaults()
    render()
  }
  /** The style, angle and captions that suit the channel, for anything not picked. */
  function fillDefaults() {
    const g = genreById(c.genre) || GENRES[0]
    if (!c.style) c.style = c.kind === 'doc' ? 'doc_footage' : g.styles[0]
    if (!c.angle) c.angle = g.angle
    if (!c.captions) {
      // Captions that suit this kind of channel (Neon for mystery, Hormozi for money…), if that look exists.
      const k = captionLookFor(voiceGroupFor({ genre: c.genre, niche: c.nicheId, about: c.about }))
      const looks = (() => { try { return window.fvCaptionLooks?.() || [] } catch (_) { return [] } })()
      c.captions = looks.some((l) => l.id === k) ? k : g.captions
    }
  }
  function finish(makeNow) {
    // Too long to make: back to the script, which says so, before anything is used up.
    if (makeNow && ownScript() && scriptProblem(scriptEstimate(c.ownText))) { waitingForPlan = false; screen = 'topic'; render(); return }
    // Setup is free. Making the video needs a plan: show the paywall here and
    // pick up where they left off once the plan is active.
    if (makeNow && window.requireActivePlan && !window.requireActivePlan({ reason: 'create_video', sub: plansLine() })) {
      waitingForPlan = true
      saveDraft() // checkout can come back to a fresh page: the video still starts then
      return
    }
    waitingForPlan = false
    const toChannel = (id) => { try { window.switchPanel?.('brand', null) } catch (_) {} ; try { window.brandStudio?.openChannel?.(id, { live: true }) } catch (_) {} }
    if (c.episodeOf) {
      // A new episode: the channel as it is, with this video's length and shape.
      const a = window.agentsChat
      const ch = (a?.profiles?.list?.() || []).find((x) => x.id === c.episodeOf)
      if (!ch) return
      try { a.profiles.use?.(ch.id) } catch (_) {}
      const own = ownScript()
      try { audio?.pause() } catch (_) {}
      a.channelCreated?.({ ...ch, durationId: lengthId(), aspect: c.aspect }, own
        ? { script: { text: c.ownText, title: c.ownTitle }, firstTopic: '' }
        : { topic: c.topic.trim(), firstTopic: c.topic.trim() })
      c = fresh(); screen = 'hero'; from = ''
      saveDraft()
      return toChannel(ch.id)
    }
    const g = genreById(c.genre) || GENRES[0]
    const n = c.nicheId ? nicheById(c.nicheId) : customNiche(c.about.replace(/^\s*(a\s+)?(youtube\s+)?channel\s+(about|on|for)\s+/i, '').replace(/^./, (x) => x.toUpperCase()).slice(0, 60))
    const voice = (state()?.voices || []).find((v) => v.id === c.voiceId)
    const own = ownScript()
    const durationId = lengthId()
    const profile = normalizeProfile({
      name: (c.name || 'My channel').slice(0, 40),
      genre: g.id,
      about: c.about,
      niche: n?.id === 'custom' ? n.name : (n?.id || ''),
      visualStyle: c.style || g.styles[0],
      voiceId: voice?.id || (c.voiceName ? c.voiceId : ''),
      voiceLabel: voice?.label || c.voiceLabel || '',
      captions: c.captions || (() => { try { const k = captionLookFor(voiceGroupFor({ genre: c.genre, niche: c.nicheId, about: c.about })); return (window.fvCaptionLooks?.() || []).some((l) => l.id === k) ? k : '' } catch (_) { return '' } })() || g.captions,
      durationId,
      aspect: c.aspect,
      angle: c.angle || g.angle,
      visualMode: c.mode,
      scenePace: c.pace,
      characterUrl: c.charUrl,
      characterDesc: c.charUrl ? c.charDesc : '',
      avatarUrl: c.avatar || '',
    })
    try { audio?.pause() } catch (_) {}
    window.agentsChat?.channelCreated?.(profile, own
      ? { niche: n, script: makeNow ? { text: c.ownText, title: c.ownTitle } : null, firstTopic: '' }
      : { niche: n, topic: makeNow ? c.topic.trim() : '', firstTopic: c.topic.trim() })
    c = fresh()
    screen = 'hero'
    from = ''
    saveDraft() // the channel is made: nothing to resume
    // Straight to the new channel's page, where its first episode shows as it is made.
    toChannel((() => { try { return window.agentsChat?.profiles?.activeId?.() || '' } catch (_) { return '' } })())
  }

  const stopAudio = () => { try { audio?.pause() } catch (_) {} ; playing = '' }
  const toTop = () => { root.closest('.panel')?.scrollTo?.(0, 0); root.closest('.content')?.scrollTo?.(0, 0) }
  /** Going back to change something also takes back "Create video": it has to be pressed again. */
  function goBack(to) {
    waitingForPlan = false
    showAll = false
    stopAudio()
    screen = to
    render()
    toTop()
  }

  /** Leave a new episode's topic screen: back to that channel's page. */
  function leaveEpisode() {
    const id = c.episodeOf
    stopAudio()
    c = fresh(); screen = 'hero'; from = ''
    saveDraft()
    try { window.switchPanel?.('brand', null) } catch (_) {}
    try { window.brandStudio?.openChannel?.(id) } catch (_) {}
  }

  function bind() {
    homeWas = ''; refreshHome()
    root.querySelectorAll('[data-cc-starter]').forEach((b) => b.addEventListener('click', () => {
      const x = STARTERS[Number(b.dataset.ccStarter)]
      if (!x || window.fvChannelsFull?.()) return
      Object.assign(c, { about: x.about, genre: x.type, genrePicked: true, genreAuto: false, nicheId: '', style: x.style, made: '', name: '', topics: [], topic: '', voiceId: '', captions: '', reference: null })
      setKind(isDocumentary(x.style) ? 'doc' : 'ai')
      render()
      toTop()
      root.querySelector('#cc-about')?.focus()
    }))
    // Picking something in a chip's menu closes it (registered first, so it runs before the pick redraws).
    root.querySelectorAll('[data-cc-popitem]').forEach((b) => b.addEventListener('click', () => { pop = '' }))
    root.querySelectorAll('[data-cc-pop]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation()
      c.topic = root.querySelector('[data-cc-topic-in]')?.value ?? c.topic
      pop = pop === b.dataset.ccPop ? '' : b.dataset.ccPop
      render()
      root.querySelector('.cc-pop input, .cc-pop .cc-prow.is-on, .cc-pop .cc-prow')?.focus()
    }))
    root.querySelector('.cc-pop')?.addEventListener('click', (e) => e.stopPropagation())
    const range = root.querySelector('[data-cc-lenrange]')
    range?.addEventListener('input', () => {
      const open = lengthOptions(lenCap()).filter((o) => !o.locked)
      const o = open[Number(range.value)] || open[0]
      if (!o) return
      c.aspect = aspectForLength(c.durationId, o.id, c.aspect)
      c.durationId = o.id
      // A documentary's length and shape go together: wide and 3 minutes or more, or tall and 90 seconds at most.
      const f = documentaryFormat({ style: c.style, aspect: c.aspect, durationId: c.durationId })
      c.aspect = f.aspect
      c.durationId = f.durationId
      const label = (open.find((x) => x.id === c.durationId) || o).label
      const shape = root.querySelector('[data-cc-pop="aspect"]'); if (shape) shape.lastChild.textContent = c.aspect
      const lab = root.querySelector('[data-cc-lenlabel]'); if (lab) lab.textContent = label
      const chipEl = root.querySelector('[data-cc-pop="len"]'); if (chipEl) chipEl.lastChild.textContent = label
      const note = root.querySelector('.cc-rail .cc-note'); if (note) note.textContent = costLine()
    })
    root.querySelector('[data-cc-all]')?.addEventListener('click', () => { showAll = true; render() })
    const about = root.querySelector('#cc-about')
    about?.addEventListener('input', () => { c.about = about.value; if (autoWhy) { autoWhy = ''; root.querySelector('.cc-why')?.remove() } const nx = root.querySelector('[data-cc-next]'); if (nx) nx.disabled = c.about.trim().length < 3 })
    about?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.stopPropagation(); root.querySelector('[data-cc-about-form]')?.requestSubmit() } })
    root.querySelector('[data-cc-about-form]')?.addEventListener('submit', (e) => { e.preventDefault(); if (c.about.trim().length >= 3 && !busy && !window.fvChannelsFull?.()) toTopic() })
    root.querySelectorAll('[data-cc-niche]').forEach((b) => b.addEventListener('click', () => {
      const n = nicheById(b.dataset.ccNiche)
      if (!n) return
      c.nicheId = n.id
      c.about = 'Channel about ' + n.name.toLowerCase()
      c.genre = ({ history: 'history', military: 'history', crime: 'mystery', space: 'documentary', geography: 'documentary', business: 'storytelling' })[n.id] || 'education'
      render()
    }))
    const chooseCat = (id, focus) => {
      c.about = root.querySelector('#cc-about')?.value ?? c.about
      c.genre = id
      c.genrePicked = true
      c.genreAuto = false
      c.nicheId = ''
      setKind(id === 'documentary' ? 'doc' : 'ai')
      if (screen === 'hero') {
        const sub = root.querySelector('.cc-hero .cc-sub'); if (sub) sub.textContent = subLine()
        root.querySelectorAll('[data-cc-cat]').forEach((x) => { const on = x.dataset.ccCat === id; x.classList.toggle('is-on', on); x.setAttribute('aria-checked', String(on)) })
        const hero = root.querySelector('.cc-hero'); if (hero?.dataset.ph !== id) setPhoneCat(hero, id)
        const ta = root.querySelector('#cc-about')
        if (ta) ta.placeholder = (HERO_CATS.find((x) => x.id === heroCat()) || HERO_CATS[0]).idea
        banner()
        saveDraft()
        if (focus) ta?.focus()
        return
      }
      render()
      if (focus) root.querySelector('#cc-about')?.focus()
    }
    root.querySelectorAll('[data-cc-cat]').forEach((b) => b.addEventListener('click', () => chooseCat(b.dataset.ccCat, true)))
    // Phones: the cards and panels do what the tiles and chips do here.
    bindPhoneHero(root.querySelector('.cc-hero'), {
      onPick: (id) => chooseCat(id, false),
      onReference: () => { if (refOpen) root.querySelector('[data-cc-ref-in]')?.focus(); else root.querySelector('[data-cc-ref-open]')?.click() },
      onAuto: () => root.querySelector('[data-cc-auto]')?.click(),
    })
    root.querySelector('[data-cc-auto]')?.addEventListener('click', async () => {
      if (autoBusy) return
      const type = heroCat()
      autoBusy = true
      autoWhy = ''
      c.genre = type
      render()
      // Ideas ranked by how their niche does on YouTube (and, for documentaries, real footage), best first, one per click.
      // Without the ranking, one of the type's ready-made ideas.
      const ranked = await rankedIdeas(type)
      let text
      if (ranked) {
        let k = nicheNext[type] || 0
        if (ranked[k % ranked.length].idea === c.about) k++
        const pick = ranked[k % ranked.length]
        nicheNext[type] = k + 1
        text = pick.idea
        const views = (pick.top || []).map(shortViews).join(' · ')
        autoWhy = (views ? `Top videos in this niche: ${views} views` : '') + (pick.footage != null ? `${views ? ' · ' : ''}${pick.footage} real photos and films in the archives` : '')
      } else {
        const list = HERO_IDEAS[type] || HERO_IDEAS.history
        text = list[Math.floor(Math.random() * list.length)]
        if (text === c.about && list.length > 1) text = list[(list.indexOf(text) + 1) % list.length]
      }
      setTimeout(() => {
        const box = root.querySelector('#cc-about')
        let i = 0
        const step = () => {
          i++
          c.about = text.slice(0, i)
          if (box) box.value = c.about
          if (i < text.length) return setTimeout(step, 16)
          autoBusy = false
          render()
          root.querySelector('#cc-about')?.focus()
        }
        step()
      }, 650)
    })
    root.querySelector('[data-cc-ref-open]')?.addEventListener('click', () => { c.about = root.querySelector('#cc-about')?.value ?? c.about; refOpen = !refOpen; refErr = ''; render(); root.querySelector('[data-cc-ref-in]')?.focus() })
    root.querySelector('[data-cc-ref-close]')?.addEventListener('click', () => { refOpen = false; refErr = ''; render() })
    root.querySelector('[data-cc-ref-clear]')?.addEventListener('click', () => { c.reference = null; render() })
    const refIn = root.querySelector('[data-cc-ref-in]')
    const readRef = async () => {
      const url = refIn?.value.trim()
      if (!url) return
      refBusy = true; refErr = ''; render()
      const box = root.querySelector('[data-cc-ref-in]'); if (box) box.value = url
      try {
        const out = await window.fvReadReference?.(url)
        if (!out?.about) throw new Error('Could not read that channel.')
        c.reference = { title: out.channel?.title || '', summary: out.summary || '', titles: out.channel?.titles || [] }
        c.about = out.about
        if (!c.genrePicked || c.genreAuto) c.genre = out.genre || c.genre // a clicked type stays
        c.nicheId = out.niche || ''
        if (out.angle && out.angle !== 'auto') c.angle = out.angle
        refOpen = false
      } catch (e) { refErr = e?.message || 'Could not read that channel.' }
      refBusy = false
      render()
    }
    root.querySelector('[data-cc-ref-go]')?.addEventListener('click', readRef)
    refIn?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); readRef() } })
    root.querySelector('[data-cc-leave]')?.addEventListener('click', () => { const to = from; from = ''; try { window.switchPanel?.(to || 'agents') } catch (_) {} })
    root.querySelector('[data-cc-hero]')?.addEventListener('click', () => (c.episodeOf ? leaveEpisode() : goBack('hero')))
    root.querySelector('[data-cc-name-pen]')?.addEventListener('click', () => { const el = root.querySelector('[data-cc-name]'); if (el) { el.focus(); el.select() } })
    root.querySelector('[data-cc-ava-file]')?.addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0]
      if (!f || !/^image\//.test(f.type)) return
      const url = URL.createObjectURL(f)
      const img = new Image()
      img.onload = () => {
        // Square-crop to 256 px so it stays small enough to keep with the profile.
        const n = 256, cv = document.createElement('canvas'); cv.width = cv.height = n
        const side = Math.min(img.naturalWidth, img.naturalHeight)
        cv.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, n, n)
        c.avatar = cv.toDataURL('image/jpeg', 0.86)
        URL.revokeObjectURL(url)
        render()
      }
      img.src = url
    })
    const name = root.querySelector('[data-cc-name]')
    name?.addEventListener('input', () => { c.name = name.value })
    const topicIn = root.querySelector('[data-cc-topic-in]')
    topicIn?.addEventListener('input', () => {
      c.topic = topicIn.value
      root.querySelectorAll('[data-cc-topic]').forEach((b) => { const on = b.dataset.ccTopic === c.topic; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', on); b.querySelector('i').textContent = on ? '✓' : '' })
      const nx = root.querySelector('[data-cc-next-step]'); if (nx) nx.disabled = c.topic.trim().length < 4
    })
    root.querySelectorAll('[data-cc-topic]').forEach((b) => b.addEventListener('click', () => {
      c.topic = b.dataset.ccTopic
      render()
    }))
    root.querySelector('[data-cc-regen]')?.addEventListener('click', async () => { c.topic = ''; if (await suggest()) render() })
    // A documentary's length and shape go together (lib/documentary.js), whatever is picked.
    const docFormat = () => { const f = documentaryFormat({ style: c.style, aspect: c.aspect, durationId: c.durationId }); c.aspect = f.aspect; c.durationId = f.durationId }
    root.querySelectorAll('[data-cc-aspect]').forEach((b) => b.addEventListener('click', () => { c.aspect = b.dataset.ccAspect; docFormat(); render() }))
    root.querySelectorAll('[data-cc-len]').forEach((b) => b.addEventListener('click', () => { c.aspect = aspectForLength(c.durationId, b.dataset.ccLen, c.aspect); c.durationId = b.dataset.ccLen; docFormat(); render() }))
    root.querySelectorAll('[data-cc-len-locked]').forEach((b) => b.addEventListener('click', () => { try { window.openPaywall?.({ force: true, reason: 'upgrade' }) } catch (_) {} }))
    root.querySelectorAll('[data-cc-style]').forEach((b) => b.addEventListener('click', () => {
      c.style = b.dataset.ccStyle
      docFormat()
      // Update in place so the search, group filter and scroll stay put.
      root.querySelectorAll('[data-cc-style]').forEach((x) => {
        const on = x === b
        x.classList.toggle('is-on', on)
        x.setAttribute('aria-checked', String(on))
        x.querySelector('.cc-check')?.remove()
        if (on) x.insertAdjacentHTML('beforeend', '<span class="cc-check" aria-hidden="true">✓</span>')
      })
      const next = root.querySelector('[data-cc-next-step]')
      if (next) next.disabled = false
    }))
    root.querySelector('[data-cc-voiceretry]')?.addEventListener('click', (e) => { e.currentTarget.disabled = true; e.currentTarget.textContent = 'Loading voices…'; try { window.fvReloadVoices?.() } catch (_) {} })
    root.querySelectorAll('[data-cc-mode]').forEach((b) => b.addEventListener('click', () => { c.scriptMode = b.dataset.ccMode; render() }))
    root.querySelector('[data-cc-own-title]')?.addEventListener('input', (e) => { c.ownTitle = e.target.value })
    const ownText = root.querySelector('[data-cc-own-text]')
    ownText?.addEventListener('input', () => {
      c.ownText = ownText.value
      const est = scriptEstimate(c.ownText)
      const lab = root.querySelector('[data-cc-est]'); if (lab) lab.textContent = est.label || `At least ${MIN_SCRIPT_WORDS} words. Length follows your script.`
      const nx = root.querySelector('[data-cc-next-step]'); if (nx) nx.disabled = !!scriptProblem(est)
    })
    root.querySelectorAll('[data-cc-vmode]').forEach((b) => b.addEventListener('click', () => { c.mode = b.dataset.ccVmode; render() }))
    root.querySelectorAll('[data-cc-pace]').forEach((b) => b.addEventListener('click', () => { c.pace = b.dataset.ccPace; render() }))
    root.querySelectorAll('[data-cc-cap]').forEach((b) => b.addEventListener('click', () => { c.captions = b.dataset.ccCap; render() }))
    root.querySelector('[data-cc-char-clear]')?.addEventListener('click', () => { c.charUrl = ''; render() })
    root.querySelector('[data-cc-char-form]')?.addEventListener('submit', async (e) => {
      e.preventDefault()
      c.charDesc = root.querySelector('#cc-char')?.value.trim() || ''
      if (!c.charDesc) return
      charBusy = true; charErr = ''; render()
      try {
        // The character is drawn in the chosen style, so set it first.
        window.fvSetVisual?.({ style: c.style })
        c.charUrl = await window.fvCreateCharacter?.(c.charDesc) || ''
      } catch (err) { charErr = /live app|not found|405|404|sign/i.test(err?.message || '') ? 'Characters are drawn once you are signed in. You can add one later under Channels.' : (err?.message || 'Could not draw the character.') }
      charBusy = false; render()
    })
    root.querySelectorAll('[data-cc-voice]').forEach((el) => {
      const pick = () => { c.voiceId = el.dataset.ccVoice; render() }
      el.addEventListener('click', pick)
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick() } })
    })
    root.querySelectorAll('[data-cc-play]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); play(b.dataset.ccPlay, b.dataset.id) }))
    root.querySelector('[data-cc-next-step]')?.addEventListener('click', () => {
      const i = stepList().findIndex((x) => x.id === screen)
      screen = stepList()[i + 1].id
      showAll = false
      stopAudio()
      if (screen === 'voice') { try { window.fvAgentsLoadVoices?.() } catch (_) {} }
      if (screen === 'captions' && !c.captions) c.captions = genreById(c.genre)?.captions || ''
      render()
      toTop()
    })
    root.querySelector('[data-cc-back]')?.addEventListener('click', () => {
      const i = stepList().findIndex((x) => x.id === screen)
      if (i <= 0 && c.episodeOf) return leaveEpisode()
      goBack(i > 0 ? stepList()[i - 1].id : 'hero')
    })
    root.querySelectorAll('[data-cc-step]').forEach((b) => b.addEventListener('click', () => goBack(b.dataset.ccStep)))
    root.querySelectorAll('[data-cc-finish]').forEach((b) => b.addEventListener('click', () => finish(b.dataset.ccFinish === 'make' && c.topic.trim().length >= 4)))
  }

  /** A topic typed on the public landing page ("/") before sign-up: fill it in and start the Manager. */
  async function takeLanding() {
    let x = null
    try { x = JSON.parse(localStorage.getItem('vidso_landing_topic') || 'null'); localStorage.removeItem('vidso_landing_topic') } catch (_) {}
    const text = String(x?.about || '').trim().slice(0, 300)
    if (!x || Date.now() - (x.t || 0) > 864e5 || text.length < 3) return false
    // Straight to "New channel" with the topics loading: never flash the start screen.
    c = fresh(); screen = 'topic'; c.about = text; busy = true
    if (x.cat && BANNER[x.cat]) { c.genre = x.cat; c.genrePicked = true } // the channel type clicked on the landing page
    if (x.cat === 'documentary') setKind('doc') // real footage: no style to pick
    const url = String(x.ref || '').trim()
    if (url && window.fvReadReference) {
      refBusy = true; render()
      try {
        const out = await window.fvReadReference(url)
        if (out?.about) {
          c.reference = { title: out.channel?.title || '', summary: out.summary || '', titles: out.channel?.titles || [] }
          if (!c.genrePicked) c.genre = out.genre || c.genre
          c.nicheId = out.niche || ''
          if (out.angle && out.angle !== 'auto') c.angle = out.angle
        }
      } catch (_) {}
      refBusy = false
    }
    render()
    toTopic()
    return true
  }

  document.addEventListener('click', () => { if (pop && onScreen()) { pop = ''; render() } })
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pop && onScreen()) { pop = ''; render(); root.querySelector('[data-cc-pop]')?.focus() } })
  window.addEventListener('vidso:plan-active', () => {
    if (!waitingForPlan) return
    waitingForPlan = false
    finish(c.topic.trim().length >= 4)
  })
  window.addEventListener('vidso:account-ready', showPlans)

  // Arriving from the landing page (right after sign-up): open on the loading channel page,
  // not the start screen, until takeLanding() picks the topic up.
  let landingWaiting = false
  try {
    const x = JSON.parse(localStorage.getItem('vidso_landing_topic') || 'null')
    if (x && Date.now() - (x.t || 0) <= 864e5 && String(x.about || '').trim().length >= 3) {
      landingWaiting = true
      c.about = String(x.about).trim().slice(0, 300)
      screen = 'topic'; busy = true
    }
  } catch (_) {}
  // Otherwise pick up a setup that was in progress (a refresh mid-way).
  let resumeTopics = false
  if (!landingWaiting) {
    const d = readDraft()
    if (d) {
      c = { ...fresh(), ...d.c }
      screen = d.screen
      waitingForPlan = !!d.wait
      resumeTopics = screen === 'topic' && !(c.topics && c.topics.length) && c.scriptMode !== 'own'
    }
  }

  window.addEventListener('vidso:agents', () => {
    // Voices arrive after load: refresh only the narrator screen.
    if (screen === 'voice' && root.closest('.panel')?.classList.contains('active')) render()
  })
  // Some picks update the page in place without a re-render: save after any click or typing too.
  let saveT = 0
  const queueSave = () => { clearTimeout(saveT); saveT = setTimeout(saveDraft, 150) }
  root.addEventListener('click', queueSave)
  root.addEventListener('input', queueSave)
  // The screen's videos wait until it is shown (see onScreen): draw again the first time it appears.
  const panel = root.closest('.panel')
  if (panel) {
    let shown = panel.classList.contains('active')
    new MutationObserver(() => {
      const now = panel.classList.contains('active')
      if (now && !shown) { try { render() } catch (_) {} }
      if (!now) panel.querySelectorAll('video').forEach((v) => { try { v.pause() } catch (_) {} })
      shown = now
    }).observe(panel, { attributes: true, attributeFilter: ['class'] })
  }
  render()
  if (resumeTopics) toTopic()
  return {
    render,
    /** Start fresh. `back` is the panel to return to on "Not now" ('' for first run). */
    open: (back = '') => { c = fresh(); from = back; busy = false; waitingForPlan = false; showAll = false; screen = 'hero'; render(); takeLanding() },
    /** A new episode for a channel that already exists: only the topic is asked. */
    openEpisode: (ch) => {
      if (!ch?.id) return
      c = { ...fresh(), episodeOf: ch.id, name: ch.name || '', about: ch.about || ch.name || '', genre: ch.genre || 'education', genrePicked: true, nicheId: nicheById(ch.niche) ? ch.niche : '', style: ch.visualStyle || '', kind: isDocumentary(ch.visualStyle) ? 'doc' : 'ai', voiceId: ch.voiceId || '', captions: ch.captions || '', durationId: ch.durationId || 'long_600', aspect: ch.aspect || '16:9', angle: ch.angle || '', mode: ch.visualMode || 'cheapest', pace: ch.scenePace || 'normal', charUrl: ch.characterUrl || '', charDesc: ch.characterDesc || '', avatar: ch.avatarUrl || '' }
      from = 'brand'; busy = false; waitingForPlan = false; showAll = false
      screen = 'topic'
      c.made = madeFor()
      render()
      suggest().then((ok) => { if (ok) render() })
    },
    takeLanding,
    /** The main page (the logo): the start box with your channels and videos under it. */
    home: () => { stopAudio(); pop = ''; waitingForPlan = false; if (c.episodeOf) c = fresh(); screen = 'hero'; busy = false; render(); toTop() },
    /** True while a setup is under way (past the start screen), so callers don't reset it. */
    inProgress: () => !pristine(),
  }
}
