/**
 * Brand: the channel setup page. A list of brand profiles, and an editor laid
 * out as five steps (Channel, Visual style, Voice, Captions, Video) with a live preview
 * of the look on the right. Each step is hosted by the agent that uses it.
 *
 * Profiles are stored by the Agents app (window.agentsChat.profiles) so the
 * chat, Studio and this page always share one list. Captions are the
 * renderer's real settings (px at 1080p), so the preview matches the MP4.
 */

import { agentSvg, botSvg, lengthOptions, videoBusy, BUSY_NOTE } from './agents-chat.js'
import { VISUAL_STYLES, STYLE_GROUPS, DEFAULT_STYLE, VISUAL_MODES, SCENE_PACES, usesFootage, visualStyleById, styleSample } from './visual-styles.js'
import { VIDEO_LENGTHS, aspectForLength } from './entitlements.js'
import { MIN_SCRIPT_WORDS, normalizeProfile, scriptEstimate, scriptProblem } from './channel-kit.js'
import { NICHES, nicheById } from './niches.js'
import { FACELESS_CAPTION_FONT_GROUPS, ensureCaptionGoogleFonts } from './caption-fonts.js'
import { GENRES, GENRE_IDEAS, genreById } from './onboarding.js'
import { documentaryQuote, videoCost, videoKindOf, videoKinds } from './setup-costs.js'
import { documentaryFormat } from './documentary.js'
import { durationSeconds, makeTimeLabel } from './studio-flow.js'
import { youtubeAutoApprove, youtubeAutoSkip, youtubeAutoThumb } from './youtube-client.js'
import { seriesLoad, seriesMakeNow, seriesSave, youtubeAuto, youtubeAutoRetry, youtubeAutoSave, youtubeAutoStatus, youtubeAutoUploadOne, youtubeConnect } from './youtube-client.js'
import { bannerSrc, bannerTrimAttr, trimBanners } from './banner-trim.js'
import { CAPTION_LOOKS, CAPTION_STYLES, captionFx } from './video-options.js'
import { ddHtml } from './dropdown.js'
import { MUSIC_NICHES, musicUrl, tracksFor } from './music-library.js'
import { confirmDialog } from './confirm-dialog.js'
import { episodeStatus, crewStage } from './studio-hub.js'
import { SERIES_CSS } from './series-theme.js'
import { voiceGroupFor, voiceGroup, rankVoices, bestForIds, voiceGender } from './genre-kit.js'

export const BRAND_STEPS = [
  { id: 'genre', agent: 'manager', name: 'Channel', title: 'What kind of channel is it?', line: 'Pick a genre and tell me what the channel is about. I set the style and captions to match, and can name the channel for you.' },
  { id: 'style', agent: 'agent', name: 'Visual style', title: 'Choose a visual style', line: 'I draw every scene of your videos in this style, so the channel looks like one series.' },
  { id: 'voice', agent: 'voice', name: 'Voice', title: 'Pick the voice for your videos', line: 'Press play to hear each narrator before you choose.' },
  { id: 'captions', agent: 'editor', name: 'Captions', title: 'Style your captions', line: 'I burn these into the video exactly as the preview shows.' },
  { id: 'video', agent: 'manager', name: 'Video', title: 'Video defaults', line: 'What every new video on this channel starts from. You can still change them per video.' },
]

const R2 = 'https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev'
const reduceMotion = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch (_) { return false } }
const DOC_R2 = `${R2}/TubeOps%20documentary%20upload/tubeops-cloudflare-upload/site`
/** The landing page's five channel types, in its order (lib/channel-creator.js HERO_CATS). */
export const HERO_TYPES = ['history', 'education', 'kids', 'storytelling', 'documentary']
/** A type's media from the landing hero: its small looping tile, and the scene playing behind the hero. */
export function heroMedia(id) {
  if (id === 'documentary') return { tile: `${DOC_R2}/img/hero-documentary-tile.jpg`, tileVid: `${DOC_R2}/vid/hero-documentary-tile.mp4`, bg: `${DOC_R2}/img/bg-documentary.jpg`, bgVid: `${DOC_R2}/vid/bg-documentary.mp4` }
  const tile = id === 'kids' ? 'hero-kids' : `hero-${id}-tile`
  return { tile: `${R2}/img/${tile}.jpg`, tileVid: `${R2}/vid/${tile}.mp4`, bg: `${R2}/site/img/bg-${id}.jpg`, bgVid: `${R2}/site/vid/bg-${id}.mp4` }
}

/** The Series page's Create series adds these after the channel's own steps. */
export const SERIES_STEPS = [
  { id: 'music', agent: 'editor', name: 'Music', title: 'Background music', line: 'Optional. It plays quietly under the narrator in every episode.' },
  { id: 'youtube', agent: 'manager', name: 'YouTube', title: 'Where the episodes post', line: 'Pick the YouTube channel this series posts to. You only connect it once.' },
  { id: 'schedule', agent: 'manager', name: 'Schedule', title: 'When episodes go out', line: 'Made 3 hours ahead and posted every day at this time, even with TubeOps closed.' },
  { id: 'make', agent: 'manager', name: 'Make now', title: 'Make the first episode now', line: 'Optional. See a real episode straight away, made exactly as the daily ones will be.' },
]

const LENGTHS = VIDEO_LENGTHS.map((d) => [d.id, d.label])
/** The plan's longest video in seconds (Infinity when there is no cap). */
const lenCap = () => { try { const c = Number(window.fvDurationCap?.()); return Number.isFinite(c) && c > 0 ? c : Infinity } catch (_) { return Infinity } }
const SWATCHES = ['#ffffff', '#ffd400', '#00e5ff', '#ff3b30', '#4ade80', '#ff4fa3', '#000000']
const SAMPLE = ['Here’s', 'how', 'captions', 'look']

/** A preset look (from the dashboard) as a full caption style in the renderer's terms. */
export function styleFromLook(look, fonts = []) {
  if (!look) return null
  const f = fonts.find((x) => x.label.toLowerCase() === String(look.font || '').toLowerCase())
  return {
    font: f?.css || `'${look.font}', sans-serif`,
    size: Number(look.size) || 64,
    color: look.base || '#ffffff',
    highlight: look.hl || '#ffffff',
    stroke: !!look.stroke,
    strokeColor: look.stroke || '#000000',
    strokeWidth: Number(look.strokeW) || 0,
    shadow: !!look.shadow,
  }
}

/** Short text for a caption style, e.g. "Arial Black · 64px · outline". */
export function captionSummary(c, fonts = []) {
  if (!c) return 'Default'
  const f = fonts.find((x) => x.css === c.font)
  return [f?.label || String(c.font || '').split(',')[0].replace(/['"]/g, ''), `${Number(c.size) || 64}px`, c.stroke ? 'outline' : '', c.shadow ? 'shadow' : ''].filter(Boolean).join(' · ')
}

const CSS = `
.bs{--bs-ink:#f2f2f1;--bs-mute:rgba(242,242,241,.58);--bs-line:rgba(255,255,255,.08);--bs-card:#1c1c1d;max-width:1240px;margin:0 auto;padding:6px 4px 40px;color:var(--bs-ink);font-family:Inter,system-ui,-apple-system,sans-serif}
.bs h1{margin:0;font-family:Lora,Georgia,serif;font-weight:500;font-size:clamp(1.9rem,3.2vw,2.6rem);letter-spacing:-.01em}
.bs-sub{margin:6px 0 0;color:var(--bs-mute);max-width:640px;line-height:1.5}
.bs-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin:6px 0 22px}
.bs-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:38px;padding:0 16px;border-radius:999px;border:1px solid var(--bs-line);background:#232324;color:var(--bs-ink);font:inherit;font-size:.86rem;font-weight:500;cursor:pointer;white-space:nowrap}
.bs-btn:hover{background:#2b2b2c}
.bs-btn.is-primary{background:#fff;color:#161616;border-color:#fff;font-weight:500}
.bs-btn.is-primary:hover{background:#ececec}
.bs-btn.is-danger:hover{background:#3a1d1d;border-color:#5a2a2a}
.bs-btn:focus-visible,.bs-chip:focus-visible,.bs-style:focus-visible,.bs-voice:focus-visible,.bs-look:focus-visible,.bs-mode:focus-visible,.bs-step:focus-visible,.bs-sw:focus-visible{outline:2px solid #fff;outline-offset:2px}
.bs-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px}
.bs-card{display:flex;flex-direction:column;border-radius:20px;background:var(--bs-card);border:1px solid var(--bs-line);overflow:hidden;min-width:0}
.bs-card.is-on{border-color:rgba(255,255,255,.4)}
.bs-card-body{display:flex;flex-direction:column;gap:10px;padding:14px 16px 16px}
.bs-card-top{display:flex;align-items:center;justify-content:space-between;gap:10px}
.bs-card-top b{font-size:1.05rem;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bs-badge{flex:0 0 auto;font-size:.7rem;font-weight:500;padding:3px 9px;border-radius:999px;background:rgba(74,222,128,.14);color:#4ade80}
.bs-rows{display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 12px;font-size:.84rem}
.bs-rows span{color:var(--bs-mute)}
.bs-rows b{font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bs-card-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:4px}
.bs-new{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;min-height:280px;border-radius:20px;border:1px dashed rgba(255,255,255,.18);background:transparent;color:var(--bs-ink);font:inherit;cursor:pointer;text-align:center;padding:20px}
.bs-new:hover{background:#171718}
.bs-new .bs-crew{display:flex;gap:4px}
.bs-new .ag-blob{width:30px;height:30px}
.bs-frame{position:relative;aspect-ratio:16/9;background:#000;overflow:hidden;container-type:size}
.bs-frame.is-tall{aspect-ratio:9/16;height:min(560px,62vh);width:auto;margin:0 auto}
.bs-frame img,.bs-frame video{width:100%;height:100%;object-fit:cover;display:block}
.bs-cap{position:absolute;left:6%;right:6%;bottom:12%;text-align:center;line-height:1.15;font-weight:600;text-wrap:balance}
.bs-cap .hot{color:var(--hl)}
.bs-top{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:12px;margin:2px 0 18px}
.bs-top-left{display:flex;align-items:center;gap:10px;min-width:0}
.bs-name{min-width:0;flex:1;max-width:340px;color:var(--bs-ink);font-size:1.15rem;font-weight:500;padding:6px 8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bs-name:hover{border-color:var(--bs-line)}
.bs-name:focus{outline:none;border-color:rgba(255,255,255,.4);background:#1c1c1d}
/* The dashboard paints every focused field with a red glow; Brand uses white like the rest of the new UI. */
#panel-brand .bs input:focus,#panel-brand .bs select:focus,#panel-brand .bs textarea:focus{box-shadow:none!important;border-color:rgba(255,255,255,.4)!important;outline:none!important}
#panel-brand .bs input:focus-visible,#panel-brand .bs select:focus-visible{outline:2px solid rgba(255,255,255,.7)!important;outline-offset:1px}
.bs-steps{display:flex;align-items:center;gap:4px;padding:4px;border-radius:999px;background:#1c1c1d;border:1px solid var(--bs-line)}
.bs-step{display:inline-flex;align-items:center;gap:8px;height:36px;padding:0 14px 0 6px;border-radius:999px;border:0;background:transparent;color:var(--bs-mute);font:inherit;font-size:.86rem;font-weight:500;cursor:pointer;white-space:nowrap}
.bs-step i{font-style:normal;display:inline-grid;place-items:center;width:24px;height:24px;border-radius:50%;background:#2a2a2b;color:var(--bs-ink);font-size:.74rem;font-weight:500}
.bs-step.is-done i{background:rgba(74,222,128,.18);color:#4ade80}
.bs-step.is-on{background:#fff;color:#161616}
.bs-step.is-on i{background:#161616;color:#fff}
.bs-top-right{display:flex;justify-content:flex-end;gap:8px}
.bs-edit{display:grid;grid-template-columns:minmax(320px,440px) minmax(0,1fr);gap:22px;align-items:start}
.bs-panel{display:flex;flex-direction:column;gap:14px;min-width:0}
.bs-panel h2{margin:0;font-size:1.35rem;font-weight:500;letter-spacing:-.01em}
.bs-host{display:flex;align-items:flex-start;gap:10px;font-size:.88rem;color:var(--bs-mute);line-height:1.45}
.bs-host .ag-blob{width:30px;height:30px;flex:0 0 30px}
.bs-label{font-size:.72rem;letter-spacing:.08em;text-transform:uppercase;color:var(--bs-mute)}
.bs-field{display:flex;flex-direction:column;gap:8px}
.bs-input,.bs-select{width:100%;box-sizing:border-box;height:40px;background:#232324;border:1px solid #333;border-radius:12px;color:var(--bs-ink);font:inherit;font-size:.9rem;padding:0 12px}
.bs-input:focus,.bs-select:focus{outline:2px solid rgba(255,255,255,.7);outline-offset:1px;box-shadow:none!important;border-color:#555!important}
.bs-chips{display:flex;flex-wrap:wrap;gap:6px}
.bs-chip{display:inline-flex;align-items:center;height:32px;padding:0 13px;border-radius:999px;border:1px solid var(--bs-line);background:#1f1f20;color:var(--bs-ink);font:inherit;font-size:.82rem;cursor:pointer}
.bs-chip.is-on{background:#fff;color:#161616;border-color:#fff}
.bs-chip.is-locked{opacity:.55;border-style:dashed}
.bs-genres{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}
/* The landing's five types: three on top, the last two wider below, so the cards fill the width. */
.bs-genres>.bs-genre{grid-column:span 2} .bs-genres>.bs-genre:nth-child(n+4){grid-column:span 3}
.bs-genre{position:relative;display:block;padding:0;border-radius:14px;border:2px solid transparent;overflow:hidden;background:#232324;cursor:pointer;aspect-ratio:16/10}
.bs-genre img,.bs-genre video{width:100%;height:100%;object-fit:cover;display:block;opacity:.72;transition:opacity .15s}
.bs-genre span{position:absolute;left:10px;bottom:8px;font-size:.84rem;font-weight:500;color:#fff;text-shadow:0 1px 4px rgba(0,0,0,.8)}
.bs-genre:hover img,.bs-genre.is-on img,.bs-genre:hover video,.bs-genre.is-on video{opacity:1}
.bs-genre.is-on{border-color:#fff}
.bs-genre:focus-visible{outline:2px solid #fff;outline-offset:2px}
.bs-about{height:auto;padding:10px 12px;resize:vertical;min-height:64px;line-height:1.45}
.bs-namerow{display:flex;gap:8px}
.bs-namerow .bs-input{flex:1;min-width:0}
.bs-sug{font-style:normal;font-size:.66rem;font-weight:500;margin-left:4px;padding:1px 6px;border-radius:999px;background:rgba(74,222,128,.15);color:#4ade80}
.bs-styles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;max-height:min(520px,52vh);overflow-y:auto;padding:2px;overscroll-behavior:contain}
.bs-style{display:flex;flex-direction:column;gap:6px;padding:6px;border-radius:14px;border:2px solid transparent;background:#232324;color:var(--bs-ink);font:inherit;font-size:.8rem;text-align:left;cursor:pointer;min-width:0}
.bs-style img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:9px;background:#111;display:block}
.bs-style.is-on{border-color:#fff}
.bs-style[hidden]{display:none}
.bs-voices{display:flex;flex-direction:column;gap:6px;max-height:min(520px,52vh);overflow-y:auto;padding:2px;overscroll-behavior:contain}
.bs-voice{display:flex;align-items:center;gap:10px;padding:10px;border-radius:14px;border:2px solid transparent;background:#232324;color:var(--bs-ink);font:inherit;text-align:left;cursor:pointer;min-width:0}
.bs-voice.is-on{border-color:#fff}
.bs-voice[hidden]{display:none}
.bs-voice-txt{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
.bs-voice-txt b{font-size:.9rem;font-weight:500}
.bs-voice-txt span{font-size:.78rem;color:var(--bs-mute);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bs-tag{flex:0 0 auto;font-size:.68rem;padding:3px 8px;border-radius:999px;background:rgba(255,255,255,.07);color:var(--bs-mute);text-transform:capitalize}
.bs-play{flex:0 0 34px;width:34px;height:34px;border-radius:50%;border:0;background:#fff;color:#161616;display:grid;place-items:center;cursor:pointer}
.bs-play:focus-visible{outline:2px solid #fff;outline-offset:2px}
.bs-looks{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.bs-vcards{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px;max-height:560px;overflow-y:auto;padding:2px}
.bs-vcard{position:relative;display:flex;flex-direction:column;gap:10px;padding:12px;border-radius:16px;border:2px solid transparent;background:#18181a;color:var(--bs-ink);text-align:left;cursor:pointer;min-width:0}
.bs-vcard[hidden]{display:none} .bs-vcard:hover{border-color:rgba(255,255,255,.14)} .bs-vcard.is-on{border-color:#f5f2ec} .bs-vcard:focus-visible{outline:2px solid #fff;outline-offset:2px}
.bs-vcheck{position:absolute;top:12px;right:12px;width:22px;height:22px;border-radius:6px;background:#f5f2ec;color:#111;display:grid;place-items:center;font-size:.8rem;font-weight:600}
.bs-vcard-top{display:flex;align-items:center;gap:10px;min-width:0;padding-right:24px}
.bs-vface{width:38px;height:38px;flex:0 0 38px;border-radius:50%}
.bs-vcard-top b{display:block;font-size:.95rem;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bs-vcard-top span{display:block;font-size:.74rem;color:rgba(255,255,255,.6);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-transform:capitalize}
.bs-vcard-play{display:flex;align-items:center;gap:8px}
.bs-vplay{flex:0 0 28px;width:28px;height:28px;border-radius:50%;border:0;background:#f5f2ec;color:#111;display:grid;place-items:center;cursor:pointer}
.bs-vwave{flex:1;height:22px;display:flex;align-items:center;gap:2px;min-width:0;overflow:hidden}
.bs-vwave i{flex:1 0 2px;max-width:3px;border-radius:2px;background:rgba(255,255,255,.28);transform-origin:center;transition:background .12s}
.bs-vwave.is-playing i{animation:bsBar .8s ease-in-out infinite} .bs-vwave i.on{background:#fff}
@keyframes bsBar{0%,100%{transform:scaleY(.45)}50%{transform:scaleY(1)}}
@media (prefers-reduced-motion:reduce){.bs-vwave.is-playing i{animation:none}}
.bs-ctiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:14px}
.bs-ctile{display:flex;flex-direction:column;gap:8px;padding:8px 8px 10px;border-radius:14px;border:2px solid rgba(255,255,255,.07);background:#1c1c1d;color:var(--bs-ink);font:inherit;font-size:.8rem;text-align:left;cursor:pointer}
.bs-ctile:hover{border-color:rgba(255,255,255,.2)} .bs-ctile.is-on{border-color:#f5f2ec} .bs-ctile b{font-weight:500;padding:0 4px}
.bs-ctile-pic{display:grid;place-items:center;aspect-ratio:16/10;border-radius:10px;background:linear-gradient(#3a3a3a,#6b6b6b);overflow:hidden;text-align:center}
.bs-ctile-cap{line-height:1.2} .bs-ctile-cap span.is-on{color:var(--hl)}
.bs-ctile-cap.is-box span{display:inline-block;padding:0 .22em;border-radius:.28em} .bs-ctile-cap.is-box span.is-on{color:inherit;background:var(--box)}
.bs-ctile-cap.is-glow span.is-on{text-shadow:0 0 9px var(--hl),0 0 2px var(--hl)}
.bs-cap-more{margin-top:4px} .bs-cap-more>summary{cursor:pointer;font-size:13px;color:rgba(255,255,255,.6);margin-bottom:12px}
.bs-look{display:flex;flex-direction:column;gap:6px;padding:8px;border-radius:12px;border:2px solid transparent;background:#232324;color:var(--bs-ink);font:inherit;font-size:.74rem;cursor:pointer;text-align:left}
.bs-look > span:first-child{display:block;text-align:center;line-height:44px;height:44px;border-radius:8px;background:linear-gradient(135deg,#3a3f4a,#22252b);font-size:16px;font-weight:600;white-space:nowrap;overflow:hidden}
.bs-look.is-on{border-color:#fff}
.bs-range{display:flex;align-items:center;gap:10px}
.bs-range input{flex:1;accent-color:#fff}
.bs-range input[type=color]{flex:0 0 34px;width:34px;height:34px;border:0;padding:0;background:none;cursor:pointer}
.bs-range output{min-width:46px;text-align:right;font-size:.84rem;color:var(--bs-mute)}
.bs-sws{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.bs-sw{width:30px;height:30px;border-radius:50%;border:2px solid rgba(255,255,255,.18);cursor:pointer;padding:0}
.bs-sw.is-on{border-color:#fff;box-shadow:0 0 0 2px #161616 inset}
.bs-sws input[type=color]{width:34px;height:34px;border:0;background:none;padding:0;cursor:pointer}
.bs-toggle{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:.88rem}
.bs-modes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.bs-mode{display:flex;flex-direction:column;gap:3px;padding:10px;border-radius:12px;border:2px solid var(--bs-line);background:#1f1f20;color:var(--bs-ink);font:inherit;text-align:left;cursor:pointer}
.bs-mode b{font-size:.86rem}
.bs-mode span{font-size:.74rem;color:var(--bs-mute)}
.bs-mode.is-on{border-color:#fff}
.bs-nav{display:flex;justify-content:space-between;gap:8px;padding-top:6px}
.bs-preview{position:sticky;top:0;display:flex;flex-direction:column;gap:12px;padding:12px;border-radius:22px;background:#161617;border:1px solid var(--bs-line)}
.bs-preview .bs-frame{border-radius:14px}
.bs-pv-rows{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:8px 14px;padding:4px 6px;font-size:.88rem}
.bs-pv-rows span{color:var(--bs-mute);font-size:.72rem;letter-spacing:.08em;text-transform:uppercase}
.bs-pv-rows b{font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bs-note{font-size:.8rem;color:var(--bs-mute);line-height:1.45}
/* one channel: header, facts and the Episodes grid */
.bs-chan{position:relative}
.bs-chan-bg{position:absolute;left:-40px;right:-40px;top:-40px;height:300px;overflow:hidden;z-index:0;pointer-events:none;-webkit-mask-image:linear-gradient(#000 30%,transparent);mask-image:linear-gradient(#000 30%,transparent)}
.bs-chan-bg img{width:100%;height:100%;object-fit:cover;opacity:.22}
.bs-chan>*:not(.bs-chan-bg):not(.bs-player){position:relative;z-index:1}
.bs-sr{max-height:calc(100dvh - 40px);overflow-y:auto;overscroll-behavior:contain}
.bs-label-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.bs-about-tools{display:flex;flex-wrap:wrap;gap:6px} .bs-about-tools .bs-chip{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;font-size:12px}
.bs-series .bs-sub{margin:-6px 0 18px;max-width:640px;font-size:14px;line-height:1.5;color:rgba(255,255,255,.55)}
.bs-sr-card{cursor:default;display:flex;flex-direction:column;gap:6px} .bs-sr-card .bs-ep-row{display:flex;flex-direction:column;gap:2px}
.bs-sr-line{font-size:12px;line-height:1.4;color:rgba(255,255,255,.55)} .bs-sr-line.is-bad{color:#f3b4ae}
.bs-sr-acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px} .bs-sr-acts .bs-btn{height:30px;padding:0 10px;font-size:12px}
.bs-sr-add{margin-top:22px;font-size:13px;color:rgba(255,255,255,.6)} .bs-sr-add summary{cursor:pointer;margin-bottom:10px} .bs-note.is-bad{color:#f3b4ae}
.bs-pbody{display:flex;flex-direction:column;gap:14px;min-width:0}
/* The page's background glow (.content::before) reaches 12px past the bottom, which alone made a fitted step scroll. */
html:has(.bs-edit.is-fit) .content::before{bottom:0}
.bs-edit.is-fit{height:var(--bs-fit-h);align-items:stretch;grid-template-columns:minmax(360px,520px) minmax(0,1fr)}
/* The caption tiles take the step's spare height too, as the genre cards do. */
.bs-edit.is-fit .bs-ctiles{flex:1 1 0;min-height:200px;max-height:520px;grid-template-rows:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:6px}
.bs-edit.is-fit .bs-ctile{gap:6px;padding:6px 6px 8px;min-height:0} .bs-edit.is-fit .bs-ctile-pic{aspect-ratio:auto;flex:1 1 0;min-height:0}
/* The genre cards take the step's spare height: bigger on a tall window, no smaller than a strip on a short one. */
.bs-edit.is-fit .bs-genres{flex:1 1 0;min-height:96px;max-height:460px;grid-template-rows:repeat(2,minmax(0,1fr))}
.bs-edit.is-fit .bs-genre{aspect-ratio:auto;height:100%;min-height:0}
.bs-edit.is-fit .bs-panel{min-height:0;height:100%;gap:12px}
.bs-edit.is-fit .bs-pbody{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:2px 6px 2px 2px;margin:-2px -6px -2px -2px}
/* A long list (styles, narrators) scrolls on its own, under its search box and filters. */
.bs-edit.is-fit .bs-pbody:has(> .bs-styles),.bs-edit.is-fit .bs-pbody:has(> .bs-vcards),.bs-edit.is-fit .bs-pbody:has(> .bs-mlist){overflow:hidden}
.bs-edit.is-fit .bs-styles,.bs-edit.is-fit .bs-vcards,.bs-edit.is-fit .bs-mlist{flex:1;min-height:0;max-height:none;overflow-y:auto}
.bs-edit.is-fit .bs-mlist{flex:0 1 auto;padding:2px}
.bs-edit.is-fit .bs-pbody{gap:clamp(8px,1.4vh,12px)} .bs-edit.is-fit .bs-field{gap:clamp(4px,.8vh,6px)} .bs-edit.is-fit .bs-mode{padding:8px 10px}
.bs-edit.is-fit .bs-panel h2{font-size:1.25rem}
.bs-edit.is-fit .bs-chips{gap:5px} .bs-edit.is-fit .bs-chip{height:30px;padding:0 10px;font-size:12.5px}
.bs-srow{display:flex;gap:8px;align-items:center} .bs-srow .bs-label{flex:0 0 auto;margin:0} .bs-srow input[type="time"]{flex:0 0 130px} .bs-srow .tdd{flex:1;min-width:0}
.bs-yt-row .tdd{flex:1 1 180px;min-width:160px} .bs-yt-row .tdd-btn{height:38px}
.bs-edit.is-fit .bs-nav{padding-top:0;flex:0 0 auto}
.bs-edit.is-fit .bs-preview{position:static;min-height:0;max-height:100%;overflow:hidden;align-self:start}
.bs-edit.is-fit .bs-preview .bs-frame{width:min(100%,calc((var(--bs-fit-h) - 190px) * 16 / 9));align-self:center}
.bs-edit.is-fit .bs-preview .bs-frame.is-tall{height:auto;width:min(100%,calc((var(--bs-fit-h) - 190px) * 9 / 16))}
.bs-genre{aspect-ratio:2/1} .bs-about{min-height:52px}
/* The Schedule step's topic list starts two lines tall (it grows by dragging) so the step fits on short windows. */
.bs-edit.is-fit textarea.bs-input[data-bs-stopics]{min-height:52px;height:56px;resize:vertical;line-height:1.45;padding:10px 12px}
/* Room above the step bar (under the app's top bar) and between it and the step's title. */
.bs-top{margin:clamp(4px,1vh,14px) 0 clamp(14px,2.6vh,28px)}
/* The name gets its own line (back button, full name, and Create series on the last step); the step bar sits below. */
.bs .bs-top{grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"left right" "steps steps";row-gap:clamp(8px,1.3vh,14px)}
.bs .bs-top-left{grid-area:left;min-width:0;display:flex;align-items:center;gap:12px}
.bs .bs-top-right{grid-area:right}
.bs .bs-top .bs-steps{grid-area:steps;justify-self:start;max-width:100%;overflow-x:auto}
.bs .bs-name{max-width:none;flex:1;font-size:1.2rem}
.bs-mkbtns{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.bs-sr-cap{margin:18px 0 6px;padding:16px 18px;border:1px solid rgba(255,255,255,.12);border-radius:14px;background:rgba(255,255,255,.03);display:flex;flex-direction:column;gap:10px}
.bs-sr-cap b{font-size:15px}.bs-sr-cap p{margin:0;color:var(--bs-dim,#a1a1aa);font-size:13.5px;line-height:1.5}
.bs-sr-cap-acts{display:flex;gap:8px;flex-wrap:wrap}
.bs-sr-now{margin:2px 0 8px;padding:12px 14px;border:1px solid rgba(255,255,255,.1);border-radius:14px;background:rgba(255,255,255,.03);display:flex;flex-direction:column;gap:8px}
.bs-sr-now-h{display:flex;align-items:center;justify-content:space-between;gap:10px}.bs-sr-now-h small{font-size:.9rem;color:var(--bs-ink)}
.bs-sr-now .bs-yt-note{margin:0}
.bs-sr-now .bs-yt-note.is-bad{color:#ff8a8a}
.bs .bs-btn:disabled,.bs .bs-chip:disabled{opacity:.45;cursor:not-allowed}
@media (max-width:640px){.bs .bs-name{white-space:normal;overflow-wrap:anywhere;font-size:1.05rem;line-height:1.25}}
.bs-mlist{display:flex;flex-direction:column;gap:6px}
.bs-mrow{display:flex;align-items:center;gap:10px;padding:6px 8px 6px 6px;border-radius:12px;border:1.5px solid rgba(255,255,255,.07);background:#18181a}
.bs-mrow.is-on{border-color:rgba(245,242,236,.55)} .bs-mrow:hover{border-color:rgba(255,255,255,.18)}
.bs-mpick{all:unset;display:flex;align-items:center;gap:12px;flex:1;min-width:0;cursor:pointer;padding:2px}
.bs-mpick:focus-visible{outline:2px solid #fff;outline-offset:2px;border-radius:8px}
.bs-mbox{flex:0 0 22px;width:22px;height:22px;border-radius:6px;border:1.5px solid rgba(255,255,255,.3);display:grid;place-items:center;font-style:normal;font-size:.75rem;font-weight:700;color:#111}
.bs-mrow.is-on .bs-mbox{background:#f5f2ec;border-color:#f5f2ec}
.bs-mpick span{min-width:0} .bs-mpick b{display:block;font-weight:500;font-size:.9rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bs-mpick small{display:block;font-size:.74rem;color:rgba(255,255,255,.5);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bs-mrow .bs-vplay{flex:0 0 30px;width:30px;height:30px}
.bs-mcount{font-style:normal;margin-left:4px;padding:0 6px;border-radius:999px;background:rgba(255,255,255,.14);font-size:.72rem}
.bs-chip.is-on .bs-mcount{background:rgba(0,0,0,.15)}
.bs-mfoot{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:13px;color:rgba(255,255,255,.65)} .bs-mfoot span:last-child{display:flex;gap:12px}
.bs-frame-empty{display:grid;place-items:center;padding:24px;box-sizing:border-box;border:1.5px dashed rgba(255,255,255,.16);background:#141415;text-align:center;font-size:14px;line-height:1.5;color:rgba(255,255,255,.5)}
.bs-sr-hist{margin:0;padding:0;list-style:none;display:grid;gap:4px;font-size:12.5px;color:rgba(255,255,255,.6)} .bs-sr-hist b{font-weight:500;color:rgba(255,255,255,.8);margin-right:4px} .bs-sr-hist .is-bad{color:#e8a39a}
.bs-crumb2{display:flex;align-items:center;gap:8px;min-height:32px;font-size:14px;color:rgba(255,255,255,.5)}
.bs-crumb2 button:not(.bs-btn){border:0;background:none;padding:4px 0;color:rgba(255,255,255,.7);font:inherit;cursor:pointer} .bs-crumb2 button:not(.bs-btn):hover{color:#fff}
.bs-crumb2 b{font-weight:500;color:#f3ece1} .bs-crumb2 .bs-sp{flex:1}
.bs-crumb2 .bs-btn{display:inline-flex;align-items:center;gap:7px;height:32px;padding:0 12px;border-radius:9px;font-size:12.5px} .bs-crumb2 .bs-btn svg{width:13px;height:13px}
.bs-chan-h{display:flex;flex-wrap:wrap;align-items:center;gap:18px 22px;margin:clamp(40px,9vh,96px) 0 34px}
.bs-chan-ava{width:92px;height:92px;flex:none;border-radius:50%;object-fit:cover;background:#1c1c1a}
.bs-chan-id{flex:1 1 320px;min-width:0} .bs-chan-id small{display:block;font-size:12px;color:rgba(255,255,255,.5)}
.bs-chan-id h1{margin:4px 0 6px!important;overflow-wrap:anywhere} .bs-chan-id span{font-size:12.5px;color:rgba(255,255,255,.55)}
.bs-chan-facts{display:flex;flex-wrap:wrap;gap:10px 22px}
.bs-chan-facts>div,.bs-chan-facts>button{display:flex;align-items:center;gap:10px;min-width:0}
.bs-chan-facts>button{margin:-6px -8px;padding:6px 8px;border:0;border-radius:13px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer;transition:background .15s} .bs-chan-facts>button:hover{background:rgba(255,255,255,.08)} .bs-chan-facts>button:focus-visible{outline:2px solid #fff;outline-offset:1px}
.bs-chan-facts b svg{width:13px;height:13px;margin-left:5px;vertical-align:-2px;color:rgba(255,255,255,.55)}
.bs-chan-facts img,.bs-chan-facts i{display:grid;place-items:center;width:42px;height:42px;flex:none;border-radius:9px;object-fit:cover;background:#1f1e1c;color:rgba(255,255,255,.6)} .bs-chan-facts i svg{width:17px;height:17px}
.bs-chan-facts b{display:block;font-weight:500;font-size:13px;color:#f3ece1;white-space:nowrap} .bs-chan-facts small{font-size:11.5px;color:rgba(255,255,255,.45)}
.bs-chan-h2{margin:0 0 18px;color:#f6f3ee}
.bs-eps{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px;max-width:1180px}
.bs-ep{display:flex;flex-direction:column;gap:3px;padding:6px 6px 12px;border:1px solid rgba(255,255,255,.08);border-radius:14px;background:#161615;color:inherit;font:inherit;text-align:left;cursor:pointer;min-width:0;transition:border-color .15s}
.bs-ep:hover:not(:disabled){border-color:rgba(255,255,255,.26)} .bs-ep:disabled{cursor:default}
.bs-ep:focus-visible,.bs-crumb2 button:focus-visible{outline:2px solid #fff;outline-offset:2px}
.bs-ep-pic{position:relative;display:grid;place-items:center;aspect-ratio:16/10;margin-bottom:8px;border-radius:10px;overflow:hidden;background:#1f1e1c}
.bs-ep-pic img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.bs-ep-plus{display:grid;place-items:center;width:40px;height:40px;border-radius:50%;border:1px solid rgba(255,255,255,.2);background:#2a2927;color:#f3ece1} .bs-ep-plus svg{width:16px;height:16px}
.bs-ep-tag{position:absolute;left:10px;top:10px;display:inline-flex;align-items:center;gap:7px;padding:4px 9px;border-radius:99px;background:rgba(13,13,12,.8);font-style:normal;font-size:11.5px;color:#f3ece1}
.bs-ep-tag b{width:10px;height:10px;border-radius:50%;border:1.5px solid #f3ece1;border-top-color:transparent;animation:bsSpin .9s linear infinite}
.bs-ep small{padding:0 8px;font-size:11.5px;color:rgba(255,255,255,.45)}
.bs-ep strong{padding:0 8px;font-weight:500;font-size:13.5px;color:#f3ece1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bs-ep.is-new strong{padding-top:2px}
.bs-mine h1{margin:clamp(18px,4vh,44px) 0 22px!important}
.bs-ep-pic .bs-ep-ava{position:absolute;inset:auto auto 10px 10px;width:38px;height:38px;border-radius:50%;border:2px solid #161615;object-fit:cover}
.bs-ep.is-on{border-color:rgba(255,255,255,.3)}
.bs-quick-f .bs-qmore+.bs-qmore{margin-left:8px}
.bs-player{position:fixed;inset:0;z-index:30000;display:grid;place-items:center;padding:calc(var(--app-chrome-h,64px) + 12px) 20px 16px;background:rgba(0,0,0,.78)}
.bs-player-in{width:min(960px,100%);border-radius:16px;overflow:hidden;background:#171718;border:1px solid rgba(255,255,255,.12)}
.bs-player video{display:block;width:100%;max-height:70vh;background:#000}
/* The video pop-up: title, the video with its own controls, then the channel and actions */
.bs-v{width:min(836px,100%,calc((100dvh - var(--app-chrome-h,64px) - 222px) * 1.778));min-width:min(520px,100%);padding:9px;border-radius:20px;background:#1b1b1c}
.bs-v-h{display:flex;align-items:center;gap:14px;padding:3px 4px 11px 8px}
html body .bs :is(.bs-v,.bs-crew) h2{flex:1;min-width:0;margin:0;font-family:var(--app-font)!important;font-size:19px!important;font-weight:500!important;letter-spacing:-.01em!important;line-height:1.3!important;color:#f4f4f5;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bs-v-x{display:grid;place-items:center;width:32px;height:32px;flex:none;border:0;border-radius:50%;background:rgba(255,255,255,.07);color:#f4f4f5;cursor:pointer} .bs-v-x:hover{background:rgba(255,255,255,.15)} .bs-v-x svg{width:17px;height:17px}
.bs-v-s{position:relative;aspect-ratio:16/9;border-radius:14px;overflow:hidden;background:#000}
.bs-v-s video{width:100%;height:100%;max-height:none;object-fit:contain;cursor:pointer}
.bs-v-c{position:absolute;left:0;right:0;bottom:0;padding:44px 12px 8px;background:linear-gradient(transparent,rgba(0,0,0,.66));color:#fff;transition:opacity .2s}
.bs-v-s.is-quiet{cursor:none} .bs-v-s.is-quiet .bs-v-c:not(:focus-within){opacity:0}
.bs-v-c input{-webkit-appearance:none;appearance:none;display:block;width:100%;height:18px;margin:0;background:none;cursor:pointer;outline:none}
.bs-v-c input::-webkit-slider-runnable-track{height:5px;border-radius:5px;background:linear-gradient(90deg,#f5f2ec var(--p,0%),rgba(255,255,255,.26) var(--p,0%))}
.bs-v-c input::-webkit-slider-thumb{-webkit-appearance:none;width:5px;height:15px;margin-top:-5px;border:0;border-radius:3px;background:#fff}
.bs-v-c input::-moz-range-track{height:5px;border-radius:5px;background:rgba(255,255,255,.26)} .bs-v-c input::-moz-range-progress{height:5px;border-radius:5px;background:#f5f2ec}
.bs-v-c input::-moz-range-thumb{width:5px;height:15px;border:0;border-radius:3px;background:#fff}
.bs-v-c input:focus-visible{outline:2px solid #fff;outline-offset:1px;border-radius:4px}
.bs-v-r{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;height:40px}
.bs-v-r>div:last-child{display:flex;justify-content:flex-end;gap:2px}
.bs-v-r button{display:grid;place-items:center;width:36px;height:36px;border:0;border-radius:9px;background:none;color:#fff;cursor:pointer} .bs-v-r button:hover{background:rgba(255,255,255,.14)} .bs-v-r svg{width:20px;height:20px}
.bs-v-t{font-size:14px;font-variant-numeric:tabular-nums} .bs-v-t i{font-style:normal;color:rgba(255,255,255,.6)}
.bs-v-err{position:absolute;inset:0;display:grid;place-items:center;padding:20px;font-size:14px;text-align:center;color:rgba(255,255,255,.75);background:#111} .bs-v-err[hidden]{display:none}
.bs-v-b{padding:22px 12px 12px}
.bs-v-l{display:flex;align-items:center;justify-content:space-between;gap:16px}
.bs-v-l>b{min-width:0;font-size:19px;font-weight:600;letter-spacing:-.01em;line-height:1.3;color:#f4f4f5}
.bs-v-l+.bs-v-l{margin-top:12px}
.bs-v-ch{display:flex;align-items:center;gap:12px;min-width:0} .bs-v-ch img{width:37px;height:37px;flex:none;border-radius:50%;object-fit:cover}
.bs-v-ch span{min-width:0} .bs-v-ch strong,.bs-v-ch small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap} .bs-v-ch strong{font-weight:500;font-size:14.5px;color:#f4f4f5} .bs-v-ch small{margin-top:1px;font-size:13px;color:rgba(255,255,255,.45)}
.bs-v-kept{margin:10px 0 0;font-size:12.5px;color:rgba(255,255,255,.5)}.bs-v-kept.is-edit{margin-top:3px}.bs-v-kept:empty{display:none}
.bs-ep-yt{position:absolute;left:10px;bottom:10px;display:inline-flex;align-items:center;gap:6px;max-width:calc(100% - 20px);padding:3px 9px;border-radius:99px;background:rgba(13,13,12,.78);font-style:normal;font-size:11px;color:rgba(255,255,255,.72);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bs-ep-yt.is-bad{color:#f3b4ae}
.bs-rv{margin-top:14px;padding:14px;border:1px solid rgba(255,255,255,.12);border-radius:14px;background:rgba(255,255,255,.03);display:flex;flex-direction:column;gap:8px}
.bs-rv-h{display:flex;flex-direction:column;gap:2px}.bs-rv-h b{font-size:14px}.bs-rv-h small{color:rgba(255,255,255,.55);font-size:12.5px}
.bs-rv-l{font-size:12px;color:rgba(255,255,255,.55)}
.bs-rv-t{position:relative;width:min(320px,100%);aspect-ratio:16/9;border-radius:10px;overflow:hidden;background:#111;display:grid;place-items:center;color:rgba(255,255,255,.5);font-size:12px;text-align:center;padding:0}
.bs-rv-t img{width:100%;height:100%;object-fit:cover}
.bs-rv-wait{position:absolute;inset:0;display:grid;place-items:center;padding:12px;background:rgba(0,0,0,.6);color:#fff;font-style:normal;font-size:12.5px}
.bs-rv-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.bs-rv-row .bs-qin{flex:1;min-width:200px}
.bs-rv-own{cursor:pointer}.bs-rv-own.is-off{opacity:.45;pointer-events:none}
.bs-rv-msg{margin:0;font-size:12.5px;color:rgba(255,255,255,.7)}.bs-rv-msg.is-bad{color:#ff8a8a}
.bs-rv-f{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}
.bs-ep-yt.is-ask{background:#fff;color:#111}
.bs-sr-line.is-ask{color:#fff}.bs-sr-line.is-ask .bs-qmore{margin-left:4px}
.bs-wz-approve{gap:6px}.bs-wz-approve small{font-size:12px;color:var(--bs-dim,#a1a1aa)}.bs-wz-approve .bs-yt-note{margin:0;font-size:12px;color:var(--bs-dim,#a1a1aa)}
.bs-v-yt{margin:8px 0 0;font-size:12.5px;line-height:1.5;color:rgba(255,255,255,.5)} .bs-v-yt:empty{display:none}
.bs-v-yt a,.bs-v-yt button{border:0;background:none;padding:0;color:rgba(255,255,255,.72);font:inherit;text-decoration:underline;text-underline-offset:3px;cursor:pointer} .bs-v-yt a:hover,.bs-v-yt button:hover{color:#fff}
.bs-v-yt .is-bad{color:#f3b4ae}
.bs-yt h2{font-family:Lora,Georgia,serif;font-weight:500}
.bs-yt-sub,.bs-yt-note{margin:0;font-size:12.5px;line-height:1.5;color:rgba(255,255,255,.5)}
.bs-yt-accts{display:flex;flex-direction:column;gap:6px}
.bs-yt-acct{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:10px;border:1px solid rgba(255,255,255,.1);background:#222223;color:#f4f4f5;font:inherit;font-size:13.5px;text-align:left;cursor:pointer}
.bs-yt-acct.is-on{border-color:rgba(255,255,255,.55)} .bs-yt-acct img{width:24px;height:24px;border-radius:50%} .bs-yt-acct span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap} .bs-yt-acct em{font-style:normal;font-size:11.5px;color:#f3b4ae}
.bs-yt-modes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.bs-yt-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:13px;color:rgba(255,255,255,.6)} .bs-yt-row .bs-qin{height:36px}
.bs-yt-msg{margin:4px 0 0;font-size:12.5px;color:rgba(255,255,255,.6)} .bs-yt-msg.is-bad{color:#f3b4ae} .bs-yt-msg:empty{display:none}
@media (max-width:640px){.bs-yt-modes{grid-template-columns:1fr}}
.bs-v-a{display:flex;flex:none;gap:24px}
.bs-v-a button{display:inline-flex;align-items:center;gap:8px;padding:6px 0;border:0;background:none;color:rgba(255,255,255,.6);font:inherit;font-size:14.5px;font-weight:500;cursor:pointer} .bs-v-a button:hover{color:#fff} .bs-v-a button:disabled{opacity:.55;cursor:default} .bs-v-a svg{width:16px;height:16px}
.bs-v-new{display:inline-flex;align-items:center;gap:9px;flex:none;height:33px;padding:0 13px;border:0;border-radius:9px;background:#f5f2ec;color:#0d0d0c;font:inherit;font-size:14px;font-weight:500;cursor:pointer} .bs-v-new:hover{background:#fff} .bs-v-new svg{width:15px;height:15px}
.bs-v :is(.bs-v-x,.bs-v-new,.bs-v-a button,.bs-v-r button):focus-visible{outline:2px solid #fff;outline-offset:2px}
.bs-v-s:fullscreen{border-radius:0;aspect-ratio:auto}
@media (max-width:640px){.bs-v{min-width:0;width:100%}html body .bs :is(.bs-v,.bs-crew) h2{font-size:16px!important}.bs-v-b{padding:16px 6px 8px}.bs-v-l{flex-wrap:wrap;gap:12px}.bs-v-l>b{font-size:16px;flex:1 1 100%}.bs-v-a{flex:1 1 100%;gap:18px;flex-wrap:wrap}}
.bs-quick{width:min(500px,100%);box-sizing:border-box;display:flex;flex-direction:column;gap:8px;padding:22px;border-radius:18px;background:#1b1b1c;border:1px solid rgba(255,255,255,.12)}
.bs-quick h2{margin:0 0 6px;font:500 20px/1.2 Inter,system-ui,sans-serif;color:#f4f4f5}
.bs-quick small{margin-top:6px;font-size:12px;color:rgba(255,255,255,.5)}
.bs-qin{height:42px;padding:0 12px;border-radius:10px;border:1px solid rgba(255,255,255,.1);background:#252526;color:#f4f4f5;font:inherit;font-size:14px;outline:none} .bs-qin:focus{border-color:rgba(255,255,255,.4)}
.bs-qbanner,.bs-qava{position:relative;display:grid;place-items:center;border-radius:10px;background:#252526 center/cover;border:1px solid rgba(255,255,255,.08);cursor:pointer;overflow:hidden}
.bs-qbanner{height:74px} .bs-qava{width:86px;height:86px}
.bs-qbanner span,.bs-qava span{padding:3px 9px;border-radius:99px;background:rgba(13,13,12,.72);font-size:11.5px;color:#f4f4f5}
.bs-qbanner input,.bs-qava input{position:absolute;inset:0;opacity:0;cursor:pointer}
.bs-qbanner:hover,.bs-qava:hover,.bs-qbanner:focus-within,.bs-qava:focus-within{border-color:rgba(255,255,255,.35)}
.bs-quick-f{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:14px}
.bs-quick.bs-qedit{width:min(600px,100%)}
.bs-player > .bs-quick,.bs-player > .bs-player-in{max-height:calc(100dvh - var(--app-chrome-h,64px) - 28px);overflow-y:auto;overscroll-behavior:contain}
.bs-qedit .bs-btn.is-danger{color:#ff8a8a}
.bs-qmore{border:0;background:none;padding:0;color:rgba(255,255,255,.55);font:inherit;font-size:12.5px;text-decoration:underline;text-underline-offset:3px;cursor:pointer} .bs-qmore:hover{color:#fff}
.bs-ep-row{display:flex;align-items:baseline;justify-content:space-between;gap:10px;padding:2px 8px 0;min-width:0}
.bs-ep-row strong{padding:0!important;min-width:0} .bs-ep-row small{flex:none;padding:0!important}
.bs-mine .bs-ep-pic{aspect-ratio:16/9}
.bs-mine .bs-ep-pic .bs-ep-ava{width:46px;height:46px}
.bs.bs-chan{max-width:1500px;padding-left:clamp(4px,2.6vw,48px);padding-right:clamp(4px,2.6vw,48px)}
.bs-chan .bs-eps{max-width:none;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}
.bs-chan .bs-ep{border-radius:18px;padding-bottom:13px}
.bs-chan .bs-ep-pic{border-radius:14px;aspect-ratio:16/9}
.bs-chan .bs-ep strong{font-size:15.5px} .bs-chan .bs-ep small{font-size:13px}
.bs-chan .bs-ep.is-new .bs-ep-pic{flex:1;aspect-ratio:auto;min-height:120px;border:1px solid rgba(255,255,255,.16)}
.bs-chan .bs-ep-plus{width:58px;height:58px} .bs-chan .bs-ep-plus svg{width:22px;height:22px}
.bs-mine .bs-ep-pic.is-ban{aspect-ratio:2.2;margin-bottom:28px;overflow:visible;background:none}
.bs-mine .bs-ep-pic.is-ban>img:first-child{border-radius:14px;object-position:70% 50%;background:#1f1e1c;transition:opacity .25s}
.bs-mine .bs-ep-pic .bs-ep-ava{inset:auto auto -20px 8px;width:82px;height:82px;border-width:3px}
@media (max-width:1100px){.bs-chan .bs-eps{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:760px){.bs-chan .bs-eps{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.bs-mine .bs-ep-pic .bs-ep-ava{width:56px;height:56px;bottom:-16px}.bs-mine .bs-ep-row{flex-direction:column;gap:2px}.bs-mine .bs-ep-row strong{max-width:100%}.bs-chan .bs-ep strong{font-size:14px}.bs-chan .bs-ep small{font-size:12px}}
.bs-prog{width:min(560px,100%);max-height:calc(100dvh - var(--app-chrome-h,64px) - 28px);overflow-y:auto}
.bs-prog-pic{aspect-ratio:16/9;background:#232325} .bs-prog-pic:empty{display:none} .bs-prog-pic img{display:block;width:100%;height:100%;object-fit:cover}
.bs-prog-b{padding:20px 22px 22px} .bs-prog-b small{display:block;font-size:13px;color:rgba(255,255,255,.5);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
html body .bs .bs-prog h2{margin:6px 0 14px;font-size:26px!important;color:#f4f4f5}
.bs-pbar{height:5px;border-radius:5px;background:rgba(255,255,255,.12);overflow:hidden} .bs-pbar i{display:block;height:100%;border-radius:5px;background:#f4f4f5;transition:width .4s}
.bs-ptext{margin:10px 0 0;font-size:14px;line-height:1.5;color:rgba(255,255,255,.65);overflow-wrap:anywhere} .bs-ptext b{font-weight:500;color:#f4f4f5}
.bs-psteps{display:grid;grid-template-columns:1fr 1fr;gap:9px 16px;margin:18px 0 0;padding:0;list-style:none;font-size:13.5px;color:rgba(255,255,255,.4)}
.bs-psteps li{display:flex;align-items:center;gap:9px} .bs-psteps i{display:grid;place-items:center;width:18px;height:18px;flex:none;border-radius:50%;border:1.5px solid rgba(255,255,255,.2);font-style:normal;font-size:10px}
.bs-psteps .is-done{color:rgba(255,255,255,.7)} .bs-psteps .is-done i{border-color:transparent;background:rgba(255,255,255,.16);color:#f4f4f5}
.bs-psteps .is-now{color:#f4f4f5} .bs-psteps .is-now i{border-color:#f4f4f5;border-top-color:transparent;animation:bsSpin .9s linear infinite}
.bs-prog-f{display:flex;gap:8px;margin-top:20px} .bs-prog-f .is-primary{flex:1;justify-content:center}
@media (prefers-reduced-motion:reduce){.bs-psteps .is-now i{animation:none}}
.bs-ep-tag.is-crew{gap:6px;padding:3px 10px 3px 5px} .bs-ep-tag .ag-blob{width:18px;height:18px;animation:bsHop .9s ease-in-out infinite}
.bs-pk{width:min(760px,100%);max-height:calc(100dvh - var(--app-chrome-h,64px) - 28px);gap:0}
.bs-pk-sub{margin:4px 0 16px;font-size:13.5px;color:rgba(255,255,255,.55)}
.bs-pk-list{flex:1 1 auto;min-height:0;margin:0 -8px;padding:2px 8px;overflow-y:auto;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.2) transparent}
.bs-pk-styles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.bs-pk-s{position:relative;display:block;padding:5px;border:2px solid transparent;border-radius:14px;background:#252526;color:#f4f4f5;font:inherit;text-align:left;cursor:pointer;min-width:0}
.bs-pk-s img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:9px;background:#1f1f20} .bs-pk-s span{display:block;padding:8px 6px 5px;font-size:13.5px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bs-pk-voices{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.bs-pk-voices.is-one{grid-template-columns:minmax(0,1fr)} .is-one .bs-pk-n{padding:6px 4px} .bs-quick .is-one .bs-pk-n small{white-space:normal}
.bs-pk-v{display:flex;align-items:center;gap:11px;padding:9px 12px 9px 10px;border:2px solid transparent;border-radius:13px;background:#252526;min-width:0}
.bs-pk-play{display:grid;place-items:center;width:36px;height:36px;flex:none;border:0;border-radius:50%;background:#f5f2ec;color:#0d0d0c;cursor:pointer} .bs-pk-play:hover{background:#fff} .bs-pk-play svg{width:16px;height:16px}
.bs-pk-n{flex:1;min-width:0;padding:3px 0;border:0;background:none;color:#f4f4f5;font:inherit;text-align:left;cursor:pointer} .bs-pk-n b,.bs-quick .bs-pk-n small{display:block;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap} .bs-pk-n b{font-size:14px;font-weight:500} .bs-quick .bs-pk-n small{margin-top:2px;font-size:12.5px;color:rgba(255,255,255,.5)} .bs-pk-n small::first-letter{text-transform:uppercase}
:is(.bs-pk-s,.bs-pk-v):hover{border-color:rgba(255,255,255,.18)} :is(.bs-pk-s,.bs-pk-v).is-on{border-color:#f5f2ec}
:is(.bs-pk-s,.bs-pk-v) em{display:none;place-items:center;width:22px;height:22px;flex:none;border-radius:7px;background:#f5f2ec;color:#0d0d0c;font-style:normal;font-size:12px;font-weight:700} :is(.bs-pk-s,.bs-pk-v).is-on em{display:grid} .bs-pk-s em{position:absolute;top:12px;right:12px}
.bs-pk :is(.bs-pk-s,.bs-pk-play,.bs-pk-n):focus-visible{outline:2px solid #fff;outline-offset:2px}
.bs-pk-msg{display:grid;place-items:center;gap:12px;min-height:220px;text-align:center} .bs-pk-msg p{margin:0;font-size:14px;color:rgba(255,255,255,.6)}
.bs-pk-f{display:flex;flex:none;justify-content:flex-end;gap:8px;margin-top:16px} .bs-pk-f .is-primary:disabled{opacity:.4;cursor:default}
@media (max-width:640px){.bs-pk{padding:18px}.bs-pk-styles{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.bs-pk-voices{grid-template-columns:minmax(0,1fr)}}
/* The crew at work */
.bs-cw-stage.is-mini{position:absolute;inset:0;aspect-ratio:auto;border-radius:inherit;text-align:left}
.is-mini .bs-cw-page p{font-size:13px;line-height:1.55} .is-mini .bs-cw-page small{font-size:10.5px;margin-bottom:7px}
.is-mini .bs-cw-k{font-size:13.5px} .is-mini .bs-cw-wave{gap:3px}
.is-mini .bs-cw-brief .ag-blob{width:52px;height:52px} .is-mini .bs-cw-brief p{font-size:14px;margin-top:4px} .is-mini .bs-cw-brief small{font-size:12px}
.is-mini .bs-cw-count{left:auto;right:10px;top:10px;font-size:11.5px;padding:4px 9px} .is-mini .bs-cw-strip{left:8px;right:8px;bottom:8px;gap:4px} .is-mini .bs-cw-strip img{width:15%;border-radius:4px}
.is-mini .bs-cw-tl{left:8px;right:8px;bottom:8px;padding:5px} .is-mini .bs-cw-tl div{height:11px}
.bs-ep-pic .bs-cw-stage img{position:absolute}
.bs-ep-pic .bs-cw-strip img,.bs-ep-pic .bs-cw-thumb img{position:relative;inset:auto;height:auto}
.bs-ep-pic .bs-cw-strip img{width:15%} .bs-ep-pic .bs-cw-thumb img{width:62%}
.bs-ep-pic .bs-ep-tag{z-index:2}
.bs-crew{width:min(660px,100%);padding:9px;border-radius:20px;background:#1b1b1c}
.bs-cw-stage{position:relative;aspect-ratio:16/9;border-radius:14px;overflow:hidden;background:#111112;color:#f4f4f5}
.bs-cw-stage>*{animation:bsFade .5s both}
.bs-cw-b{padding:18px 12px 8px}
.bs-cw-top{display:flex;align-items:baseline;justify-content:space-between;margin-bottom:10px} .bs-cw-top b{font-size:17px;font-weight:600;color:#f4f4f5} .bs-cw-top span{font-size:14px;font-variant-numeric:tabular-nums;color:rgba(255,255,255,.6)}
.bs-crew .bs-pbar i{background:#f5f2ec}
.bs-cw-crew{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));margin:22px 0 0;padding:0;list-style:none}
.bs-cw-crew li{position:relative;display:flex;flex-direction:column;align-items:center;gap:7px;min-width:0}
.bs-cw-crew li+li::before{content:"";position:absolute;right:calc(50% + 30px);left:calc(-50% + 30px);top:25px;height:2px;border-radius:2px;background:rgba(255,255,255,.1);transition:background .4s}
.bs-cw-crew li[data-state=done]+li::before{background:rgba(245,242,236,.55)}
.bs-cw-crew li>span{position:relative;display:grid;place-items:center;width:52px;height:52px;border-radius:50%;background:#252526;border:1.5px solid transparent;transition:border-color .3s,background .3s}
.bs-cw-crew .ag-blob{width:34px;height:34px;opacity:.38;transition:opacity .4s}
.bs-cw-crew li[data-state=idle] .ag-blob .eyes{animation:none}
.bs-cw-crew li[data-state=done] .ag-blob{opacity:1}
.bs-cw-crew li[data-state=working]>span{border-color:rgba(245,242,236,.7);background:#2c2c2e;animation:bsGlow 1.8s ease-in-out infinite}
.bs-cw-crew li[data-state=working] .ag-blob{opacity:1;animation:bsHop .9s ease-in-out infinite}
.bs-cw-crew em{position:absolute;right:-3px;bottom:-3px;display:grid;place-items:center;width:18px;height:18px;border-radius:50%;background:#f5f2ec;color:#0d0d0c;font-style:normal;font-size:10px;font-weight:700;transform:scale(0);transition:transform .35s cubic-bezier(.3,1.6,.5,1)}
.bs-cw-crew li[data-state=done] em{transform:scale(1)}
.bs-cw-crew small{font-size:12px;color:rgba(255,255,255,.4);transition:color .3s;white-space:nowrap} .bs-cw-crew li[data-state=working] small{color:#f4f4f5} .bs-cw-crew li[data-state=done] small{color:rgba(255,255,255,.65)}
.bs-cw-say{position:relative;display:flex;gap:8px;margin:16px 0 0;padding:11px 14px;border-radius:12px;background:#252526;font-size:14px;line-height:1.45;color:rgba(255,255,255,.72);overflow-wrap:anywhere}
.bs-cw-say::before{content:"";position:absolute;top:-7px;left:calc((var(--i,0) + .5) * 100% / 6 - 8px);width:16px;height:16px;border-radius:3px;background:#252526;transform:rotate(45deg);transition:left .5s cubic-bezier(.3,1.2,.5,1)}
.bs-cw-say b{flex:none;font-weight:600;color:#f4f4f5} .bs-cw-say span{min-width:0}
.bs-cw-note{margin:12px 0 0;text-align:center;font-size:12.5px;color:rgba(255,255,255,.4)}
.bs-cw-brief{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:20px;text-align:center}
.bs-cw-brief .ag-blob{width:72px;height:72px;animation:bsHop 1.1s ease-in-out infinite} .bs-cw-brief p{margin:8px 0 0;font-size:16px;font-weight:500} .bs-cw-brief small{max-width:30em;font-size:13.5px;color:rgba(255,255,255,.5)}
.bs-cw-page{position:absolute;inset:0;padding:7% 9%;overflow:hidden;-webkit-mask-image:linear-gradient(#000 72%,transparent);mask-image:linear-gradient(#000 72%,transparent)}
.bs-cw-page small{display:block;margin-bottom:10px;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:rgba(255,255,255,.4)}
.bs-cw-page p{margin:0;font-family:Lora,Georgia,serif;font-size:clamp(15px,2.6vw,19px);line-height:1.6;color:#f4f4f5} .bs-cw-page p.is-title{margin-bottom:16px}
.bs-cw-page p span{opacity:0;animation:bsWord .4s both;animation-delay:calc(var(--d) * 85ms)}
.bs-cw-page p b{display:inline-block;width:2px;height:1.05em;margin-left:3px;vertical-align:-.16em;background:#f5f2ec;animation:bsCaret .9s steps(1) infinite}
.bs-cw-lines{display:flex;flex-direction:column;gap:11px} .bs-cw-lines i{height:11px;border-radius:6px;background:linear-gradient(90deg,#222223 0%,#333335 50%,#222223 100%);background-size:200% 100%;animation:bsShine 1.4s linear infinite} .bs-cw-lines i:nth-child(2){width:86%} .bs-cw-lines i:nth-child(3){width:93%} .bs-cw-lines i:nth-child(4){width:58%}
.bs-cw-voice{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:9%;padding:0 8%}
.bs-cw-wave{display:flex;align-items:center;gap:4px;width:100%;height:42%}
.bs-cw-wave i{flex:1;height:var(--h);border-radius:4px;background:#f5f2ec;opacity:.9;transform-origin:center;animation:bsWave .9s ease-in-out infinite alternate;animation-delay:calc(var(--d) * -.11s)}
.bs-cw-k{margin:0;font-family:Lora,Georgia,serif;font-size:clamp(15px,2.6vw,20px);text-align:center;line-height:1.5}
.bs-cw-k span{color:rgba(255,255,255,.3);animation:bsSayK calc(var(--n) * .3s) linear infinite;animation-delay:calc(var(--d) * .3s)}
.bs-cw-imgs{position:absolute;inset:0} .bs-cw-imgs img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;animation:bsFade .9s both,bsKen 12s ease-out both}
.bs-cw-count{position:absolute;left:12px;top:12px;padding:5px 11px;border-radius:99px;background:rgba(13,13,12,.72);font-size:12.5px;font-weight:500;font-variant-numeric:tabular-nums;backdrop-filter:blur(6px)}
.bs-cw-strip{position:absolute;left:12px;right:12px;bottom:12px;display:flex;justify-content:flex-end;gap:6px}
.bs-cw-strip img{width:13%;aspect-ratio:16/9;object-fit:cover;border-radius:6px;border:1.5px solid rgba(255,255,255,.35);box-shadow:0 4px 14px rgba(0,0,0,.5)} .bs-cw-strip img.is-new{border-color:#f5f2ec;animation:bsPop .5s cubic-bezier(.3,1.6,.5,1) both}
.bs-cw-sketch{position:absolute;inset:0;display:grid;grid-template-columns:repeat(3,1fr);gap:10px;padding:8%}
.bs-cw-sketch i{border-radius:8px;border:1.5px dashed rgba(255,255,255,.2);animation:bsSketch 2.4s ease-in-out infinite;animation-delay:calc(var(--k,0) * .25s)} .bs-cw-sketch i:nth-child(2){--k:1} .bs-cw-sketch i:nth-child(3){--k:2} .bs-cw-sketch i:nth-child(4){--k:3} .bs-cw-sketch i:nth-child(5){--k:4} .bs-cw-sketch i:nth-child(6){--k:5}
.bs-cw-thumb{position:absolute;inset:0;display:grid;place-items:center}
.bs-cw-thumb img,.bs-cw-thumb div{position:relative;width:62%;aspect-ratio:16/9;object-fit:cover;border-radius:12px;box-shadow:0 18px 50px rgba(0,0,0,.7);transform:rotate(-2.5deg);animation:bsPop .6s cubic-bezier(.3,1.5,.5,1) both}
.bs-cw-thumb div{border:1.5px dashed rgba(255,255,255,.25);background:linear-gradient(110deg,transparent 35%,rgba(255,255,255,.08) 50%,transparent 65%) 0 0/250% 100%;animation:bsShine 1.6s linear infinite}
.bs-cw-cut{position:absolute;inset:0;background:#18181a} .bs-cw-cut img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;animation:bsCut 2.8s steps(1) infinite;animation-delay:calc(var(--d) * .7s)}
.bs-cw-tl{position:absolute;left:12px;right:12px;bottom:12px;padding:7px;border-radius:9px;background:rgba(13,13,12,.74);backdrop-filter:blur(6px)}
.bs-cw-tl div{display:flex;gap:3px;height:16px} .bs-cw-tl i{flex:1;border-radius:3px;background:rgba(245,242,236,.34)} .bs-cw-tl i:nth-child(3n){flex:1.7} .bs-cw-tl i:nth-child(4n){flex:.7}
.bs-cw-tl b{position:absolute;top:3px;bottom:3px;left:7px;width:2px;border-radius:2px;background:#fff;animation:bsHead 2.8s linear infinite}
@keyframes bsHop{0%,100%{transform:translateY(0) scale(1,1)}35%{transform:translateY(-16%) scale(.96,1.05)}70%{transform:translateY(0) scale(1.05,.94)}}
@keyframes bsGlow{50%{box-shadow:0 0 0 6px rgba(245,242,236,.1)}}
@keyframes bsFade{from{opacity:0}} @keyframes bsWord{from{opacity:0;transform:translateY(5px)}to{opacity:1}} @keyframes bsCaret{50%{opacity:0}}
@keyframes bsShine{to{background-position:-200% 0}} @keyframes bsWave{from{transform:scaleY(.3)}to{transform:scaleY(1)}}
@keyframes bsSayK{0%,10%{color:#fff}18%,100%{color:rgba(255,255,255,.3)}}
@keyframes bsKen{from{transform:scale(1.12)}to{transform:scale(1)}} @keyframes bsPop{from{transform:scale(.4);opacity:0}}
@keyframes bsSketch{0%,100%{border-color:rgba(255,255,255,.14);background:transparent}50%{border-color:rgba(245,242,236,.6);background:rgba(245,242,236,.06)}}
@keyframes bsCut{0%{opacity:1}25%{opacity:0}} @keyframes bsHead{to{left:calc(100% - 9px)}}
@media (max-width:560px){.bs-cw-crew li>span{width:42px;height:42px}.bs-cw-crew .ag-blob{width:27px;height:27px}.bs-cw-crew li+li::before{top:20px;right:calc(50% + 24px);left:calc(-50% + 24px)}.bs-cw-crew small{font-size:10.5px}.bs-cw-b{padding:16px 4px 6px}}
@media (prefers-reduced-motion:reduce){.bs-crew *,.bs-ep-tag .ag-blob{animation:none!important;transition:none!important}.bs-cw-page p span{opacity:1}.bs-cw-cut img:first-child{opacity:1}}
.bs-epf{width:min(480px,100%);max-height:calc(100dvh - var(--app-chrome-h,64px) - 28px);overflow-y:auto;gap:10px;box-sizing:border-box;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.2) transparent}
.bs-epf>*{flex:none}
.bs-epf-h{display:flex;align-items:center;justify-content:space-between} .bs-epf-h h2{margin:0}
.bs-epf-x{width:30px;height:30px;border:0;border-radius:50%;background:rgba(255,255,255,.08);color:#f4f4f5;font-size:18px;line-height:1;cursor:pointer} .bs-epf-x:hover{background:rgba(255,255,255,.16)}
.bs-etext{height:96px;padding:12px;resize:none;line-height:1.45}
.bs-eup{position:relative;display:grid;place-items:center;height:56px;border-radius:10px;background:#252526;border:1px dashed rgba(255,255,255,.14);color:rgba(255,255,255,.7);font-size:13px;cursor:pointer}
.bs-eup input{position:absolute;inset:0;opacity:0;cursor:pointer} .bs-eup:hover,.bs-eup:focus-within{border-color:rgba(255,255,255,.4)}
.bs-etopics{display:flex;flex-direction:column;gap:6px}
.bs-etopic{display:flex;align-items:center;gap:11px;padding:11px 12px;border:1px solid transparent;border-radius:10px;background:#252526;color:#f4f4f5;font:inherit;font-size:13.5px;line-height:1.35;text-align:left;cursor:pointer}
.bs-etopic i{width:16px;height:16px;flex:none;border-radius:5px;border:1.5px solid rgba(255,255,255,.25)}
.bs-etopic:hover{border-color:rgba(255,255,255,.2)} .bs-etopic.is-on{border-color:#f4f4f5} .bs-etopic.is-on i{background:#f4f4f5;border-color:#f4f4f5}
.bs-eskel{height:42px;border-radius:10px;background:#252526;animation:bsPulse 1.3s ease-in-out infinite}
.bs-enone:empty{display:none}
.bs-eregen:disabled{opacity:.6;cursor:default}
.bs-enone{margin:0;font-size:12.5px;color:rgba(255,255,255,.5)}
.bs-eregen{align-self:flex-end;text-decoration:none!important}
.bs-eset{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.bs-ewrap{position:relative;min-width:0}
.bs-etile{position:relative;display:flex;flex-direction:column;gap:3px;width:100%;padding:10px 36px 10px 12px;border:1px solid transparent;border-radius:10px;background:#252526;color:#f4f4f5;font:inherit;text-align:left;cursor:pointer}
.bs-etile span{font-size:11.5px;color:rgba(255,255,255,.5)} .bs-etile b{font-weight:500;font-size:14px}
.bs-etile svg{position:absolute;right:12px;top:50%;width:16px;height:16px;margin-top:-8px;color:rgba(255,255,255,.6);transition:transform .15s}
.bs-etile:hover,.bs-etile[aria-expanded=true]{border-color:rgba(255,255,255,.24)} .bs-etile[aria-expanded=true] svg{transform:rotate(180deg)}
.bs-epop{position:absolute;left:0;right:0;bottom:calc(100% + 6px);z-index:5;padding:6px;border-radius:12px;background:#2c2c2e;border:1px solid rgba(255,255,255,.14);box-shadow:0 14px 40px rgba(0,0,0,.55)}
.bs-epop[hidden]{display:none}
.bs-epop.is-len{left:auto;width:min(300px,calc(200% + 8px));padding:12px 14px}
.bs-epop h4{display:flex;justify-content:space-between;margin:0 0 6px;font-weight:400;font-size:12px;color:rgba(255,255,255,.55)} .bs-epop h4 b{font-weight:500;color:#f4f4f5}
.bs-erow{display:flex;align-items:center;gap:11px;width:100%;padding:8px 9px;border:0;border-radius:8px;background:none;color:#f4f4f5;font:inherit;text-align:left;cursor:pointer}
.bs-erow:hover{background:rgba(255,255,255,.06)} .bs-erow.is-on{background:rgba(255,255,255,.1)}
.bs-erow b{display:block;font-weight:500;font-size:13.5px} .bs-quick .bs-erow small{display:block;margin:1px 0 0;font-size:11.5px}
.bs-eshape{width:22px;height:13px;flex:none;border-radius:3px;border:1.5px solid rgba(255,255,255,.55)} .bs-eshape.is-tall{width:13px;height:22px;margin:0 4.5px}
.bs-epop input[type=range]{-webkit-appearance:none;appearance:none;display:block;width:100%;height:28px;margin:0;background:none;cursor:pointer;outline:none}
.bs-epop input[type=range]::-webkit-slider-runnable-track{height:4px;border-radius:4px;background:linear-gradient(90deg,#f4f4f5 var(--p,0%),rgba(255,255,255,.2) var(--p,0%))}
.bs-epop input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:18px;height:18px;margin-top:-7px;border:0;border-radius:50%;background:#fff;box-shadow:0 1px 5px rgba(0,0,0,.5)}
.bs-epop input[type=range]::-moz-range-track{height:4px;border-radius:4px;background:rgba(255,255,255,.2)} .bs-epop input[type=range]::-moz-range-progress{height:4px;border-radius:4px;background:#f4f4f5}
.bs-epop input[type=range]::-moz-range-thumb{width:18px;height:18px;border:0;border-radius:50%;background:#fff}
.bs-epop input[type=range]:focus-visible::-webkit-slider-thumb{outline:2px solid #fff;outline-offset:2px}
.bs-eends{display:flex;justify-content:space-between;font-size:11px;color:rgba(255,255,255,.45)} .bs-epop .bs-qmore{margin-top:10px}
.bs-etile:focus-visible,.bs-erow:focus-visible{outline:2px solid #fff;outline-offset:1px}
.bs-ego{height:46px;justify-content:center;border-radius:12px;font-size:14.5px;margin-top:6px}
.bs-etopic:focus-visible,.bs-epf-x:focus-visible{outline:2px solid #fff;outline-offset:2px}
@keyframes bsPulse{50%{opacity:.55}}
@keyframes bsSpin{to{transform:rotate(360deg)}}
@media (max-width:640px){.bs-chan-bg{left:-16px;right:-16px}.bs-chan-ava{width:68px;height:68px}.bs-eps{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}}
@media (prefers-reduced-motion:reduce){.bs-ep-tag b{animation:none}}
.bs-toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:#fff;color:#161616;font-size:.88rem;font-weight:500;padding:10px 18px;border-radius:999px;z-index:500;box-shadow:0 10px 30px rgba(0,0,0,.4)}
@media (max-width:1060px){.bs-edit{grid-template-columns:minmax(0,1fr)}.bs-preview{position:static;order:-1}.bs-top{grid-template-columns:minmax(0,1fr) auto}.bs-steps{grid-column:1/-1;grid-row:2;justify-self:start;overflow-x:auto;max-width:100%}}
@media (max-width:640px){.bs{padding:4px 0 28px}.bs-step{padding:0 10px 0 4px}.bs-step span{display:none}.bs-step.is-on span{display:inline}.bs-looks{grid-template-columns:repeat(2,minmax(0,1fr))}.bs-modes{grid-template-columns:minmax(0,1fr)}}
/* ── New look (Nov 2026): same type, sizes and blue accent as the Agents page ── */
.bs{--bs-ink:#ededec;--bs-mute:#8d8d8b;--bs-line:rgba(255,255,255,.08);--bs-card:#1a1a1b;max-width:1080px}
.bs h1{font:500 26px/1.2 Inter,system-ui,sans-serif;letter-spacing:-.015em}
.bs-sub{font-size:13.5px}
.bs-btn{height:34px;padding:0 14px;border-radius:9px;font-size:13px;font-weight:500}
.bs-btn.is-primary{background:var(--acc);border-color:var(--acc);color:var(--acc-ink);font-weight:500}
.bs-btn.is-primary:hover{background:var(--acc-hi);color:var(--acc-ink)}
.bs-card{border-radius:16px}
.bs-card.is-on{border-color:rgba(var(--glow),.6)}
.bs-badge{background:rgba(var(--glow),.14)!important;color:#ff9aa7!important}
.bs-rows{font-size:12.5px}
.bs-new{border-radius:16px}
.bs-name{font-size:16px}
.bs-steps{border-radius:10px;padding:3px}
.bs-step{height:30px;border-radius:7px;font-size:12.5px;padding:0 11px 0 5px}
.bs-step i{width:20px;height:20px;font-size:10.5px}
.bs-step.is-on{background:#3b3b3c;color:#ededec}
.bs-host{font-size:13px}
.bs-label{font-size:12px;letter-spacing:0;text-transform:none}
.bs-input,.bs-select{height:36px;border-radius:9px;font-size:13.5px;background:#141415;border-color:rgba(255,255,255,.1)}
.bs-chip{height:30px;padding:0 11px;border-radius:8px;font-size:12.5px}
.bs-chip.is-on{font-weight:500}
.bs-style,.bs-voice,.bs-look,.bs-mode{border-radius:11px}
.bs-style.is-on,.bs-voice.is-on,.bs-look.is-on,.bs-mode.is-on{border-color:var(--acc)!important}
.bs-play{background:var(--acc);color:var(--acc-ink);box-shadow:0 0 0 1px var(--acc)}
.bs-preview{border-radius:16px}
.bs-pv-rows span{letter-spacing:0;text-transform:none;font-size:11.5px}
.bs-note{font-size:12.5px}
.bs h2{font:500 20px/1.25 Inter,system-ui,sans-serif;letter-spacing:-.01em}
/* Channel list: compact cards, several per row */
.bs-head{margin:4px 0 18px;align-items:center}
.bs h1{font-size:22px}
.bs-sub{font-size:13px;max-width:560px}
.bs-list{grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px}
.bs-card{border-radius:12px;transition:border-color .15s}
.bs-card:hover{border-color:rgba(255,255,255,.16)}
.bs-card .bs-frame{aspect-ratio:16/9}
.bs-card-body{gap:8px;padding:10px 12px 12px}
.bs-card-top b{font-size:13.5px}
.bs-badge{font-size:10.5px;padding:2px 7px}
.bs-rows{gap:3px 10px;font-size:12px}
.bs-card-actions{gap:6px;margin-top:2px}
.bs-card-actions .bs-btn{height:28px;padding:0 10px;font-size:12.5px;border-radius:7px}
.bs-card-actions .bs-btn.is-danger{border-color:transparent;background:transparent;color:var(--bs-mute);margin-left:auto}
.bs-card-actions .bs-btn.is-danger:hover{color:#ff8a8a;background:rgba(255,80,80,.08)}
.bs-new{min-height:0;border-radius:12px;padding:28px 16px}

/* ── 2026 refresh: glass cards, bigger type, red glow actions ── */
.bs{--bs-line:rgba(255,255,255,.08);--bs-card:#141416;max-width:1120px}
.bs h1{font:550 34px/1.12 Inter,system-ui,sans-serif;letter-spacing:-.04em;color:#fff}
.bs-sub{font-size:15px;color:rgba(255,255,255,.55);max-width:600px}
.bs-head{margin:6px 0 26px}
.bs h2{font:550 22px/1.25 Inter,system-ui,sans-serif;letter-spacing:-.025em}
.bs-list{gap:16px;grid-template-columns:repeat(auto-fill,minmax(250px,1fr))}
.bs-card,.bs-new{border-radius:20px;overflow:hidden;background:linear-gradient(180deg,rgba(255,255,255,.05),rgba(255,255,255,.015));border:1px solid rgba(255,255,255,.08);box-shadow:0 24px 60px -30px rgba(0,0,0,.8),inset 0 1px 0 rgba(255,255,255,.05);transition:border-color .2s,transform .2s cubic-bezier(.16,1,.3,1)}
.bs-card:hover,.bs-new:hover{border-color:rgba(255,255,255,.16);transform:translateY(-2px)}
.bs-new{border-style:dashed;padding:34px 18px}
.bs-card.is-on{border-color:var(--acc);box-shadow:0 0 0 1px var(--acc),0 16px 40px -14px rgba(0,0,0,.45)}
.bs-card-body{padding:12px 14px 14px}
.bs-card-top b{font-size:15px;font-weight:550;letter-spacing:-.01em}
.bs-badge{border-radius:999px}
.bs-btn{height:38px;padding:0 16px;border-radius:12px;font-size:13.5px;font-weight:500;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);transition:background .15s,filter .15s}
.bs-btn:hover{background:rgba(255,255,255,.11)}
.bs-btn.is-primary{background:var(--acc);border:0;color:var(--acc-ink);font-weight:500;box-shadow:0 10px 28px -8px rgba(0,0,0,.7),inset 0 1px 0 rgba(255,255,255,.25)}
.bs-btn.is-primary:hover{background:var(--acc);filter:brightness(1.08);color:var(--acc-ink)}
.bs-card-actions .bs-btn{height:32px;border-radius:10px}
.bs-steps{border-radius:13px;padding:4px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.07)}
.bs-step{height:34px;border-radius:10px;font-size:13px}
.bs-step.is-on{background:rgba(255,255,255,.12);color:#fff;box-shadow:inset 0 1px 0 rgba(255,255,255,.08)}
.bs-label{font-size:13px;font-weight:500;color:rgba(255,255,255,.55)}
.bs-input,.bs-select{height:42px;border-radius:12px;font-size:14px;background:rgba(0,0,0,.25);border-color:rgba(255,255,255,.08)}
.bs-input:focus,.bs-select:focus{border-color:rgba(255,72,96,.5);box-shadow:0 0 0 4px rgba(var(--glow),.08);outline:none}
.bs-chip{height:34px;padding:0 14px;border-radius:999px;font-size:13px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08)}
.bs-chip.is-on{background:#fff;color:#111;border-color:#fff}
.bs-style,.bs-voice,.bs-look,.bs-mode{border-radius:16px}
.bs-preview{border-radius:22px}
.bs-note{font-size:13px;color:rgba(255,255,255,.45)}
/* Channels v2: cover cards */
.bs-v2 .bs-head{display:flex;align-items:flex-end;justify-content:space-between;gap:20px;flex-wrap:wrap}
.bs-v2 .bs-head .bs-btn svg{width:16px;height:16px;margin-right:6px}
.bs-v2 .bs-head .bs-btn{display:inline-flex;align-items:center}
.bs-grid2{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:18px}
.bs-cc{position:relative;display:flex;flex-direction:column;border-radius:24px;overflow:hidden;background:linear-gradient(180deg,rgba(255,255,255,.05),rgba(255,255,255,.015));border:1px solid rgba(255,255,255,.08);box-shadow:0 30px 70px -34px rgba(0,0,0,.9),inset 0 1px 0 rgba(255,255,255,.05);transition:transform .25s cubic-bezier(.16,1,.3,1),border-color .2s,box-shadow .2s}
.bs-cc:hover{transform:translateY(-3px);border-color:rgba(255,255,255,.16)}
.bs-cc.is-on{border-color:var(--acc);box-shadow:0 0 0 1px var(--acc),0 24px 60px -24px rgba(0,0,0,.55)}
.bs-cc-cover{position:relative;aspect-ratio:16/9;overflow:hidden;background:#111}
.bs-cc-cover img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .5s cubic-bezier(.16,1,.3,1)}
.bs-cc:hover .bs-cc-cover img{transform:scale(1.04)}
.bs-cc-cover::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,0) 45%,rgba(14,14,16,.95))}
.bs-cc-live{position:absolute;top:12px;left:12px;z-index:1;display:inline-flex;align-items:center;gap:7px;height:28px;padding:0 11px;border-radius:999px;background:rgba(0,0,0,.55);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,.14);color:#fff;font:500 12px Inter,system-ui,sans-serif}
.bs-cc-live i{width:7px;height:7px;border-radius:50%;background:var(--acc);box-shadow:0 0 10px var(--acc);color:var(--acc-ink)}
.bs-cc-body{display:flex;flex-direction:column;gap:16px;padding:0 18px 18px;margin-top:-26px;position:relative;z-index:1}
.bs-cc-id{display:flex;align-items:center;gap:12px;min-width:0}
.bs-cc-ava{flex:none;display:grid;place-items:center;width:46px;height:46px;border-radius:14px;background:radial-gradient(circle at 30% 25%,hsl(var(--h) 100% 80%),hsl(var(--h) 80% 52%) 45%,hsl(var(--h) 75% 30%));color:#fff;font:600 18px Inter,system-ui,sans-serif;box-shadow:0 0 0 3px #141416,0 10px 24px -8px hsl(var(--h) 80% 50% / .7)}
.bs-cc-id>div{display:flex;flex-direction:column;gap:2px;min-width:0}
.bs-cc-id b{font:550 18px/1.2 Inter,system-ui,sans-serif;letter-spacing:-.02em;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bs-cc-id small{font-size:13px;color:rgba(255,255,255,.5);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bs-cc-tags{display:flex;flex-wrap:wrap;gap:6px}
.bs-cc-tags span{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:999px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.06);color:rgba(255,255,255,.78);font:500 12px Inter,system-ui,sans-serif;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bs-cc-tags svg{flex:none;width:13px;height:13px;color:rgba(255,255,255,.5)}
.bs-cc-actions{display:flex;align-items:center;gap:8px}
.bs-cc-actions .bs-btn.is-primary{flex:1;height:40px}
.bs-cc-using{flex:1;font-size:13px;color:#ff8a9a;font-weight:500}
.bs-cc-ico{flex:none;display:grid;place-items:center;width:40px;height:40px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.05);color:rgba(255,255,255,.75);cursor:pointer;transition:background .15s,color .15s,border-color .15s}
.bs-cc-ico svg{width:16px;height:16px}
.bs-cc-ico:hover{background:rgba(255,255,255,.11);color:#fff}
.bs-cc-ico.is-danger:hover{background:rgba(255,60,80,.12);border-color:rgba(255,60,80,.35);color:#ff8a9a}
.bs-cc-new{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;min-height:300px;border-radius:24px;border:1.5px dashed rgba(255,255,255,.14);background:rgba(255,255,255,.015);color:#fff;font:inherit;cursor:pointer;transition:background .2s,border-color .2s}
.bs-cc-new:hover{background:rgba(var(--glow),.05);border-color:rgba(var(--glow),.45)}
.bs-cc-new span{display:grid;place-items:center;width:52px;height:52px;border-radius:16px;background:rgba(255,255,255,.06);margin-bottom:6px}
.bs-cc-new span svg{width:22px;height:22px}
.bs-cc-new b{font:550 16px Inter,system-ui,sans-serif}
.bs-cc-new small{font-size:13px;color:rgba(255,255,255,.45)}
.bs-empty2{display:flex;flex-direction:column;align-items:center;text-align:center;gap:14px;padding:64px 24px;border-radius:28px;background:radial-gradient(60% 80% at 50% 0%,rgba(var(--glow),.1),rgba(var(--glow),0) 70%),linear-gradient(180deg,rgba(255,255,255,.04),rgba(255,255,255,.01));border:1px solid rgba(255,255,255,.08)}
.bs-empty2 .bs-crew{display:flex;gap:8px;margin-bottom:6px}
.bs-empty2 .bs-crew .ag-blob,.bs-empty2 .bs-crew svg{width:44px;height:44px}
.bs-empty2 h2{margin:0;font:550 28px/1.15 Inter,system-ui,sans-serif;letter-spacing:-.03em;color:#fff}
.bs-empty2 p{margin:0;max-width:460px;font-size:15px;color:rgba(255,255,255,.55)}
.bs-btn.bs-btn-lg{height:46px;padding:0 24px;border-radius:14px;font-size:15px;margin-top:8px}
/* Channels v3: calmer cards. Covers are cropped past the white frame in the style images, so no strip shows on hover. */
.bs-grid2{grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:16px}
.bs-cc{border-radius:18px;background:#141416;border:1px solid rgba(255,255,255,.07);box-shadow:none;transition:border-color .2s}
.bs-cc:hover{transform:none;border-color:rgba(255,255,255,.15)}
.bs-cc.is-on{border-color:rgba(var(--glow),.7);box-shadow:0 0 0 1px rgba(var(--glow),.35)}
.bs-cc-cover{aspect-ratio:16/9;margin:6px 6px 0;border-radius:13px;background:#0e0e10}
.bs-cc-cover img{transform:scale(1.07);transition:none}
.bs-cc:hover .bs-cc-cover img{transform:scale(1.07)}
.bs-cc-cover::after{background:none}
.bs-cc-live{top:10px;left:10px;height:24px;padding:0 9px;font-size:11px;font-weight:500;background:rgba(0,0,0,.6)}
.bs-cc-body{margin-top:0;gap:12px;padding:14px 16px 16px}
.bs-cc-id{gap:10px}
.bs-cc-ava{width:34px;height:34px;border-radius:10px;font-size:14px;box-shadow:none}
.bs-cc-id b{font-size:15px;font-weight:500;letter-spacing:-.01em}
.bs-cc-id small{font-size:12px;color:rgba(255,255,255,.42)}
.bs-cc-tags{gap:5px}
.bs-cc-tags span{height:24px;padding:0 8px;font-size:11.5px;font-weight:400;color:rgba(255,255,255,.6);background:rgba(255,255,255,.04);border-color:rgba(255,255,255,.05)}
.bs-cc-tags svg{width:12px;height:12px;color:rgba(255,255,255,.4)}
.bs-cc-actions .bs-btn.is-primary{flex:1;height:34px;border-radius:10px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.05);box-shadow:none;color:#ececea;font-size:13px;font-weight:500}
.bs-cc-actions .bs-btn.is-primary:hover{background:rgba(255,255,255,.1);filter:none}
.bs-cc-using{font-size:12.5px;font-weight:400;color:rgba(255,138,154,.9)}
.bs-cc-ico{width:34px;height:34px;border-radius:10px}
.bs-cc-ico svg{width:14px;height:14px}
.bs-cc-new{min-height:0;border-radius:18px;border-width:1px;background:transparent}
.bs-cc-new span{width:42px;height:42px;border-radius:12px}
.bs-cc-new b{font-size:14px;font-weight:500}
.bs-cc-new small{font-size:12px}
.bs-v2 .bs-head .bs-btn.is-primary{height:36px;border-radius:10px;font-size:13px;box-shadow:none}
@media (max-width:640px){.bs h1{font-size:27px}.bs-sub{font-size:14px}}
`

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const PLAY = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>'
const PAUSE = '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>'

export function initBrandStudio({ root, mode = 'channels', getUser = null } = {}) {
  if (!root) return null
  // The Series page (/series): its list shows the account's daily series, and Create series is the channel steps
  // plus music, YouTube and schedule (SERIES_STEPS).
  const SERIES = mode === 'series'
  const STEPS = SERIES ? [...BRAND_STEPS, ...SERIES_STEPS] : BRAND_STEPS
  // A documentary is real archive footage (lib/documentary.js), so it skips the image style, as Create channel does.
  const steps = () => (draft && usesFootage(draft.visualStyle) ? STEPS.filter((x) => x.id !== 'style') : STEPS)
  let sdraft = null // Create series' own choices: { music, account, time, tz, topics, autoTopics, stopAfter }
  // A new channel or series has no look until a genre or style is picked: its preview waits instead of showing the
  // app's default style (Stickman cartoon), which nobody chose.
  let lookPicked = true
  let creating = false
  if (!document.getElementById('bs-style')) {
    const el = document.createElement('style')
    el.id = 'bs-style'
    el.textContent = CSS
    document.head.appendChild(el)
  }
  // The Series page's own look (lib/series-theme.js): red accent, SF Pro Display. Scoped to #series-root, after the
  // shared CSS, so the Channels page keeps its look.
  if (SERIES && !document.getElementById('bs-series-style')) {
    const el = document.createElement('style')
    el.id = 'bs-series-style'
    el.textContent = SERIES_CSS
    document.head.appendChild(el)
    // Headings in the landing page's serif (Lora).
    if (!document.querySelector('link[data-sr-font]')) {
      const l = document.createElement('link')
      l.rel = 'stylesheet'
      l.href = 'https://fonts.googleapis.com/css2?family=Lora:wght@400;500&family=Caveat:wght@600&display=swap'
      l.dataset.srFont = '1'
      document.head.appendChild(l)
    }
  }
  const FONTS = FACELESS_CAPTION_FONT_GROUPS.flatMap((g) => g.fonts.map((f) => ({ ...f, group: g.label })))
  // Load the caption fonts so the preview and the font menu show the real typefaces.
  try { ensureCaptionGoogleFonts() } catch (_) {}
  const api = () => window.agentsChat?.profiles || null
  const state = () => { try { return window.fvAgentsState?.() || null } catch (_) { return null } }
  const looks = () => { try { return window.fvCaptionLooks?.() || [] } catch (_) { return [] } }

  let view = 'list' // 'list' | 'channel' | 'edit'
  let chan = '' // the channel whose page is open
  let playing = null // the episode open in the pop-up: its video, or its progress while it is made
  let pick = null // the Style or Narrator box on a channel: { kind: 'style' | 'voice', id, state }
  let progKind = '' // what the open progress pop-up shows
  let progBusy = false // its button was pressed
  let quick = null // the small Edit channel box: { name, bannerUrl, avatarUrl }
  let yt = null // the YouTube uploads box: { s (settings being edited), msg, bad, busy }
  let ytData = null // the linked YouTube accounts and every channel's upload settings (GET /api/youtube/auto)
  const ytUp = {} // a server video's YouTube upload, by run id (GET /api/youtube/auto-status)
  const review = {} // Approve before posting, by run id: { title, note, busy: '' | 'thumb' | 'ok' | 'skip', msg, own }
  let ytUpAt = 0
  let ytUpT = 0
  let srData = null // daily series (GET /api/youtube/series): { available, series: { [channel]: … }, episodes: { [channel]: [...] } }
  let srAt = 0
  let sr = null // the Daily series box: { s (being edited), msg, bad, busy }
  let srCap = null // Create series at the plan's channel limit: { message, upgradeName } shown on the list
  let srWho = '' // the account srData, ytData and the series wizard belong to
  /** The signed-in account, as the app's other per-account keys name it (lowercased email, else id). */
  const whoKey = () => { let u = null; try { u = getUser?.() } catch (_) {} ; return String(u?.email || u?.id || '').toLowerCase() }
  /** Another account signed in on this page: forget the last one's series, YouTube state and unfinished wizard. */
  /** How many series this account had last time, so the page loads in the right layout (-1: never loaded here). */
  const srCountKey = () => 'tubeops_series_count:' + (whoKey() || 'guest')
  const lastSeriesCount = () => { try { const v = localStorage.getItem(srCountKey()); return v == null ? -1 : Number(v) || 0 } catch (_) { return -1 } }
  function forgetOtherAccount() {
    const who = whoKey()
    if (!who || who === srWho) return
    if (srWho) {
      srData = null; srAt = 0; ytData = null; sr = null; srCap = null
      if (SERIES && view === 'edit') { draft = null; sdraft = null; view = 'list' }
    }
    srWho = who
  }
  /** A channel's episodes: this browser's, plus the daily series' episodes made on the server, newest first. */
  function chanEps(id) {
    let eps = []
    try { eps = [...(window.agentsChat?.episodes?.(id) || [])] } catch (_) {}
    const have = new Set(eps.map((e) => (/^run-/.test(String(e?.editId || '')) ? String(e.editId).slice(4) : '')).filter(Boolean))
    const web = (u) => (/^https?:/.test(String(u || '')) ? String(u) : '')
    for (const r of srData?.episodes?.[id] || []) {
      if (!r?.runId || have.has(r.runId) || r.status === 'cancelled') continue
      eps.push({
        id: 's-' + r.runId, live: false, series: true, title: r.title || r.topic || 'Episode', thumb: web(r.thumbUrl), video: web(r.videoUrl),
        generating: false, seriesMaking: r.status === 'running', seriesFailed: r.status === 'error',
        editId: 'run-' + r.runId, canEdit: r.status === 'done' && Date.now() - (r.at || 0) < 7 * 864e5, editUntil: 0, at: r.at || 0,
      })
    }
    const live = eps.filter((e) => e.live)
    return [...live, ...eps.filter((e) => !e.live).sort((a, b) => (b.at || 0) - (a.at || 0))]
  }
  let asked = null // the last "Create episode" box, until its video has really started
  let ep = null // the "Episode's topic" box: { topic, topics, busy, aspect, durationId, script, scriptName }
  let nameBusy = false
  let nameNote = ''
  // "Reference" and "Let agent choose" on the Channel step, as in the home start box (lib/channel-creator.js).
  let refOpen = false
  let refBusy = false
  let refErr = ''
  let refNote = '' // what was read from the reference channel
  let autoBusy = false
  let autoWhy = '' // why "Let agent choose" picked that idea: its niche's top videos
  const nicheLists = {} // genre → ranked ideas from /api/youtube/niches, best first
  const nicheNext = {} // genre → which ranked idea comes next
  let tab = 'style'
  let draft = null
  const visited = new Set()
  let audio = null
  let audioSrc = ''
  let hotTimer = 0
  let hot = 2

  function toast(text, ms = 2200) {
    const t = document.createElement('div')
    t.className = 'bs-toast'
    t.setAttribute('role', 'status')
    t.textContent = text
    document.body.appendChild(t)
    setTimeout(() => t.remove(), ms)
  }
  /** A narrator's colour, from its name (as Create channel colours it). */
  const voiceHue = (name = '') => { let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) % 360; return h }
  const voiceWave = (id) => { let h = voiceHue(id); return Array.from({ length: 34 }, (_, k) => { h = (h * 9301 + 49297) % 233280; return `<i style="height:${30 + (h % 70)}%;animation-delay:-${((k * 7) % 11) * 0.07}s"></i>` }).join('') }
  let vPlaying = '' // the narrator whose sample is playing
  /** Play a narrator's sample (again: pause), filling its wave as it goes, without redrawing the page. */
  function playVoice(src, id) {
    const mark = (playingId) => root.querySelectorAll('[data-bs-vplay]').forEach((b) => {
      const on = b.dataset.id === playingId
      b.innerHTML = on ? PAUSE : PLAY
      b.setAttribute('aria-label', (on ? 'Pause ' : 'Play ') + (b.closest('[data-bs-voice], .bs-mrow')?.querySelector('b')?.textContent || ''))
      root.querySelector(`[data-bs-vwave="${window.CSS.escape(b.dataset.id)}"]`)?.classList.toggle('is-playing', on)
    })
    if (audio && vPlaying === id && !audio.paused) { audio.pause(); vPlaying = ''; return mark('') }
    try { audio?.pause() } catch (_) {}
    root.querySelectorAll('[data-bs-vwave] i.on').forEach((b) => b.classList.remove('on'))
    audio = new Audio(src)
    audioSrc = src
    vPlaying = id
    audio.onended = () => { vPlaying = ''; mark('') }
    audio.ontimeupdate = () => {
      const bars = root.querySelectorAll(`[data-bs-vwave="${window.CSS.escape(id)}"] i`)
      if (!bars.length || !audio.duration) return
      const upto = Math.round((audio.currentTime / audio.duration) * bars.length)
      bars.forEach((b, k) => b.classList.toggle('on', k < upto))
    }
    audio.play().catch(() => { vPlaying = ''; mark('') })
    mark(id)
  }
  function play(src) {
    if (!src) return
    if (audio && audioSrc === src && !audio.paused) { audio.pause(); return }
    try { audio?.pause() } catch (_) {}
    audio = new Audio(src)
    audioSrc = src
    audio.play().catch(() => {})
  }

  /** Caption style of a profile: its own fine-tuned style, else its preset, else what renders now. */
  function capOf(p) {
    if (p?.captionStyle) return p.captionStyle
    const look = looks().find((l) => l.id === p?.captions)
    if (look) return styleFromLook(look, FONTS)
    try { const now = window.fvCaptionStyleNow?.(); if (now) return now } catch (_) {}
    return styleFromLook(looks()[0], FONTS)
  }
  function capName(p) {
    if (p?.captionStyle) return 'Custom · ' + captionSummary(p.captionStyle, FONTS)
    return looks().find((l) => l.id === p?.captions)?.name || 'Current style'
  }
  function capCss(c, px) {
    if (!c) return 'color:#fff'
    const size = Number(c.size) || 64
    const unit = (v) => px ? (v * px / size).toFixed(2) + 'px' : (v / 10.8).toFixed(3) + 'cqh'
    const parts = []
    if (c.stroke && Number(c.strokeWidth) > 0) {
      const w = unit(Number(c.strokeWidth))
      parts.push([[-1, -1], [1, -1], [-1, 1], [1, 1], [-1, 0], [1, 0], [0, -1], [0, 1]].map(([x, y]) => `calc(${x} * ${w}) calc(${y} * ${w}) 0 ${c.strokeColor || '#000'}`).join(','))
    }
    if (c.shadow || !(c.stroke && Number(c.strokeWidth) > 0)) parts.push('0 2px 8px rgba(0,0,0,.85), 0 0 2px #000')
    const f = FONTS.find((x) => x.css === c.font)
    return `font-family:${c.font};${f?.weight ? 'font-weight:' + f.weight + ';' : ''}font-size:${px ? px + 'px' : unit(size)};color:${c.color || '#fff'};text-shadow:${parts.join(',')};--hl:${c.highlight || '#fff'}`
  }
  const capLine = (h = hot) => SAMPLE.map((w, i) => i === h ? `<span class="hot">${esc(w)}</span>` : esc(w)).join(' ')
  const TILE_WORDS = ['Behind', 'the', 'attic', 'beams']
  /** A caption style's tile text: one word, or two stacked, with the spoken one marked (as Railway draws it). */
  function tileCapHtml(L, h = hot) {
    const fx = captionFx(L)
    const g = fx.group === 2 ? 2 : 1
    const at = h % TILE_WORDS.length
    const first = g === 2 ? at - (at % 2) : at
    const tx = (w) => (fx.lower ? w.toLowerCase() : fx.upper ? w.toUpperCase() : w)
    return TILE_WORDS.slice(first, first + g).map((w, j) => `<span${first + j === at ? ' class="is-on"' : ''}>${esc(tx(w))}</span>`).join(g === 2 ? '<br>' : ' ')
  }
  function tileCss(L, px = 0) {
    const s = styleFromLook({ font: L.font, size: L.size, base: L.color, hl: L.hl, stroke: L.stroke ? (L.strokeColor || '#000') : '', strokeW: L.strokeW, shadow: !!L.shadow }, FONTS)
    // On a video frame: Railway's own scale (karaokeAss: size × the frame's short side / 720), so the preview shows
    // the real size; cqmin is the short side of the frame, wide or tall.
    let css = px ? capCss(s, px) : capCss({ ...s, size: s.size * 1.5, strokeWidth: (Number(s.strokeWidth) || 0) * 1.5 }).replace(/cqh/g, 'cqmin')
    if (L.glow) css = css.replace(/text-shadow:[^;]*/, `text-shadow:0 0 ${px ? '10px' : '1.4cqmin'} ${L.glow},0 0 ${px ? '3px' : '.5cqmin'} ${L.glow}`)
    // Railway draws these bold, except the two thin faces (src/lib/karaokeAss.js).
    return `${css};font-weight:${L.font === 'Cinzel' || L.font === 'Silkscreen' ? 400 : 700};font-style:${L.italic ? 'italic' : 'normal'};--box:${L.box || L.hl}`
  }
  function voiceOf(p) {
    return (state()?.voices || []).find((v) => v.id === p?.voiceId) || null
  }
  function frameHtml(p, tall, { captions = true } = {}) {
    const style = visualStyleById(p?.visualStyle) || visualStyleById(DEFAULT_STYLE)
    const L = styledLook(p)
    const cap = L
      ? `<div class="bs-cap bs-ctile-cap${captionFx(L).mode === 'box' ? ' is-box' : ''}${captionFx(L).glowWord ? ' is-glow' : ''}" data-bs-cap data-bs-cstyle="${esc(p.captions)}" style="${tileCss(L)}">${tileCapHtml(L)}</div>`
      : `<div class="bs-cap" data-bs-cap style="${capCss(capOf(p))}">${capLine()}</div>`
    return `<div class="bs-frame${tall ? ' is-tall' : ''}"><img src="${esc(styleSample(style.id, p?.genre))}" alt="${esc(style.name)} sample" loading="lazy">${captions ? cap : ''}</div>`
  }
  /** The Channel step's preview: the landing hero's scene for the type, playing, with no captions over it. */
  function heroFrameHtml(p) {
    if (!HERO_TYPES.includes(p?.genre)) return frameHtml(p, false, { captions: false })
    const m = heroMedia(p.genre)
    return `<div class="bs-frame"><video class="bs-frame-vid" muted loop playsinline${reduceMotion() ? '' : ' autoplay'} preload="auto" poster="${esc(m.bg)}" src="${esc(m.bgVid)}" aria-hidden="true"></video></div>`
  }
  /** The Captions-step style a channel uses, unless it fine-tuned its own (More options). */
  const styledLook = (p) => (!p?.captionStyle && CAPTION_STYLES.includes(p?.captions) ? CAPTION_LOOKS[p.captions] : null)

  // ── list ──
  const CH_HUES = [352, 28, 44, 330, 272, 218, 186, 300, 12, 248]
  const chHue = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return CH_HUES[h % CH_HUES.length] }
  const ICO = {
    style: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="m3 16 5-5 4 4 3-3 6 6"/></svg>',
    voice: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2"/></svg>',
    cap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 12h4M13 12h4M7 15h6"/></svg>',
    len: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
    del: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="12" height="12" rx="2"/><path d="M15 10.500l6-3.500v10l-6-3.500"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
    next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    series: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9.5 4.5 2.5-4.5 2.5z"/><path d="M7 2.5h10"/></svg>',
    link: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1 1"/><path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1-1"/></svg>',
    spark: '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M12 2l1.9 5.6L19.5 9.5l-5.6 1.9L12 17l-1.9-5.6L4.5 9.5l5.6-1.9z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/></svg>',
  }
  function listHtml() {
    const a = api()
    const list = a?.list() || []
    const active = a?.activeId() || ''
    if (!list.length) {
      return `<div class="bs bs-v2">
        <div class="bs-crumb2"><button type="button" data-bs-home>‹ Home</button><span>/</span><b>My channels</b></div>
        <header class="bs-head"><div><h1>Channels</h1><p class="bs-sub">Each channel has its own art style, narrator, captions and video defaults. Pick one and every new video follows it.</p></div></header>
        <div class="bs-empty2">
          <span class="bs-crew">${['agent', 'voice', 'editor', 'manager'].map((id) => agentSvg(id)).join('')}</span>
          <h2>Set up your first channel</h2>
          <p>Pick a genre, an art style, a narrator and a caption look. Your agents use it for every video. It takes four quick steps.</p>
          <button type="button" class="bs-btn is-primary bs-btn-lg" data-bs-new>Set up a channel</button>
        </div>
      </div>`
    }
    const count = (id) => chanEps(id).length
    // The same grid as a channel's episodes: a "create" card first, then one card per channel.
    return `<div class="bs bs-chan bs-mine">
      <div class="bs-crumb2"><button type="button" data-bs-home>‹ Home</button><span>/</span><b>My channels</b></div>
      <h1>My channels</h1>
      <div class="bs-eps">
        <button type="button" class="bs-ep is-new" data-bs-new><span class="bs-ep-pic"><i class="bs-ep-plus">${ICO.plus}</i></span><strong>Create new channel</strong></button>
        ${list.map((p) => {
          const style = visualStyleById(p.visualStyle) || visualStyleById(DEFAULT_STYLE)
          const kind = genreById(p.genre)?.name || nicheById(p.niche)?.name || 'Channel'
          const n = count(p.id)
          // Every channel gets its own banner; it is made once in the background.
          if (!p.bannerUrl) { try { window.fvEnsureChannelBanner?.(p.id) } catch (_) {} }
          return `<button type="button" class="bs-ep${p.id === active ? ' is-on' : ''}" data-bs-open="${esc(p.id)}">
            <span class="bs-ep-pic is-ban"><img src="${esc(bannerSrc(p.bannerUrl) || styleSample(style.id, p?.genre))}" alt=""${bannerTrimAttr(p.bannerUrl)}><img class="bs-ep-ava" src="${esc(p.avatarUrl || styleSample(style.id, p?.genre))}" alt=""></span>
            <span class="bs-ep-row"><strong title="${esc(p.name)}">${esc(p.name)}</strong><small>${esc(kind)} · ${n} episode${n === 1 ? '' : 's'}</small></span></button>`
        }).join('')}
      </div>
    </div>`
  }

  // ── editor ──
  function stepBody(st) {
    const d = draft
    const step = steps().find((x) => x.id === tab) || STEPS.find((x) => x.id === tab)
    const host = `<div class="bs-host">${agentSvg(step.agent)}<span>${esc(step.line)}</span></div>`
    if (tab === 'genre') {
      const g = genreById(d.genre)
      return `<h2>${esc(step.title)}</h2>${host}
        <div class="bs-genres" role="radiogroup" aria-label="Genre">${HERO_TYPES.map((id) => genreById(id)).filter(Boolean).map((x) => { const m = heroMedia(x.id); return `<button type="button" class="bs-genre${d.genre === x.id ? ' is-on' : ''}" role="radio" aria-checked="${d.genre === x.id}" data-bs-genre="${esc(x.id)}"><video muted loop playsinline${reduceMotion() ? '' : ' autoplay'} preload="metadata" poster="${esc(m.tile)}" src="${esc(m.tileVid)}" aria-hidden="true"></video><span>${esc(x.name)}</span></button>` }).join('')}</div>
        <div class="bs-field"><div class="bs-label-row"><label class="bs-label" for="bs-about">What is the channel about?</label><span class="bs-about-tools"><button type="button" class="bs-chip${refOpen || refNote ? ' is-on' : ''}" data-bs-ref-open aria-expanded="${refOpen}">${ICO.link}Reference</button><button type="button" class="bs-chip" data-bs-auto${autoBusy ? ' disabled' : ''}>${ICO.spark}${autoBusy ? 'Choosing…' : 'Let agent choose'}</button></span></div><textarea class="bs-input bs-about" id="bs-about" data-bs-about rows="2" maxlength="300" placeholder="${esc(g?.placeholder || 'Channel about famous heists and scams')}">${esc(d.about || '')}</textarea>
          ${refOpen ? `<div class="bs-namerow"><label class="sr-only" for="bs-ref">YouTube channel link</label><input class="bs-input" id="bs-ref" data-bs-ref-in type="url" inputmode="url" placeholder="youtube.com/@channel you want to be like" autocomplete="off"><button type="button" class="bs-btn" data-bs-ref-go${refBusy ? ' disabled' : ''}>${refBusy ? 'Reading…' : 'Read channel'}</button></div>${refErr ? `<span class="bs-note is-bad">${esc(refErr)}</span>` : ''}` : ''}
          ${refNote ? `<span class="bs-note">${esc(refNote)} <button type="button" class="bs-qmore" data-bs-ref-clear>Remove reference</button></span>` : autoWhy ? `<span class="bs-note">${esc(autoWhy)}</span>` : ''}</div>
        <div class="bs-field"><label class="bs-label" for="bs-chname">Channel name</label><div class="bs-namerow"><input class="bs-input" id="bs-chname" data-bs-chname maxlength="40" value="${esc(d.name || '')}" placeholder="${SERIES ? 'Name your series, or press Suggest a name' : 'Name your channel'}" autocomplete="off"><button type="button" class="bs-btn" data-bs-suggest${nameBusy ? ' disabled' : ''}>${nameBusy ? 'Thinking…' : 'Suggest a name'}</button></div>${nameNote ? `<span class="bs-note">${esc(nameNote)}</span>` : ''}</div>
        ${g ? `<div class="bs-note">${g.id === 'documentary' ? 'Documentary uses real archive film and photos, so there is no image style to pick.' : `${esc(g.name)} puts its styles first on the next step and picks matching captions.`}</div>` : ''}`
    }
    if (tab === 'style') {
      const sug = genreById(d.genre)?.styles || []
      const ordered = [...sug.map((id) => visualStyleById(id)).filter(Boolean), ...VISUAL_STYLES.filter((x) => !sug.includes(x.id))].filter((x) => !usesFootage(x.id))
      return `<h2>${esc(step.title)}</h2>${host}
        <input class="bs-input" type="search" data-bs-style-q placeholder="Search ${VISUAL_STYLES.length} styles" aria-label="Search styles" autocomplete="off">
        <div class="bs-chips" role="group" aria-label="Style groups"><button type="button" class="bs-chip is-on" data-bs-group="">All</button>${STYLE_GROUPS.map((g) => `<button type="button" class="bs-chip" data-bs-group="${esc(g)}">${esc(g)}</button>`).join('')}</div>
        <div class="bs-styles" data-bs-styles>${ordered.map((x) => `<button type="button" class="bs-style${x.id === d.visualStyle ? ' is-on' : ''}" data-bs-style="${esc(x.id)}" data-group="${esc(x.group)}" data-name="${esc((x.name + ' ' + x.group + ' ' + x.prompt).toLowerCase())}" aria-pressed="${x.id === d.visualStyle}"><img src="${esc(styleSample(x.id, d.genre))}" alt="" loading="lazy"><span>${esc(x.name)}${sug.includes(x.id) ? ' <em class="bs-sug">Suggested</em>' : ''}</span></button>`).join('')}</div>`
    }
    if (tab === 'voice') {
      // The same narrator cards as Create channel (lib/channel-creator.js): best fits for this channel first, the
      // best one picked already, a play button with a wave that fills as the sample plays.
      const raw = st?.voices || []
      if (!raw.length) return `<h2>${esc(step.title)}</h2>${host}<div class="bs-note">${esc(st?.voiceState === 'error' ? 'The narrators didn’t load.' : 'Loading narrators…')}</div>${st?.voiceState === 'error' ? '<div class="bs-field"><button type="button" class="bs-btn" data-bs-vretry>Try again</button></div>' : ''}`
      const key = voiceGroupFor({ genre: d.genre, niche: d.niche, about: d.about })
      const list = rankVoices(raw, key)
      const best = new Set(bestForIds(raw, key))
      if (!d.voiceId && list[0]) d.voiceId = list[0].id
      return `<h2>${esc(step.title)}</h2>${host}
        <input class="bs-input" type="search" data-bs-voice-q placeholder="Search ${list.length} narrators" aria-label="Search narrators" autocomplete="off">
        <div class="bs-vcards" role="radiogroup" aria-label="Narrator">${list.map((v) => {
          const on = d.voiceId === v.id
          const sub = [best.has(v.id) ? 'Best for ' + voiceGroup(key).label : '', voiceGender(v), v.accent].filter(Boolean).join(' · ') || v.desc || ''
          const hue = voiceHue(v.name || v.id)
          const playing = vPlaying === v.id && audio && !audio.paused
          return `<div class="bs-vcard${on ? ' is-on' : ''}" role="radio" aria-checked="${on}" tabindex="0" data-bs-voice="${esc(v.id)}" data-bs-voice-row data-name="${esc((v.name + ' ' + v.desc + ' ' + v.category + ' ' + v.accent + ' ' + sub).toLowerCase())}" data-gender="${esc(v.gender)}">
            ${on ? '<span class="bs-vcheck" aria-hidden="true">✓</span>' : ''}
            <div class="bs-vcard-top"><span class="bs-vface" style="background:radial-gradient(circle at 35% 30%,hsl(${hue} 80% 72%),hsl(${(hue + 40) % 360} 70% 42%))" aria-hidden="true"></span><div style="min-width:0"><b>${esc(v.name || v.label)}</b><span>${esc(sub)}</span></div></div>
            ${v.preview ? `<div class="bs-vcard-play"><button type="button" class="bs-vplay" data-bs-vplay="${esc(v.preview)}" data-id="${esc(v.id)}" aria-label="${playing ? 'Pause' : 'Play'} ${esc(v.name || v.label)}">${playing ? PAUSE : PLAY}</button><span class="bs-vwave${playing ? ' is-playing' : ''}" data-bs-vwave="${esc(v.id)}" aria-hidden="true">${voiceWave(v.id)}</span></div>` : ''}
          </div>`
        }).join('')}</div>`
    }
    if (tab === 'captions') {
      const c = capOf(d)
      const lk = looks()
      const presetOn = !d.captionStyle && d.captions
      const sizeV = Number(c.size) || 64
      const custom = !!d.captionStyle || !!(d.captions && !CAPTION_STYLES.includes(d.captions))
      return `<h2>${esc(step.title)}</h2>${host}
        <div class="bs-ctiles" role="radiogroup" aria-label="Caption style">${CAPTION_STYLES.map((id) => {
          const L = CAPTION_LOOKS[id]
          const fx = captionFx(L)
          const on = !d.captionStyle && d.captions === id
          return `<button type="button" class="bs-ctile${on ? ' is-on' : ''}" role="radio" aria-checked="${on}" data-bs-ctile="${esc(id)}"><span class="bs-ctile-pic" aria-hidden="true"><span class="bs-ctile-cap${fx.mode === 'box' ? ' is-box' : ''}${fx.glowWord ? ' is-glow' : ''}" style="${tileCss(L, 22)}" data-bs-ctcap="${esc(id)}">${tileCapHtml(L)}</span></span><b>${esc(L.name)}</b></button>`
        }).join('')}</div>
        <details class="bs-cap-more"${custom ? ' open' : ''}><summary>More options</summary>
        <div class="bs-field"><span class="bs-label">Presets</span><div class="bs-looks">${lk.map((l) => { const s = styleFromLook(l, FONTS); return `<button type="button" class="bs-look${presetOn === l.id ? ' is-on' : ''}" data-bs-look="${esc(l.id)}" aria-pressed="${presetOn === l.id}"><span style="${capCss(s, 16)}">Your <span style="color:${esc(s.highlight)}">words</span></span>${esc(l.name)}</button>` }).join('')}</div></div>
        <div class="bs-field"><span class="bs-label">Font</span>${ddHtml({ label: 'Caption font', attrs: 'id="bs-font" data-bs-cap-font', value: c.font, options: FACELESS_CAPTION_FONT_GROUPS.flatMap((g) => g.fonts.map((f) => ({ v: f.css, l: f.label, group: g.label, style: `font-family:${f.css}` }))) })}</div>
        <div class="bs-field"><label class="bs-label" for="bs-size">Text size</label><div class="bs-range"><input type="range" id="bs-size" min="32" max="110" step="2" value="${sizeV}" data-bs-cap-size><output>${sizeV}px</output></div></div>
        <div class="bs-field"><span class="bs-label">Text colour</span><div class="bs-sws">${SWATCHES.map((col) => `<button type="button" class="bs-sw${String(c.color).toLowerCase() === col ? ' is-on' : ''}" style="background:${col}" data-bs-cap-color="${col}" aria-label="Text colour ${col}"></button>`).join('')}<input type="color" value="${esc(c.color || '#ffffff')}" data-bs-cap-color-in aria-label="Custom text colour"></div></div>
        <div class="bs-field"><span class="bs-label">Highlight the spoken word</span><div class="bs-sws">${SWATCHES.map((col) => `<button type="button" class="bs-sw${String(c.highlight).toLowerCase() === col ? ' is-on' : ''}" style="background:${col}" data-bs-cap-hl="${col}" aria-label="Highlight colour ${col}"></button>`).join('')}<input type="color" value="${esc(c.highlight || '#ffffff')}" data-bs-cap-hl-in aria-label="Custom highlight colour"></div></div>
        <div class="bs-field"><div class="bs-toggle"><span id="bs-cap-stroke-l">Outline</span>${SERIES ? switchHtml('data-bs-cap-stroke', c.stroke, 'bs-cap-stroke-l') : `<div class="bs-chips"><button type="button" class="bs-chip${c.stroke ? ' is-on' : ''}" data-bs-cap-stroke="1" aria-pressed="${!!c.stroke}">On</button><button type="button" class="bs-chip${c.stroke ? '' : ' is-on'}" data-bs-cap-stroke="0" aria-pressed="${!c.stroke}">Off</button></div>`}</div>
          ${c.stroke ? `<div class="bs-range"><input type="range" min="1" max="10" step="1" value="${Number(c.strokeWidth) || 3}" data-bs-cap-sw aria-label="Outline width"><output>${Number(c.strokeWidth) || 3}px</output><input type="color" value="${esc(c.strokeColor || '#000000')}" data-bs-cap-sc aria-label="Outline colour"></div>` : ''}</div>
        <div class="bs-field"><div class="bs-toggle"><span id="bs-cap-shadow-l">Shadow</span>${SERIES ? switchHtml('data-bs-cap-shadow', c.shadow, 'bs-cap-shadow-l') : `<div class="bs-chips"><button type="button" class="bs-chip${c.shadow ? ' is-on' : ''}" data-bs-cap-shadow="1" aria-pressed="${!!c.shadow}">On</button><button type="button" class="bs-chip${c.shadow ? '' : ' is-on'}" data-bs-cap-shadow="0" aria-pressed="${!c.shadow}">Off</button></div>`}</div></div>
        <div class="bs-note">Sizes are for a 1080p video, the same numbers the renderer uses. Captions sit near the bottom, about four words at a time.</div>
        </details>`
    }
    if (tab === 'music') {
      // As FacelessReels does it: music sorted by niche, pick as many as you like, each video gets one at random.
      // Nothing is picked to start: the creator chooses the tracks they like (or none).
      if (!Array.isArray(sdraft.music)) sdraft.music = []
      if (!MUSIC_NICHES.some((n) => n.id === sdraft.musicTab)) sdraft.musicTab = MUSIC_NICHES.some((n) => n.id === d.genre) ? d.genre : MUSIC_NICHES[0].id
      const picked = new Set(sdraft.music)
      const niche = MUSIC_NICHES.find((n) => n.id === sdraft.musicTab)
      const inNiche = (id) => tracksFor(id).filter((t) => picked.has(t.id)).length
      return `<h2>${esc(step.title)}</h2>${host}
        <div class="bs-chips" role="tablist" aria-label="Music by niche">${MUSIC_NICHES.map((n) => `<button type="button" class="bs-chip${n.id === niche.id ? ' is-on' : ''}" role="tab" aria-selected="${n.id === niche.id}" data-bs-mtab="${esc(n.id)}">${esc(n.name)}${inNiche(n.id) ? ` <em class="bs-mcount">${inNiche(n.id)}</em>` : ''}</button>`).join('')}</div>
        <div class="bs-mlist" role="group" aria-label="${esc(niche.name)} music: ${esc(niche.note)}">${tracksFor(niche.id).map((t) => {
          const on = picked.has(t.id)
          return `<div class="bs-mrow${on ? ' is-on' : ''}"><button type="button" class="bs-mpick" role="checkbox" aria-checked="${on}" data-bs-mpick="${esc(t.id)}"><i class="bs-mbox" aria-hidden="true">${on ? '✓' : ''}</i><span><b>${esc(t.title)}</b><small>${esc(t.feel)} · ${esc(t.length)}</small></span></button><button type="button" class="bs-vplay" data-bs-vplay="${esc(musicUrl(t))}" data-id="${esc(t.id)}" aria-label="Play ${esc(t.title)}">${PLAY}</button></div>`
        }).join('')}</div>
        <div class="bs-mfoot"><span>${picked.size ? `${picked.size} picked. Each video gets one of them at random.` : 'None picked: just the narrator. Tick the tracks you like.'}</span><span>${inNiche(niche.id) < tracksFor(niche.id).length ? `<button type="button" class="bs-qmore" data-bs-mall="${esc(niche.id)}">Pick all ${esc(niche.name)}</button>` : ''}${picked.size ? '<button type="button" class="bs-qmore" data-bs-mclear>No music</button>' : ''}</span></div>
        ${picked.size ? `<div class="bs-field bs-mvol"><span class="bs-label">Volume under the narrator</span>${srChips('mvol', MUSIC_VOLUMES.map((v) => [String(v.v), v.l]), String(sdraft.musicVolume || 0.2))}</div>` : ''}
        <div class="bs-note">Music by Kevin MacLeod (incompetech.com), free to use on monetized videos. TubeOps credits the track in each video’s YouTube description, as its licence asks.</div>`
    }
    if (tab === 'youtube') {
      if (!ytData) {
        loadYt().then(() => { if (view === 'edit' && tab === 'youtube') render() })
        return `<h2>${esc(step.title)}</h2>${host}<div class="bs-note">Loading your YouTube channels…</div>`
      }
      const accts = ytData.accounts || []
      if (!sdraft.account) sdraft.account = accts.find((x) => !x.needsReconnect)?.id || ''
      if (ytData.error && !accts.length) {
        return `<h2>${esc(step.title)}</h2>${host}
        <div class="bs-note is-bad">Couldn’t load your YouTube channels (${esc(String(ytData.error).replace(/[.\s]+$/, ''))}).</div>
        <div class="bs-field"><button type="button" class="bs-btn is-primary" data-bs-ytretry>Try again</button></div>`
      }
      const note = sdraft.ytMsg || (accts.length ? 'Each episode goes up private and YouTube makes it public at the time you pick on the next step.' : 'You can also do this later: the series is saved and starts once it is connected to YouTube.')
      return `<h2>${esc(step.title)}</h2>${host}
        ${accts.length ? `<div class="bs-yt-accts" role="radiogroup" aria-label="YouTube channel">${accts.map((x) => `<button type="button" class="bs-yt-acct${sdraft.account === x.id ? ' is-on' : ''}" role="radio" aria-checked="${sdraft.account === x.id}" data-bs-sacct="${esc(x.id)}"${x.needsReconnect ? ' disabled' : ''}>${x.thumb ? `<img src="${esc(x.thumb)}" alt="">` : ''}<span>${esc(x.title)}</span>${x.needsReconnect ? '<em>Connect again</em>' : ''}</button>`).join('')}</div>` : ''}
        ${accts.length ? `<div class="bs-field bs-wz-approve">${approveHtml('wz', !!sdraft.approve, sdraft.ifLate, 'episode')}</div>` : ''}
        <div class="bs-field"><button type="button" class="bs-btn${accts.length ? '' : ' is-primary'}" data-bs-sconnect>${accts.length ? (accts.some((x) => x.needsReconnect) ? 'Connect again' : 'Connect another channel') : 'Connect YouTube'}</button></div>
        <div class="bs-note${sdraft.ytBad ? ' is-bad' : ''}">${esc(note)}</div>`
    }
    if (tab === 'schedule') {
      const tzs = YT_TZS.some(([v]) => v === sdraft.tz) ? YT_TZS : [[sdraft.tz, sdraft.tz], ...YT_TZS]
      const cost = epCost(d, durationSeconds(d.durationId))
      const acct = (ytData?.accounts || []).find((x) => x.id === sdraft.account && !x.needsReconnect)
      return `<h2>${esc(step.title)}</h2>${host}
        <div class="bs-field"><div class="bs-srow"><span class="bs-label">Posts every day at</span><input type="time" class="bs-qin" value="${esc(sdraft.time)}" data-bs-stime aria-label="Post time">${ddHtml({ label: 'Time zone', attrs: 'data-bs-stz', value: sdraft.tz, options: tzs.map(([v, l]) => ({ v, l })) })}</div></div>
        <div class="bs-field"><label class="bs-label" for="bs-stopics2">Topics, in order (optional, one per line)</label><textarea id="bs-stopics2" class="bs-input" rows="2" maxlength="12000" data-bs-stopics placeholder="One topic per line. Leave empty and TubeOps picks a trending topic each day.">${esc(sdraft.topics)}</textarea></div>
        <div class="bs-field"><span class="bs-label">When the list is empty</span>${srChips('auto', [['1', 'Pick trending topics'], ['0', 'Stop making episodes']], sdraft.autoTopics ? '1' : '0')}</div>
        <div class="bs-field"><span class="bs-label">How many episodes</span>${srChips('stop', SR_STOP, sdraft.stopAfter)}</div>
        ${seriesOffNote() ? `<div class="bs-note is-bad">${esc(seriesOffNote())}</div>` : ''}
        <div class="bs-note">About ${cost.toLocaleString('en-US')} credits an episode; a day without enough credits is skipped. ${acct ? `Posts to ${esc(acct.title)}.` : 'Not connected to YouTube yet: it starts once you connect it.'}</div>`
    }
    if (tab === 'make') {
      const cost = epCost(d, durationSeconds(d.durationId))
      const acct = (ytData?.accounts || []).find((x) => x.id === sdraft.account && !x.needsReconnect)
      const first = String(sdraft.topics || '').split('\n').map((x) => x.trim()).find((x) => x.length >= 3) || ''
      const post = acct ? sdraft.makePost : 'none'
      return `<h2>${esc(step.title)}</h2>${host}
        <div class="bs-field"><label class="bs-label" for="bs-mtopic">What is it about?</label><input id="bs-mtopic" class="bs-input" maxlength="200" data-bs-mktopic value="${esc(sdraft.makeTopic)}" placeholder="${esc(first ? `Leave empty for the first on your list: ${first}` : 'Leave empty and TubeOps picks a trending topic')}" autocomplete="off"></div>
        <div class="bs-field"><span class="bs-label">When it’s ready</span><div class="bs-chips">${[['private', 'Private on YouTube'], ['public', 'Public on YouTube'], ['none', 'Don’t post it']].map(([v, l]) => `<button type="button" class="bs-chip${post === v ? ' is-on' : ''}" data-bs-mkpost="${v}" aria-pressed="${post === v}"${v !== 'none' && !acct ? ' disabled' : ''}>${l}</button>`).join('')}</div></div>
        ${seriesOffNote() ? `<div class="bs-note is-bad">${esc(seriesOffNote())}</div>` : !acct ? '<div class="bs-note is-bad">Connect YouTube on the YouTube step to make an episode now: the series needs it to start.</div>' : ''}
        <div class="bs-note">About ${cost.toLocaleString('en-US')} credits, ready in about 10 to 20 minutes. ${post === 'private' ? `It goes up private on ${esc(acct.title)}, so only you can see it.` : post === 'public' ? `It goes up public on ${esc(acct.title)} as soon as it’s ready.` : 'It stays in TubeOps; nothing is posted.'} The daily episodes still post at ${esc(ytTime12(sdraft.time))} as planned.</div>`
    }
    // video defaults
    return `<h2>${esc(step.title)}</h2>${host}
      <div class="bs-field"><span class="bs-label">Niche</span>${ddHtml({ label: 'Niche', attrs: 'id="bs-niche" data-bs-niche', value: d.niche || '', options: [{ v: '', l: 'Not set' }, ...NICHES.map((n) => ({ v: n.id, l: n.name })), ...(d.niche && !nicheById(d.niche) ? [{ v: d.niche, l: d.niche }] : [])] })}</div>
      <div class="bs-field"><span class="bs-label">Length</span><div class="bs-chips">${lengthOptions(lenCap()).map((o) => o.locked
        ? `<button type="button" class="bs-chip is-locked" data-bs-len-locked title="Needs the ${esc(o.unlock)} plan">${esc(o.label)} · ${esc(o.unlock)}</button>`
        : `<button type="button" class="bs-chip${d.durationId === o.id ? ' is-on' : ''}" data-bs-set="durationId" data-v="${o.id}">${esc(o.label)}</button>`).join('')}</div></div>
      <div class="bs-field"><span class="bs-label">Frame</span><div class="bs-chips">${[['16:9', '16:9 YouTube'], ['9:16', '9:16 Shorts']].map(([v, l]) => `<button type="button" class="bs-chip${d.aspect === v ? ' is-on' : ''}" data-bs-set="aspect" data-v="${v}">${l}</button>`).join('')}</div></div>
      ${usesFootage(d.visualStyle) ? '<div class="bs-note">Real archive film and photos, narrated: nothing is drawn. Documentaries are wide and 3 minutes or longer, or Shorts of 90 seconds at most.</div>' : `<div class="bs-field"><span class="bs-label">Visual mode</span><div class="bs-modes">${VISUAL_MODES.map((m) => `<button type="button" class="bs-mode${d.visualMode === m.id ? ' is-on' : ''}" data-bs-set="visualMode" data-v="${esc(m.id)}" aria-pressed="${d.visualMode === m.id}"><b>${esc(m.name)}</b><span>${esc(m.note)}</span></button>`).join('')}</div></div>`}`
  }

  function editHtml() {
    const st = state()
    const d = draft
    // The step first: it may pick the best narrator, which the preview then shows.
    const body = stepBody(st)
    const i = steps().findIndex((x) => x.id === tab)
    const prev = steps()[i - 1]
    const next = steps()[i + 1]
    const style = visualStyleById(d.visualStyle) || visualStyleById(DEFAULT_STYLE)
    const v = voiceOf(d)
    const exists = (api()?.list() || []).some((p) => p.id === d.id)
    // A step shows a check once it was visited. On Series only steps before the current one count as done, so a step
    // ahead (seen and then gone back from) shows its number, not a check.
    const done = (x, k) => x.id !== tab && visited.has(x.id) && (!SERIES || k < i)
    return `<div class="bs">
      <div class="bs-top">
        <div class="bs-top-left"><button type="button" class="bs-btn" data-bs-back aria-label="${SERIES ? 'Back to series' : 'Back to channels'}">${SERIES ? `${ICO.back}Series` : '← Channels'}</button><span class="bs-name" data-bs-title title="${esc(d.name || '')}">${esc(d.name || (SERIES ? 'New series' : 'New channel'))}</span></div>
        <nav class="bs-steps" aria-label="Profile steps">${steps().map((x, k) => `<button type="button" class="bs-step${x.id === tab ? ' is-on' : ''}${done(x, k) ? ' is-done' : ''}" data-bs-tab="${x.id}" aria-current="${x.id === tab ? 'step' : 'false'}"><i>${done(x, k) ? '✓' : k + 1}</i><span>${esc(x.name)}</span></button>`).join('')}</nav>
        <div class="bs-top-right">${SERIES ? (next ? '' : createBtn()) : `<button type="button" class="bs-btn is-primary" data-bs-save>${exists ? 'Save channel' : 'Create channel'}</button>`}</div>
      </div>
      <div class="bs-edit">
        <div class="bs-panel">
          ${(() => { const m = body.match(/^(\s*<h2>[\s\S]*?<\/h2>\s*<div class="bs-host">[\s\S]*?<\/div>)([\s\S]*)$/); return m ? `${m[1]}<div class="bs-pbody">${m[2]}</div>` : `<div class="bs-pbody">${body}</div>` })()}
          <div class="bs-nav">${prev ? `<button type="button" class="bs-btn" data-bs-tab="${prev.id}">Back</button>` : '<span></span>'}${next ? `<button type="button" class="bs-btn is-primary" data-bs-tab="${next.id}">Next: ${esc(next.name)}${SERIES ? ICO.next : ''}</button>` : SERIES ? makeBtns() : `<button type="button" class="bs-btn is-primary" data-bs-save>${exists ? 'Save profile' : 'Create profile'}</button>`}</div>
        </div>
        <aside class="bs-preview" aria-label="Preview">
          ${tab === 'genre' && lookPicked ? heroFrameHtml(d) : lookPicked ? frameHtml(d, d.aspect === '9:16') : `<div class="bs-frame bs-frame-empty${d.aspect === '9:16' ? ' is-tall' : ''}"><span>Pick what kind of channel it is, and a preview of its look shows here.</span></div>`}
          <div class="bs-pv-rows">
            <span>Style</span><b>${esc(lookPicked ? style.name : 'Not picked yet')}</b><i></i>
            <span>Voice</span><b>${esc(v?.name || 'Default voice')}</b>${v?.preview ? `<button type="button" class="bs-play" data-bs-play="${esc(v.preview)}" aria-label="Play ${esc(v.name)}">${PLAY}</button>` : '<i></i>'}
            <span>Captions</span><b>${esc(capName(d))}</b><i></i>
            <span>Video</span><b>${esc([(LENGTHS.find(([id]) => id === d.durationId) || [])[1], d.aspect, usesFootage(d.visualStyle) ? 'Real footage' : VISUAL_MODES.find((m) => m.id === d.visualMode)?.name].filter(Boolean).join(' · '))}</b><i></i>
          </div>
        </aside>
      </div>
    </div>`
  }

  function filterStyles() {
    const q = String(root.querySelector('[data-bs-style-q]')?.value || '').toLowerCase().split(/\s+/).filter(Boolean)
    const g = root.querySelector('[data-bs-group].is-on')?.dataset.bsGroup || ''
    root.querySelectorAll('[data-bs-style]').forEach((b) => { b.hidden = !((!g || b.dataset.group === g) && q.every((w) => b.dataset.name.includes(w))) })
  }
  function filterVoices() {
    const q = String(root.querySelector('[data-bs-voice-q]')?.value || '').toLowerCase().split(/\s+/).filter(Boolean)
    const g = root.querySelector('[data-bs-gender].is-on')?.dataset.bsGender || ''
    root.querySelectorAll('[data-bs-voice-row]').forEach((r) => { r.hidden = !((!g || r.dataset.gender === g) && q.every((w) => r.dataset.name.includes(w))) })
  }
  function setCap(patch) {
    draft.captionStyle = { ...capOf(draft), ...patch }
    draft.captions = ''
    render({ keep: true })
  }

  // ── automatic YouTube uploads (lib/youtube-auto.js) ──
  const YT_TZS = [['America/New_York', 'New York (ET)'], ['America/Chicago', 'Chicago (CT)'], ['America/Denver', 'Denver (MT)'], ['America/Los_Angeles', 'Los Angeles (PT)'], ['Europe/London', 'London'], ['Europe/Berlin', 'Berlin'], ['Asia/Kolkata', 'India'], ['Asia/Singapore', 'Singapore'], ['Australia/Sydney', 'Sydney']]
  /** A server video's run id, from its episode (editId 'run-…'). Videos made only in the browser have none. */
  const runIdOf = (e) => (/^run-/.test(String(e?.editId || '')) ? String(e.editId).slice(4) : '')
  const ytSettings = (id) => ytData?.channels?.[id] || null
  const ytOn = (id) => !!(ytSettings(id)?.on && ytSettings(id)?.account)
  function ytWhen(iso) {
    const d = new Date(iso)
    if (!iso || isNaN(d)) return ''
    return d.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  }
  function ytTime12(hhmm) {
    const [h, m] = String(hhmm || '15:00').split(':').map(Number)
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
  }
  async function loadYt() {
    forgetOtherAccount()
    try { ytData = await youtubeAuto() } catch (e) { ytData = { accounts: [], channels: {}, error: e.message || 'Could not load YouTube' } }
    return ytData
  }
  /** Fetch where this channel's uploads stand; keep asking while one is on its way. */
  async function refreshUploads(force = false) {
    clearTimeout(ytUpT)
    if (view !== 'channel') return
    let eps = []
    eps = chanEps(chan)
    const ids = eps.map(runIdOf).filter(Boolean)
    if (!ids.length || (!force && Date.now() - ytUpAt < 15000)) return
    ytUpAt = Date.now()
    let got = {}
    try { got = (await youtubeAutoStatus(ids)).uploads || {} } catch (_) { return }
    const before = JSON.stringify(ids.map((id) => ytUp[id] || null))
    Object.assign(ytUp, got)
    if (JSON.stringify(ids.map((id) => ytUp[id] || null)) !== before) {
      if (!playing && !quick && !ep && !pick && !yt && !sr) render()
      else { patchYtLine(); if (!root.querySelector('[data-bs-rv]')) patchReview() }
    }
    if (Object.values(got).some((u) => u.status === 'waiting' || u.status === 'uploading' || u.thumbnail === 'pending')) ytUpT = setTimeout(() => refreshUploads(true), 30000)
  }
  /** The small tag on an episode card. */
  function ytTag(e) {
    if (e.seriesMaking) return '<i class="bs-ep-yt">Daily series · being made</i>'
    if (e.seriesFailed) return '<i class="bs-ep-yt is-bad">Daily series · didn’t finish</i>'
    const u = ytUp[runIdOf(e)]
    if (!u) return ''
    if (u.status === 'awaiting') return '<i class="bs-ep-yt is-ask">Needs your OK</i>'
    if (u.status === 'skipped') return '<i class="bs-ep-yt">Not posted</i>'
    const t = u.status === 'uploaded' ? 'On YouTube'
      : u.status === 'scheduled' ? 'Scheduled · ' + ytWhen(u.publishAt)
        : u.status === 'failed' ? 'YouTube upload failed'
          : u.retryAt ? 'YouTube upload will retry' : 'Uploading to YouTube…'
    return `<i class="bs-ep-yt${u.status === 'failed' ? ' is-bad' : ''}">${esc(t)}</i>`
  }
  /** The line under a playing video: where its upload stands, and the one thing to do. */
  function ytLineHtml(e) {
    const id = runIdOf(e)
    if (!id) return ''
    const u = ytUp[id]
    const link = (href, text) => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${text}</a>`
    if (!u) return ytData?.accounts?.length && !e.live ? `<button type="button" data-bs-yup="${esc(id)}">Upload to YouTube</button>` : ''
    const note = u.thumbnailNote ? ' ' + esc(u.thumbnailNote) : ''
    if (u.status === 'awaiting') return ''
    if (u.status === 'skipped') return u.late === 'skipped' ? 'Not posted: it wasn’t approved in time.' : 'Not posted.'
    const late = u.late === 'posted' ? 'Posted without approval, as it wasn’t approved in time. ' : ''
    if (u.status === 'uploaded') return `${late}On YouTube (${esc(u.privacy || 'uploaded')}). ${u.url ? link(u.url, 'Watch') : ''}${u.studioUrl ? ' · ' + link(u.studioUrl, 'YouTube Studio') : ''}${note}`
    if (u.status === 'scheduled') return `Uploaded and scheduled: YouTube makes it public ${esc(ytWhen(u.publishAt))}. ${u.studioUrl ? link(u.studioUrl, 'YouTube Studio') : ''}${note}`
    if (u.status === 'failed') return `<span class="is-bad">Upload failed: ${esc(u.error || 'YouTube did not take it.')}</span> ${u.needsReconnect ? '<button type="button" data-bs-yt>Connect again</button> · ' : ''}<button type="button" data-bs-yretry="${esc(id)}">Retry</button>`
    if (u.retryAt) return `${esc(u.error || 'Waiting to try again.')} Next try ${esc(ytWhen(new Date(u.retryAt).toISOString()))}.`
    return 'Uploading to YouTube…'
  }
  /** Approve before posting: check a held video, change its title or thumbnail, then approve it or don't post it. */
  function reviewHtml(e) {
    const id = runIdOf(e)
    const u = id && ytUp[id]
    if (!u || u.status !== 'awaiting') return ''
    const r = review[id] || (review[id] = { title: u.title || e.title || '', note: '', busy: '', msg: '', own: '' })
    const thumb = r.own || u.thumbUrl || e.thumb || ''
    const when = u.deadline ? ytWhen(new Date(u.deadline).toISOString()) : ''
    const due = when ? (u.ifLate === 'skip' ? `If it isn’t approved by ${when}, it won’t be posted.` : `If it isn’t approved by ${when}, it goes up anyway.`) : ''
    const busy = !!r.busy
    return `<div class="bs-rv" data-bs-rv="${esc(id)}">
      <div class="bs-rv-h"><b>Check it before it goes to YouTube</b><small>${esc(due)}</small></div>
      <label class="bs-rv-l" for="bs-rvt-${esc(id)}">YouTube title</label>
      <input id="bs-rvt-${esc(id)}" class="bs-qin" maxlength="100" data-bs-rvtitle value="${esc(r.title)}"${busy ? ' disabled' : ''}>
      <span class="bs-rv-l">Thumbnail</span>
      <div class="bs-rv-t">${thumb ? `<img src="${esc(thumb)}" alt="Thumbnail">` : '<span>No thumbnail yet: YouTube would pick a frame.</span>'}${r.busy === 'thumb' ? '<i class="bs-rv-wait">Drawing a new one. This takes about a minute.</i>' : ''}</div>
      <div class="bs-rv-row"><label class="sr-only" for="bs-rvn-${esc(id)}">What to change</label><input id="bs-rvn-${esc(id)}" class="bs-qin" maxlength="300" data-bs-rvnote placeholder="What to change (optional): bigger text, show the ship…" value="${esc(r.note)}"${busy ? ' disabled' : ''}>
        <button type="button" class="bs-btn" data-bs-rvredraw${busy ? ' disabled' : ''}>Draw a new one</button>
        <label class="bs-btn bs-rv-own${busy ? ' is-off' : ''}">Use my own<input type="file" accept="image/jpeg,image/png,image/webp" data-bs-rvown hidden${busy ? ' disabled' : ''}></label></div>
      ${r.msg ? `<p class="bs-rv-msg${r.bad ? ' is-bad' : ''}" role="status">${esc(r.msg)}</p>` : ''}
      <div class="bs-rv-f"><button type="button" class="bs-btn" data-bs-rvskip${busy ? ' disabled' : ''}>${r.busy === 'skip' ? 'Skipping…' : 'Don’t post'}</button><button type="button" class="bs-btn is-primary" data-bs-rvok${busy ? ' disabled' : ''}>${r.busy === 'ok' ? 'Sending…' : 'Approve and post'}</button></div>
    </div>`
  }
  function patchReview() {
    const el = root.querySelector('[data-bs-review]')
    if (!el || !playing) return
    let e = null
    try { e = chanEps(chan).find((x) => x.id === playing) } catch (_) {}
    if (!e) return
    const keep = el.querySelector('[data-bs-rvtitle]'), note = el.querySelector('[data-bs-rvnote]')
    const id = runIdOf(e)
    if (review[id]) { if (keep) review[id].title = keep.value; if (note) review[id].note = note.value }
    el.innerHTML = reviewHtml(e)
    bindReview()
  }
  function bindReview() {
    const box = root.querySelector('[data-bs-rv]')
    if (!box) return
    const id = box.dataset.bsRv
    const r = review[id]
    const u = () => ytUp[id]
    const keep = () => { r.title = box.querySelector('[data-bs-rvtitle]')?.value ?? r.title; r.note = box.querySelector('[data-bs-rvnote]')?.value ?? r.note }
    const done = (out, msg) => { if (out?.upload) ytUp[id] = out.upload; r.busy = ''; r.msg = msg || ''; r.bad = false; patchReview(); patchYtLine() }
    const fail = (err) => { if (err?.body?.upload) ytUp[id] = err.body.upload; r.busy = ''; r.msg = err?.message || 'That didn’t work. Try again.'; r.bad = true; patchReview(); patchYtLine() }
    box.querySelector('[data-bs-rvtitle]')?.addEventListener('input', (ev) => { r.title = ev.target.value })
    box.querySelector('[data-bs-rvnote]')?.addEventListener('input', (ev) => { r.note = ev.target.value })
    box.querySelector('[data-bs-rvredraw]')?.addEventListener('click', async () => {
      keep(); r.busy = 'thumb'; r.msg = ''; patchReview()
      try { const out = await youtubeAutoThumb(id, r.note); r.own = ''; done(out, 'New thumbnail drawn. Approve to use it, or draw another.') } catch (err) { fail(err) }
    })
    box.querySelector('[data-bs-rvown]')?.addEventListener('change', async (ev) => {
      const f = ev.target.files && ev.target.files[0]
      if (!f) return
      if (f.size > 8 * 1024 * 1024) { r.msg = 'That picture is too big. Use one under 8 MB.'; r.bad = true; return patchReview() }
      keep(); r.busy = 'thumb'; r.msg = ''; patchReview()
      try {
        const fd = new FormData(); fd.append('file', f)
        const up = await window._api?.upload?.file(fd)
        if (!up?.url) throw new Error('The picture couldn’t be uploaded.')
        r.own = up.url
        done(null, 'Your picture will be the thumbnail. YouTube shows it at 1280×720.')
      } catch (err) { fail(err) }
    })
    box.querySelector('[data-bs-rvskip]')?.addEventListener('click', async () => {
      if (!(await confirmDialog({ title: 'Don’t post this video?', body: 'It stays in TubeOps and never goes to YouTube. The daily series carries on tomorrow.', confirm: 'Don’t post', danger: true }))) return
      keep(); r.busy = 'skip'; r.msg = ''; patchReview()
      try { done(await youtubeAutoSkip(id), ''); toast('Not posted') } catch (err) { fail(err) }
    })
    box.querySelector('[data-bs-rvok]')?.addEventListener('click', async () => {
      keep()
      if (!String(r.title || '').trim()) { r.msg = 'Give it a title.'; r.bad = true; return patchReview() }
      r.busy = 'ok'; r.msg = ''; patchReview()
      try {
        const out = await youtubeAutoApprove(id, { title: r.title.trim() === String(u()?.title || '').trim() ? '' : r.title.trim(), thumbUrl: r.own || '' })
        done(out, '')
        toast(u()?.mode === 'schedule' ? 'Approved. It goes up now and YouTube makes it public at its time.' : 'Approved. It’s on its way to YouTube.', 4200)
        ytUpAt = 0; setTimeout(() => refreshUploads(true), 20000)
      } catch (err) { fail(err) }
    })
  }
  function patchYtLine() {
    const el = root.querySelector('[data-bs-ytline]')
    if (!el || !playing) return
    let e = null
    try { e = chanEps(chan).find((x) => x.id === playing) } catch (_) {}
    if (!e) return
    el.innerHTML = ytLineHtml(e)
    bindYtLine()
  }
  function bindYtLine() {
    root.querySelectorAll('[data-bs-yretry]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true
      try { ytUp[b.dataset.bsYretry] = (await youtubeAutoRetry(b.dataset.bsYretry)).upload } catch (err) { toast(err.message || 'Could not retry') }
      patchYtLine(); ytUpAt = 0; setTimeout(() => refreshUploads(true), 20000)
    }))
    root.querySelectorAll('[data-bs-yup]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true
      const s = ytSettings(chan)
      try { ytUp[b.dataset.bsYup] = (await youtubeAutoUploadOne(b.dataset.bsYup, s?.on ? { account: s.account, mode: s.mode, reviewPrivacy: s.reviewPrivacy } : { mode: 'review', reviewPrivacy: 'private' })).upload } catch (err) { toast(err.message || 'Could not upload') }
      patchYtLine(); ytUpAt = 0; setTimeout(() => refreshUploads(true), 20000)
    }))
    root.querySelectorAll('.bs-v-yt [data-bs-yt]').forEach((b) => b.addEventListener('click', () => { playing = null; openYt() }))
  }
  async function openYt() {
    yt = { s: null, msg: '', bad: false, busy: true }
    render()
    await loadYt()
    if (!yt) return
    const d = ytData?.defaults || {}
    const had = ytSettings(chan)
    const first = (ytData?.accounts || []).find((x) => !x.needsReconnect)
    yt.s = { on: false, account: first?.id || '', mode: d.mode || 'schedule', reviewPrivacy: d.reviewPrivacy || 'private', time: d.time || '15:00', tz: d.tz || 'America/New_York', thumbnail: true, ...(had || {}) }
    if (!yt.s.account && first) yt.s.account = first.id
    yt.busy = false
    if (ytData?.error) { yt.msg = ytData.error; yt.bad = true }
    render()
  }
  /** Approve before posting, as chips: `name` is the data attribute stem (data-bs-<name>a / data-bs-<name>l). */
  function approveHtml(name, on, ifLate, what = 'video') {
    const chip = (attr, v, l, cur) => `<button type="button" class="bs-chip${cur === v ? ' is-on' : ''}" data-bs-${name}${attr}="${v}" aria-pressed="${cur === v}">${l}</button>`
    return `<small>Before each ${what} goes to YouTube</small>
      <div class="bs-chips">${chip('a', '0', 'Post it by itself', on ? '1' : '0')}${chip('a', '1', 'Wait for my OK', on ? '1' : '0')}</div>
      ${on ? `<small>If I haven’t answered by its post time</small><div class="bs-chips">${chip('l', 'post', 'Post it anyway', ifLate === 'skip' ? 'skip' : 'post')}${chip('l', 'skip', 'Don’t post it', ifLate === 'skip' ? 'skip' : 'post')}</div>
      <p class="bs-yt-note">Each finished ${what} waits on its channel page with “Needs your OK”. You can change its title and thumbnail, then approve it or not post it.</p>` : ''}`
  }
  function ytHtml(p) {
    const s = yt.s
    const accts = ytData?.accounts || []
    const mode = (id, name, note) => `<button type="button" class="bs-mode${s?.mode === id ? ' is-on' : ''}" data-bs-ymode="${id}" aria-pressed="${s?.mode === id}"><b>${name}</b><span>${note}</span></button>`
    const tzs = YT_TZS.some(([v]) => v === s?.tz) ? YT_TZS : [[s?.tz, s?.tz], ...YT_TZS]
    const summary = !s ? '' : s.mode === 'now' ? 'Each video is public on YouTube as soon as it is ready.'
      : s.mode === 'review' ? `Each video goes up ${s.reviewPrivacy} so you can check it in YouTube Studio and publish it yourself.`
        : `One video a day at ${ytTime12(s.time)} ${(tzs.find(([v]) => v === s.tz) || [])[1] || s.tz}. Each goes up private and YouTube makes it public then. 3 PM Eastern is when US viewers are most active.`
    let body
    if (yt.busy || !s) body = '<p class="bs-yt-sub">Loading…</p>'
    else if (!accts.length) {
      body = `<p class="bs-yt-sub">Connect the YouTube channel that ${esc(p.name)} posts to. You only do this once.</p>
        <div class="bs-quick-f"><button type="button" class="bs-btn is-primary" data-bs-yconnect>Connect YouTube</button></div>`
    } else {
      body = `<small>YouTube channel</small>
        <div class="bs-yt-accts" role="radiogroup" aria-label="YouTube channel">${accts.map((x) => `<button type="button" class="bs-yt-acct${s.account === x.id ? ' is-on' : ''}" role="radio" aria-checked="${s.account === x.id}" data-bs-yacct="${esc(x.id)}">${x.thumb ? `<img src="${esc(x.thumb)}" alt="">` : ''}<span>${esc(x.title)}</span>${x.needsReconnect ? '<em>Connect again</em>' : ''}</button>`).join('')}</div>
        <button type="button" class="bs-qmore" data-bs-yconnect style="align-self:flex-start">${accts.some((x) => x.needsReconnect) ? 'Connect again' : 'Connect another channel'}</button>
        <small>Upload finished videos automatically</small>
        <div class="bs-chips"><button type="button" class="bs-chip${s.on ? ' is-on' : ''}" data-bs-yon="1" aria-pressed="${s.on}">On</button><button type="button" class="bs-chip${s.on ? '' : ' is-on'}" data-bs-yon="0" aria-pressed="${!s.on}">Off</button></div>
        ${s.on ? `<small>When they go public</small>
        <div class="bs-yt-modes">${mode('schedule', 'On a schedule', 'One a day at a set time')}${mode('now', 'Right away', 'Public when ready')}${mode('review', 'Keep for review', 'Private or unlisted')}</div>
        ${s.mode === 'schedule' ? `<div class="bs-yt-row"><label for="bs-ytime">Every day at</label><input type="time" id="bs-ytime" class="bs-qin" value="${esc(s.time)}" data-bs-ytime><label class="sr-only" for="bs-ytz">Time zone</label>${ddHtml({ label: 'Time zone', attrs: 'id="bs-ytz" data-bs-ytz', value: s.tz, options: tzs.map(([v, l]) => ({ v, l })) })}</div>` : ''}
        ${s.mode === 'review' ? `<div class="bs-chips"><button type="button" class="bs-chip${s.reviewPrivacy === 'private' ? ' is-on' : ''}" data-bs-ypriv="private">Private</button><button type="button" class="bs-chip${s.reviewPrivacy === 'unlisted' ? ' is-on' : ''}" data-bs-ypriv="unlisted">Unlisted</button></div>` : ''}
        <p class="bs-yt-note">${esc(summary)}</p>
        ${s.mode === 'review' ? '' : approveHtml('y', !!s.approve, s.ifLate)}` : ''}`
    }
    return `<div class="bs-player" data-bs-yclose role="dialog" aria-label="YouTube uploads"><form class="bs-quick bs-yt" data-bs-yform>
      <h2>YouTube uploads</h2>
      <p class="bs-yt-sub">Finished videos go to YouTube by themselves, even with TubeOps closed: title, description with chapters, tags and thumbnail. Vertical videos go up as Shorts.</p>
      ${body}
      <p class="bs-yt-msg${yt.bad ? ' is-bad' : ''}" role="status">${esc(yt.msg || '')}</p>
      <div class="bs-quick-f"><span class="bs-sp"></span><button type="button" class="bs-btn" data-bs-yclose>Cancel</button>${accts.length && s ? `<button type="submit" class="bs-btn is-primary"${yt.busy ? ' disabled' : ''}>Save</button>` : ''}</div>
    </form></div>`
  }
  function bindYt() {
    const q = (sel) => root.querySelectorAll(sel)
    q('[data-bs-yclose]').forEach((b) => b.addEventListener('click', (e) => { if (e.target === b) { yt = null; render() } }))
    q('[data-bs-yacct]').forEach((b) => b.addEventListener('click', () => { yt.s.account = b.dataset.bsYacct; render() }))
    q('[data-bs-yon]').forEach((b) => b.addEventListener('click', () => { yt.s.on = b.dataset.bsYon === '1'; render() }))
    q('[data-bs-ymode]').forEach((b) => b.addEventListener('click', () => { yt.s.mode = b.dataset.bsYmode; render() }))
    q('[data-bs-ypriv]').forEach((b) => b.addEventListener('click', () => { yt.s.reviewPrivacy = b.dataset.bsYpriv; render() }))
    q('[data-bs-ya]').forEach((b) => b.addEventListener('click', () => { yt.s.approve = b.dataset.bsYa === '1'; render() }))
    q('[data-bs-yl]').forEach((b) => b.addEventListener('click', () => { yt.s.ifLate = b.dataset.bsYl; render() }))
    root.querySelector('[data-bs-ytime]')?.addEventListener('change', (e) => { yt.s.time = e.target.value || '15:00'; render() })
    root.querySelector('[data-bs-ytz]')?.addEventListener('change', (e) => { yt.s.tz = e.target.value; render() })
    q('[data-bs-yconnect]').forEach((b) => b.addEventListener('click', async () => {
      // Google sends the page away and back: reopen this box when it returns.
      try { sessionStorage.setItem('tubeops_yt_auto_open', chan) } catch (_) {}
      yt.msg = 'Waiting for Google…'; yt.bad = false
      render()
      try {
        const st = await youtubeConnect(location.pathname + location.search)
        if (st) {
          // Connected in a pop-up (no page change): Google gave a one-hour key, unless it also gave a lasting one.
          try { sessionStorage.removeItem('tubeops_yt_auto_open') } catch (_) {}
          await openYt()
          if (yt && !(ytData?.accounts || []).length) { yt.msg = 'Google only gave TubeOps one-hour access, so videos can’t upload while you are away. Ask support to switch on lasting YouTube access.'; yt.bad = true; render() }
        }
      } catch (e) { if (yt) { yt.msg = e.message || 'Could not connect YouTube'; yt.bad = true; render() } }
    }))
    root.querySelector('[data-bs-yform]')?.addEventListener('submit', async (e) => {
      e.preventDefault()
      if (!yt?.s || yt.busy) return
      yt.busy = true; yt.msg = 'Saving…'; yt.bad = false
      render()
      try {
        const out = await youtubeAutoSave(chan, yt.s)
        ytData = { ...(ytData || {}), channels: { ...(ytData?.channels || {}), [chan]: out.settings } }
        yt = null
        render()
        toast(out.settings.on ? 'New videos will upload to YouTube by themselves' : 'Automatic uploads are off for this channel')
      } catch (err) {
        if (yt) { yt.busy = false; yt.msg = err.message || 'Could not save'; yt.bad = true; render() }
      }
    })
  }

  // ── Daily series: a new episode every day, posted to YouTube at a set time (lib/series.js) ──
  const SR_STOP = [[0, 'Keep going'], [7, '7 episodes'], [14, '14 episodes'], [30, '30 episodes']]
  const srOf = (id) => srData?.series?.[id] || null
  async function loadSeries(force = false) {
    forgetOtherAccount()
    if (!force && srData && Date.now() - srAt < 60000) return srData
    try {
      srData = await seriesLoad(); srAt = Date.now()
      try { localStorage.setItem(srCountKey(), String(Object.keys(srData?.series || {}).length)) } catch (_) {}
    } catch (e) {
      // Keep what was already shown. With nothing yet, say what went wrong: never that series are switched off.
      if (!srData || srData.loadError) srData = { available: false, loadError: String(e?.message || 'Something went wrong.').slice(0, 200), series: {}, episodes: {} }
      srAt = Date.now() - 45000 // look again in about 15s, not on every redraw
    }
    return srData
  }
  async function openSeries() {
    // Drawn at once from what the page already has; the latest is fetched behind it.
    const cached = !!(srData && ytData && !ytData.error)
    sr = { s: null, msg: '', bad: false, busy: !cached }
    if (cached) fillSeries()
    render()
    const box = sr
    await Promise.all([loadSeries(true), loadYt()])
    if (!sr || sr !== box) return
    // Typed changes are kept; only a box still showing the old copy takes the fresh settings.
    if (!cached || !sr.touched) fillSeries()
    sr.busy = false
    render()
  }
  function fillSeries() {
    const had = srOf(chan)
    const up = ytSettings(chan)
    const d = ytData?.defaults || {}
    sr.s = {
      on: !!had?.on,
      time: had?.time || (up?.mode === 'schedule' && up.time) || d.time || '15:00',
      tz: had?.tz || (up?.mode === 'schedule' && up.tz) || d.tz || 'America/New_York',
      topics: (had?.topics || []).join('\n'),
      autoTopics: had ? had.autoTopics !== false : true,
      stopAfter: had?.stopAfter || 0,
      approve: !!up?.approve,
      ifLate: up?.ifLate || 'post',
    }
  }
  function srHistoryHtml(h) {
    const when = (day) => { const [y, m, d] = String(day).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }) }
    if (!h?.length) return ''
    return `<small>Recent days</small><ul class="bs-sr-hist">${h.slice(0, 5).map((x) => `<li${x.status === 'skipped' ? ' class="is-bad"' : ''}><b>${esc(when(x.day))}</b> ${x.status === 'skipped' ? 'Skipped: ' + esc(x.note || '') : esc(x.topic || 'Episode')}</li>`).join('')}</ul>`
  }
  function srHtml(p) {
    const s = sr.s
    const had = srOf(p.id)
    const connected = (ytData?.accounts || []).some((x) => !x.needsReconnect)
    const tzs = YT_TZS.some(([v]) => v === s?.tz) ? YT_TZS : [[s?.tz, s?.tz], ...YT_TZS]
    const cost = epCost(p, durationSeconds(p.durationId))
    const chips = (name, list, cur) => `<div class="bs-chips">${list.map(([v, l]) => `<button type="button" class="bs-chip${String(cur) === String(v) ? ' is-on' : ''}" data-bs-s${name}="${esc(v)}" aria-pressed="${String(cur) === String(v)}">${esc(l)}</button>`).join('')}</div>`
    let body
    if (sr.busy || !s) body = '<p class="bs-yt-sub">Loading…</p>'
    else if (!connected) {
      body = `<p class="bs-yt-sub">Episodes post through this channel’s YouTube uploads, so connect YouTube first. You only do this once.</p>
        <div class="bs-quick-f"><button type="button" class="bs-btn is-primary" data-bs-syt>Set up YouTube</button></div>`
    } else {
      const next = had?.on && had.next ? `<p class="bs-yt-note">Next episode posts ${esc(ytWhen(had.next.postAt))}${had.next.topic ? ': ' + esc(had.next.topic) : ''}.</p>` : ''
      // Make one now sits at the top, where it's seen without scrolling: an extra episode, straight away.
      const now = had?.on ? `<div class="bs-sr-now"><div class="bs-sr-now-h"><small>Make one now</small><button type="button" class="bs-btn is-primary" data-bs-snow${sr.nowBusy ? ' disabled aria-busy="true"' : ''}>${sr.nowBusy ? 'Starting…' : 'Make one now'}</button></div>
          ${chips('npost', [['private', 'Private on YouTube'], ['public', 'Public on YouTube'], ['none', 'Don’t post it']], sr.post || 'private')}
          <p class="bs-yt-note">An extra episode straight away, about ${cost.toLocaleString('en-US')} credits. The daily ones carry on as planned.</p>${sr.nowBusy ? '<p class="bs-yt-note" role="status">Picking a topic and starting the team. This can take up to a minute.</p>' : ''}${sr.nowMsg ? `<p class="bs-yt-note is-bad" role="alert">${esc(sr.nowMsg)}</p>` : ''}</div>` : ''
      // A switch for the one on/off setting; it carries the value a press sets, so the data-bs-son handler is unchanged.
      body = `${now}<div class="bs-toggle"><small id="bs-son-l">Make a new episode every day</small>${switchHtml('data-bs-son', s.on, 'bs-son-l')}</div>
        ${s.on ? `<div class="bs-yt-row"><label for="bs-stime">Posts every day at</label><input type="time" id="bs-stime" class="bs-qin" value="${esc(s.time)}" data-bs-stime><label class="sr-only" for="bs-stz">Time zone</label>${ddHtml({ label: 'Time zone', attrs: 'id="bs-stz" data-bs-stz', value: s.tz, options: tzs.map(([v, l]) => ({ v, l })) })}</div>
        <label for="bs-stopics"><small>Topics, in order (optional, one per line)</small></label>
        <textarea id="bs-stopics" class="bs-qin bs-etext" rows="4" maxlength="12000" placeholder="One topic per line. Leave empty and TubeOps picks a topic each day." data-bs-stopics>${esc(s.topics)}</textarea>
        <small>When the list is empty</small>
        ${chips('auto', [['1', 'Pick trending topics'], ['0', 'Stop making episodes']], s.autoTopics ? '1' : '0')}
        <small>How many episodes</small>
        ${chips('stop', SR_STOP, s.stopAfter)}
        ${approveHtml('sr', !!s.approve, s.ifLate, 'episode')}
        <p class="bs-yt-note">Each episode uses this channel’s style, narrator and length, about ${cost.toLocaleString('en-US')} credits. It starts being made 3 hours before it posts. A day without enough credits is skipped, and 3 skipped days in a row pause the series.</p>` : ''}
        ${next}
        ${had?.error ? `<p class="bs-yt-note is-bad">${esc(had.error)}</p>` : ''}
        ${srHistoryHtml(had?.history)}`
    }
    return `<div class="bs-player" data-bs-sclose role="dialog" aria-label="Daily series"><form class="bs-quick bs-yt bs-sr" data-bs-sform>
      <h2>Daily series</h2>
      <p class="bs-yt-sub">TubeOps makes a new episode of ${esc(p.name)} every day and posts it to YouTube at your time, even with TubeOps closed.</p>
      ${body}
      <p class="bs-yt-msg${sr.bad ? ' is-bad' : ''}" role="status">${esc(sr.msg || '')}</p>
      <div class="bs-quick-f"><span class="bs-sp"></span><button type="button" class="bs-btn" data-bs-sclose>Cancel</button>${connected && s ? `<button type="submit" class="bs-btn is-primary"${sr.busy ? ' disabled' : ''}>Save</button>` : ''}</div>
    </form></div>`
  }
  function bindSr() {
    const q = (sel) => root.querySelectorAll(sel)
    // Typed topics are kept when a button redraws the box.
    const keepTopics = () => { const t = root.querySelector('[data-bs-stopics]'); if (t && sr?.s) sr.s.topics = t.value }
    root.querySelector('[data-bs-sform]')?.addEventListener('input', () => { if (sr) sr.touched = true })
    root.querySelector('[data-bs-sform]')?.addEventListener('click', (e) => { if (sr && e.target.closest('.bs-chip,.bs-switch,[data-bs-stz]') && !e.target.closest('.bs-sr-now')) sr.touched = true })
    q('[data-bs-sclose]').forEach((b) => b.addEventListener('click', (e) => { if (e.target === b) { sr = null; render() } }))
    q('[data-bs-snpost]').forEach((b) => b.addEventListener('click', () => { keepTopics(); sr.post = b.dataset.bsSnpost; render() }))
    q('[data-bs-sra]').forEach((b) => b.addEventListener('click', () => { keepTopics(); sr.s.approve = b.dataset.bsSra === '1'; sr.touched = true; render() }))
    q('[data-bs-srl]').forEach((b) => b.addEventListener('click', () => { keepTopics(); sr.s.ifLate = b.dataset.bsSrl; sr.touched = true; render() }))
    root.querySelector('[data-bs-snow]')?.addEventListener('click', async () => {
      if (!sr || sr.nowBusy) return
      if (window.requireActivePlan && !window.requireActivePlan({ reason: 'create_video' })) return
      keepTopics()
      const id = chan
      sr.nowBusy = true; sr.nowMsg = ''
      render()
      try {
        const out = await seriesMakeNow(id, { post: sr.post || 'private' })
        if (out.series) srData = { ...(srData || {}), series: { ...(srData?.series || {}), [id]: out.series } }
        sr = null
        toast(`An episode${out.episode?.topic ? ` about “${out.episode.topic}”` : ''} is being made now.`, 4500)
        if (out.episode?.runId) return followEpisode(id, out.episode.runId)
        render()
      } catch (e) {
        if (sr) { sr.nowBusy = false; sr.nowMsg = e.message || 'The episode couldn’t be started.' }
        render()
      }
    })
    q('[data-bs-son]').forEach((b) => b.addEventListener('click', () => { keepTopics(); sr.s.on = b.dataset.bsSon === '1'; render() }))
    q('[data-bs-sauto]').forEach((b) => b.addEventListener('click', () => { keepTopics(); sr.s.autoTopics = b.dataset.bsSauto === '1'; render() }))
    q('[data-bs-sstop]').forEach((b) => b.addEventListener('click', () => { keepTopics(); sr.s.stopAfter = Number(b.dataset.bsSstop) || 0; render() }))
    root.querySelector('[data-bs-stime]')?.addEventListener('change', (e) => { keepTopics(); sr.s.time = e.target.value || '15:00'; render() })
    root.querySelector('[data-bs-stz]')?.addEventListener('change', (e) => { keepTopics(); sr.s.tz = e.target.value; render() })
    root.querySelector('[data-bs-stopics]')?.addEventListener('input', (e) => { sr.s.topics = e.target.value })
    root.querySelector('[data-bs-syt]')?.addEventListener('click', () => {
      sr = null
      if (!SERIES) return openYt()
      try { window.switchPanel?.('brand') } catch (_) {}
      try { window.brandStudio?.openChannel?.(chan) } catch (_) {}
    })
    root.querySelector('[data-bs-sform]')?.addEventListener('submit', async (e) => {
      e.preventDefault()
      if (!sr?.s || sr.busy) return
      keepTopics()
      if (sr.s.on && window.requireActivePlan && !window.requireActivePlan({ reason: 'create_video' })) return
      const topics = sr.s.topics.split('\n').map((t) => t.trim()).filter((t) => t.length >= 3)
      if (sr.s.on && !topics.length && !sr.s.autoTopics) { sr.msg = 'Add some topics, or let TubeOps pick trending ones.'; sr.bad = true; render(); return }
      sr.busy = true; sr.msg = 'Saving…'; sr.bad = false
      render()
      try {
        const out = await seriesSave(chan, { on: sr.s.on, time: sr.s.time, tz: sr.s.tz, topics, autoTopics: sr.s.autoTopics, stopAfter: sr.s.stopAfter, approve: !!sr.s.approve, ifLate: sr.s.ifLate || 'post' })
        srData = { ...(srData || {}), series: { ...(srData?.series || {}), [chan]: out.series } }
        if (out.upload) ytData = { ...(ytData || {}), channels: { ...(ytData?.channels || {}), [chan]: out.upload } }
        sr = null
        render()
        toast(out.series.on && out.series.next ? 'Daily series on. First episode posts ' + ytWhen(out.series.next.postAt) : 'Daily series off for this channel', 3200)
      } catch (err) {
        if (sr) { sr.busy = false; sr.msg = err.message || 'Could not save'; sr.bad = true; render() }
      }
    })
  }

  /** Channel ideas for a genre, ranked by how their niche does on YouTube (shared, kept 3 days on the server); null if they don't come in time. */
  async function rankedIdeas(genre) {
    if (nicheLists[genre]) return nicheLists[genre]
    try {
      const r = await Promise.race([fetch('/api/youtube/niches?type=' + encodeURIComponent(genre)).then((x) => (x.ok ? x.json() : null)), new Promise((res) => setTimeout(() => res(null), 15000))])
      if (Array.isArray(r?.ideas) && r.ideas.some((x) => x.top?.length)) return (nicheLists[genre] = r.ideas)
    } catch (_) {}
    return null
  }
  const shortViews = (n) => { const x = Number(n) || 0; return x >= 1e9 ? +(x / 1e9).toFixed(1) + 'B' : x >= 1e6 ? +(x / 1e6).toFixed(1) + 'M' : x >= 1e3 ? Math.round(x / 1e3) + 'K' : String(x) }
  /** Real archive footage, as Create channel sets a Documentary: no drawn scenes or character, and its lengths. */
  function makeDocumentary() {
    draft.visualStyle = 'doc_footage'
    draft.visualMode = 'cheapest'
    draft.characterUrl = ''
    draft.characterDesc = ''
    const f = documentaryFormat({ style: 'doc_footage', aspect: draft.aspect, durationId: draft.durationId })
    draft.aspect = f.aspect
    draft.durationId = f.durationId
  }
  /** Pick a genre: its script angle and captions; a new channel also takes its first style. */
  function applyGenre(id) {
    const g = genreById(id)
    if (!g || !draft) return
    lookPicked = true
    draft.genre = g.id
    draft.angle = g.angle
    if (!draft.captionStyle) draft.captions = g.captions
    const isNew = !(api()?.list() || []).some((p) => p.id === draft.id)
    if (g.id === 'documentary') makeDocumentary()
    else if (isNew || usesFootage(draft.visualStyle)) draft.visualStyle = g.styles[0]
  }
  function bindAboutTools() {
    const about = () => { const box = root.querySelector('[data-bs-about]'); if (box && draft) draft.about = box.value }
    root.querySelector('[data-bs-auto]')?.addEventListener('click', async () => {
      if (autoBusy || !draft) return
      about()
      if (!draft.genre) applyGenre('history')
      const genre = draft.genre
      autoBusy = true; autoWhy = ''; refNote = ''
      render({ keep: true })
      // The best ideas for this genre on YouTube right now, one per click; without the ranking, a ready-made one.
      const ranked = await rankedIdeas(genre)
      let text = ''
      if (ranked) {
        let k = nicheNext[genre] || 0
        if (ranked[k % ranked.length].idea === draft?.about) k++
        const pick = ranked[k % ranked.length]
        nicheNext[genre] = k + 1
        text = pick.idea
        const views = (pick.top || []).map(shortViews).join(' · ')
        autoWhy = (views ? `Picked from what does well on YouTube. Top videos in this niche: ${views} views` : '') + (pick.footage != null ? `${views ? ' · ' : ''}${pick.footage} real photos and films in the archives` : '')
      } else {
        const list = GENRE_IDEAS[genre] || GENRE_IDEAS.history
        let k = nicheNext[genre] ?? Math.floor(Math.random() * list.length)
        if (list[k % list.length] === draft?.about) k++
        text = list[k % list.length]
        nicheNext[genre] = k + 1
      }
      autoBusy = false
      if (!draft || view !== 'edit') return
      draft.about = text
      render({ keep: true })
    })
    root.querySelector('[data-bs-ref-open]')?.addEventListener('click', () => { about(); refOpen = !refOpen; refErr = ''; render({ keep: true }); root.querySelector('[data-bs-ref-in]')?.focus() })
    root.querySelector('[data-bs-ref-clear]')?.addEventListener('click', () => { refNote = ''; render({ keep: true }) })
    const refIn = root.querySelector('[data-bs-ref-in]')
    const readRef = async () => {
      const url = refIn?.value.trim()
      if (!url || refBusy) return
      about()
      refBusy = true; refErr = ''
      render({ keep: true })
      const box = root.querySelector('[data-bs-ref-in]'); if (box) box.value = url
      try {
        if (!window.fvReadReference) throw new Error('Reading a channel isn’t available here.')
        const out = await window.fvReadReference(url)
        if (!out?.about) throw new Error('Could not read that channel.')
        if (!draft) return
        // Like the start box: what it's about, its genre and niche, and the way its scripts are told.
        draft.about = String(out.about).slice(0, 300)
        if (genreById(out.genre)) applyGenre(out.genre)
        if (out.niche) draft.niche = out.niche
        if (out.angle && out.angle !== 'auto') draft.angle = out.angle
        refNote = `Read ${out.channel?.title || 'that channel'}${out.summary ? ': ' + out.summary : ''}. Check the description above.`
        autoWhy = ''
        refOpen = false
      } catch (e) { refErr = e?.message || 'Could not read that channel.' }
      refBusy = false
      render({ keep: true })
    }
    root.querySelector('[data-bs-ref-go]')?.addEventListener('click', readRef)
    refIn?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); readRef() } })
  }

  // ── the Series page (mode 'series'): the account's daily series, and Create series ──
  const srChips = (name, list, cur) => `<div class="bs-chips">${list.map(([v, l]) => `<button type="button" class="bs-chip${String(cur) === String(v) ? ' is-on' : ''}" data-bs-s${name}="${esc(v)}" aria-pressed="${String(cur) === String(v)}">${esc(l)}</button>`).join('')}</div>`
  /** An on/off switch: its attribute holds the value a press sets ('1' or '0'), the same as the On/Off chips did. */
  const switchHtml = (attr, on, labelledBy) => `<button type="button" class="bs-switch" role="switch" aria-checked="${!!on}" aria-labelledby="${labelledBy}" ${attr}="${on ? '0' : '1'}"><i aria-hidden="true"></i></button>`
  const createBtn = () => `<button type="button" class="bs-btn is-primary" data-bs-screate${creating ? ' disabled aria-busy="true"' : ''}>${creating ? 'Creating…' : 'Create series'}</button>`
  const makeBtns = () => {
    const ok = (ytData?.accounts || []).some((x) => x.id === sdraft?.account && !x.needsReconnect)
    // The first episode's credit estimate sits inside the button, as Higgsfield shows a cost on Generate.
    let cost = 0
    try { cost = draft ? epCost(draft, durationSeconds(draft.durationId)) : 0 } catch (_) {}
    const costTag = cost > 0 ? `<span class="bs-cost">~${cost.toLocaleString('en-US')} credits</span>` : ''
    return `<span class="bs-mkbtns"><button type="button" class="bs-btn" data-bs-screate${creating ? ' disabled' : ''}>Create without one</button><button type="button" class="bs-btn is-primary" data-bs-smakenow${creating || !ok ? ' disabled' : ''}${creating ? ' aria-busy="true"' : ''}>${creating ? 'Starting…' : `Create and make it now${costTag}`}</button></span>`
  }
  // How loud the music sits under the narrator (the renderer's music volume, 1 = as loud as the voice).
  const MUSIC_VOLUMES = [{ v: 0.1, l: 'Quiet' }, { v: 0.2, l: 'Medium' }, { v: 0.3, l: 'Loud' }]
  const SR_DRAFT_KEY = 'tubeops_series_draft' // Create series, kept while Google's connect page has the tab
  const tzLabel = (tz) => (YT_TZS.find(([v]) => v === tz) || [])[1] || tz
  const onLocalCopy = () => { try { return /^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname) } catch (_) { return false } }
  /** Why a series can't be saved here, or '' when it can. */
  const seriesOffNote = () => (!srData || srData.available ? '' : onLocalCopy()
    ? 'This local copy can’t save series. You can go through the steps here; create real series on tubeops.pro.'
    : srData.loadError
    ? `Couldn’t load your series (${srData.loadError.replace(/[.\s]+$/, '')}). Reload the page to try again.`
    : 'Daily series aren’t switched on for TubeOps yet.')

  /** Episodes of a series waiting for the creator's OK (Approve before posting), newest first. */
  const asks = (id) => (srData?.episodes?.[id] || []).filter((r) => r.upload?.status === 'awaiting')
  function seriesListHtml() {
    const list = api()?.list() || []
    const byId = new Map(list.map((p) => [p.id, p]))
    const rows = Object.entries(srData?.series || {}).filter(([id]) => byId.has(id)).map(([id, s]) => ({ p: byId.get(id), s }))
      .sort((x, y) => (y.s.on - x.s.on) || x.p.name.localeCompare(y.p.name))
    const others = list.filter((p) => !srData?.series?.[p.id]?.on)
    const card = ({ p, s }) => {
      const style = visualStyleById(p.visualStyle) || visualStyleById(DEFAULT_STYLE)
      const pic = bannerSrc(p.bannerUrl) || styleSample(style.id, p.genre)
      const status = s.on ? `On · every day at ${ytTime12(s.time)}` : s.error ? 'Paused' : 'Off'
      const noYt = !s.on && !(ytData?.channels?.[p.id]?.account)
      return `<div class="bs-ep bs-sr-card${s.on ? ' is-on' : ''}">
        <span class="bs-ep-pic is-ban"><img src="${esc(pic)}" alt=""${bannerTrimAttr(p.bannerUrl)}><i class="bs-ep-yt${s.on ? '' : ' is-bad'}${!s.on && s.error ? ' is-warn' : ''}">${esc(status)}</i></span>
        <span class="bs-ep-row"><strong title="${esc(p.name)}">${esc(p.name)}</strong><small>${esc(style.name)} · ${s.made} episode${s.made === 1 ? '' : 's'} made · ${esc(tzLabel(s.tz))}</small></span>
        ${s.on && s.next ? `<small class="bs-sr-line">Next: ${esc(ytWhen(s.next.postAt))}${s.next.topic ? ' · ' + esc(s.next.topic) : ''}</small>` : ''}
        ${asks(p.id).length ? `<small class="bs-sr-line is-ask">${asks(p.id).length} episode${asks(p.id).length === 1 ? ' needs' : 's need'} your OK before ${asks(p.id).length === 1 ? 'it goes' : 'they go'} to YouTube. <button type="button" class="bs-qmore" data-bs-sreview="${esc(p.id)}" data-run="${esc(asks(p.id)[0].runId)}">Review</button></small>` : ''}
        ${s.error ? `<small class="bs-sr-line is-bad">${esc(s.error)}</small>` : noYt ? '<small class="bs-sr-line">Connect it to YouTube to start: open the channel, then YouTube.</small>' : ''}
        <span class="bs-sr-acts"><button type="button" class="bs-btn" data-bs-sopen="${esc(p.id)}">Open channel</button><button type="button" class="bs-btn" data-bs-sedit="${esc(p.id)}">Settings</button>${s.on ? `<button type="button" class="bs-btn" data-bs-smake="${esc(p.id)}" title="Make an episode straight away, private on YouTube">Make one now</button>` : ''}<button type="button" class="bs-btn${s.on ? '' : ' is-primary'}" data-bs-stoggle="${esc(p.id)}">${s.on ? 'Turn off' : 'Turn on'}</button></span>
      </div>`
    }
    const off = srData && !srData.available
    // Loading: cards shaped like the real ones (they fade in only after 300ms, so a fast load never flashes them).
    const skel = '<div class="bs-ep bs-sr-card bs-skel-card" aria-hidden="true"><span class="bs-skel is-ban"></span><span class="bs-skel is-l1"></span><span class="bs-skel is-l2"></span><span class="bs-skel-acts"><span class="bs-skel"></span><span class="bs-skel"></span></span></div>'
    // No series yet: a hero (headline, Create series, the channels it could run on) and how it works.
    // On a copy that can't save series the notice shows as a small pill; the steps still open.
    // Still loading: the layout this account had last time. No series then (or never loaded here): the hero, not empty cards.
    const empty = srData ? !rows.length : lastSeriesCount() <= 0
    const existing = others.length && !off && !srCap ? `<details class="bs-sr-add bs-sr-hero-add"><summary>Start on a channel you already have</summary><div class="bs-chips">${others.map((p) => `<button type="button" class="bs-chip" data-bs-sedit="${esc(p.id)}">${esc(p.name)}</button>`).join('')}</div></details>` : ''
    // No series yet: the headline and Create series (or start on a channel you have) on the left, the banner on the right.
    const heroHtml = `<section class="bs-sr-hero" aria-labelledby="bs-sr-hero-h">
        <div class="bs-srb">
          <div class="bs-srb-c">
            <p class="bs-srb-eyebrow">New · Daily series</p>
            <h1 id="bs-sr-hero-h">One style.<br>A new episode every day.</h1>
            <p class="bs-srb-p">Pick a look once. TubeOps writes, voices and edits an episode every day and posts it to YouTube at your time, even with TubeOps closed.</p>
            <div class="bs-sr-hero-acts"><button type="button" class="bs-btn bs-srb-go" data-bs-snew>${ICO.plus}Create series</button>${existing}</div>
            ${off ? `<p class="bs-sr-pill" role="note"><i aria-hidden="true">i</i>${esc(seriesOffNote())}</p>` : ''}
          </div>
          ${srBannerCanvas()}
        </div>
        <ol class="bs-sr-how" aria-label="How it works">
          ${[
            [['agent'], 'Pick a style', 'Genre, art style, narrator and captions.'],
            [['script', 'voice', 'editor'], 'We make an episode every day', 'Script, voice, scenes and edit, about 3 hours ahead.'],
            [['publish'], 'It posts to YouTube automatically', 'At your time, or waits for your OK.'],
          ].map(([bots, title, line]) => `<li><span class="bs-sr-bots" aria-hidden="true">${bots.map((b) => botSvg(b)).join('')}</span><span><b>${title}</b><small>${line}</small></span></li>`).join('')}
        </ol>
      </section>`
    if (empty) {
      return `<div class="bs bs-chan bs-mine bs-series is-empty">
      <div class="bs-crumb2"><button type="button" data-bs-home>‹ Home</button><span>/</span><b>Series</b></div>
      ${heroHtml}
      ${srCap ? `<div class="bs-sr-cap" role="status"><b>All your channels are in use</b><p>${esc(srCap.message)} A series can also run on a channel you already have${others.length ? ':' : '.'}</p>${others.length ? `<div class="bs-chips">${others.map((p) => `<button type="button" class="bs-chip" data-bs-sedit="${esc(p.id)}">${esc(p.name)}</button>`).join('')}</div>` : ''}<div class="bs-sr-cap-acts">${srCap.upgradeName ? `<button type="button" class="bs-btn" data-bs-supgrade>See ${esc(srCap.upgradeName)}</button>` : ''}<button type="button" class="bs-btn" data-bs-scapx>Close</button></div></div>` : ''}
      ${sr && byId.get(chan) ? srHtml(byId.get(chan)) : ''}
    </div>`
    }
    return `<div class="bs bs-chan bs-mine bs-series">
      <div class="bs-crumb2"><button type="button" data-bs-home>‹ Home</button><span>/</span><b>Series</b></div>
      <header class="bs-sr-head"><div>
        <h1>Series</h1>
        <p class="bs-sub">A series is a channel that makes a new episode every day in its own style and posts it to YouTube at your time, even with TubeOps closed.</p>
        ${!srData ? '<p class="sr-only" role="status">Loading your series…</p>' : off ? `<p class="bs-sub">${esc(seriesOffNote())}</p>` : ''}
      </div>${rows.length ? `<button type="button" class="bs-btn is-primary" data-bs-snew>${ICO.plus}Create series</button>` : ''}</header>
      <div class="bs-eps">
        <button type="button" class="bs-ep is-new" data-bs-snew><span class="bs-ep-pic"><i class="bs-ep-plus">${ICO.plus}</i></span><strong>Create new series</strong><small>A new episode every day, posted for you</small></button>
        ${!srData ? skel.repeat(3) : ''}${rows.map(card).join('')}
      </div>
      ${srCap ? `<div class="bs-sr-cap" role="status"><b>All your channels are in use</b><p>${esc(srCap.message)} A series can also run on a channel you already have${others.length ? ':' : '.'}</p>${others.length ? `<div class="bs-chips">${others.map((p) => `<button type="button" class="bs-chip" data-bs-sedit="${esc(p.id)}">${esc(p.name)}</button>`).join('')}</div>` : ''}<div class="bs-sr-cap-acts">${srCap.upgradeName ? `<button type="button" class="bs-btn" data-bs-supgrade>See ${esc(srCap.upgradeName)}</button>` : ''}<button type="button" class="bs-btn" data-bs-scapx>Close</button></div></div>` : ''}
      ${others.length && !off && srData && !srCap ? `<details class="bs-sr-add"><summary>Start a series on a channel you already have</summary><div class="bs-chips">${others.map((p) => `<button type="button" class="bs-chip" data-bs-sedit="${esc(p.id)}">${esc(p.name)}</button>`).join('')}</div></details>` : ''}
      ${sr && byId.get(chan) ? srHtml(byId.get(chan)) : ''}
    </div>`
  }

  /**
   * The Series banner's right side, drawn like a canvas: today's episode, the agents' notes as they work, a line to
   * the episodes still to come and the post going out. The three 16:9 frames are three scenes in one style (History
   * Cartoon: our sample plus two more drawn in it, in /assets), as a real series keeps one look. Decoration only.
   */
  function srBannerCanvas() {
    const ep = (n) => `/assets/series-ep-${n}.jpg`
    const imgIco = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5-8 8"/></svg>'
    const branchIco = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="7" r="2"/><path d="M6 7v10M18 9c0 5-6 4-11 8"/></svg>'
    const cursor = (cls) => `<svg class="bs-srb-cursor ${cls}" viewBox="0 0 24 24"><path d="M4 3l16 7-7 2-3 7z"/></svg>`
    return `<div class="bs-srb-canvas" aria-hidden="true">
            <span class="bs-srb-lab is-a">${imgIco}Today’s episode</span>
            <figure class="bs-srb-ep is-main"><img src="${ep(1)}" alt="" decoding="async"><i class="bs-srb-play"></i><figcaption>${botSvg('editor')}<span><b>Episode 14</b><small>Ready at 12:00 PM</small></span></figcaption></figure>
            ${cursor('is-1')}<span class="bs-srb-bubble"><b>Script</b><span>Episode 15 is written</span></span>
            <svg class="bs-srb-line" viewBox="0 0 100 50" preserveAspectRatio="none"><path d="M1 47C30 47 46 6 99 3" vector-effect="non-scaling-stroke"/></svg>
            <i class="bs-srb-dot is-1"></i><i class="bs-srb-dot is-2"></i>
            <span class="bs-srb-lab is-b">${branchIco}Every day after</span>
            <figure class="bs-srb-ep is-b"><img src="${ep(2)}" alt="" decoding="async"><figcaption>Tomorrow</figcaption></figure>
            <figure class="bs-srb-ep is-c"><img src="${ep(3)}" alt="" decoding="async"><figcaption>Friday</figcaption></figure>
            <span class="bs-srb-note">History channel. One episode a day, posted at 3 PM.</span>
            ${cursor('is-2')}<span class="bs-srb-posted">${botSvg('publish')}Posted to YouTube · 3:00 PM</span>
          </div>`
  }

  /** Start Create series: the channel steps from a fresh channel, then music, YouTube and schedule. */
  function newSeries() {
    if (window.agentsChat?.canAddChannel?.() === false) {
      // A series is a new channel. At the plan's limit, say so on the page and offer the channels it has: no paywall
      // pops up (the account has a plan; it's only out of channel room).
      const cap = window.agentsChat?.channelCap?.()
      srCap = { message: cap?.message || 'Your plan has no room for another channel.', upgradeName: cap?.upgrade ? cap.upgradeName : '' }
      render()
      return
    }
    srCap = null
    const d = ytData?.defaults || {}
    sdraft = { music: null, musicTab: '', account: '', time: d.time || '15:00', tz: d.tz || 'America/New_York', topics: '', autoTopics: true, stopAfter: 0, ytMsg: '', ytBad: false, makeTopic: '', makePost: 'private', musicVolume: 0.2, approve: false, ifLate: 'post' }
    creating = false
    edit('', 'genre')
    // A new series starts unnamed: the name field invites a name instead of holding "My channel".
    if (draft) { draft.name = ''; render() }
  }

  /** Back from Google's connect page: Create series opens again where it was. */
  function restoreSeriesDraft() {
    let saved = null
    try { saved = JSON.parse(sessionStorage.getItem(SR_DRAFT_KEY) || 'null'); sessionStorage.removeItem(SR_DRAFT_KEY) } catch (_) {}
    if (!saved?.draft || !saved?.sdraft) return false
    // Only for the account that started it: another account signed in on this tab starts clean.
    if (!saved.who || saved.who !== whoKey()) return false
    srWho = saved.who
    draft = saved.draft
    lookPicked = true // it reached the YouTube step, past the look
    sdraft = { ...saved.sdraft, account: '', ytMsg: '', ytBad: false }
    tab = 'youtube'
    view = 'edit'
    ytData = null
    return true
  }

  /** Make now started an episode: open its channel with the pop-up that shows the agents making it. */
  async function followEpisode(id, runId) {
    try { await window.fvFollowRun?.(runId, id) } catch (_) {}
    if (SERIES) {
      try { window.switchPanel?.('brand') } catch (_) {}
      try { window.brandStudio?.openChannel?.(id, { live: true }) } catch (_) {}
    } else openChannel(id, { live: true })
  }

  async function createSeries(makeNow = false) {
    if (creating || !draft || !sdraft) return
    const mt = root.querySelector('[data-bs-mktopic]'); if (mt) sdraft.makeTopic = mt.value
    if (!lookPicked) { toast('Pick what kind of channel it is first.'); tab = 'genre'; render(); return }
    const t = root.querySelector('[data-bs-stopics]'); if (t) sdraft.topics = t.value
    if (!srData?.available) { toast(seriesOffNote() || 'Daily series aren’t switched on for TubeOps yet.', 5000); return }
    if (window.requireActivePlan && !window.requireActivePlan({ reason: 'create_video' })) return
    const topics = String(sdraft.topics || '').split('\n').map((x) => x.trim()).filter((x) => x.length >= 3)
    if (!topics.length && !sdraft.autoTopics) { toast('Add some topics, or let TubeOps pick trending ones.'); return }
    if (!draft.niche && !topics.length) { toast('Pick a niche on the Video step, or add topics, so TubeOps knows what to make.'); return }
    draft.name = (root.querySelector('[data-bs-chname]')?.value ?? draft.name ?? '').trim() || 'My series'
    // Never a series without a narrator: the Voice step's first pick when it was skipped.
    if (!draft.voiceId) { const raw = state()?.voices || []; const top = rankVoices(raw, voiceGroupFor({ genre: draft.genre, niche: draft.niche, about: draft.about }))[0]; if (top) draft.voiceId = top.id }
    const v = voiceOf(draft)
    if (v) draft.voiceLabel = v.label
    // YouTube may have been connected since the steps loaded it (another tab, or the channel's YouTube box): look again.
    if (!(ytData?.accounts || []).some((x) => !x.needsReconnect)) {
      await loadYt()
      if (ytData?.error) { toast(`Couldn’t check your YouTube connection (${String(ytData.error).replace(/[.\s]+$/, '')}). Try again.`, 5000); render(); return }
      if (!sdraft.account) sdraft.account = (ytData?.accounts || []).find((x) => !x.needsReconnect)?.id || ''
    }
    const account = (ytData?.accounts || []).some((x) => x.id === sdraft.account && !x.needsReconnect) ? sdraft.account : ''
    creating = true
    render()
    let p = null
    try {
      p = api()?.save(normalizeProfile(draft))
      if (!p?.id) throw new Error('Could not make the channel for this series.')
      const make = makeNow && account ? { topic: String(sdraft.makeTopic || '').trim(), post: sdraft.makePost || 'private' } : null
      const out = await seriesSave(p.id, { on: !!account, account, time: sdraft.time, tz: sdraft.tz, topics, autoTopics: sdraft.autoTopics, stopAfter: sdraft.stopAfter, music: Array.isArray(sdraft.music) ? sdraft.music : [], musicVolume: sdraft.musicVolume || 0.2, approve: !!sdraft.approve, ifLate: sdraft.ifLate || 'post' }, p, make)
      srData = { ...(srData || {}), series: { ...(srData?.series || {}), [p.id]: out.series } }
      if (out.upload) ytData = { ...(ytData || {}), channels: { ...(ytData?.channels || {}), [p.id]: out.upload } }
      creating = false; draft = null; sdraft = null; view = 'list'
      render()
      if (out.episode?.runId) { toast(`${p.name} is on. Episode 1${out.episode.topic ? ` (“${out.episode.topic}”)` : ''} is being made now.`, 4500); await followEpisode(p.id, out.episode.runId); return }
      else if (out.episode?.error) toast(`${p.name} is on, but episode 1 couldn’t start: ${out.episode.error}`, 7000)
      else toast(out.series.on && out.series.next ? `${p.name} is on. First episode posts ${ytWhen(out.series.next.postAt)}.` : `${p.name} is saved. Connect it to YouTube to start it.`, 4200)
    } catch (e) {
      creating = false
      // The channel was made even if the series wasn't: it stays, and the series can be turned on from the list.
      if (p?.id) { draft = null; sdraft = null; view = 'list'; await loadSeries(true) }
      render()
      toast(e.message || 'Could not create the series', 4200)
    }
  }

  function bindSeriesSteps() {
    const q = (sel) => root.querySelectorAll(sel)
    const keep = () => { const t = root.querySelector('[data-bs-stopics]'); if (t) sdraft.topics = t.value }
    q('[data-bs-mtab]').forEach((b) => b.addEventListener('click', () => { sdraft.musicTab = b.dataset.bsMtab; render({ keep: true }) }))
    q('[data-bs-mpick]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.bsMpick
      sdraft.music = sdraft.music.includes(id) ? sdraft.music.filter((x) => x !== id) : [...sdraft.music, id]
      render({ keep: true })
    }))
    q('[data-bs-mall]').forEach((b) => b.addEventListener('click', () => { sdraft.music = [...new Set([...sdraft.music, ...tracksFor(b.dataset.bsMall).map((t) => t.id)])]; render({ keep: true }) }))
    q('[data-bs-mclear]').forEach((b) => b.addEventListener('click', () => { sdraft.music = []; render({ keep: true }) }))
    q('[data-bs-smvol]').forEach((b) => b.addEventListener('click', () => { sdraft.musicVolume = Number(b.dataset.bsSmvol) || 0.2; render({ keep: true }) }))
    q('[data-bs-sacct]').forEach((b) => b.addEventListener('click', () => { sdraft.account = b.dataset.bsSacct; render() }))
    q('[data-bs-ytretry]').forEach((b) => b.addEventListener('click', () => { ytData = null; render() }))
    q('[data-bs-wza]').forEach((b) => b.addEventListener('click', () => { sdraft.approve = b.dataset.bsWza === '1'; render() }))
    q('[data-bs-wzl]').forEach((b) => b.addEventListener('click', () => { sdraft.ifLate = b.dataset.bsWzl; render() }))
    q('[data-bs-sauto]').forEach((b) => b.addEventListener('click', () => { keep(); sdraft.autoTopics = b.dataset.bsSauto === '1'; render() }))
    q('[data-bs-sstop]').forEach((b) => b.addEventListener('click', () => { keep(); sdraft.stopAfter = Number(b.dataset.bsSstop) || 0; render() }))
    root.querySelector('[data-bs-stime]')?.addEventListener('change', (e) => { keep(); sdraft.time = e.target.value || '15:00' })
    root.querySelector('[data-bs-stz]')?.addEventListener('change', (e) => { keep(); sdraft.tz = e.target.value })
    root.querySelector('[data-bs-stopics]')?.addEventListener('input', (e) => { sdraft.topics = e.target.value })
    q('[data-bs-screate]').forEach((b) => b.addEventListener('click', () => createSeries()))
    q('[data-bs-smakenow]').forEach((b) => b.addEventListener('click', () => createSeries(true)))
    q('[data-bs-mkpost]').forEach((b) => b.addEventListener('click', () => { const t = root.querySelector('[data-bs-mktopic]'); if (t) sdraft.makeTopic = t.value; sdraft.makePost = b.dataset.bsMkpost; render() }))
    root.querySelector('[data-bs-mktopic]')?.addEventListener('input', (e) => { sdraft.makeTopic = e.target.value })
    q('[data-bs-sconnect]').forEach((b) => b.addEventListener('click', async () => {
      // Google may send the page away and back: keep the series being made.
      try { sessionStorage.setItem(SR_DRAFT_KEY, JSON.stringify({ who: whoKey(), draft, sdraft })) } catch (_) {}
      sdraft.ytMsg = 'Waiting for Google…'; sdraft.ytBad = false
      render()
      try {
        const st = await youtubeConnect(location.pathname + location.search)
        if (st) {
          try { sessionStorage.removeItem(SR_DRAFT_KEY) } catch (_) {}
          ytData = null
          await loadYt()
          sdraft.account = ''
          sdraft.ytMsg = (ytData?.accounts || []).length ? '' : 'Google only gave TubeOps one-hour access, so episodes can’t post while you are away. Ask support to switch on lasting YouTube access.'
          sdraft.ytBad = !!sdraft.ytMsg
          if (view === 'edit') render()
        }
      } catch (e) { if (sdraft) { sdraft.ytMsg = e.message || 'Could not connect YouTube'; sdraft.ytBad = true; render() } }
    }))
  }

  function bindSeriesList() {
    const q = (sel) => root.querySelectorAll(sel)
    q('[data-bs-snew]').forEach((b) => b.addEventListener('click', () => newSeries()))
    q('[data-bs-scapx]').forEach((b) => b.addEventListener('click', () => { srCap = null; render() }))
    q('[data-bs-sreview]').forEach((b) => b.addEventListener('click', () => {
      try { window.switchPanel?.('brand') } catch (_) {}
      try { window.brandStudio?.openChannel?.(b.dataset.bsSreview, { episode: b.dataset.run }) } catch (_) {}
    }))
    q('[data-bs-supgrade]').forEach((b) => b.addEventListener('click', () => { try { window.openPaywall?.({ force: true, reason: 'upgrade' }) } catch (_) {} }))
    q('[data-bs-sopen]').forEach((b) => b.addEventListener('click', () => {
      try { window.switchPanel?.('brand') } catch (_) {}
      try { window.brandStudio?.openChannel?.(b.dataset.bsSopen) } catch (_) {}
    }))
    q('[data-bs-sedit]').forEach((b) => b.addEventListener('click', () => { srCap = null; chan = b.dataset.bsSedit; openSeries() }))
    q('[data-bs-stoggle]').forEach((b) => b.addEventListener('click', async () => {
      const id = b.dataset.bsStoggle
      const s = srOf(id)
      if (!s) return
      if (!s.on && window.requireActivePlan && !window.requireActivePlan({ reason: 'create_video' })) return
      b.disabled = true
      try {
        const out = await seriesSave(id, { ...s, on: !s.on })
        srData = { ...(srData || {}), series: { ...(srData?.series || {}), [id]: out.series } }
        toast(out.series.on ? 'Series on' : 'Series off')
      } catch (e) { toast(e.message || 'Could not change the series', 4200) }
      render()
    }))
    q('[data-bs-smake]').forEach((b) => b.addEventListener('click', async () => {
      const id = b.dataset.bsSmake
      if (window.requireActivePlan && !window.requireActivePlan({ reason: 'create_video' })) return
      b.disabled = true
      b.textContent = 'Starting…'
      try {
        const out = await seriesMakeNow(id, { post: 'private' })
        if (out.series) srData = { ...(srData || {}), series: { ...(srData?.series || {}), [id]: out.series } }
        toast(`An episode${out.episode?.topic ? ` about “${out.episode.topic}”` : ''} is being made now. It goes up private on YouTube.`, 4500)
        if (out.episode?.runId) return followEpisode(id, out.episode.runId)
      } catch (e) { toast(e.message || 'The episode couldn’t be started.', 6000) }
      render()
    }))
    if (sr) bindSr()
  }

  // ── one channel: its header and its episodes ──
  function channelHtml() {
    const a = api()
    const p = (a?.list() || []).find((x) => x.id === chan)
    if (!p) return listHtml()
    const style = visualStyleById(p.visualStyle) || visualStyleById(DEFAULT_STYLE)
    const v = voiceOf(p)
    const voice = v?.name || String(p.voiceLabel || '').split(' · ')[0] || 'Default voice'
    const kind = genreById(p.genre)?.name || 'Channel'
    if (!p.bannerUrl) { try { window.fvEnsureChannelBanner?.(p.id) } catch (_) {} }
    let eps = []
    eps = chanEps(p.id)
    const done = [...eps].filter((e) => !e.live).sort((x, y) => x.at - y.at)
    const num = (e) => (e.live ? done.length + 1 : done.indexOf(e) + 1)
    const ava = p.avatarUrl || styleSample(style.id, p.genre)
    // The episode being made shows which agent is on it.
    let nowAgent = 'manager'; let nowName = 'Manager'; let nowStage = null
    if (eps.some((e) => e.generating)) { try { const s = liveStatus(); const g = crewStage(liveState(), s); nowStage = g; nowAgent = g.agent || 'manager'; nowName = CREW[g.focus] || 'Manager' } catch (_) {} }
    cardSig = epsSig(eps)
    const card = (e) => `<button type="button" class="bs-ep" data-bs-ep="${esc(e.id)}"${e.video || e.live ? '' : ' disabled'}>
        <span class="bs-ep-pic">${e.generating && nowStage ? `<span class="bs-cw-stage is-mini" data-bs-cardstage data-key="${esc(nowStage.key)}" data-mode="${nowStage.mode}" aria-hidden="true">${stageHtml(nowStage)}</span>` : e.thumb ? `<img src="${esc(e.thumb)}" alt="" loading="lazy">` : ''}${e.generating ? `<i class="bs-ep-tag is-crew">${botSvg(nowAgent)}<span data-bs-cardwho>${esc(nowName)} is working</span></i>` : ytTag(e)}</span>
        <small>Episode #${num(e)}</small><strong title="${esc(e.title)}">${esc(e.title)}</strong></button>`
    const sel = playing && eps.find((e) => e.id === playing)
    if (playing && !(sel?.video || sel?.live)) playing = null
    return `<div class="bs bs-chan">
      ${p.bannerUrl ? `<div class="bs-chan-bg" aria-hidden="true"><img src="${esc(bannerSrc(p.bannerUrl))}" alt=""${bannerTrimAttr(p.bannerUrl)}></div>` : ''}
      <div class="bs-crumb2"><button type="button" data-bs-list>‹ Channels</button><span>/</span><b>${esc(p.name)}</b><span class="bs-sp"></span>${srData?.available || srData?.loadError ? `<button type="button" class="bs-btn" data-bs-series title="Make and post a new episode every day">Daily series${srOf(p.id)?.on ? ' · ' + esc(ytTime12(srOf(p.id).time)) : ''}</button>` : ''}<button type="button" class="bs-btn" data-bs-yt title="Upload this channel's videos to YouTube">YouTube${ytOn(p.id) ? ' · Auto' : ''}</button><button type="button" class="bs-btn" data-bs-quick>${ICO.edit}Edit</button></div>
      <header class="bs-chan-h">
        <img class="bs-chan-ava" src="${esc(ava)}" alt="">
        <div class="bs-chan-id"><small>${esc(kind)} channel</small><h1>${esc(p.name)}</h1><span>${eps.length} episode${eps.length === 1 ? '' : 's'}</span></div>
        <div class="bs-chan-facts">
          <button type="button" data-bs-pick="style" aria-label="Change style. Now ${esc(style.name)}"><img src="${esc(styleSample(style.id, p.genre))}" alt=""><span><b>${esc(style.name)}${CHEV}</b><small>Style</small></span></button>
          <button type="button" data-bs-pick="voice" aria-label="Change narrator. Now ${esc(voice)}"><i>${ICO.voice}</i><span><b>${esc(voice)}${CHEV}</b><small>Narrator</small></span></button>
          ${usesFootage(p.visualStyle)
            // A documentary is real footage: there is no still or animated to pick.
            ? `<div><i>${ICO.video}</i><span><b>Real footage</b><small>Video</small></span></div>`
            : `<button type="button" data-bs-pick="video" aria-label="Change video type. Now ${esc(videoKindOf(p.visualMode).name)}"><i>${ICO.video}</i><span><b>${esc(videoKindOf(p.visualMode).name)}${CHEV}</b><small>Video</small></span></button>`}
          <div><i>${ICO.cap}</i><span><b>${esc(kind)}</b><small>Category</small></span></div>
        </div>
      </header>
      <h2 class="bs-chan-h2">Episodes</h2>
      <div class="bs-eps">
        <button type="button" class="bs-ep is-new" data-bs-episode><span class="bs-ep-pic"><i class="bs-ep-plus">${ICO.plus}</i></span><strong>Create new episode</strong></button>
        ${eps.map(card).join('')}
      </div>
      ${ep ? (() => {
        const lens = lengthOptions(Number(window.fvDurationCap?.()) || Infinity)
        const open = lens.filter((o) => !o.locked)
        const len = lens.find((o) => o.id === ep.durationId) || lens[0]
        const at = Math.max(0, open.findIndex((o) => o.id === len.id))
        const locked = lens.find((o) => o.locked)
        const cost = epCost(p, len.seconds)
        return `<div class="bs-player" data-bs-eclose role="dialog" aria-label="Episode's topic"><form class="bs-quick bs-epf" data-bs-eform>
        <div class="bs-epf-h"><h2>Episode’s topic</h2><button type="button" class="bs-epf-x" data-bs-eclose aria-label="Close">×</button></div>
        <label class="sr-only" for="bs-etopic">What is this episode about?</label><textarea id="bs-etopic" class="bs-qin bs-etext" maxlength="200" placeholder="What is this episode about?">${esc(ep.topic)}</textarea>
        <label class="bs-eup"><span>${ep.scriptName ? esc(ep.scriptName) + ' · ' + ep.script.trim().split(/\s+/).length + ' words' : 'Upload your script'}</span><input type="file" accept=".txt,.md,text/plain,text/markdown" data-bs-escript id="bs-escript"></label>
        <small>Recommended</small>
        <div class="bs-etopics">${ep.busy ? '<div class="bs-eskel"></div><div class="bs-eskel"></div><div class="bs-eskel"></div><div class="bs-eskel"></div>' : ep.topics.map((t) => `<button type="button" class="bs-etopic${ep.topic === t ? ' is-on' : ''}" data-bs-epick="${esc(t)}" aria-pressed="${ep.topic === t}"><i></i>${esc(t)}</button>`).join('')}</div>
        <p class="bs-enone" role="status">${ep.busy ? 'Finding ideas. This can take 20 seconds. You can also type your own topic above.' : ep.failed ? 'The ideas didn’t load. Try again, or type your own topic above.' : ''}</p>
        <button type="button" class="bs-qmore bs-eregen" data-bs-eregen${ep.busy ? ' disabled' : ''}>${ep.busy ? 'Finding ideas…' : ep.failed ? '↻ Try again' : '↻ Generate new'}</button>
        <small>Video settings</small>
        <div class="bs-eset">
          <div class="bs-ewrap"><button type="button" class="bs-etile" data-bs-epop="aspect" aria-haspopup="true" aria-expanded="${ep.pop === 'aspect'}"><span>Aspect ratio</span><b data-bs-easpectlabel>${esc(ep.aspect)}</b>${CHEV}</button>
            <div class="bs-epop" data-bs-epopfor="aspect" role="menu" aria-label="Aspect ratio"${ep.pop === 'aspect' ? '' : ' hidden'}>${[['16:9', 'Wide, for YouTube videos'], ['9:16', usesFootage(p.visualStyle) ? 'Tall, for Shorts up to 90 seconds' : 'Tall, for Shorts']].map(([v, note]) => `<button type="button" class="bs-erow${ep.aspect === v ? ' is-on' : ''}" data-bs-easpect="${v}" role="menuitemradio" aria-checked="${ep.aspect === v}"><i class="bs-eshape${v === '9:16' ? ' is-tall' : ''}"></i><span><b>${v}</b><small>${note}</small></span></button>`).join('')}</div></div>
          <div class="bs-ewrap"><button type="button" class="bs-etile" data-bs-epop="len" aria-haspopup="true" aria-expanded="${ep.pop === 'len'}"><span>Length</span><b data-bs-elenlabel>${esc(len.label)}</b>${CHEV}</button>
            <div class="bs-epop is-len" data-bs-epopfor="len" role="group" aria-label="Length"${ep.pop === 'len' ? '' : ' hidden'}><h4>Length<b data-bs-elenlabel>${esc(len.label)}</b></h4><input type="range" min="0" max="${Math.max(0, open.length - 1)}" step="1" value="${at}" style="--p:${open.length > 1 ? (at / (open.length - 1)) * 100 : 100}%" data-bs-elen id="bs-elen" aria-label="Video length" aria-valuetext="${esc(len.label)}"><div class="bs-eends"><span>${esc(open[0]?.label || '')}</span><span>${esc(open[open.length - 1]?.label || '')}</span></div>${locked ? `<button type="button" class="bs-qmore" data-bs-elocked>Longer videos need the ${esc(locked.unlock)} plan</button>` : ''}</div></div>
        </div>
        <button type="submit" class="bs-btn is-primary bs-ego"><span>Generate episode · ${usesFootage(p.visualStyle) ? 'up to ' : ''}<span data-bs-ecost>${cost.toLocaleString('en-US')}</span> credits</span></button>
      </form></div>`
      })() : ''}
      ${pick ? pickHtml(p) : ''}
      ${yt ? ytHtml(p) : ''}
      ${sr ? srHtml(p) : ''}
      ${quick ? `<div class="bs-player" data-bs-qclose role="dialog" aria-label="Edit channel"><form class="bs-quick bs-qedit" data-bs-qform>
        <h2>Edit channel</h2>
        <label class="sr-only" for="bs-qname">Channel name</label><input id="bs-qname" class="bs-qin" maxlength="40" value="${esc(quick.name)}" autocomplete="off">
        <small>Banner</small>
        <label class="bs-qbanner"${quick.bannerUrl ? ` style="background-image:url('${esc(bannerSrc(quick.bannerUrl))}')"` : ''}><span>${quick.bannerUrl ? 'Change' : 'Add a banner'}</span><input type="file" accept="image/*" data-bs-qfile="bannerUrl" id="bs-qbanner"></label>
        <small>Avatar</small>
        <label class="bs-qava"${quick.avatarUrl ? ` style="background-image:url('${esc(quick.avatarUrl)}')"` : ''}><span>${quick.avatarUrl ? 'Change' : 'Add'}</span><input type="file" accept="image/*" data-bs-qfile="avatarUrl" id="bs-qava"></label>
        <div class="bs-quick-f"><button type="button" class="bs-btn" data-bs-edit="${esc(p.id)}">Style, narrator and captions</button><button type="button" class="bs-btn is-danger" data-bs-qdel>Delete channel</button><span class="bs-sp"></span><button type="button" class="bs-btn" data-bs-qclose>Cancel</button><button type="submit" class="bs-btn is-primary">Save</button></div>
      </form></div>` : ''}
      ${sel?.video ? playerHtml(sel, p, { ava, kind }) : sel?.live ? progressHtml(sel) : ''}
    </div>`
  }
  function liveState() { try { return window.fvAgentsState?.() || null } catch (_) { return null } }
  function liveStatus() {
    let proj = null
    try { proj = window.fvSceneProject?.() || null } catch (_) {}
    return episodeStatus(liveState(), proj)
  }
  const V = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
  const VI = {
    x: V('<path d="M6 6l12 12M18 6L6 18"/>'),
    play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.8v14.4a.8.8 0 0 0 1.2.7l11.6-7.2a.8.8 0 0 0 0-1.4L8.200 4.1A.8.8 0 0 0 7 4.800z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4.500" width="4.200" height="15" rx="1"/><rect x="13.800" y="4.500" width="4.200" height="15" rx="1"/></svg>',
    sound: V('<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z"/><path d="M15.500 9a4.200 4.200 0 0 1 0 6M18.300 6.500a8 8 0 0 1 0 11"/>'),
    muted: V('<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z"/><path d="M16 9.500l5 5M21 9.500l-5 5"/>'),
    full: V('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
    spark: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M10 4l1.800 5.200L17 11l-5.200 1.800L10 18l-1.800-5.200L3 11l5.200-1.800z"/><path d="M18.500 14l.9 2.600 2.600.9-2.600.9-.9 2.600-.9-2.600-2.600-.9 2.600-.9z"/></svg>',
    edit: V('<path d="M4 20L16 8M14 6l4 4M19 3v3M20.500 4.500h-3M6 4v3M7.500 5.500h-3"/>'),
    down: V('<path d="M12 4v11M8 11.500l4 4 4-4M4 16v4h16v-4"/>'),
    cover: V('<rect x="4" y="4" width="16" height="16" rx="2"/><circle cx="9" cy="9" r="1.500"/><path d="M5 17l5-4 3 2.500 3-3 4 4"/>'),
  }
  const vclock = (t) => { const n = Math.max(0, Math.floor(Number(t) || 0)); return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}` }
  /** A finished episode: the video, then its channel and what you can do with it. */
  function playerHtml(e, p, { ava, kind }) {
    return `<div class="bs-player" data-bs-close role="dialog" aria-modal="true" aria-label="${esc(e.title)}"><div class="bs-player-in bs-v">
      <div class="bs-v-h"><h2 title="${esc(e.title)}">${esc(e.title)}</h2><button type="button" class="bs-v-x" data-bs-vx aria-label="Close">${VI.x}</button></div>
      <div class="bs-v-s" data-bs-stage><video src="${esc(e.video)}" autoplay playsinline preload="metadata"></video>
        <div class="bs-v-err" data-bs-verr hidden>This video could not be loaded.</div>
        <div class="bs-v-c"><input type="range" min="0" max="1000" step="1" value="0" data-bs-seek aria-label="Seek">
          <div class="bs-v-r"><div><button type="button" data-bs-pp aria-label="Play">${VI.play}</button></div><span class="bs-v-t"><span data-bs-now>00:00</span> <i>/ <span data-bs-len>00:00</span></i></span>
            <div><button type="button" data-bs-mute aria-label="Mute">${VI.sound}</button><button type="button" data-bs-full aria-label="Full screen">${VI.full}</button></div></div></div></div>
      <div class="bs-v-b">
        <div class="bs-v-l"><b>${esc(e.title)}</b><button type="button" class="bs-v-new" data-bs-episode>${VI.spark}New episode</button></div>
        <div class="bs-v-l"><div class="bs-v-ch"><img src="${esc(ava)}" alt=""><span><strong>${esc(p.name)}</strong><small>${esc(kind)}</small></span></div>
          <div class="bs-v-a">${e.canEdit ? `<button type="button" data-bs-vedit>${VI.edit}Edit</button>` : ''}<button type="button" data-bs-dl="${esc(e.video)}" data-name="${esc(e.title)}.mp4">${VI.down}<span>Download</span></button>${e.thumb ? `<button type="button" data-bs-dl="${esc(e.thumb)}" data-name="${esc(e.title)} cover">${VI.cover}<span>Download cover</span></button>` : ''}</div></div>
        <p class="bs-v-kept is-edit">${esc(editText(e.editUntil))}</p>
        <p class="bs-v-yt" data-bs-ytline>${ytLineHtml(e)}</p>
        <div data-bs-review>${reviewHtml(e)}</div>
      </div></div></div>`
  }
  /** Until when it can be edited (its narration is only kept for a week), or ''. */
  function editText(at) { try { return window.fvEditNote?.(at) || '' } catch (_) { return '' } }
  /** Save a file to the computer (a plain link to another site would only open it). */
  async function saveFile(url, name) {
    // A fresh request: see lib/banner-trim.js.
    const r = await fetch(url, { credentials: 'omit', cache: 'reload' })
    if (!r.ok) throw new Error('HTTP ' + r.status)
    const blob = await r.blob()
    const ext = /\.[a-z0-9]{3,4}$/i.test(name) ? '' : '.' + ({ 'image/png': 'png', 'image/webp': 'webp' }[blob.type] || 'jpg')
    const href = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = href
    link.download = (name + ext).replace(/[\\/:*?"<>|]+/g, '').slice(-120)
    document.body.appendChild(link); link.click(); link.remove()
    setTimeout(() => URL.revokeObjectURL(href), 60000)
  }
  function bindPlayer(a) {
    const v = root.querySelector('.bs-v video')
    if (!v) return
    const q = (s) => root.querySelector(s)
    const stage = q('[data-bs-stage]'); const seek = q('[data-bs-seek]'); const pp = q('[data-bs-pp]'); const mute = q('[data-bs-mute]')
    // Kept here: a closing video still sends events after the pop-up is gone.
    const nowEl = q('[data-bs-now]'); const lenEl = q('[data-bs-len]'); const errEl = q('[data-bs-verr]'); const ctl = q('.bs-v-c')
    let quiet = 0
    let dragging = false
    const wake = () => { clearTimeout(quiet); stage.classList.remove('is-quiet'); if (!v.paused) quiet = setTimeout(() => stage.classList.add('is-quiet'), 2500) }
    const paint = () => {
      const len = Number.isFinite(v.duration) ? v.duration : 0
      const k = len ? v.currentTime / len : 0
      if (!dragging) seek.value = String(Math.round(k * 1000))
      seek.style.setProperty('--p', (Number(seek.value) / 10) + '%')
      nowEl.textContent = vclock(v.currentTime); lenEl.textContent = vclock(len)
      seek.setAttribute('aria-valuetext', `${vclock(v.currentTime)} of ${vclock(len)}`)
    }
    const playState = () => { pp.innerHTML = v.paused ? VI.play : VI.pause; pp.setAttribute('aria-label', v.paused ? 'Play' : 'Pause'); wake() }
    const toggle = () => { if (v.paused) v.play().catch(() => {}); else v.pause() }
    ;['timeupdate', 'loadedmetadata', 'durationchange', 'seeked'].forEach((n) => v.addEventListener(n, paint))
    ;['play', 'pause', 'ended'].forEach((n) => v.addEventListener(n, playState))
    v.addEventListener('volumechange', () => { mute.innerHTML = v.muted ? VI.muted : VI.sound; mute.setAttribute('aria-label', v.muted ? 'Unmute' : 'Mute') })
    v.addEventListener('error', () => { errEl.hidden = false; ctl.style.display = 'none' })
    v.addEventListener('click', toggle)
    pp.addEventListener('click', toggle)
    mute.addEventListener('click', () => { v.muted = !v.muted })
    q('[data-bs-full]').addEventListener('click', () => {
      if (document.fullscreenElement) return document.exitFullscreen?.()
      if (stage.requestFullscreen) return stage.requestFullscreen().catch(() => {})
      v.webkitEnterFullscreen?.() // iPhone
    })
    seek.addEventListener('input', () => { dragging = true; if (Number.isFinite(v.duration)) v.currentTime = (Number(seek.value) / 1000) * v.duration; seek.style.setProperty('--p', (Number(seek.value) / 10) + '%') })
    seek.addEventListener('change', () => { dragging = false; paint() })
    ;['pointermove', 'pointerdown', 'keydown'].forEach((n) => stage.addEventListener(n, wake))
    root.querySelector('[data-bs-vx]').addEventListener('click', () => { playing = null; render() })
    root.querySelectorAll('[data-bs-dl]').forEach((b) => b.addEventListener('click', async () => {
      const label = b.querySelector('span'); const was = label.textContent
      b.disabled = true; label.textContent = 'Downloading…'
      try { await saveFile(b.dataset.bsDl, b.dataset.name) } catch (_) { window.open(b.dataset.bsDl, '_blank', 'noopener') }
      b.disabled = false; label.textContent = was
    }))
    root.querySelector('[data-bs-vedit]')?.addEventListener('click', async (ev) => {
      // A video made on the server is fetched into this browser first.
      const b = ev.currentTarget
      let one = null
      try { one = chanEps(chan).find((x) => x.id === playing) || null } catch (_) {}
      if (/^run-/.test(String(one?.editId || '')) && window.fvLoadRunEdit) {
        b.disabled = true
        const err = await window.fvLoadRunEdit(one.editId)
        b.disabled = false
        if (err) { toast(err); return }
      }
      // A daily series episode opens as itself; the video loaded in this tab as 'live'; any other by its chat.
      const runEdit = one?.series && /^run-/.test(String(one.editId || '')) ? one.editId : ''
      const msg = window.agentsChat?.openForEdit?.(chan, runEdit ? 'run' : playing, runEdit)
      if (msg) { toast(msg); return }
      playing = null
      render()
      try { window.switchPanel('edit', document.getElementById('nav-edit')) } catch (_) {}
      try { window.videoEditor?.open('captions') } catch (_) {}
    })
    paint(); playState()
  }
  const progressBody = (s) => `<h2>${esc(s.title)}</h2>
        ${s.kind === 'making' ? `<div class="bs-pbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${s.percent}" aria-label="Video progress"><i style="width:${s.percent}%"></i></div>` : ''}
        <p class="bs-ptext"${s.kind === 'making' ? '' : ' role="status"'}>${s.kind === 'making' ? `<b>${s.percent}%</b> ` : ''}${esc(s.text)}</p>
        ${s.kind === 'making' ? `<ol class="bs-psteps">${s.rows.map((r) => `<li class="${r.state === 'done' ? 'is-done' : r.id === s.now ? 'is-now' : ''}"><i>${r.state === 'done' ? '✓' : ''}</i>${esc(r.name)}</li>`).join('')}</ol>` : ''}`
  // ── the crew at work: what the pop-up shows while a video is being made ──
  const CREW = { script: 'Script', voice: 'Voice', visuals: 'Scenes', thumbnail: 'Thumbnail', render: 'Editor', publish: 'Details' }
  const wordsOf = (t, n) => String(t || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean).slice(0, n)
  const crewState = (r) => (r.state === 'done' ? 'done' : r.state === 'working' ? 'working' : 'idle')
  const stripHtml = (g) => g.images.slice(-6).map((u, i, all) => `<img src="${esc(u)}" alt=""${i === all.length - 1 ? ' class="is-new"' : ''}>`).join('')
  const countText = (g) => `Scene ${g.drawn}${g.total ? ' of ' + g.total : ''}`
  /** The stage: the real thing the agent in focus is making right now. */
  function stageHtml(g) {
    const lines = '<div class="bs-cw-lines"><i></i><i></i><i></i><i></i></div>'
    if (g.mode === 'script') return `<div class="bs-cw-page"><small>Script</small><p>${wordsOf(g.text, 56).map((w, i) => `<span style="--d:${i}">${esc(w)}</span>`).join(' ')}<b></b></p></div>`
    if (g.mode === 'voice') {
      const w = wordsOf(g.first, 12)
      return `<div class="bs-cw-voice"><div class="bs-cw-wave">${Array.from({ length: 44 }, (_, i) => `<i style="--h:${22 + ((i * 37 + (i % 5) * 23) % 78)}%;--d:${(i * 7) % 13}"></i>`).join('')}</div>${w.length ? `<p class="bs-cw-k" style="--n:${w.length}">${w.map((x, i) => `<span style="--d:${i}">${esc(x)}</span>`).join(' ')}</p>` : ''}</div>`
    }
    if (g.mode === 'scenes') return `<div class="bs-cw-imgs"><img src="${esc(g.images[g.images.length - 1])}" alt=""></div><span class="bs-cw-count" data-bs-count>${esc(countText(g))}</span><div class="bs-cw-strip" data-bs-strip>${stripHtml(g)}</div>`
    if (g.mode === 'sketch') return `<div class="bs-cw-sketch">${'<i></i>'.repeat(6)}</div>`
    if (g.mode === 'thumb') return g.thumb ? `<div class="bs-cw-thumb"><img src="${esc(g.thumb)}" alt=""></div>` : `<div class="bs-cw-thumb is-empty"><div></div></div>`
    if (g.mode === 'cut') {
      const pics = g.images.slice(-4)
      const four = pics.length ? Array.from({ length: 4 }, (_, i) => pics[i % pics.length]) : []
      return `<div class="bs-cw-cut">${four.map((u, i) => `<img src="${esc(u)}" alt="" style="--d:${i}">`).join('')}</div><div class="bs-cw-tl"><div>${'<i></i>'.repeat(9)}</div><b></b></div>`
    }
    if (g.mode === 'publish') return `<div class="bs-cw-page"><small>Description</small>${g.topic ? `<p class="is-title">${esc(g.topic)}</p>` : ''}${lines}</div>`
    return `<div class="bs-cw-brief">${botSvg('manager')}<p>The Manager is briefing the team</p>${g.topic ? `<small>“${esc(g.topic)}”</small>` : ''}</div>`
  }
  /** Only once the server has the video is it safe to leave. */
  const crewNote = () => (liveState()?.starting ? 'Starting your video. Keep this page open for a moment.' : 'You can close this. Your video keeps being made.')
  function crewHtml(e, s) {
    const g = crewStage(liveState(), s)
    const at = Math.max(0, s.rows.findIndex((r) => r.id === g.focus))
    return `<div class="bs-player" data-bs-close role="dialog" aria-modal="true" aria-label="${esc(e.title)}"><div class="bs-player-in bs-prog bs-crew" style="--i:${at}">
      <div class="bs-v-h"><h2 title="${esc(e.title)}">${esc(e.title)}</h2><button type="button" class="bs-v-x" data-bs-px aria-label="Close">${VI.x}</button></div>
      <div class="bs-cw-stage" data-bs-cstage data-key="${esc(g.key)}" data-mode="${g.mode}" aria-hidden="true">${stageHtml(g)}</div>
      <div class="bs-cw-b">
        <div class="bs-cw-top"><b>Making your video</b><span data-bs-pct>${s.percent}%</span></div>
        <div class="bs-pbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${s.percent}" aria-label="Video progress"><i style="width:${s.percent}%"></i></div>
        <ol class="bs-cw-crew">${s.rows.map((r) => `<li data-ag="${r.id}" data-state="${crewState(r)}"><span>${botSvg(r.agent)}<em>✓</em></span><small>${CREW[r.id] || esc(r.name)}</small></li>`).join('')}</ol>
        <p class="bs-cw-say" role="status"><b data-bs-who>${CREW[g.focus] || ''}</b><span data-bs-say>${esc(g.say)}</span></p>
        <p class="bs-cw-note" data-bs-note>${crewNote()}</p>
      </div></div></div>`
  }
  /** Follow the work without redrawing the pop-up, so nothing jumps and no animation restarts. */
  function updateCrew(s) {
    const box = root.querySelector('.bs-crew')
    if (!box) return false
    const g = crewStage(liveState(), s)
    const set = (el, t) => { if (el && el.textContent !== t) el.textContent = t }
    set(box.querySelector('[data-bs-pct]'), s.percent + '%')
    const bar = box.querySelector('.bs-pbar')
    bar.setAttribute('aria-valuenow', s.percent); bar.firstElementChild.style.width = s.percent + '%'
    s.rows.forEach((r) => { const li = box.querySelector(`[data-ag="${r.id}"]`); const st = crewState(r); if (li && li.dataset.state !== st) li.dataset.state = st })
    box.style.setProperty('--i', Math.max(0, s.rows.findIndex((r) => r.id === g.focus)))
    set(box.querySelector('[data-bs-who]'), CREW[g.focus] || '')
    set(box.querySelector('[data-bs-say]'), g.say)
    set(box.querySelector('[data-bs-note]'), crewNote())
    patchStage(box.querySelector('[data-bs-cstage]'), g)
    return true
  }
  function patchStage(stage, g) {
    if (!stage || stage.dataset.key === g.key) return
    const set = (el, t) => { if (el && el.textContent !== t) el.textContent = t }
    const imgs = stage.querySelector('.bs-cw-imgs')
    if (g.mode === 'scenes' && stage.dataset.mode === 'scenes' && imgs) {
      // A new scene fades in over the last one; the strip and the count follow.
      const im = document.createElement('img')
      im.alt = ''; im.src = g.images[g.images.length - 1]
      imgs.appendChild(im)
      setTimeout(() => { while (imgs.children.length > 1) imgs.firstElementChild.remove() }, 1000)
      stage.querySelector('[data-bs-strip]').innerHTML = stripHtml(g)
      set(stage.querySelector('[data-bs-count]'), countText(g))
    } else stage.innerHTML = stageHtml(g)
    stage.dataset.key = g.key; stage.dataset.mode = g.mode
  }
  /** What the episode cards show, so the page is only redrawn when that changes. */
  const epsSig = (eps) => eps.map((e) => [e.id, e.generating ? 1 : 0, e.video ? 1 : 0, e.generating ? '' : e.thumb, e.title].join('~')).join('|')
  let cardSig = ''
  /** An episode that has no video yet: how far it is, or what stopped it and the one thing to do. */
  function progressHtml(e) {
    const s = liveStatus()
    progKind = s.kind
    if (s.kind === 'making') return crewHtml(e, s)
    const label = { retry: 'Try again', resume: 'Try again', render: 'Finish the video', open: 'Continue' }[s.act] || ''
    return `<div class="bs-player" data-bs-close role="dialog" aria-label="${esc(e.title)}"><div class="bs-player-in bs-prog">
      <div class="bs-prog-pic">${e.thumb ? `<img src="${esc(e.thumb)}" alt="">` : ''}</div>
      <div class="bs-prog-b"><small>${esc(e.title)}</small><div data-bs-progbody>${progressBody(s)}</div>
        <div class="bs-prog-f">${label ? `<button type="button" class="bs-btn is-primary" data-bs-progact="${s.act}"${progBusy ? ' disabled' : ''}>${label}</button>` : ''}<button type="button" class="bs-btn" data-bs-close>Close</button></div>
      </div></div></div>`
  }
  /** The video just asked for, if it is being made. */
  const makingNow = () => { try { return chanEps(chan).some((e) => e.live && e.generating) } catch (_) { return false } }
  /** `live`: open the video being made, so pressing Create always shows something happening at once. */
  function openChannel(id, { live = false, episode = '' } = {}) {
    if (!(api()?.list() || []).some((p) => p.id === id)) { view = 'list'; return render() }
    chan = id; view = 'channel'; draft = null; playing = null; quick = null; ep = null; pick = null
    try { api()?.use?.(id) } catch (_) {}
    if (live && makingNow()) playing = 'live'
    render()
    root.closest('.content')?.scrollTo?.(0, 0)
    if (episode) openEpisode(id, episode)
  }
  /** Open one server video's pop-up on its channel page (a series episode waiting for approval, say). */
  async function openEpisode(id, runId) {
    await loadSeries(true)
    if (chan !== id || view !== 'channel') return
    for (const r of srData?.episodes?.[id] || []) if (r.runId && r.upload) ytUp[r.runId] = r.upload
    const e = chanEps(id).find((x) => runIdOf(x) === runId)
    if (e?.video) { playing = e.id; progBusy = false }
    render()
  }
  const CHEV = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>'
  // A documentary's price is a ceiling (at most a third of its shots are drawn), priced for the person's plan.
  const epTier = () => { try { return String(window.fvTier?.() || '') } catch (_) { return '' } }
  const epCost = (p, seconds) => (usesFootage(p.visualStyle) ? documentaryQuote({ seconds, tier: epTier() }).total : videoCost({ seconds, mode: p.visualMode || 'cheapest', pace: p.scenePace || 'normal', character: !!p.characterUrl, style: p.visualStyle || DEFAULT_STYLE, tier: epTier() }))
  // ── change the channel's style, narrator or video type ──
  const PICK = { style: 'Style', voice: 'Narrator', video: 'Video' }
  const voiceLoad = () => { const st = state(); return (st?.voices || []).length ? 'ready' : st?.voiceState === 'error' ? 'error' : 'loading' }
  function pickHtml(p) {
    const isStyle = pick.kind === 'style'
    let body = ''
    if (isStyle) {
      body = `<div class="bs-pk-styles" role="radiogroup" aria-label="Style">${VISUAL_STYLES.map((x) => `<button type="button" class="bs-pk-s${x.id === pick.id ? ' is-on' : ''}" role="radio" aria-checked="${x.id === pick.id}" data-bs-pk="${esc(x.id)}"><img src="${esc(styleSample(x.id))}" alt="" loading="lazy"><span>${esc(x.name)}</span><em aria-hidden="true">✓</em></button>`).join('')}</div>`
    } else if (pick.kind === 'video') {
      const seconds = durationSeconds(p.durationId)
      const long = (LENGTHS.find(([id]) => id === p.durationId) || [])[1] || (seconds < 60 ? seconds + ' sec' : Math.round(seconds / 60) + ' min')
      body = `<div class="bs-pk-voices is-one" role="radiogroup" aria-label="Video">${videoKinds({ mode: p.visualMode, seconds, pace: p.scenePace || 'normal', character: !!p.characterUrl, style: p.visualStyle || DEFAULT_STYLE }).map((k) => `<div class="bs-pk-v${k.id === pick.id ? ' is-on' : ''}"><button type="button" class="bs-pk-n" role="radio" aria-checked="${k.id === pick.id}" data-bs-pk="${esc(k.id)}"><b>${esc(k.name)}</b><small>${esc(k.note)}</small><small>${k.credits.toLocaleString('en-US')} credits for ${long} · ${esc(makeTimeLabel(k.minutes))} to make</small></button><em>✓</em></div>`).join('')}</div>`
    } else if (pick.state !== 'ready') {
      body = pick.state === 'error'
        ? '<div class="bs-pk-msg"><p>The narrators didn’t load.</p><button type="button" class="bs-btn" data-bs-pkretry>Try again</button></div>'
        : '<div class="bs-pk-msg"><p>Loading narrators…</p></div>'
    } else {
      // The same order as in setup: the best fits for this kind of channel first.
      const key = voiceGroupFor({ genre: p.genre, niche: p.niche, about: p.about })
      const raw = state()?.voices || []
      const best = new Set(bestForIds(raw, key))
      body = `<div class="bs-pk-voices" role="radiogroup" aria-label="Narrator">${rankVoices(raw, key).map((v) => {
        const sub = [best.has(v.id) ? 'Best for ' + voiceGroup(key).label : '', voiceGender(v), v.accent].filter(Boolean).join(' · ') || v.desc || ''
        return `<div class="bs-pk-v${v.id === pick.id ? ' is-on' : ''}">${v.preview ? `<button type="button" class="bs-pk-play" data-bs-pkplay="${esc(v.preview)}" data-name="${esc(v.name)}" aria-label="Play ${esc(v.name)}">${VI.play}</button>` : '<i></i>'}<button type="button" class="bs-pk-n" role="radio" aria-checked="${v.id === pick.id}" data-bs-pk="${esc(v.id)}"><b>${esc(v.name)}</b><small>${esc(sub)}</small></button><em aria-hidden="true">✓</em></div>`
      }).join('')}</div>`
    }
    return `<div class="bs-player" data-bs-pkclose role="dialog" aria-modal="true" aria-label="Change ${PICK[pick.kind].toLowerCase()}"><div class="bs-quick bs-pk">
      <div class="bs-epf-h"><h2>${PICK[pick.kind]}</h2><button type="button" class="bs-epf-x" data-bs-pkclose aria-label="Close">×</button></div>
      <p class="bs-pk-sub">New episodes will use this. Episodes you already made stay the same.</p>
      <div class="bs-pk-list" data-bs-pklist>${body}</div>
      <div class="bs-pk-f"><button type="button" class="bs-btn" data-bs-pkclose>Cancel</button><button type="button" class="bs-btn is-primary" data-bs-pksave${pick.id && pick.id !== pick.was ? '' : ' disabled'}>Save</button></div>
    </div></div>`
  }
  function closePick() {
    const kind = pick?.kind
    try { audio?.pause() } catch (_) {}
    pick = null
    render()
    if (kind) root.querySelector(`[data-bs-pick="${kind}"]`)?.focus()
  }
  function bindPick(a) {
    root.querySelectorAll('[data-bs-pkclose]').forEach((b) => b.addEventListener('click', (e) => { if (e.target === b) closePick() }))
    root.querySelector('[data-bs-pkretry]')?.addEventListener('click', () => { pick.state = 'loading'; render(); try { window.fvReloadVoices?.() } catch (_) {} })
    // Choosing changes the box in place, so the list keeps its scroll and a playing voice keeps going.
    root.querySelectorAll('[data-bs-pk]').forEach((b) => b.addEventListener('click', () => {
      pick.id = b.dataset.bsPk
      root.querySelectorAll('[data-bs-pk]').forEach((x) => {
        const on = x === b
        x.setAttribute('aria-checked', String(on))
        ;(x.closest('.bs-pk-v') || x).classList.toggle('is-on', on)
      })
      const save = root.querySelector('[data-bs-pksave]')
      if (save) save.disabled = pick.id === pick.was
    }))
    const btns = [...root.querySelectorAll('[data-bs-pkplay]')]
    const paint = () => btns.forEach((b) => {
      const on = !!audio && audioSrc === b.dataset.bsPkplay && !audio.paused && !audio.ended
      if (b.classList.contains('is-on') === on) return
      b.classList.toggle('is-on', on)
      b.innerHTML = on ? VI.pause : VI.play
      b.setAttribute('aria-label', (on ? 'Pause ' : 'Play ') + b.dataset.name)
    })
    btns.forEach((b) => b.addEventListener('click', () => {
      play(b.dataset.bsPkplay)
      if (audio) audio.onplay = audio.onpause = audio.onended = audio.onerror = paint
      paint()
    }))
    root.querySelector('[data-bs-pksave]')?.addEventListener('click', () => {
      const p = (a?.list() || []).find((x) => x.id === chan)
      if (!p || !pick?.id || pick.id === pick.was) return
      let saved = null
      if (pick.kind === 'style') {
        // A channel without its own picture shows its style's sample: keep the picture it has now.
        const now = (visualStyleById(p.visualStyle) || visualStyleById(DEFAULT_STYLE)).id
        saved = a.patch?.(p.id, { visualStyle: pick.id, avatarUrl: p.avatarUrl || styleSample(now, p.genre) })
      } else if (pick.kind === 'video') {
        saved = a.patch?.(p.id, { visualMode: pick.id })
      } else {
        const v = (state()?.voices || []).find((x) => x.id === pick.id)
        saved = a.patch?.(p.id, { voiceId: pick.id, voiceLabel: v?.label || v?.name || '' })
      }
      const what = PICK[pick.kind]
      closePick()
      toast(saved ? what + ' changed for new episodes.' : 'Could not save. Try again.')
    })
  }
  /** Four topic ideas for this channel's next episode. */
  async function loadTopics(p) {
    const mine = ep
    const before = ep.topics
    ep.busy = true; ep.failed = false; ep.topics = []
    render()
    let made = []
    made = chanEps(p.id).map((e) => e.title)
    let out = null
    // The server may try two models, 25 seconds each, so this waits for both.
    try { out = await Promise.race([window.fvSetupChannel?.({ genre: p.genre || '', about: p.about || p.name || '', niche: nicheById(p.niche)?.name || '', style: p.visualStyle || '', avoid: [...(ep.seen || []), ...made] }), new Promise((r) => setTimeout(() => r(null), 60000))]) } catch (_) {}
    if (ep !== mine || !ep) return
    const got = Array.isArray(out?.topics) ? out.topics.slice(0, 4) : []
    ep.failed = !got.length
    ep.topics = got.length ? got : before // never lose the ideas that were there
    ep.seen = [...(ep.seen || []), ...got]
    ep.busy = false
    const typed = root.querySelector('#bs-etopic')?.value
    if (typed != null) ep.topic = typed
    render()
  }
  function bindEpisode(a) {
    const p = (a?.list() || []).find((x) => x.id === chan)
    const box = root.querySelector('#bs-etopic')
    box?.addEventListener('input', () => { ep.topic = box.value; root.querySelectorAll('[data-bs-epick]').forEach((b) => b.classList.toggle('is-on', b.dataset.bsEpick === ep.topic)) })
    root.querySelectorAll('[data-bs-eclose]').forEach((b) => b.addEventListener('click', (e) => { if (e.target === b) { ep = null; render() } }))
    root.querySelectorAll('[data-bs-epick]').forEach((b) => b.addEventListener('click', () => { ep.topic = b.dataset.bsEpick; ep.script = ''; ep.scriptName = ''; render() }))
    root.querySelector('[data-bs-eregen]')?.addEventListener('click', () => { if (p && !ep.busy) loadTopics(p) })
    // The aspect menu and the length slider change in place, so the box never jumps.
    const showPop = (id, focus = '') => {
      ep.pop = id
      root.querySelectorAll('[data-bs-epopfor]').forEach((x) => { x.hidden = x.dataset.bsEpopfor !== id })
      root.querySelectorAll('[data-bs-epop]').forEach((x) => x.setAttribute('aria-expanded', String(x.dataset.bsEpop === id)))
      if (id) root.querySelector(`[data-bs-epopfor="${id}"]`)?.querySelector('input, .is-on')?.focus()
      else if (focus) root.querySelector(`[data-bs-epop="${focus}"]`)?.focus()
    }
    root.querySelectorAll('[data-bs-epop]').forEach((b) => b.addEventListener('click', () => showPop(ep.pop === b.dataset.bsEpop ? '' : b.dataset.bsEpop)))
    const setAspect = (aspect) => {
      ep.aspect = aspect
      root.querySelectorAll('[data-bs-easpect]').forEach((x) => { const on = x.dataset.bsEaspect === aspect; x.classList.toggle('is-on', on); x.setAttribute('aria-checked', String(on)) })
      const lab = root.querySelector('[data-bs-easpectlabel]'); if (lab) lab.textContent = aspect
    }
    root.querySelectorAll('[data-bs-easpect]').forEach((b) => b.addEventListener('click', () => {
      // A documentary's shape sets its length (wide: 3 minutes or more; tall: 90 seconds at most).
      if (p && usesFootage(p.visualStyle)) {
        const f = documentaryFormat({ style: p.visualStyle, aspect: b.dataset.bsEaspect, durationId: ep.durationId })
        ep.aspect = f.aspect
        ep.pop = ''
        if (f.durationId !== ep.durationId) { ep.durationId = f.durationId; render({ keep: true }); return }
      }
      setAspect(b.dataset.bsEaspect)
      showPop('', 'aspect')
    }))
    root.querySelector('[data-bs-elen]')?.addEventListener('input', (e) => {
      const open = lengthOptions(Number(window.fvDurationCap?.()) || Infinity).filter((o) => !o.locked)
      const o = open[Number(e.target.value)]
      if (!o || !p) return
      setAspect(aspectForLength(ep.durationId, o.id, ep.aspect))
      ep.durationId = o.id
      if (usesFootage(p.visualStyle)) { const f = documentaryFormat({ style: p.visualStyle, aspect: ep.aspect, durationId: ep.durationId }); setAspect(f.aspect); ep.durationId = f.durationId }
      e.target.style.setProperty('--p', (open.length > 1 ? (Number(e.target.value) / (open.length - 1)) * 100 : 100) + '%')
      e.target.setAttribute('aria-valuetext', o.label)
      root.querySelectorAll('[data-bs-elenlabel]').forEach((x) => { x.textContent = o.label })
      const cost = root.querySelector('[data-bs-ecost]'); if (cost) cost.textContent = epCost(p, o.seconds).toLocaleString('en-US')
    })
    root.querySelector('[data-bs-elocked]')?.addEventListener('click', () => { try { window.openPaywall?.({ force: true, reason: 'upgrade' }) } catch (_) {} })
    const form = root.querySelector('[data-bs-eform]')
    form?.addEventListener('click', (e) => { if (ep?.pop && !e.target.closest('.bs-ewrap')) showPop('') })
    form?.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ep?.pop) { e.stopPropagation(); e.preventDefault(); showPop('', ep.pop) } })
    root.querySelector('[data-bs-escript]')?.addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0]
      if (!f) return
      if (f.size > 400000) { toast('That file is too big for a script. Use a plain text file.'); return }
      const rd = new FileReader()
      rd.onload = () => { if (!ep) return; ep.script = String(rd.result || '').slice(0, 60000); ep.scriptName = f.name.slice(0, 40); render() }
      rd.readAsText(f)
    })
    root.querySelector('[data-bs-eform]')?.addEventListener('submit', (e) => {
      e.preventDefault()
      if (!p) return
      const words = ep.script.trim().split(/\s+/).filter(Boolean).length
      const topic = String(ep.topic || '').trim()
      if (words < MIN_SCRIPT_WORDS && topic.length < 4) { toast(ep.script ? `That script is too short. It needs at least ${MIN_SCRIPT_WORDS} words.` : 'Type a topic or pick one of the ideas.'); root.querySelector('#bs-etopic')?.focus(); return }
      // Too long: say so now, while the box still has the script.
      const tooLong = words >= 40 ? scriptProblem(scriptEstimate(ep.script)) : ''
      if (tooLong) { toast(tooLong); return }
      // Making a video needs a plan: the plans open here and the box keeps what was typed.
      if (window.requireActivePlan && !window.requireActivePlan({ reason: 'create_video' })) return
      // One video at a time: what was typed stays in the box.
      let live = null
      try { live = window.fvAgentsState?.() } catch (_) {}
      if (videoBusy(live)) { toast(BUSY_NOTE); return }
      const made = { ...p, durationId: ep.durationId, aspect: ep.aspect }
      const how = words >= 40 ? { script: { text: ep.script, title: topic }, firstTopic: '' } : { topic, firstTopic: topic }
      asked = { chan, ep }
      ep = null
      try { window.agentsChat?.channelCreated?.(made, how) } catch (_) {}
      if (makingNow()) playing = 'live'
      render()
    })
  }
  function bindChannel() {
    const a = api()
    if (ep) bindEpisode(a)
    if (yt) bindYt()
    if (sr) bindSr()
    bindYtLine()
    bindReview()
    root.querySelector('.bs-crumb2 [data-bs-yt]')?.addEventListener('click', () => openYt())
    root.querySelector('.bs-crumb2 [data-bs-series]')?.addEventListener('click', () => openSeries())
    // The series' own episodes (made on the server) join the list once they load, and again each minute.
    if (!srData || Date.now() - srAt > 60000) loadSeries().then(() => { if (view === 'channel' && !playing && !quick && !ep && !pick && !yt && !sr) render() })
    // Back from Google's connect page: open the uploads box again.
    let back = ''
    try { back = sessionStorage.getItem('tubeops_yt_auto_open') || '' } catch (_) {}
    if (back && back === chan && !yt) { try { sessionStorage.removeItem('tubeops_yt_auto_open') } catch (_) {} ; setTimeout(() => openYt(), 0) }
    if (!ytData) loadYt().then(() => { if (view === 'channel' && !playing && !quick && !ep && !pick && !yt && !sr) render() })
    refreshUploads()
    root.querySelector('[data-bs-list]')?.addEventListener('click', () => { view = 'list'; chan = ''; playing = null; render() })
    root.querySelector('[data-bs-edit]')?.addEventListener('click', (e) => { quick = null; edit(e.currentTarget.dataset.bsEdit, 'genre') })
    root.querySelector('[data-bs-quick]')?.addEventListener('click', () => {
      const p = (a?.list() || []).find((x) => x.id === chan)
      if (!p) return
      quick = { name: p.name || '', bannerUrl: p.bannerUrl || '', avatarUrl: p.avatarUrl || '' }
      render()
      root.querySelector('#bs-qname')?.focus()
    })
    root.querySelector('[data-bs-qdel]')?.addEventListener('click', async () => {
      const p = (a?.list() || []).find((x) => x.id === chan)
      if (!p || !(await confirmDialog({ title: `Delete ${p.name}?`, body: 'Its videos stay in My files, in your account menu. Its daily series stops. This can’t be undone.', confirm: 'Delete channel', danger: true }))) return
      a.remove(p.id)
      quick = null; chan = ''; view = 'list'
      render()
    })
    root.querySelectorAll('[data-bs-qclose]').forEach((b) => b.addEventListener('click', (e) => { if (e.target === b) { quick = null; render() } }))
    root.querySelector('#bs-qname')?.addEventListener('input', (e) => { if (quick) quick.name = e.target.value })
    // Pictures are shrunk in the browser and kept with the channel, so nothing is uploaded.
    root.querySelectorAll('[data-bs-qfile]').forEach((inp) => inp.addEventListener('change', () => {
      const f = inp.files && inp.files[0]
      const key = inp.dataset.bsQfile
      if (!f || !/^image\//.test(f.type) || !quick) return
      const url = URL.createObjectURL(f)
      const img = new Image()
      img.onload = () => {
        const wide = key === 'bannerUrl'
        const W = wide ? 1280 : 256, H = wide ? 400 : 256
        const cv = document.createElement('canvas'); cv.width = W; cv.height = H
        const k = Math.max(W / img.naturalWidth, H / img.naturalHeight)
        const w = img.naturalWidth * k, h = img.naturalHeight * k
        cv.getContext('2d').drawImage(img, (W - w) / 2, (H - h) / 2, w, h)
        if (quick) quick[key] = cv.toDataURL('image/jpeg', wide ? 0.8 : 0.86)
        URL.revokeObjectURL(url)
        render()
      }
      img.onerror = () => URL.revokeObjectURL(url)
      img.src = url
    }))
    root.querySelector('[data-bs-qform]')?.addEventListener('submit', (e) => {
      e.preventDefault()
      const p = (a?.list() || []).find((x) => x.id === chan)
      const name = String(quick?.name || '').trim()
      if (!p || !name) { root.querySelector('#bs-qname')?.focus(); return }
      const saved = a?.save?.({ ...p, name: name.slice(0, 40), bannerUrl: quick.bannerUrl || '', avatarUrl: quick.avatarUrl || '' })
      quick = null
      if (saved) toast('Channel saved')
      render()
    })
    if (pick) bindPick(a)
    root.querySelectorAll('[data-bs-pick]').forEach((b) => b.addEventListener('click', () => {
      const p = (a?.list() || []).find((x) => x.id === chan)
      if (!p) return
      const kind = b.dataset.bsPick
      if (kind === 'voice') { try { window.fvAgentsLoadVoices?.() } catch (_) {} }
      const id = kind === 'style' ? (visualStyleById(p.visualStyle) || visualStyleById(DEFAULT_STYLE)).id : kind === 'video' ? videoKindOf(p.visualMode).id : (voiceOf(p)?.id || '')
      pick = { kind, id, was: id, state: kind === 'voice' ? voiceLoad() : 'ready' }
      render()
      const on = root.querySelector('.bs-pk [aria-checked="true"]') || root.querySelector('.bs-pk .bs-epf-x')
      on?.focus({ preventScroll: true }); on?.scrollIntoView({ block: 'nearest' })
    }))
    bindPlayer(a)
    root.querySelector('[data-bs-px]')?.addEventListener('click', () => { playing = null; render() })
    root.querySelectorAll('[data-bs-episode]').forEach((nb) => nb.addEventListener('click', () => {
      const p = (a?.list() || []).find((x) => x.id === chan)
      if (!p) return
      // One video at a time: while one is being made, show it instead of starting another.
      const busy = (() => { try { return chanEps(chan).some((e) => e.generating) } catch (_) { return false } })()
      if (busy) { toast('This channel is still making an episode. Start the next one when it is done.'); return }
      const lens = lengthOptions(Number(window.fvDurationCap?.()) || Infinity)
      const len = lens.find((o) => o.id === p.durationId && !o.locked) || [...lens].reverse().find((o) => !o.locked) || lens[0]
      playing = null
      ep = { topic: '', topics: [], seen: [], busy: false, failed: false, aspect: p.aspect || '16:9', durationId: len.id, script: '', scriptName: '' }
      // A documentary starts in its own shape and length: wide and 3 minutes or more, or tall and 90 seconds at most.
      if (usesFootage(p.visualStyle)) { const f = documentaryFormat({ style: p.visualStyle, aspect: ep.aspect, durationId: ep.durationId }); ep.aspect = f.aspect; ep.durationId = f.durationId }
      loadTopics(p)
      root.querySelector('#bs-etopic')?.focus()
    }))
    root.querySelectorAll('[data-bs-ep]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.bsEp
      // Every episode opens in a pop-up: its video, or how far it is.
      playing = id; progBusy = false; render()
      root.querySelector('.bs-player [data-bs-pp], .bs-player [data-bs-px], .bs-player [data-bs-progact], .bs-player button[data-bs-close]')?.focus()
    }))
    root.querySelector('[data-bs-progact]')?.addEventListener('click', async (e) => {
      const act = e.currentTarget.dataset.bsProgact
      if (act === 'open') {
        playing = null
        try { a?.show?.(chan) } catch (_) {}
        try { window.switchPanel('manual', null) } catch (_) {}
        try { window.studioHub?.openStep?.(liveState()?.script ? 'run' : 'script') } catch (_) {}
        return
      }
      if (progBusy) return
      progBusy = true
      e.currentTarget.disabled = true
      let out = ''
      try { out = await (act === 'retry' ? window.fvRetryFailed?.() : act === 'resume' ? window.fvResumeRender?.() : window.fvStudioRender?.()) } catch (err) { out = err?.message || 'Could not start. Try again.' }
      progBusy = false
      if (typeof out === 'string' && out) toast(out === 'SIGN_IN' ? 'Sign in to make a video.' : out)
      if (playing === 'live') render()
    })
    root.querySelectorAll('[data-bs-close]').forEach((b) => b.addEventListener('click', (e) => { if (e.target === b) { playing = null; render() } }))
  }

  /**
   * On a desktop window each step fits on one screen: the editor is as tall as the window below it, the step's
   * buttons stay at the bottom, and only a long list (styles, narrators) scrolls inside its box.
   */
  function fitEditor() {
    const edit = root.querySelector('.bs-edit')
    if (!edit) return
    const scroller = root.closest('.content') || document.scrollingElement
    const top = edit.getBoundingClientRect().top + (scroller?.scrollTop || 0) - (scroller?.getBoundingClientRect?.().top || 0)
    const avail = Math.floor(window.innerHeight - (scroller?.getBoundingClientRect?.().top || 0) - top - 22)
    const on = window.innerWidth > 900 && avail >= 420
    edit.classList.toggle('is-fit', on)
    if (!on) return edit.style.removeProperty('--bs-fit-h')
    edit.style.setProperty('--bs-fit-h', avail + 'px')
    // Whatever still overflows is the page's own spacing below the editor: take it off too.
    const extra = scroller ? scroller.scrollHeight - scroller.clientHeight : 0
    if (extra > 0 && avail - extra >= 420) edit.style.setProperty('--bs-fit-h', (avail - extra) + 'px')
  }
  let fitT = 0
  window.addEventListener('resize', () => { clearTimeout(fitT); fitT = setTimeout(() => { if (view === 'edit' && root.closest('.panel')?.classList.contains('active')) fitEditor() }, 80) })

  function render({ keep = false } = {}) {
    if (!root.closest('.panel')?.classList.contains('active') && root.innerHTML) { /* still render so state is fresh when shown */ }
    if (view === 'edit' && !draft) view = 'list'
    const keepScroll = keep ? { list: root.querySelector('.bs-styles, .bs-voices, .bs-vcards')?.scrollTop || 0, sq: root.querySelector('[data-bs-style-q]')?.value || '', vq: root.querySelector('[data-bs-voice-q]')?.value || '', g: root.querySelector('[data-bs-group].is-on')?.dataset.bsGroup || '', gen: root.querySelector('[data-bs-gender].is-on')?.dataset.bsGender || '' } : null
    // The name and about boxes update the draft as you type, so nothing is read back here.
    if (view === 'channel' && !(api()?.list() || []).some((p) => p.id === chan)) view = 'list'
    if (SERIES && view === 'edit' && !sdraft) view = 'list'
    if (view === 'edit' && tab === 'style' && draft && usesFootage(draft.visualStyle)) tab = 'voice'
    const was = root.querySelector('.bs-frame-vid')
    const playedTo = was ? { src: was.currentSrc || was.src, t: was.currentTime } : null
    root.innerHTML = view === 'edit' ? editHtml() : view === 'channel' ? channelHtml() : SERIES ? seriesListHtml() : listHtml()
    trimBanners(root)
    const vid = root.querySelector('.bs-frame-vid')
    if (vid && playedTo && playedTo.t > 0 && (vid.src === playedTo.src)) {
      const seek = () => { try { vid.currentTime = playedTo.t } catch (_) {} }
      if (vid.readyState >= 1) seek(); else vid.addEventListener('loadedmetadata', seek, { once: true })
    }
    root.querySelector('[data-bs-home]')?.addEventListener('click', () => { try { window.fvOpenHome?.() } catch (_) {} })
    if (keepScroll) {
      const sq = root.querySelector('[data-bs-style-q]'); if (sq) sq.value = keepScroll.sq
      const vq = root.querySelector('[data-bs-voice-q]'); if (vq) vq.value = keepScroll.vq
      root.querySelectorAll('[data-bs-group]').forEach((b) => b.classList.toggle('is-on', b.dataset.bsGroup === keepScroll.g))
      root.querySelectorAll('[data-bs-gender]').forEach((b) => b.classList.toggle('is-on', b.dataset.bsGender === keepScroll.gen))
      filterStyles(); filterVoices()
      const l = root.querySelector('.bs-styles, .bs-voices, .bs-vcards'); if (l) l.scrollTop = keepScroll.list
    }
    bind()
    fitEditor()
    // Cycle the highlighted word so the preview reads like the real captions.
    clearInterval(hotTimer)
    hotTimer = setInterval(() => {
      const caps = root.querySelectorAll('[data-bs-cap]')
      if (!caps.length || !root.closest('.panel')?.classList.contains('active')) return
      hot = (hot + 1) % SAMPLE.length
      caps.forEach((c) => { const L = c.dataset.bsCstyle && CAPTION_LOOKS[c.dataset.bsCstyle]; c.innerHTML = L ? tileCapHtml(L) : capLine() })
      root.querySelectorAll('[data-bs-ctcap]').forEach((c) => { const L = CAPTION_LOOKS[c.dataset.bsCtcap]; if (L) c.innerHTML = tileCapHtml(L) })
    }, 520)
  }

  function bind() {
    const a = api()
    if (view === 'channel') return bindChannel()
    root.querySelectorAll('[data-bs-play]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); play(b.dataset.bsPlay) }))
    if (SERIES && view === 'list') return bindSeriesList()
    if (SERIES && view === 'edit') bindSeriesSteps()
    if (view === 'list') {
      root.querySelectorAll('[data-bs-new]').forEach((b) => b.addEventListener('click', () => {
        // Each plan runs a set number of channels (lib/entitlements.js), one Manager each.
        if (window.agentsChat?.canAddChannel?.() === false) {
          const cap = window.agentsChat?.channelCap?.()
          toast(cap?.message || 'Your plan has no room for another channel. Delete one to start another.')
          if (cap?.upgrade) { try { window.openPaywall?.({ force: true, reason: 'upgrade' }) } catch (_) {} }
          return
        }
        // New channels start in the full-screen creator; the editor is for changing a profile.
        if (window.channelCreator) { try { window.switchPanel('create', null) } catch (_) {} ; window.channelCreator.open('brand'); return }
        edit('', 'genre')
      }))
      root.querySelectorAll('[data-bs-open]').forEach((b) => {
        const go = () => openChannel(b.dataset.bsOpen)
        b.addEventListener('click', go)
        b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go() } })
      })
      root.querySelectorAll('[data-bs-edit]').forEach((b) => b.addEventListener('click', () => edit(b.dataset.bsEdit, 'genre')))
      root.querySelectorAll('[data-bs-use]').forEach((b) => b.addEventListener('click', () => { const p = a?.use(b.dataset.bsUse); if (p) toast(`Using ${p.name}`); render() }))
      root.querySelectorAll('[data-bs-del]').forEach((b) => b.addEventListener('click', async () => {
        const p = (a?.list() || []).find((x) => x.id === b.dataset.bsDel)
        if (!p || !(await confirmDialog({ title: `Delete the ${p.name} profile?`, body: 'This can’t be undone.', confirm: 'Delete profile', danger: true }))) return
        a.remove(p.id)
        render()
      }))
      return
    }
    root.querySelector('[data-bs-back]')?.addEventListener('click', () => { view = chan && !SERIES ? 'channel' : 'list'; draft = null; sdraft = null; render() })
    root.querySelectorAll('[data-bs-tab]').forEach((b) => b.addEventListener('click', () => { visited.add(tab); tab = b.dataset.bsTab; render(); root.querySelector('.bs-panel')?.scrollIntoView({ block: 'nearest' }) }))
    root.querySelectorAll('[data-bs-save]').forEach((b) => b.addEventListener('click', () => {
      if (!lookPicked) { toast('Pick what kind of channel it is first.'); tab = 'genre'; render(); return }
      draft.name = (root.querySelector('[data-bs-chname]')?.value ?? draft.name ?? '').trim() || draft.name || 'My channel'
      const v = voiceOf(draft)
      if (v) draft.voiceLabel = v.label
      const p = a?.save(normalizeProfile(draft))
      if (p) toast(`Saved ${p.name}. New videos follow it.`)
      view = chan ? 'channel' : 'list'; draft = null
      render()
    }))
    // channel / genre
    root.querySelectorAll('[data-bs-genre]').forEach((b) => b.addEventListener('click', () => {
      draft.about = root.querySelector('[data-bs-about]')?.value ?? draft.about
      // A new profile takes the genre's first style; an existing one keeps its own. Documentary is real footage.
      applyGenre(b.dataset.bsGenre)
      render({ keep: true })
    }))
    bindAboutTools()
    const chname = root.querySelector('[data-bs-chname]')
    // The name is typed once, on the Channel step; the top bar shows it as you type.
    chname?.addEventListener('input', () => { draft.name = chname.value; const top = root.querySelector('[data-bs-title]'); if (top) top.textContent = chname.value.trim() || (SERIES ? 'New series' : 'New channel') })
    root.querySelector('[data-bs-about]')?.addEventListener('input', (e) => { draft.about = e.target.value })
    root.querySelector('[data-bs-suggest]')?.addEventListener('click', async () => {
      draft.about = root.querySelector('[data-bs-about]')?.value ?? draft.about
      const about = String(draft.about || '').trim()
      if (about.length < 3) { nameNote = 'Say what the channel is about first.'; return render({ keep: true }) }
      nameBusy = true; nameNote = ''; render({ keep: true })
      let out = null
      try { out = await Promise.race([window.fvSetupChannel?.({ genre: genreById(draft.genre)?.name || 'Education', about, niche: nicheById(draft.niche)?.name || '' }), new Promise((r) => setTimeout(() => r(null), 20000))]) } catch (_) {}
      nameBusy = false
      if (out?.name) { draft.name = out.name; nameNote = '' } else nameNote = 'Could not suggest a name right now. Type your own.'
      render({ keep: true })
    })
    // style
    root.querySelector('[data-bs-style-q]')?.addEventListener('input', filterStyles)
    root.querySelectorAll('[data-bs-group]').forEach((b) => b.addEventListener('click', () => { root.querySelectorAll('[data-bs-group]').forEach((x) => x.classList.toggle('is-on', x === b)); filterStyles() }))
    root.querySelectorAll('[data-bs-style]').forEach((b) => b.addEventListener('click', () => { draft.visualStyle = b.dataset.bsStyle; lookPicked = true; render({ keep: true }) }))
    // voice
    root.querySelector('[data-bs-voice-q]')?.addEventListener('input', filterVoices)
    root.querySelectorAll('[data-bs-gender]').forEach((b) => b.addEventListener('click', () => { root.querySelectorAll('[data-bs-gender]').forEach((x) => x.classList.toggle('is-on', x === b)); filterVoices() }))
    root.querySelectorAll('[data-bs-voice]').forEach((b) => {
      const pick = () => { draft.voiceId = b.dataset.bsVoice; render({ keep: true }) }
      b.addEventListener('click', pick)
      if (b.classList.contains('bs-vcard')) b.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === b) { e.preventDefault(); pick() } })
    })
    root.querySelectorAll('[data-bs-vplay]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); playVoice(b.dataset.bsVplay, b.dataset.id) }))
    root.querySelector('[data-bs-vretry]')?.addEventListener('click', (e) => { e.currentTarget.disabled = true; e.currentTarget.textContent = 'Loading narrators…'; try { window.fvReloadVoices?.() } catch (_) {} })
    // captions
    root.querySelectorAll('[data-bs-look]').forEach((b) => b.addEventListener('click', () => { draft.captions = b.dataset.bsLook; draft.captionStyle = null; render({ keep: true }) }))
    root.querySelectorAll('[data-bs-ctile]').forEach((b) => b.addEventListener('click', () => { draft.captions = b.dataset.bsCtile; draft.captionStyle = null; render({ keep: true }) }))
    root.querySelector('[data-bs-cap-font]')?.addEventListener('change', (e) => setCap({ font: e.target.value }))
    const size = root.querySelector('[data-bs-cap-size]')
    size?.addEventListener('input', () => { size.nextElementSibling.textContent = size.value + 'px'; draft.captionStyle = { ...capOf(draft), size: Number(size.value) }; draft.captions = ''; root.querySelectorAll('[data-bs-cap]').forEach((c) => { c.style.cssText = capCss(capOf(draft)) }) })
    size?.addEventListener('change', () => render({ keep: true }))
    root.querySelectorAll('[data-bs-cap-color]').forEach((b) => b.addEventListener('click', () => setCap({ color: b.dataset.bsCapColor })))
    root.querySelector('[data-bs-cap-color-in]')?.addEventListener('change', (e) => setCap({ color: e.target.value }))
    root.querySelectorAll('[data-bs-cap-hl]').forEach((b) => b.addEventListener('click', () => setCap({ highlight: b.dataset.bsCapHl })))
    root.querySelector('[data-bs-cap-hl-in]')?.addEventListener('change', (e) => setCap({ highlight: e.target.value }))
    root.querySelectorAll('[data-bs-cap-stroke]').forEach((b) => b.addEventListener('click', () => setCap({ stroke: b.dataset.bsCapStroke === '1', strokeWidth: Number(capOf(draft).strokeWidth) || 3, strokeColor: capOf(draft).strokeColor || '#000000' })))
    root.querySelector('[data-bs-cap-sw]')?.addEventListener('change', (e) => setCap({ strokeWidth: Number(e.target.value) }))
    root.querySelector('[data-bs-cap-sc]')?.addEventListener('change', (e) => setCap({ strokeColor: e.target.value }))
    root.querySelectorAll('[data-bs-cap-shadow]').forEach((b) => b.addEventListener('click', () => setCap({ shadow: b.dataset.bsCapShadow === '1' })))
    // video
    root.querySelector('[data-bs-niche]')?.addEventListener('change', (e) => { draft.niche = e.target.value })
    root.querySelectorAll('[data-bs-set]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.bsSet === 'durationId') draft.aspect = aspectForLength(draft.durationId, b.dataset.v, draft.aspect)
      draft[b.dataset.bsSet] = b.dataset.v
      // A documentary keeps to its lengths: wide from 3 minutes, or a Short of 90 seconds at most.
      if (usesFootage(draft.visualStyle)) Object.assign(draft, documentaryFormat({ style: draft.visualStyle, aspect: draft.aspect, durationId: draft.durationId }))
      render({ keep: true })
    }))
    root.querySelectorAll('[data-bs-len-locked]').forEach((b) => b.addEventListener('click', () => { try { window.openPaywall?.({ force: true, reason: 'upgrade' }) } catch (_) {} }))
  }

  /** Open the editor for a profile id ('' = a new profile from the current settings). */
  function edit(id, startTab = 'genre') {
    const a = api()
    const existing = id ? (a?.list() || []).find((p) => p.id === id) : null
    draft = existing ? { ...existing } : (a?.draft() || normalizeProfile({}))
    lookPicked = !!existing
    if (!existing) draft.genre = ''
    if (!draft.visualStyle || !visualStyleById(draft.visualStyle)) draft.visualStyle = DEFAULT_STYLE
    tab = STEPS.some((x) => x.id === startTab) ? startTab : 'genre'
    nameBusy = false
    nameNote = ''
    refOpen = false; refBusy = false; refErr = ''; refNote = ''; autoBusy = false; autoWhy = ''
    visited.clear()
    view = 'edit'
    try { window.fvAgentsLoadVoices?.() } catch (_) {}
    render()
  }

  let queued = 0
  window.addEventListener('vidso:channel-banner', () => { try { window.dispatchEvent(new Event('vidso:agents')) } catch (_) {} })
  window.addEventListener('vidso:agents', () => {
    if (queued) return
    queued = setTimeout(() => {
      queued = 0
      // Voices arrive after load; refresh only the list view or the voice step so typing isn't interrupted.
      // Never redraw under someone typing (the voice search box would lose focus).
      const typing = root.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName)
      if (!typing && root.closest('.panel')?.classList.contains('active') && !playing && !pick && (view === 'list' || tab === 'voice')) render({ keep: true })
    }, 120)
  })
  render()
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && pick && view === 'channel' && root.closest('.panel')?.classList.contains('active')) return closePick()
    if (e.key !== 'Escape' || !playing || view !== 'channel' || document.fullscreenElement || !root.closest('.panel')?.classList.contains('active')) return
    const id = playing
    playing = null
    render()
    root.querySelector(`[data-bs-ep="${window.CSS.escape(id)}"]`)?.focus()
  })
  window.addEventListener('tubeops:started', () => { asked = null })
  // It couldn't start: say why here, and give back what was typed.
  window.addEventListener('tubeops:start-failed', (e) => {
    const was = asked
    asked = null
    if (!root.closest('.panel')?.classList.contains('active')) return
    if (view === 'channel') {
      if (playing === 'live') playing = null
      if (was && was.chan === chan && !ep) ep = { ...was.ep, pop: '' }
      render()
    }
    toast(String(e.detail?.message || 'The video could not start. Try again.'), 8000)
  })
  // A video that stops part-way (its script, narration or render failed) says why here, not only in the Manager's chat:
  // before, its progress window just closed (Dec 2026).
  let lastFail = 0
  window.addEventListener('vidso:agents', () => {
    const f = (() => { try { return window.fvAgentsState?.()?.failed } catch (_) { return null } })()
    if (!f?.at || f.at === lastFail) return
    lastFail = f.at
    if (!root.closest('.panel')?.classList.contains('active')) return
    const step = f.stage === 'script' ? 'the script' : f.stage === 'media' ? 'the narration and scenes' : 'the final render'
    const why = String(f.msg || 'something went wrong').replace(/\s+/g, ' ').trim().replace(/\.$/, '')
    toast(`The video stopped at ${step}: ${why}. Open the Manager's chat and press Try again.`, 12000)
  })
  // The Generating card turns into the finished episode without a refresh.
  let epT = 0
  window.addEventListener('vidso:agents', () => {
    // The open progress pop-up follows along, and turns into the video when it is ready. A playing video is never redrawn.
    if (view === 'channel' && playing === 'live' && !progBusy && !root.querySelector('.bs-player video') && root.closest('.panel')?.classList.contains('active')) {
      const e = (() => { try { return chanEps(chan).find((x) => x.live) } catch (_) { return null } })()
      const s = liveStatus()
      if (!e || e.video || s.kind !== progKind) return render()
      if (s.kind === 'making' && updateCrew(s)) return
      const el = root.querySelector('[data-bs-progbody]')
      if (el) el.innerHTML = progressBody(s)
      return
    }
    // The narrators arrive after the box opens: draw them once, then leave it alone.
    if (view === 'channel' && pick?.kind === 'voice' && pick.state !== voiceLoad() && pick.state !== 'ready') {
      pick.state = voiceLoad()
      if (!pick.id) { const p = (api()?.list() || []).find((x) => x.id === chan); pick.id = pick.was = voiceOf(p)?.id || '' }
      return render()
    }
    if (view !== 'channel' || playing || quick || ep || pick || yt || sr || !root.closest('.panel')?.classList.contains('active')) return
    // The card of the episode being made plays along in place; the page is redrawn only when the list changes.
    const mini = root.querySelector('[data-bs-cardstage]')
    if (mini) {
      let eps = []
      eps = chanEps(chan)
      if (epsSig(eps) === cardSig) {
        const g = crewStage(liveState(), liveStatus())
        patchStage(mini, g)
        const who = root.querySelector('[data-bs-cardwho]'); const t = (CREW[g.focus] || 'Manager') + ' is working'
        if (who && who.textContent !== t) { who.textContent = t; const tag = who.parentElement; tag.querySelector('svg')?.remove(); tag.insertAdjacentHTML('afterbegin', botSvg(g.agent || 'manager')) }
        return
      }
    }
    clearTimeout(epT)
    epT = setTimeout(() => { if (view === 'channel' && !playing && !quick && !ep && !pick && !yt && !sr) render() }, 1200)
  })
  // Back from Google's connect page: wait for the sign-in (up to ~10s) so the draft is only restored for its account.
  if (SERIES) {
    const tryRestore = (n = 0) => {
      if (!whoKey()) { if (n < 40) setTimeout(() => tryRestore(n + 1), 250); return }
      if (restoreSeriesDraft()) { try { window.switchPanel?.('series') } catch (_) {} }
    }
    setTimeout(() => tryRestore(), 0)
  }
  // Back on this tab (YouTube connected in another one, say): the YouTube step shows it without a reload.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !ytData || !root.offsetParent) return
    if (view === 'edit' && tab === 'youtube') loadYt().then(() => { if (view === 'edit' && tab === 'youtube') render() })
  })
  /** The Series page was opened: fresh series and YouTube state, then draw. */
  const show = () => {
    forgetOtherAccount()
    if (!SERIES) return render({ keep: true })
    render({ keep: true })
    Promise.all([loadSeries(true), loadYt()]).then(() => render({ keep: true }))
  }
  return { render: () => render({ keep: true }), show, edit, openChannel, list: () => { view = 'list'; chan = ''; draft = null; render() } }
}
