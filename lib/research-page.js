/**
 * Research: the Outliers page. Long-form videos doing far better than their
 * own channel usually does, across the faceless channels TubeOps watches
 * (lib/outliers.js on the server), and today's ideas for the active channel
 * made from them (lib/daily-ideas.js). Pick one and the Agents chat starts a
 * video like it.
 *
 * The helpers at the top are pure (tested); initResearchPage renders into the
 * Research panel and loads the first time the panel is shown.
 */
import { RESEARCH_NICHES, WINDOWS, channelsFor, parseCount } from './outliers.js'
import { fetchOutliers } from './youtube-client.js'
import { initVideoAnalyzer } from './video-analyzer.js'
import { dailyIdeasFor, ideasSupported, loadDailyIdeas, onDailyIdeas, researchNicheFor } from './daily-ideas.js'

export const SORTS = [
  { id: 'score', name: 'Biggest breakout' },
  { id: 'views', name: 'Most views' },
  { id: 'vph', name: 'Views per hour' },
  { id: 'new', name: 'Newest' },
]

/** Channel sizes for the filter, by subscribers. */
export const SIZES = [
  { id: 'any', name: 'Any size' },
  { id: 'small', name: 'Under 100K', max: 1e5 },
  { id: 'mid', name: '100K to 1M', min: 1e5, max: 1e6 },
  { id: 'big', name: 'Over 1M', min: 1e6 },
]
export const MIN_SCORES = [2, 5, 10, 25]

/** 41126 → "41K", 1637285 → "1.6M". */
export function compactNumber(n) {
  const x = Math.max(0, Number(n) || 0)
  if (x < 1000) return String(Math.round(x))
  if (x < 1e6) return (x < 1e4 ? (x / 1e3).toFixed(1).replace(/\.0$/, '') : Math.round(x / 1e3)) + 'K'
  if (x < 1e9) return (x < 1e7 ? (x / 1e6).toFixed(1).replace(/\.0$/, '') : Math.round(x / 1e6)) + 'M'
  return (x / 1e9).toFixed(1).replace(/\.0$/, '') + 'B'
}

/** 0.4 → "today", 3 → "3 days ago", 17 → "2 weeks ago", 45 → "1 month ago". */
export function ageLabel(days) {
  const d = Math.max(0, Number(days) || 0)
  if (d < 1) return 'today'
  if (d < 2) return 'yesterday'
  if (d < 14) return Math.floor(d) + ' days ago'
  if (d < 60) return Math.floor(d / 7) + ' weeks ago'
  return Math.floor(d / 30) + ' months ago'
}

/** 15 → "15×", 2.6 → "2.6×". */
export function scoreLabel(score) {
  const s = Number(score) || 0
  return (s >= 10 ? Math.round(s) : Math.round(s * 10) / 10) + '×'
}

/** The niche to open on: the active channel's, when we watch it, else all. */
export function startNiche(nicheId) {
  return RESEARCH_NICHES.some((n) => n.id === nicheId) ? nicheId : 'all'
}

/** Search, filter and sort the loaded videos. */
export function filterVideos(videos = [], { q = '', sort = 'score', minScore = 0, size = 'any', channel = '' } = {}) {
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean)
  const band = SIZES.find((s) => s.id === size) || SIZES[0]
  const list = videos.filter((v) => {
    if (channel && v.channel?.id !== channel) return false
    if (minScore && !(v.score >= minScore)) return false
    if (band.id !== 'any') {
      const subs = parseCount(v.channel?.subs)
      if (!subs || (band.min && subs < band.min) || (band.max && subs >= band.max)) return false
    }
    if (!words.length) return true
    const hay = (String(v.title) + ' ' + String(v.channel?.name || '')).toLowerCase()
    return words.every((w) => hay.includes(w))
  })
  const by = {
    score: (a, b) => b.score - a.score || b.views - a.views,
    views: (a, b) => b.views - a.views,
    vph: (a, b) => (b.vph || 0) - (a.vph || 0),
    new: (a, b) => a.ageDays - b.ageDays,
  }[sort] || ((a, b) => b.score - a.score)
  return [...list].sort(by)
}

/** Headline numbers for the stat row. */
export function summarize(videos = []) {
  if (!videos.length) return null
  const top = [...videos].sort((a, b) => b.score - a.score)[0]
  const scores = videos.map((v) => v.score).sort((a, b) => a - b)
  const mid = scores[Math.floor(scores.length / 2)]
  const fastest = [...videos].sort((a, b) => (b.vph || 0) - (a.vph || 0))[0]
  return { count: videos.length, top, median: mid, fastest }
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const thumbOf = (id) => 'https://i.ytimg.com/vi/' + encodeURIComponent(id) + '/mqdefault.jpg'
const initial = (name) => (String(name || '?').trim()[0] || '?').toUpperCase()
const hueOf = (s) => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 360 }

const I = {
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>',
  open: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/></svg>',
  filter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9z"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.5"/><path d="M5 20c1.2-3.5 4-5 7-5s5.8 1.5 7 5"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
}

const CSS = `
.rs{--rs-card:#141416;--rs-line:rgba(255,255,255,.07);--rs-mute:rgba(255,255,255,.48);--rs-faint:rgba(255,255,255,.32);--rs-red:var(--acc);max-width:1200px;margin:0 auto;padding:4px 4px 56px;color:#ececea;font-family:Inter,system-ui,-apple-system,sans-serif}
.rs button{font-family:inherit}
.rs-head{display:flex;align-items:center;gap:12px;margin:2px 0 18px}
.rs-hico{display:grid;place-items:center;width:38px;height:38px;flex:none;border-radius:11px;background:linear-gradient(180deg,rgba(var(--glow),.16),rgba(var(--glow),.05));border:1px solid rgba(var(--glow),.22);color:var(--acc)}
.rs-hico svg{width:18px;height:18px}
.rs h1{margin:0;font:500 19px/1.2 Inter,system-ui,sans-serif;letter-spacing:-.01em;color:#f2f2f1}
.rs-sub{margin:3px 0 0;font-size:12.5px;line-height:1.45;color:var(--rs-mute)}

.rs-tabs{display:flex;gap:4px;margin:0 0 18px;border-bottom:1px solid var(--rs-line)}
.rs-tabs button{position:relative;height:36px;padding:0 12px;border:0;background:none;color:var(--rs-mute);font-size:13px;cursor:pointer}
.rs-tabs button:hover{color:#fff}
.rs-tabs button.is-on{color:#f5f2ec}
.rs-tabs button.is-on::after{content:"";position:absolute;left:10px;right:10px;bottom:-1px;height:2px;border-radius:2px;background:#f5f2ec}

/* stat tiles */
.rs-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:0 0 16px}
.rs-stat{min-width:0;padding:12px 14px;border-radius:12px;background:var(--rs-card);border:1px solid var(--rs-line)}
.rs-stat small{display:block;font-size:11px;color:var(--rs-faint)}
.rs-stat b{display:block;margin-top:5px;font:500 20px/1.1 Inter,system-ui,sans-serif;letter-spacing:-.02em;color:#f2f2f1}
.rs-stat b.is-red{color:var(--acc)}
.rs-stat span{display:flex;align-items:center;gap:6px;margin-top:5px;font-size:11.5px;color:var(--rs-mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rs-stat span img,.rs-stat span i{width:16px;height:16px;flex:none;border-radius:50%}
.rs-skelb{display:block;height:20px;width:60%;margin-top:6px;border-radius:5px;background:#1c1c1f;animation:rsPulse 1.4s ease-in-out infinite}

/* ideas */
.rs-ideas{margin:0 0 18px;border-radius:14px;background:var(--rs-card);border:1px solid var(--rs-line);overflow:hidden}
.rs-ih{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid var(--rs-line)}
.rs-ih-ico{display:grid;place-items:center;width:24px;height:24px;border-radius:7px;background:rgba(var(--glow),.12);color:var(--acc)}
.rs-ih-ico svg{width:13px;height:13px}
.rs-ih b{font-weight:500;font-size:13px;color:#f2f2f1}
.rs-ih span{font-size:12px;color:var(--rs-faint)}
.rs-ih .rs-sp{flex:1}
.rs-ghost{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;height:26px;padding:0 9px;border:0;border-radius:7px;background:transparent;color:var(--rs-mute);font-size:12px;cursor:pointer}
.rs-ghost:hover{background:rgba(255,255,255,.05);color:#fff}
.rs-ghost svg{width:13px;height:13px}
.rs-icol{display:grid;grid-template-columns:minmax(0,1fr) 260px 120px;gap:14px;align-items:center;padding:7px 14px;font-size:11px;color:var(--rs-faint);border-bottom:1px solid rgba(255,255,255,.04)}
.rs-irow{display:grid;grid-template-columns:minmax(0,1fr) 260px 120px;gap:14px;align-items:center;padding:10px 14px;border-bottom:1px solid rgba(255,255,255,.04);transition:background .15s}
.rs-irow:last-child{border-bottom:0}
.rs-irow:hover{background:rgba(255,255,255,.02)}
.rs .rs-it b{display:block;font:400 13px/1.4 Inter,system-ui,sans-serif;color:#ececea}
.rs-it span{display:block;margin-top:2px;font-size:11.5px;color:var(--rs-faint)}
.rs-src{display:flex;align-items:center;gap:9px;min-width:0;text-decoration:none;color:inherit}
.rs-src img{width:54px;height:30px;flex:none;border-radius:5px;object-fit:cover;background:#1c1c1f}
.rs-src span{min-width:0;font-size:11.5px;line-height:1.35;color:var(--rs-mute);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.rs-src:hover span{color:rgba(255,255,255,.75)}
.rs-iact{display:flex;justify-content:flex-end;align-items:center;gap:2px}
.rs-make{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 10px;border:1px solid rgba(var(--glow),.28);border-radius:8px;background:rgba(var(--glow),.08);color:var(--acc);font-size:12px;cursor:pointer;white-space:nowrap;transition:background .15s,border-color .15s}
.rs-make:hover{background:rgba(var(--glow),.16);border-color:rgba(var(--glow),.5);color:#fff}
.rs-make svg{width:11px;height:11px}
.rs-icon{display:grid;place-items:center;width:28px;height:28px;border:0;border-radius:8px;background:transparent;color:var(--rs-faint);cursor:pointer}
.rs-icon:hover{background:rgba(255,255,255,.06);color:#fff}
.rs-icon svg{width:14px;height:14px}
/* the agent at work: a step timeline while today's ideas are made */
.rs-steps{position:relative;padding:14px 16px 6px 40px}
.rs-step{position:relative;padding:0 0 14px}
.rs-step::before{content:"";position:absolute;left:-19px;top:16px;bottom:-2px;width:1px;background:rgba(255,255,255,.08)}
.rs-step:last-child::before{display:none}
.rs-dot{position:absolute;left:-25px;top:1px;display:grid;place-items:center;width:13px;height:13px;border-radius:50%;background:#1c1c1f;border:1px solid rgba(255,255,255,.18);color:#fff}
.rs-dot svg{width:8px;height:8px}
.rs-step.is-done .rs-dot{background:rgba(var(--glow),.18);border-color:rgba(var(--glow),.5);color:var(--acc)}
.rs-step.is-now .rs-dot{border-color:var(--acc);box-shadow:0 0 0 4px rgba(var(--glow),.1);animation:rsPulse 1.2s ease-in-out infinite}
.rs-step p{margin:0;font-size:12.5px;color:rgba(255,255,255,.78)}
.rs-step .rs-chipsr{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:8px}
.rs-avs{display:flex}
.rs-avs img,.rs-avs i{width:20px;height:20px;margin-left:-5px;border-radius:50%;border:2px solid var(--rs-card);background:#222}
.rs-avs img:first-child,.rs-avs i:first-child{margin-left:0}
.rs-mini{display:flex;align-items:center;gap:7px;max-width:250px;padding:4px 8px 4px 4px;border-radius:8px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.05);font-size:11.5px;color:var(--rs-mute)}
.rs-mini img{width:40px;height:22px;border-radius:4px;object-fit:cover}
.rs-mini span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rs-more-n{font-size:11.5px;color:var(--rs-faint)}

/* toolbar */
.rs-bar{display:flex;flex-direction:column;gap:10px;margin:0 0 14px}
.rs-niches{display:flex;gap:4px;overflow-x:auto;scrollbar-width:none;padding-bottom:1px}
.rs-niches::-webkit-scrollbar{display:none}
.rs-chip{flex:none;height:28px;padding:0 11px;border-radius:999px;border:1px solid var(--rs-line);background:transparent;color:var(--rs-mute);font-size:12.5px;cursor:pointer;white-space:nowrap;transition:color .15s,border-color .15s,background .15s}
.rs-chip:hover{color:#fff;border-color:rgba(255,255,255,.14)}
.rs-chip.is-on{color:#fff;background:rgba(var(--glow),.12);border-color:rgba(var(--glow),.45)}
.rs-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.rs-find{position:relative;display:flex;align-items:center;flex:1 1 320px;min-width:220px;height:36px;padding:0 4px 0 12px;border-radius:10px;background:var(--rs-card);border:1px solid var(--rs-line)}
.rs-find:focus-within{border-color:rgba(var(--glow),.45)}
.rs-find>svg{width:15px;height:15px;flex:none;color:var(--rs-faint)}
.rs .rs-find input{flex:1;min-width:0;height:100%;margin:0;padding:0 10px;border:0;background:transparent;color:#fff;font:400 13px Inter,system-ui,sans-serif;outline:none;box-shadow:none}
.rs-find input::placeholder{color:var(--rs-faint)}
.rs-fbtn{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border:0;border-radius:7px;background:rgba(255,255,255,.05);color:rgba(255,255,255,.75);font-size:12px;cursor:pointer}
.rs-fbtn:hover,.rs-fbtn.is-on{background:rgba(255,255,255,.1);color:#fff}
.rs-fbtn svg{width:14px;height:14px}
.rs-fbtn em{display:grid;place-items:center;min-width:16px;height:16px;padding:0 4px;border-radius:999px;background:var(--acc);color:var(--acc-ink);font:500 10px/1 Inter,system-ui,sans-serif;font-style:normal}
.rs-seg{display:inline-flex;padding:3px;border-radius:10px;background:var(--rs-card);border:1px solid var(--rs-line)}
.rs-seg button{height:28px;padding:0 11px;border:0;border-radius:7px;background:transparent;color:var(--rs-mute);font-size:12px;cursor:pointer}
.rs-seg button:hover{color:#fff}
.rs-seg button.is-on{background:rgba(255,255,255,.09);color:#fff}
.rs .rs-select{flex:none;width:auto;min-width:0;height:36px;margin:0;padding:0 10px;border-radius:10px;border:1px solid var(--rs-line);background:var(--rs-card);color:rgba(255,255,255,.75);font:400 12.5px Inter,system-ui,sans-serif;cursor:pointer}
.rs-filters{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;padding:12px;border-radius:12px;background:var(--rs-card);border:1px solid var(--rs-line)}
.rs-fgrp small{display:flex;justify-content:space-between;margin:0 0 7px;font-size:11.5px;color:var(--rs-mute)}
.rs-fgrp small button{border:0;background:none;padding:0;color:var(--rs-faint);font-size:11px;cursor:pointer}
.rs-fgrp small button:hover{color:#fff}
.rs-fgrp .rs-seg{display:flex}
.rs-fgrp .rs-seg button{flex:1;padding:0 4px;white-space:nowrap;font-size:11.5px}
.rs-active{display:flex;flex-wrap:wrap;gap:6px}
.rs-tag{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 4px 0 9px;border-radius:999px;background:rgba(255,255,255,.05);border:1px solid var(--rs-line);font-size:11.5px;color:rgba(255,255,255,.7)}
.rs-tag img{width:14px;height:14px;border-radius:50%;margin-left:-4px}
.rs-tag button{display:grid;place-items:center;width:16px;height:16px;border:0;border-radius:50%;background:transparent;color:var(--rs-faint);cursor:pointer;padding:0}
.rs-tag button:hover{background:rgba(255,255,255,.1);color:#fff}
.rs-tag button svg{width:9px;height:9px}
.rs-status{margin:0 0 12px;font-size:11.5px;color:var(--rs-faint)}

/* outlier cards */
.rs-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:20px 16px}
.rs-card{position:relative;display:flex;flex-direction:column;min-width:0}
.rs-thumb{position:relative;display:block;aspect-ratio:16/9;border-radius:12px;overflow:hidden;background:#18181a;box-shadow:0 0 0 1px rgba(255,255,255,.05)}
.rs-thumb img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .35s cubic-bezier(.16,1,.3,1),filter .25s}
.rs-card:hover .rs-thumb img{transform:scale(1.03);filter:brightness(.62)}
.rs-x{position:absolute;left:8px;bottom:8px;display:inline-flex;align-items:baseline;gap:4px;padding:4px 8px;border-radius:999px;background:rgba(var(--glow),.92);color:var(--acc-ink);font:600 12px/1 Inter,system-ui,sans-serif;box-shadow:0 6px 18px -6px rgba(0,0,0,.8)}
.rs-x small{font-weight:500;font-size:10.5px;opacity:.85}
.rs-x.is-mid{background:rgba(18,18,20,.86);color:var(--acc);box-shadow:none;border:1px solid rgba(var(--glow),.35)}
.rs-age{position:absolute;right:8px;bottom:8px;padding:3px 6px;border-radius:6px;background:rgba(0,0,0,.72);color:rgba(255,255,255,.85);font:500 10.5px/1 Inter,system-ui,sans-serif}
.rs-ov{position:absolute;inset:0;display:grid;place-items:center;opacity:0;transition:opacity .2s}
.rs-card:hover .rs-ov,.rs-card:focus-within .rs-ov{opacity:1}
.rs-ov button{display:inline-flex;align-items:center;gap:7px;height:34px;padding:0 14px;border:0;border-radius:10px;background:var(--acc);color:var(--acc-ink);font:500 12.5px Inter,system-ui,sans-serif;cursor:pointer;box-shadow:0 10px 26px -8px rgba(0,0,0,.8)}
.rs-ov button:hover{filter:brightness(1.08)}
.rs-ov svg{width:12px;height:12px}
.rs-body{display:flex;gap:10px;padding:10px 2px 0}
.rs-av{width:30px;height:30px;flex:none;border-radius:50%;object-fit:cover;background:#222}
i.rs-av{display:grid;place-items:center;font:500 12px/1 Inter,system-ui,sans-serif;font-style:normal;color:#fff;background:hsl(var(--h) 45% 32%)}
.rs-txt{flex:1;min-width:0}
.rs-title{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;color:#ececea;font:500 13px/1.35 Inter,system-ui,sans-serif;text-decoration:none}
.rs-title:hover{color:#fff}
.rs-ch{margin-top:3px;font-size:11.5px;color:var(--rs-mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rs-ch button{border:0;background:none;padding:0;color:inherit;font:inherit;cursor:pointer}
.rs-ch button:hover{color:#fff}
.rs-nums{display:flex;flex-wrap:wrap;gap:5px;margin-top:7px}
.rs-num{display:inline-flex;align-items:baseline;gap:4px;height:22px;padding:0 7px;border-radius:6px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.05);font-size:11px;line-height:20px;color:var(--rs-faint)}
.rs-num b{font-weight:500;color:rgba(255,255,255,.82)}
.rs-kebab{position:relative;flex:none}
.rs-kebab>button{display:grid;place-items:center;width:26px;height:26px;margin-top:-2px;border:0;border-radius:7px;background:transparent;color:var(--rs-faint);cursor:pointer}
.rs-kebab>button:hover,.rs-kebab.is-open>button{background:rgba(255,255,255,.07);color:#fff}
.rs-kebab>button svg{width:15px;height:15px}
.rs-menu{position:absolute;right:0;top:28px;z-index:20;min-width:210px;padding:5px;border-radius:12px;background:rgba(28,28,31,.96);backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,.09);box-shadow:0 20px 50px -12px rgba(0,0,0,.8)}
.rs-menu button,.rs-menu a{display:flex;align-items:center;gap:9px;width:100%;height:32px;padding:0 9px;border:0;border-radius:8px;background:transparent;color:rgba(255,255,255,.78);font:400 12.5px Inter,system-ui,sans-serif;text-align:left;text-decoration:none;cursor:pointer}
.rs-menu button:hover,.rs-menu a:hover{background:rgba(255,255,255,.07);color:#fff}
.rs-menu svg{width:14px;height:14px;flex:none;color:var(--rs-faint)}
.rs-skel .rs-thumb{animation:rsPulse 1.4s ease-in-out infinite}
.rs-skel i{display:block;height:9px;margin-top:10px;border-radius:4px;background:#18181a;animation:rsPulse 1.4s ease-in-out infinite}
.rs-skel i+i{width:60%;margin-top:7px}
@keyframes rsPulse{50%{opacity:.5}}
.rs-empty{padding:56px 0;text-align:center;font-size:13px;color:var(--rs-mute)}
.rs-empty button{margin-top:12px;height:30px;padding:0 12px;border-radius:8px;border:1px solid rgba(255,255,255,.1);background:transparent;color:#fff;font-size:12px;cursor:pointer}
.rs-note{margin:30px 0 0;max-width:660px;font-size:11.5px;line-height:1.55;color:var(--rs-faint)}
.rs-toast{position:fixed;left:50%;bottom:28px;z-index:999;transform:translateX(-50%);padding:9px 14px;border-radius:10px;background:#1f1f22;border:1px solid rgba(255,255,255,.1);color:#fff;font:400 12.5px Inter,system-ui,sans-serif;box-shadow:0 14px 40px -12px rgba(0,0,0,.8)}
@media (max-width:900px){.rs-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.rs-icol{display:none}.rs-irow{grid-template-columns:minmax(0,1fr) auto}.rs-irow .rs-src{display:none}.rs-filters{grid-template-columns:1fr}}
@media (max-width:640px){.rs-ih>span:not(.rs-ih-ico):not(.rs-sp){display:none}.rs-grid{grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:16px 10px}.rs-body{gap:8px}.rs-av{width:24px;height:24px}.rs-nums .rs-num:nth-child(n+3){display:none}.rs-steps{padding-left:36px}}
`

export function initResearchPage({ root, load = fetchOutliers } = {}) {
  if (!root) return null
  if (!document.getElementById('rs-style')) {
    const el = document.createElement('style')
    el.id = 'rs-style'
    el.textContent = CSS
    document.head.appendChild(el)
  }
  const panel = root.closest('.panel')
  /** The active channel, for its ideas: niche, description and name. */
  const channelCtx = () => {
    try {
      const pr = window.agentsChat?.profiles
      const p = (pr?.list?.() || []).find((x) => x.id === pr?.activeId?.()) || null
      const n = pr?.niche?.() || null
      return { niche: researchNicheFor({ niche: n?.id, name: n?.name, about: p?.about }), about: p?.about || n?.name || '', channel: p?.name || '' }
    } catch (_) { return { niche: '', about: '', channel: '' } }
  }
  let tab = 'outliers' // 'outliers' | 'video'
  const videoRoot = document.createElement('div')
  let analyzer = null
  let niche = ''
  let picked = false // the user chose a niche here; until then follow the channel's
  let days = 30
  let sort = 'score'
  let q = ''
  let minScore = 0
  let size = 'any'
  let onlyChannel = ''
  let showFilters = false
  let menuFor = ''
  const cache = new Map()
  let busy = false
  let error = ''
  let seq = 0

  const current = () => cache.get(niche + ':' + days) || null
  const opts = () => ({ q, sort, minScore, size, channel: onlyChannel })
  const filterCount = () => (minScore ? 1 : 0) + (size !== 'any' ? 1 : 0) + (onlyChannel ? 1 : 0)

  function toast(text) {
    const t = document.createElement('div')
    t.className = 'rs-toast'
    t.setAttribute('role', 'status')
    t.textContent = text
    document.body.appendChild(t)
    setTimeout(() => t.remove(), 1800)
  }
  async function copy(text, done = 'Copied') {
    try { await navigator.clipboard.writeText(text); toast(done) } catch (_) { toast('Could not copy') }
  }

  async function fetchNow(force = false) {
    const key = niche + ':' + days
    if (!force && cache.has(key)) return render()
    const mine = ++seq
    busy = true
    error = ''
    render()
    try {
      const out = await load({ niche, days })
      if (mine !== seq) return
      cache.set(key, out)
    } catch (e) {
      if (mine !== seq) return
      error = e?.status === 401 ? 'Sign in to see outliers.' : (e?.message || 'Could not load outliers.')
    }
    busy = false
    render()
  }

  function avatarHtml(ch, cls = 'rs-av') {
    return ch?.avatar
      ? `<img class="${cls}" src="${esc(ch.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
      : `<i class="${cls}" style="--h:${hueOf(ch?.name)}" aria-hidden="true">${esc(initial(ch?.name))}</i>`
  }

  function statsHtml() {
    const data = current()
    if (!data && !busy) return ''
    const s = summarize(data?.videos || [])
    const when = data ? (() => { const m = Math.max(0, Math.round((Date.now() - Date.parse(data.updated)) / 60000)); return m < 2 ? 'just now' : m < 60 ? m + ' min ago' : Math.round(m / 60) + ' h ago' })() : ''
    const tile = (label, value, sub, red) => `<div class="rs-stat"><small>${esc(label)}</small>${value == null ? '<span class="rs-skelb"></span>' : `<b${red ? ' class="is-red"' : ''}>${esc(value)}</b><span>${sub || ''}</span>`}</div>`
    if (!s) {
      if (busy) return `<div class="rs-stats">${['Biggest breakout', 'Outliers found', 'Typical breakout', 'Channels watched'].map((l) => tile(l, null)).join('')}</div>`
      return ''
    }
    return `<div class="rs-stats">
      ${tile('Biggest breakout', scoreLabel(s.top.score), `${avatarHtml(s.top.channel, '')}${esc(s.top.channel?.name || '')}`, true)}
      ${tile('Outliers found', String(s.count), esc(`2× or more, last ${days} days`))}
      ${tile('Fastest right now', compactNumber(s.fastest.vph) + '/hr', `${avatarHtml(s.fastest.channel, '')}${esc(s.fastest.channel?.name || '')}`)}
      ${tile('Channels watched', String(data.scanned), esc('updated ' + when))}
    </div>`
  }

  /** Today's ideas for the active channel, shown on its own niche, like an agent at work while they are made. */
  function ideasHtml() {
    const ctx = channelCtx()
    if (!ctx.niche || ctx.niche !== niche || !ideasSupported(niche)) return ''
    loadDailyIdeas(ctx)
    const e = dailyIdeasFor(ctx)
    if (!e || e.status === 'err') return ''
    const name = ctx.channel || 'your channel'
    const nicheName = RESEARCH_NICHES.find((n) => n.id === niche)?.name || ''
    const data = current()
    if (e.status === 'loading') {
      const vids = (data?.videos || []).slice(0, 3)
      const chans = channelsFor(niche).slice(0, 6)
      const found = data?.videos?.length || 0
      return `<section class="rs-ideas" aria-label="Ideas for ${esc(name)}" aria-busy="true">
        <div class="rs-ih"><span class="rs-ih-ico">${I.spark}</span><b>Ideas for ${esc(name)}</b><span>The team is working on today's list</span></div>
        <div class="rs-steps">
          <div class="rs-step is-done"><span class="rs-dot">${I.check}</span><p>Read ${channelsFor(niche).length} channels in ${esc(nicheName)}</p><div class="rs-chipsr"><span class="rs-avs">${chans.map((c) => avatarHtml(c, '')).join('')}</span></div></div>
          <div class="rs-step ${found ? 'is-done' : 'is-now'}"><span class="rs-dot">${found ? I.check : ''}</span><p>${found ? `Found ${found} videos breaking out` : 'Looking for videos breaking out'}</p>${vids.length ? `<div class="rs-chipsr">${vids.map((v) => `<span class="rs-mini"><img src="${esc(v.thumb)}" alt="" loading="lazy"><span>${esc(scoreLabel(v.score))} · ${esc(v.title)}</span></span>`).join('')}${found > 3 ? `<span class="rs-more-n">+${found - 3} more</span>` : ''}</div>` : ''}</div>
          <div class="rs-step is-now"><span class="rs-dot"></span><p>Writing new angles for ${esc(name)}…</p></div>
        </div>
      </section>`
    }
    const rows = e.ideas.slice(0, 6).map((i) => `<div class="rs-irow">
        <div class="rs-it"><b>${esc(i.topic)}</b>${i.why ? `<span>${esc(i.why)}</span>` : ''}</div>
        ${i.from ? `<a class="rs-src" href="${esc(i.from.url || '')}" target="_blank" rel="noopener noreferrer" title="Open the video it came from"><img src="${esc(thumbOf(i.from.id))}" alt="" loading="lazy"><span><b style="font-weight:500;color:var(--acc)">${esc(scoreLabel(i.from.score))}</b> · ${esc(i.from.title)}</span></a>` : '<span></span>'}
        <div class="rs-iact"><button type="button" class="rs-make" data-rs-topic="${esc(i.topic)}">${I.spark}Make it</button><button type="button" class="rs-icon" data-rs-copy="${esc(i.topic)}" title="Copy" aria-label="Copy idea">${I.copy}</button></div>
      </div>`).join('')
    return `<section class="rs-ideas" aria-label="Ideas for ${esc(name)}">
      <div class="rs-ih"><span class="rs-ih-ico">${I.spark}</span><b>Ideas for ${esc(name)}</b><span>Today, from what is breaking out below</span><span class="rs-sp"></span><button type="button" class="rs-ghost" data-rs-copyall>${I.copy}Copy all</button></div>
      <div class="rs-icol"><span>Idea</span><span>Inspired by</span><span></span></div>
      ${rows}
    </section>`
  }

  function cardHtml(v) {
    const open = menuFor === v.id
    const big = v.score >= 5
    return `<article class="rs-card">
      <a class="rs-thumb" href="${esc(v.url)}" target="_blank" rel="noopener noreferrer" tabindex="-1" aria-hidden="true"><img src="${esc(v.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer"><span class="rs-x${big ? '' : ' is-mid'}" title="${esc(scoreLabel(v.score))} its channel's usual views at this age">${esc(scoreLabel(v.score))}<small>outlier</small></span><span class="rs-age">${esc(ageLabel(v.ageDays))}</span></a>
      <div class="rs-ov"><button type="button" data-rs-like="${esc(v.url)}">${I.spark}Make one like this</button></div>
      <div class="rs-body">
        ${avatarHtml(v.channel)}
        <div class="rs-txt">
          <a class="rs-title" href="${esc(v.url)}" target="_blank" rel="noopener noreferrer" title="${esc(v.title)}">${esc(v.title)}</a>
          <div class="rs-ch"><button type="button" data-rs-only="${esc(v.channel?.id || '')}" title="Only this channel">${esc(v.channel?.name || '')}</button>${v.channel?.subs ? ' · ' + esc(v.channel.subs) + ' subs' : ''}</div>
          <div class="rs-nums"><span class="rs-num"><b>${esc(compactNumber(v.views))}</b>views</span><span class="rs-num"><b>${esc(compactNumber(v.vph))}</b>/hr</span><span class="rs-num">usually <b>${esc(compactNumber(v.usual))}</b></span></div>
        </div>
        <div class="rs-kebab${open ? ' is-open' : ''}"><button type="button" data-rs-menu="${esc(v.id)}" aria-label="More" aria-expanded="${open}">${I.more}</button>
          ${open ? `<div class="rs-menu" role="menu">
            <button type="button" role="menuitem" data-rs-like="${esc(v.url)}">${I.spark}Make a video like this</button>
            <button type="button" role="menuitem" data-rs-analyze="${esc(v.url)}">${I.chart}Analyze this video</button>
            <button type="button" role="menuitem" data-rs-copy="${esc(v.title)}">${I.copy}Copy title</button>
            <button type="button" role="menuitem" data-rs-only="${esc(v.channel?.id || '')}">${I.user}More from ${esc(v.channel?.name || 'this channel')}</button>
            <a role="menuitem" href="${esc(v.url)}" target="_blank" rel="noopener noreferrer">${I.play}Open on YouTube</a>
          </div>` : ''}
        </div>
      </div>
    </article>`
  }

  function gridHtml() {
    const data = current()
    if (busy && !data) return `<div class="rs-grid" aria-busy="true">${Array.from({ length: 8 }, () => '<div class="rs-card rs-skel"><div class="rs-thumb"></div><i></i><i></i></div>').join('')}</div>`
    if (error && !data) return `<div class="rs-empty">${esc(error)}<br><button type="button" data-rs-retry>Try again</button></div>`
    const list = filterVideos(data?.videos || [], opts())
    if (!list.length) {
      const why = q || filterCount() ? 'No outliers match these filters.' : `Nothing is breaking out here in the last ${days} days. Try a longer window or another niche.`
      return `<div class="rs-empty">${esc(why)}${filterCount() ? '<br><button type="button" data-rs-clear>Clear filters</button>' : ''}</div>`
    }
    return `<div class="rs-grid">${list.map(cardHtml).join('')}</div>`
  }

  function statusText() {
    const data = current()
    if (!data) return busy ? 'Checking the channels…' : ''
    const count = filterVideos(data.videos, opts()).length
    return `Showing ${count} of ${data.videos.length} outliers${busy ? ' · refreshing…' : ''}`
  }

  function filtersHtml() {
    const data = current()
    const ch = onlyChannel ? (data?.videos || []).find((v) => v.channel?.id === onlyChannel)?.channel : null
    const tags = [
      minScore ? `<span class="rs-tag">${esc(scoreLabel(minScore))} or more<button type="button" data-rs-untag="score" aria-label="Remove">${I.x}</button></span>` : '',
      size !== 'any' ? `<span class="rs-tag">${esc(SIZES.find((s) => s.id === size)?.name || '')} subs<button type="button" data-rs-untag="size" aria-label="Remove">${I.x}</button></span>` : '',
      ch ? `<span class="rs-tag">${avatarHtml(ch, '')}${esc(ch.name)}<button type="button" data-rs-untag="channel" aria-label="Remove">${I.x}</button></span>` : '',
    ].join('')
    const panelHtml = showFilters ? `<div class="rs-filters">
        <div class="rs-fgrp"><small>Breakout at least${minScore ? '<button type="button" data-rs-untag="score">Reset</button>' : ''}</small><div class="rs-seg">${[0, ...MIN_SCORES].map((n) => `<button type="button" class="${n === minScore ? 'is-on' : ''}" data-rs-min="${n}">${n ? scoreLabel(n) : 'Any'}</button>`).join('')}</div></div>
        <div class="rs-fgrp"><small>Channel size${size !== 'any' ? '<button type="button" data-rs-untag="size">Reset</button>' : ''}</small><div class="rs-seg">${SIZES.map((s) => `<button type="button" class="${s.id === size ? 'is-on' : ''}" data-rs-size="${s.id}">${esc(s.id === 'any' ? 'Any' : s.name.replace('Under ', '<').replace('Over ', '>').replace(' to ', '–'))}</button>`).join('')}</div></div>
        <div class="rs-fgrp"><small>Published within</small><div class="rs-seg">${WINDOWS.map((d) => `<button type="button" class="${d === days ? 'is-on' : ''}" data-rs-days="${d}">${d} days</button>`).join('')}</div></div>
      </div>` : ''
    return panelHtml + (tags ? `<div class="rs-active">${tags}</div>` : '')
  }

  function render() {
    const nicheName = niche === 'all' ? 'all niches' : (RESEARCH_NICHES.find((n) => n.id === niche)?.name || '')
    const watched = channelsFor('all').length
    const fc = filterCount()
    const head = `<header class="rs-head"><span class="rs-hico">${I.chart}</span><div><h1>Analyzer</h1><p class="rs-sub">${tab === 'video' ? 'Scores and fixes for any YouTube video.' : `Videos doing far better than their channel usually does, across ${watched} faceless channels.`}</p></div></header>
      <div class="rs-tabs" role="tablist">${[['outliers', 'Breakouts'], ['video', 'A video']].map(([id, name]) => `<button type="button" role="tab" class="${id === tab ? 'is-on' : ''}" aria-selected="${id === tab}" data-rs-tab="${id}">${name}</button>`).join('')}</div>`
    if (tab === 'video') {
      root.innerHTML = `<div class="rs">${head}<div data-rs-video></div></div>`
      root.querySelector('[data-rs-video]').appendChild(videoRoot)
      if (!analyzer) analyzer = initVideoAnalyzer({ root: videoRoot })
      bindTabs()
      return
    }
    root.innerHTML = `<div class="rs">
      ${head}
      <div data-rs-stats>${statsHtml()}</div>
      <div data-rs-ideas>${ideasHtml()}</div>
      <div class="rs-bar">
        <div class="rs-niches" role="group" aria-label="Niche">
          ${[{ id: 'all', name: 'All niches' }, ...RESEARCH_NICHES].map((n) => `<button type="button" class="rs-chip${n.id === niche ? ' is-on' : ''}" data-rs-niche="${n.id}" aria-pressed="${n.id === niche}">${esc(n.name)}</button>`).join('')}
        </div>
        <div class="rs-row">
          <label class="rs-find">${I.search}<input type="search" data-rs-q placeholder="Search ${esc(nicheName)} by title or channel" value="${esc(q)}" aria-label="Search titles"><button type="button" class="rs-fbtn${showFilters ? ' is-on' : ''}" data-rs-filters aria-expanded="${showFilters}">${I.filter}Filters${fc ? `<em>${fc}</em>` : ''}</button></label>
          <div class="rs-seg" role="group" aria-label="Published within">${WINDOWS.map((d) => `<button type="button" class="${d === days ? 'is-on' : ''}" data-rs-days="${d}" aria-pressed="${d === days}">${d}d</button>`).join('')}</div>
          <select class="rs-select" data-rs-sort aria-label="Sort">${SORTS.map((s) => `<option value="${s.id}"${s.id === sort ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
        </div>
        ${filtersHtml()}
      </div>
      <p class="rs-status" role="status">${esc(statusText())}</p>
      <div data-rs-grid>${gridHtml()}</div>
      <p class="rs-note">The red number is the video's views divided by what that channel's videos usually have at the same age, so 10× means ten times its usual. Views per hour is the average since upload. A way to spot what is working right now, not a forecast. Views come from YouTube's public feeds and refresh every few hours.</p>
    </div>`
    // Keep the chosen niche in view in the scrolling chip row.
    const chips = root.querySelector('.rs-niches')
    const on = chips?.querySelector('.is-on')
    if (chips && on && (on.offsetLeft < chips.scrollLeft || on.offsetLeft + on.offsetWidth > chips.scrollLeft + chips.clientWidth)) chips.scrollLeft = on.offsetLeft - 8
    bind()
  }

  function bindTabs() {
    root.querySelectorAll('[data-rs-tab]').forEach((b) => b.addEventListener('click', () => {
      if (tab === b.dataset.rsTab) return
      tab = b.dataset.rsTab
      render()
      if (tab === 'outliers' && !current()) fetchNow()
    }))
  }
  /** Open the "A video" tab and analyze this link. */
  function analyze(url) {
    tab = 'video'
    menuFor = ''
    render()
    analyzer?.analyze(url)
    panel?.scrollTo?.({ top: 0 })
  }

  /** Redraw only the list (search typing keeps the box and its caret). */
  function renderList() {
    const grid = root.querySelector('[data-rs-grid]')
    if (grid) { grid.innerHTML = gridHtml(); bindCards(grid) }
    const st = root.querySelector('.rs-status')
    if (st) st.textContent = statusText()
  }

  function bind() {
    bindTabs()
    const on = (sel, fn) => root.querySelectorAll(sel).forEach((b) => b.addEventListener('click', (e) => fn(b, e)))
    on('[data-rs-niche]', (b) => {
      picked = true
      if (niche === b.dataset.rsNiche) return
      niche = b.dataset.rsNiche
      onlyChannel = ''
      fetchNow()
    })
    on('[data-rs-days]', (b) => {
      const d = Number(b.dataset.rsDays)
      if (d === days) return
      days = d
      fetchNow()
    })
    on('[data-rs-filters]', (b, e) => { e.preventDefault(); showFilters = !showFilters; render() })
    on('[data-rs-min]', (b) => { minScore = Number(b.dataset.rsMin) || 0; render() })
    on('[data-rs-size]', (b) => { size = b.dataset.rsSize; render() })
    on('[data-rs-untag]', (b) => { const k = b.dataset.rsUntag; if (k === 'score') minScore = 0; if (k === 'size') size = 'any'; if (k === 'channel') onlyChannel = ''; render() })
    on('[data-rs-clear]', () => { minScore = 0; size = 'any'; onlyChannel = ''; q = ''; render() })
    root.querySelector('[data-rs-sort]')?.addEventListener('change', (e) => { sort = e.target.value; render() })
    const input = root.querySelector('[data-rs-q]')
    input?.addEventListener('input', () => { q = input.value; renderList() })
    on('[data-rs-retry]', () => fetchNow(true))
    on('[data-rs-copyall]', () => {
      const e = dailyIdeasFor(channelCtx())
      if (e?.ideas?.length) copy(e.ideas.map((i) => i.topic).join('\n'), 'Copied ' + e.ideas.length + ' ideas')
    })
    bindCards(root)
  }

  /** Buttons inside `scope` only, so a part that was redrawn never gets its listeners twice. */
  function bindCards(scope = root) {
    scope.querySelectorAll('[data-rs-topic]').forEach((b) => b.addEventListener('click', () => {
      try { window.agentsChat?.chats?.startTopic?.(b.dataset.rsTopic) } catch (_) {}
    }))
    scope.querySelectorAll('[data-rs-like]').forEach((b) => b.addEventListener('click', () => {
      menuFor = ''
      try { window.agentsChat?.chats?.likeVideo?.(b.dataset.rsLike) } catch (_) {}
    }))
    scope.querySelectorAll('[data-rs-analyze]').forEach((b) => b.addEventListener('click', () => analyze(b.dataset.rsAnalyze)))
    scope.querySelectorAll('[data-rs-copy]').forEach((b) => b.addEventListener('click', () => { menuFor = ''; copy(b.dataset.rsCopy); renderList() }))
    scope.querySelectorAll('[data-rs-only]').forEach((b) => b.addEventListener('click', () => {
      menuFor = ''
      onlyChannel = b.dataset.rsOnly || ''
      render()
      try { root.querySelector('.rs-bar')?.scrollIntoView({ block: 'start', behavior: 'smooth' }) } catch (_) {}
    }))
    scope.querySelectorAll('[data-rs-menu]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation()
      menuFor = menuFor === b.dataset.rsMenu ? '' : b.dataset.rsMenu
      renderList()
    }))
  }

  // A click anywhere else closes an open card menu.
  document.addEventListener('click', (e) => {
    if (!menuFor || e.target.closest?.('.rs-kebab')) return
    menuFor = ''
    if (panel?.classList.contains('active')) renderList()
  })

  // Ideas arrive after the page is drawn: redraw just their box.
  onDailyIdeas(() => {
    const box = root.querySelector('[data-rs-ideas]')
    if (!box) return
    box.innerHTML = ideasHtml()
    bindCards(box)
    box.querySelector('[data-rs-copyall]')?.addEventListener('click', () => {
      const e = dailyIdeasFor(channelCtx())
      if (e?.ideas?.length) copy(e.ideas.map((i) => i.topic).join('\n'), 'Copied ' + e.ideas.length + ' ideas')
    })
  })

  function show() {
    if (!picked) niche = startNiche(channelCtx().niche)
    fetchNow()
  }

  // Load the first time the page is opened, not on every app start.
  if (panel) {
    const check = () => { if (panel.classList.contains('active')) show() }
    new MutationObserver(check).observe(panel, { attributes: true, attributeFilter: ['class'] })
    check()
  }
  return { show, render, refresh: () => fetchNow(true), analyze }
}
