/**
 * Analyzer, "A video" tab: paste a YouTube link and see a score for its title, thumbnail, hook and
 * pacing, each with the reason and one fix, the moments viewers likely leave, and better titles.
 *
 * The browser does the slow part in steps so nothing waits on one long request: it reads the
 * video's words through the transcription service, then sends them to /api/youtube/analyze
 * (lib/video-analysis.js), which reads the video's page and pictures and scores it.
 */
import { analyzeVideo } from './youtube-client.js'
import { youtubeVideoId } from './look-match.js'
import { compactNumber } from './research-page.js'

/** The site's API client, loaded when first needed (it only runs in the browser). */
let apiP = null
const getApi = () => (apiP ||= import('/api.js').then((m) => m.api))

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const clock = (sec) => { const s = Math.max(0, Math.round(Number(sec) || 0)); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0') }
const BAND = { strong: 'Strong', good: 'Good', mixed: 'Mixed', weak: 'Weak' }
const RECENT_KEY = 'tubeops_analyzed_v1'
/** How long to wait for the words before scoring without them. */
const WORDS_WAIT_MS = 6 * 60 * 1000

const I = {
  link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9z"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>',
  redo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M6 13l6 6 6-6"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
}

const CSS = `
.va{--va-card:#141413;--va-line:rgba(255,255,255,.075);--va-mute:rgba(255,255,255,.5);--va-faint:rgba(255,255,255,.32);color:#ececea;font-family:Inter,system-ui,-apple-system,sans-serif}
.va button{font-family:inherit}
.va-hero{max-width:680px;margin:7vh auto 0;text-align:center}
.va-hero h2{margin:0;font-family:Lora,Georgia,serif;font-weight:500;font-size:clamp(28px,3.4vw,40px);line-height:1.1;letter-spacing:-.015em;color:#f5f2ec}
.va-hero p{margin:12px auto 0;max-width:520px;font-size:14px;line-height:1.55;color:var(--va-mute)}
.va-form{display:flex;align-items:center;gap:8px;margin:26px auto 0;padding:6px 6px 6px 14px;border-radius:14px;background:var(--va-card);border:1px solid var(--va-line);transition:border-color .15s}
.va-form:focus-within{border-color:rgba(255,255,255,.22)}
.va-form svg{width:17px;height:17px;flex:none;color:var(--va-faint)}
.va-form input{flex:1;min-width:0;height:40px;border:0;outline:0;background:transparent;color:#f2f2f1;font:400 14px Inter,system-ui,sans-serif}
.va-form input::placeholder{color:var(--va-faint)}
.va-go{height:40px;padding:0 18px;border:0;border-radius:10px;background:#f5f2ec;color:#0d0d0c;font-size:13.5px;font-weight:500;cursor:pointer;white-space:nowrap}
.va-go:hover{background:#fff}
.va-go:disabled{opacity:.45;cursor:default}
.va-err{margin:12px 0 0;font-size:13px;color:#e8c9a0}
.va-reads{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:34px 0 0;text-align:left}
.va-read{padding:14px;border-radius:12px;border:1px solid var(--va-line);background:rgba(255,255,255,.015)}
.va-read b{display:block;font-size:13px;font-weight:500;color:#ececea}
.va-read span{display:block;margin-top:5px;font-size:12px;line-height:1.45;color:var(--va-mute)}
.va-recent{margin:34px 0 0;text-align:left}
.va-recent small{display:block;margin:0 0 8px;font-size:11.5px;color:var(--va-faint)}
.va-rrow{display:flex;align-items:center;gap:12px;width:100%;padding:8px;border:0;border-radius:10px;background:transparent;color:inherit;text-align:left;cursor:pointer}
.va-rrow:hover{background:rgba(255,255,255,.04)}
.va-rrow img{width:76px;aspect-ratio:16/9;object-fit:cover;border-radius:6px;flex:none;background:#1a1a19}
.va-rrow b{display:block;font-size:13px;font-weight:400;color:#ececea;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.va-rrow span{display:block;margin-top:3px;font-size:11.5px;color:var(--va-faint)}
.va-rrow div{min-width:0;flex:1}
.va-rrow i{font-style:normal;font:500 15px Inter,system-ui,sans-serif;color:#f5f2ec}

/* working */
.va-work{max-width:520px;margin:9vh auto 0}
.va-wv{display:flex;gap:14px;align-items:center;margin:0 0 22px}
.va-wv img{width:132px;aspect-ratio:16/9;object-fit:cover;border-radius:9px;background:#1a1a19;flex:none}
.va-wv b{display:block;font-size:14px;font-weight:500;line-height:1.35;color:#f2f2f1}
.va-wv span{display:block;margin-top:4px;font-size:12px;color:var(--va-mute)}
.va-steps{list-style:none;margin:0;padding:6px 16px;border-radius:14px;background:var(--va-card);border:1px solid var(--va-line)}
.va-steps li{display:flex;gap:12px;align-items:flex-start;padding:13px 0;border-bottom:1px solid rgba(255,255,255,.05)}
.va-steps li:last-child{border-bottom:0}
.va-dot{display:grid;place-items:center;width:20px;height:20px;margin-top:1px;flex:none;border-radius:50%;border:1.5px solid rgba(255,255,255,.18);color:#0d0d0c}
.va-dot svg{width:11px;height:11px;display:none}
.va-steps li.is-done .va-dot{background:#f5f2ec;border-color:#f5f2ec}
.va-steps li.is-done .va-dot svg{display:block}
.va-steps li.is-now .va-dot{border-color:#f5f2ec;border-top-color:transparent;animation:vaSpin .9s linear infinite}
.va-steps b{display:block;font-size:13.5px;font-weight:400;color:var(--va-mute)}
.va-steps li.is-now b,.va-steps li.is-done b{color:#f2f2f1}
.va-steps span{display:block;margin-top:3px;font-size:12px;color:var(--va-faint)}
.va-skip{margin:14px 0 0;font-size:12.5px;color:var(--va-faint);text-align:center}
.va-skip button{border:0;background:none;padding:0;color:var(--va-mute);font-size:12.5px;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.va-skip button:hover{color:#fff}
@keyframes vaSpin{to{transform:rotate(360deg)}}

/* result */
.va-top{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 14px}
.va-ghost{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 10px;border:1px solid var(--va-line);border-radius:8px;background:transparent;color:var(--va-mute);font-size:12.5px;cursor:pointer;text-decoration:none;white-space:nowrap}
.va-ghost:hover{color:#fff;border-color:rgba(255,255,255,.2)}
.va-ghost svg{width:13px;height:13px}
.va-sp{flex:1}
.va-headcard{display:grid;grid-template-columns:300px minmax(0,1fr) 190px;gap:22px;align-items:center;padding:18px;border-radius:16px;background:var(--va-card);border:1px solid var(--va-line)}
.va-thumb{position:relative;display:block;border-radius:10px;overflow:hidden;background:#1a1a19;aspect-ratio:16/9}
.va-thumb img{display:block;width:100%;height:100%;object-fit:cover}
.va-thumb span{position:absolute;right:7px;bottom:7px;padding:2px 6px;border-radius:5px;background:rgba(0,0,0,.78);font-size:11px;color:#fff}
.va-vt{margin:0;font-family:Lora,Georgia,serif;font-weight:500;font-size:21px;line-height:1.25;letter-spacing:-.01em;color:#f5f2ec}
.va-vc{margin:6px 0 0;font-size:12.5px;color:var(--va-mute)}
.va-sum{margin:14px 0 0;padding:11px 13px;border-radius:10px;background:rgba(255,255,255,.035);font-size:13px;line-height:1.5;color:#dcdad5}
.va-ring{position:relative;width:150px;height:150px;margin:0 auto}
.va-ring svg{width:100%;height:100%;transform:rotate(-90deg)}
.va-ring circle{fill:none;stroke-width:9}
.va-ring .bg{stroke:rgba(255,255,255,.07)}
.va-ring .fg{stroke:#f5f2ec;stroke-linecap:round;transition:stroke-dashoffset .9s cubic-bezier(.2,.7,.2,1)}
.va-ring div{position:absolute;inset:0;display:grid;place-content:center;text-align:center}
.va-ring b{font:500 42px/1 Inter,system-ui,sans-serif;letter-spacing:-.03em;color:#f5f2ec}
.va-ring small{display:block;margin-top:5px;font-size:11.5px;color:var(--va-mute)}
.va-tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:10px 0 0}
.va-tile{min-width:0;padding:12px 14px;border-radius:12px;background:var(--va-card);border:1px solid var(--va-line)}
.va-tile small{display:block;font-size:11px;color:var(--va-faint)}
.va-tile b{display:block;margin-top:5px;font:500 20px/1.1 Inter,system-ui,sans-serif;letter-spacing:-.02em;color:#f2f2f1}
.va-tile span{display:block;margin-top:5px;font-size:11.5px;color:var(--va-mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.va-h{margin:26px 0 10px;font-size:13px;font-weight:500;color:#ececea}
.va-h span{margin-left:8px;font-weight:400;font-size:12px;color:var(--va-faint)}
.va-areas{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.va-area{padding:16px;border-radius:14px;background:var(--va-card);border:1px solid var(--va-line)}
.va-ah{display:flex;align-items:baseline;gap:10px}
.va-ah b{font-size:14px;font-weight:500;color:#f2f2f1}
.va-ah i{font-style:normal;font-size:11.5px;padding:2px 8px;border-radius:99px;border:1px solid var(--va-line);color:var(--va-mute)}
.va-ah i.is-strong,.va-ah i.is-good{color:#0d0d0c;background:#f5f2ec;border-color:#f5f2ec}
.va-ah em{margin-left:auto;font-style:normal;font:500 22px/1 Inter,system-ui,sans-serif;letter-spacing:-.02em;color:#f5f2ec}
.va-ah em small{font-size:12px;font-weight:400;color:var(--va-faint)}
.va-bar{height:4px;margin:12px 0 0;border-radius:99px;background:rgba(255,255,255,.07);overflow:hidden}
.va-bar i{display:block;height:100%;border-radius:99px;background:#f5f2ec;transition:width .9s cubic-bezier(.2,.7,.2,1)}
.va-why{margin:13px 0 0;font-size:13px;line-height:1.55;color:#cfcdc8}
.va-fix{margin:12px 0 0;padding:10px 12px;border-radius:10px;background:rgba(255,255,255,.035);font-size:13px;line-height:1.5;color:#ececea}
.va-fix small{display:block;margin:0 0 3px;font-size:11px;color:var(--va-faint)}
.va-none{padding:16px;border-radius:14px;border:1px dashed rgba(255,255,255,.12);font-size:13px;line-height:1.5;color:var(--va-mute);grid-column:1/-1}
.va-chart{padding:16px 16px 12px;border-radius:14px;background:var(--va-card);border:1px solid var(--va-line)}
.va-plot{position:relative;height:190px}
.va-plot svg{display:block;width:100%;height:100%;overflow:visible}
.va-pin{position:absolute;width:22px;height:22px;margin:-11px 0 0 -11px;display:grid;place-items:center;border-radius:50%;border:1.5px solid #f5f2ec;background:#141413;color:#f5f2ec;cursor:pointer;padding:0;font-size:10.5px;font-weight:500}
.va-pin.is-strong{background:#f5f2ec;color:#0d0d0c}
.va-pin:hover,.va-pin.is-on{box-shadow:0 0 0 5px rgba(245,242,236,.14)}
.va-axis{display:flex;justify-content:space-between;margin:8px 0 0;font-size:11px;color:var(--va-faint)}
.va-moms{margin:12px 0 0;border-top:1px solid rgba(255,255,255,.05)}
.va-mom{display:grid;grid-template-columns:24px 52px minmax(0,1fr) auto;gap:10px;align-items:start;padding:11px 4px;border-bottom:1px solid rgba(255,255,255,.05);border-radius:8px}
.va-mom:last-child{border-bottom:0}
.va-mom.is-on{background:rgba(255,255,255,.035)}
.va-mom>i{display:grid;place-items:center;width:22px;height:22px;border-radius:50%;border:1.5px solid #f5f2ec;font-style:normal;font-size:10.5px;font-weight:500;color:#f5f2ec}
.va-mom.is-strong>i{background:#f5f2ec;color:#0d0d0c}
.va-mom time{font:500 13px/22px Inter,system-ui,sans-serif;color:#f2f2f1}
.va-mom p{margin:0;font-size:13px;line-height:1.5;color:#cfcdc8}
.va-mom p small{display:inline-flex;align-items:center;gap:4px;margin-right:8px;font-size:11.5px;color:var(--va-mute)}
.va-mom p small svg{width:11px;height:11px}
.va-titles{border-radius:14px;background:var(--va-card);border:1px solid var(--va-line);overflow:hidden}
.va-trow{display:flex;align-items:center;gap:12px;padding:12px 14px;border-bottom:1px solid rgba(255,255,255,.05)}
.va-trow:last-child{border-bottom:0}
.va-trow b{flex:1;min-width:0;font-size:13.5px;font-weight:400;color:#ececea}
.va-trow small{font-size:11.5px;color:var(--va-faint);white-space:nowrap}
.va-trow.is-now b{color:var(--va-mute)}
.va-cta{display:flex;align-items:center;gap:14px;margin:26px 0 0;padding:16px 18px;border-radius:14px;border:1px solid var(--va-line);background:linear-gradient(180deg,rgba(255,255,255,.04),rgba(255,255,255,.01))}
.va-cta div{flex:1;min-width:0}
.va-cta b{display:block;font-size:14px;font-weight:500;color:#f2f2f1}
.va-cta span{display:block;margin-top:3px;font-size:12.5px;color:var(--va-mute)}
.va-cta .va-go{display:inline-flex;align-items:center;gap:7px}
.va-cta .va-go svg{width:14px;height:14px}
.va-note{margin:18px 0 0;font-size:11.5px;line-height:1.55;color:var(--va-faint)}
/* v2: scores on tabs (vidIQ's Optimize), suggestions with a score chip, fixes on the side; one gold accent */
.va{--va-gold:#f2c98a;--va-gold-ink:#1a1408;--va-good:#6fcf97;--va-mid:#f2c98a;--va-low:#e8a08a;--va-panel:#161615}
.va-go{background:var(--va-gold)!important;color:var(--va-gold-ink)!important}
.va-steps li.is-done .va-dot{background:var(--va-gold);border-color:var(--va-gold)} .va-steps li.is-now .va-dot{border-color:var(--va-gold);border-top-color:transparent}
.va-app{border:1px solid var(--va-line);border-radius:16px;overflow:hidden;background:#0d0d0c}
.va-hd{display:flex;flex-wrap:wrap;align-items:center;gap:14px 18px;padding:16px;border-bottom:1px solid var(--va-line)}
.va-hdt{flex:none;width:168px;border-radius:9px;overflow:hidden;background:#1a1a19} .va-hdt img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover}
.va-hdm{flex:1 1 300px;min-width:0} .va-hd .va-vt{font-size:19px} .va-hd .va-sum{margin-top:9px;font-size:12.5px;padding:9px 11px}
.va-perf{flex:0 1 220px;min-width:180px} .va-perf b{font-size:12.5px;font-weight:500;color:#f3ece1}
.va-sl{position:relative;height:4px;border-radius:9px;margin:10px 0 6px;background:linear-gradient(90deg,var(--va-low),var(--va-mid),var(--va-good))}
.va-sl i{position:absolute;top:-4px;width:12px;height:12px;margin-left:-6px;border-radius:50%;background:#f3ece1;border:2px solid #0d0d0c}
.va-perf small{display:flex;justify-content:space-between;font-size:11px;color:var(--va-faint)}
.va-hd .va-ring{width:74px;height:74px;margin:0;flex:none} .va-hd .va-ring circle{stroke-width:6} .va-hd .va-ring b{font-size:22px}
.va-ring.is-g .fg{stroke:var(--va-good)} .va-ring.is-m .fg{stroke:var(--va-mid)} .va-ring.is-l .fg{stroke:var(--va-low)}
.va-tabs{display:flex;gap:2px;padding:8px 12px 0;border-bottom:1px solid var(--va-line);overflow-x:auto}
.va-tabs button{display:flex;align-items:center;gap:8px;padding:8px 11px 10px;border:0;border-bottom:2px solid transparent;background:none;color:var(--va-mute);font-size:13px;white-space:nowrap;cursor:pointer}
.va-tabs button:hover{color:#fff} .va-tabs button.is-on{color:#f3ece1;border-bottom-color:var(--va-gold)}
.va-tabs button:focus-visible,.va-btn:focus-visible{outline:2px solid #fff;outline-offset:2px}
.va-sc{font:normal 500 11.5px 'JetBrains Mono',ui-monospace,Menlo,monospace;padding:2px 7px;border-radius:7px;flex:none}
.va-sc.is-g{color:var(--va-good);background:rgba(111,207,151,.13)} .va-sc.is-m{color:var(--va-mid);background:rgba(242,201,138,.13)} .va-sc.is-l{color:var(--va-low);background:rgba(232,160,138,.13)}
.va-body{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:16px;padding:16px}
.va-main,.va-side{min-width:0;display:flex;flex-direction:column;gap:10px}
.va-field{display:flex;gap:12px;align-items:flex-start;padding:13px 14px;border:1px solid var(--va-gold);border-radius:12px;background:var(--va-panel)}
.va-field.is-plain{border-color:var(--va-line)}
.va-field>div{flex:1;min-width:0} .va-field p{margin:0;font-size:15px;line-height:1.4;color:#f3ece1;overflow-wrap:anywhere} .va-field small{display:block;margin-top:7px;font:400 11.5px 'JetBrains Mono',ui-monospace,Menlo,monospace;color:var(--va-faint)}
.va-n{padding:11px 13px;border-radius:11px;background:rgba(255,255,255,.035);font-size:13px;line-height:1.55;color:#d6d3cd}
.va-n b{display:block;margin-bottom:4px;font:500 11px 'JetBrains Mono',ui-monospace,Menlo,monospace;letter-spacing:.06em;text-transform:uppercase;color:var(--va-mute)}
.va-sh{display:flex;align-items:baseline;gap:10px;margin:10px 0 0;font-size:13.5px;font-weight:500} .va-sh span{font-weight:400;font-size:12px;color:var(--va-faint)}
.va-sug{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.va-sg{display:flex;flex-direction:column;border:1px solid var(--va-line);border-radius:12px;background:var(--va-panel)}
.va-sg p{margin:0;padding:12px 12px 0;flex:1;font-size:13.5px;line-height:1.4;color:#ececea}
.va-sg div{display:flex;align-items:center;gap:9px;padding:11px 12px} .va-sg small{margin-left:auto;font-size:11px;color:var(--va-faint)}
.va-btn{display:inline-flex;align-items:center;gap:7px;height:30px;padding:0 12px;border:1px solid rgba(255,255,255,.14);border-radius:9px;background:none;color:#ececea;font-size:12.5px;font-weight:500;cursor:pointer}
.va-btn.is-pri{background:var(--va-gold);border-color:var(--va-gold);color:var(--va-gold-ink)} .va-btn svg{width:13px;height:13px}
.va-thumbrow{display:grid;grid-template-columns:minmax(0,300px) minmax(0,1fr);gap:12px;align-items:start} .va-thumbrow>div{display:flex;flex-direction:column;gap:10px;min-width:0}
.va-box{border:1px solid var(--va-line);border-radius:12px;background:var(--va-panel);padding:13px}
.va-box h3{display:flex;margin:0 0 10px;font:500 11px 'JetBrains Mono',ui-monospace,Menlo,monospace;letter-spacing:.06em;text-transform:uppercase;color:var(--va-mute)} .va-box h3 span{margin-left:auto;text-transform:none;letter-spacing:0;color:var(--va-faint)}
.va-p{margin:0 0 11px;font-size:12.5px;line-height:1.5;color:var(--va-mute)}
.va-chart{padding-bottom:6px} .va-chart .va-plot{height:120px} .va-chart .va-moms{margin-top:8px}
.va-chart .va-mom{grid-template-columns:22px 40px minmax(0,1fr);padding:9px 2px} .va-chart .va-mom p{font-size:12.5px}
.va-pin{border-color:var(--va-gold);color:var(--va-gold)} .va-pin.is-strong{background:var(--va-gold);color:var(--va-gold-ink)}
.va-fixl{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}
.va-fixl li{display:grid;grid-template-columns:42px minmax(0,1fr);gap:8px;font-size:12.5px;line-height:1.5;color:#cfcdc8}
.va-fixl a{font:500 11.5px 'JetBrains Mono',ui-monospace,Menlo,monospace;color:var(--va-gold);text-decoration:none;padding-top:1px} .va-fixl a:hover{text-decoration:underline}
@media (max-width:1100px){.va-body{grid-template-columns:minmax(0,1fr)}}
@media (max-width:700px){.va-sug{grid-template-columns:minmax(0,1fr)}.va-thumbrow{grid-template-columns:minmax(0,1fr)}.va-hdt{width:100%}}
@media (max-width:980px){.va-headcard{grid-template-columns:220px minmax(0,1fr)}.va-headcard .va-ringbox{grid-column:1/-1}.va-areas{grid-template-columns:1fr}}
@media (max-width:640px){.va-headcard{grid-template-columns:1fr}.va-tiles,.va-reads{grid-template-columns:repeat(2,minmax(0,1fr))}.va-form{flex-wrap:wrap;padding:8px}.va-form input{flex-basis:70%}.va-go{flex:1}.va-mom{grid-template-columns:24px 46px minmax(0,1fr)}.va-mom a{grid-column:3}.va-cta{flex-direction:column;align-items:stretch}}
@media (prefers-reduced-motion:reduce){.va-ring .fg,.va-bar i{transition:none}.va-steps li.is-now .va-dot{animation:none}}
`

function recent() {
  try { const l = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(l) ? l : [] } catch (_) { return [] }
}
function remember(r) {
  try {
    const row = { id: r.video.id, url: r.video.url, title: r.video.title, channel: r.video.channel, thumb: r.video.thumb, score: r.score, at: Date.now(), result: r }
    localStorage.setItem(RECENT_KEY, JSON.stringify([row, ...recent().filter((x) => x.id !== row.id)].slice(0, 6)))
  } catch (_) {}
}

/** Read a video's words through the transcription service. Returns the caption file text, or ''. */
async function readWords(url, { stop, onStatus }) {
  const api = await getApi()
  const { jobId } = await api.download.analyze(url)
  if (!jobId) return ''
  const until = Date.now() + WORDS_WAIT_MS
  while (Date.now() < until && !stop()) {
    await new Promise((r) => setTimeout(r, 3000))
    if (stop()) break
    const p = await api.transcribe.poll(jobId)
    if (p?.status === 'completed') return String(p.srt || '')
    if (p?.status === 'error') return ''
    onStatus?.(p?.status || '')
  }
  return ''
}

export function initVideoAnalyzer({ root } = {}) {
  if (!root) return null
  if (!document.getElementById('va-style')) {
    const el = document.createElement('style')
    el.id = 'va-style'
    el.textContent = CSS
    document.head.appendChild(el)
  }
  let state = 'ask' // 'ask' | 'work' | 'done'
  let link = ''
  let error = ''
  let step = 0
  let stepNote = ''
  let hint = null
  let result = null
  let skipWords = false
  let run = 0
  let picked = -1
  let copied = ''

  const stepsHtml = () => {
    const rows = [
      ['Opening the video', 'Title, views, length and channel.'],
      ['Listening to the words', stepNote || (hint?.duration > 900 ? 'A long video takes a few minutes.' : 'About a minute for a 10 minute video.')],
      ['Scoring it', 'Title, thumbnail, hook and pacing.'],
    ]
    return rows.map(([t, n], i) => `<li class="${i < step ? 'is-done' : i === step ? 'is-now' : ''}"><i class="va-dot">${I.check}</i><div><b>${esc(t)}</b>${i === step ? `<span>${esc(n)}</span>` : ''}</div></li>`).join('')
  }

  function askHtml() {
    const rec = recent()
    return `<div class="va-hero">
      <h2>See what holds a video back</h2>
      <p>Paste any YouTube link, yours or a competitor's. You get a score for the title, thumbnail, hook and pacing, with the one change that would help each most.</p>
      <form class="va-form" data-va-form>${I.link}<input type="url" inputmode="url" data-va-link placeholder="https://www.youtube.com/watch?v=..." value="${esc(link)}" aria-label="YouTube video link" autocomplete="off"><button class="va-go" type="submit">Analyze</button></form>
      ${error ? `<p class="va-err" role="alert">${esc(error)}</p>` : ''}
      <div class="va-reads">
        <div class="va-read"><b>Title</b><span>Is it clear, specific, and does it make a stranger curious.</span></div>
        <div class="va-read"><b>Thumbnail</b><span>One subject, readable on a phone, adds to the title.</span></div>
        <div class="va-read"><b>Hook</b><span>What is said in the first 30 seconds, and whether it earns the click.</span></div>
        <div class="va-read"><b>Pacing</b><span>Where it slows down and viewers likely leave.</span></div>
      </div>
      ${rec.length ? `<div class="va-recent"><small>Analyzed before</small>${rec.map((r) => `<button type="button" class="va-rrow" data-va-again="${esc(r.url)}"><img src="${esc(r.thumb)}" alt="" loading="lazy"><div><b>${esc(r.title)}</b><span>${esc(r.channel || '')}</span></div><i>${esc(r.score)}</i></button>`).join('')}</div>` : ''}
    </div>`
  }

  function workHtml() {
    const id = youtubeVideoId(link)
    return `<div class="va-work">
      <div class="va-wv"><img src="https://i.ytimg.com/vi/${esc(id)}/mqdefault.jpg" alt=""><div><b>${esc(hint?.title || 'Opening the video…')}</b><span>${esc([hint?.uploader, hint?.duration ? clock(hint.duration) : ''].filter(Boolean).join(' · '))}</span></div></div>
      <ol class="va-steps" data-va-steps>${stepsHtml()}</ol>
      <p class="va-skip" data-va-skipbox>${step === 1 ? 'Taking long? <button type="button" data-va-skip>Score the title and thumbnail only</button>' : ''}</p>
    </div>`
  }

  function chartHtml(r) {
    const pts = r.curve || []
    if (!pts.length) return ''
    const W = 1000
    const H = 190
    const total = Math.max(1, pts[pts.length - 1].t)
    const x = (t) => (t / total) * W
    const y = (v) => H - (v / 100) * H
    const line = pts.map((p, i) => (i ? 'L' : 'M') + x(p.t).toFixed(1) + ' ' + y(p.v).toFixed(1)).join(' ')
    const at = (t) => { let k = 0; while (k < pts.length - 1 && pts[k + 1].t <= t) k++; return pts[k].v }
    const pins = r.moments.map((m, i) => `<button type="button" class="va-pin is-${m.kind}${i === picked ? ' is-on' : ''}" data-va-pin="${i}" style="left:${Math.max(1.2, Math.min(98.8, (m.at / total) * 100)).toFixed(2)}%;top:${(100 - at(m.at)).toFixed(2)}%" aria-label="${esc(clock(m.at))}: ${esc(m.note)}">${i + 1}</button>`).join('')
    return `<div class="va-box va-chart"><h3>Where viewers likely leave<span>an estimate</span></h3>
      <div class="va-plot">
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id="va-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2c98a" stop-opacity=".2"/><stop offset="1" stop-color="#f2c98a" stop-opacity="0"/></linearGradient></defs>
          ${[25, 50, 75].map((v) => `<line x1="0" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="rgba(255,255,255,.06)" stroke-width="1" vector-effect="non-scaling-stroke"/>`).join('')}
          <path d="${line} L${W} ${H} L0 ${H} Z" fill="url(#va-fill)"/>
          <path d="${line}" fill="none" stroke="#f2c98a" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
        </svg>
        ${pins}
      </div>
      <div class="va-axis"><span>0:00</span><span>${esc(clock(total / 2))}</span><span>${esc(clock(total))}</span></div>
      ${r.moments.length ? `<div class="va-moms">${r.moments.map((m, i) => `<div class="va-mom is-${m.kind}${i === picked ? ' is-on' : ''}" data-va-mom="${i}"><i>${i + 1}</i><time>${esc(clock(m.at))}</time><p><small>${m.kind === 'strong' ? I.up + 'Holds' : I.down + 'Drop'}</small>${esc(m.note)}</p></div>`).join('')}</div>` : ''}
    </div>`
  }

  let tab = 'title' // which area's tab is open
  const chip = (score) => `<i class="va-sc is-${score >= 65 ? 'g' : score >= 45 ? 'm' : 'l'}">${esc(score)}</i>`
  function doneHtml() {
    const r = result
    const v = r.video
    const c = 2 * Math.PI * 34
    const hasWords = r.areas.some((a) => a.id === 'hook')
    const area = r.areas.find((a) => a.id === tab) || r.areas[0]
    const ringTone = r.score >= 65 ? 'g' : r.score >= 45 ? 'm' : 'l'
    const mult = r.compare ? (r.compare.multiple >= 10 ? Math.round(r.compare.multiple) : r.compare.multiple) : null
    // Where this video sits against its channel's usual views: 1x is the middle, 4x or more the far right.
    const pos = mult == null ? null : Math.max(3, Math.min(97, mult <= 1 ? mult * 50 : 50 + Math.min(1, Math.log2(mult) / 2) * 47))
    const meta = [v.channel, v.views != null ? compactNumber(v.views) + ' views' : '', v.seconds ? clock(v.seconds) : '', v.published ? 'posted ' + new Date(v.published).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '', r.words ? r.words.wpm + ' words a minute' : ''].filter(Boolean).join(' · ')
    const drops = r.moments.filter((m) => m.kind === 'drop')
    let body = ''
    if (area.id === 'title') {
      body = `<div class="va-field"><div><p>${esc(v.title)}</p><small>${v.title.length} of 60 characters${v.title.length > 60 ? ' · YouTube cuts it off' : ''}</small></div>${chip(area.score)}</div>
        <div class="va-n"><b>What we saw</b>${esc(area.why)}</div>${area.fix ? `<div class="va-n"><b>${area.score >= 80 ? 'Keep doing' : 'Change this'}</b>${esc(area.fix)}</div>` : ''}
        ${r.titles.length ? `<div class="va-sh">Titles to try<span>Same video, same promise</span></div><div class="va-sug">${r.titles.map((t) => `<div class="va-sg"><p>${esc(t)}</p><div><button type="button" class="va-btn is-pri" data-va-copy="${esc(t)}">${copied === t ? 'Copied' : 'Copy'}</button><small>${t.length} characters</small></div></div>`).join('')}</div>` : ''}`
    } else if (area.id === 'thumbnail') {
      body = `<div class="va-thumbrow"><a class="va-thumb" href="${esc(v.url)}" target="_blank" rel="noopener noreferrer"><img src="${esc(v.thumb)}" alt="">${v.seconds ? `<span>${esc(clock(v.seconds))}</span>` : ''}</a><div><div class="va-field is-plain"><div><p>The thumbnail</p><small>As it shows in YouTube's feed</small></div>${chip(area.score)}</div><div class="va-n"><b>What we saw</b>${esc(area.why)}</div></div></div>
        ${area.fix ? `<div class="va-n"><b>${area.score >= 80 ? 'Keep doing' : 'Change this'}</b>${esc(area.fix)}</div>` : ''}`
    } else {
      body = `<div class="va-field is-plain"><div><p>${area.id === 'hook' ? 'The first 30 seconds' : 'How the video moves'}</p><small>${area.id === 'hook' ? 'What is said before most viewers decide to stay' : 'Where it speeds up, slows down and turns'}</small></div>${chip(area.score)}</div>
        <div class="va-n"><b>What we saw</b>${esc(area.why)}</div>${area.fix ? `<div class="va-n"><b>${area.score >= 80 ? 'Keep doing' : 'Change this'}</b>${esc(area.fix)}</div>` : ''}`
    }
    return `<div class="va-top"><button type="button" class="va-ghost" data-va-new>${I.back}Another video</button><span class="va-sp"></span><button type="button" class="va-ghost" data-va-redo>${I.redo}Analyze again</button><a class="va-ghost" href="${esc(v.url)}" target="_blank" rel="noopener noreferrer">${I.play}Open on YouTube</a></div>
    <div class="va-app">
      <div class="va-hd">
        <a class="va-hdt" href="${esc(v.url)}" target="_blank" rel="noopener noreferrer"><img src="${esc(v.thumb)}" alt=""></a>
        <div class="va-hdm"><h2 class="va-vt">${esc(v.title)}</h2><p class="va-vc">${esc(meta)}</p>${r.summary ? `<p class="va-sum">${esc(r.summary)}</p>` : ''}</div>
        ${mult != null ? `<div class="va-perf"><b>${mult}× this channel's usual</b><div class="va-sl"><i style="left:${pos.toFixed(1)}%"></i></div><small><span>Under</span><span>Average</span><span>Over</span></small></div>` : ''}
        <div class="va-ring is-${ringTone}"><svg viewBox="0 0 80 80"><circle class="bg" cx="40" cy="40" r="34"/><circle class="fg" cx="40" cy="40" r="34" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${c.toFixed(1)}" data-va-ring="${(c * (1 - r.score / 100)).toFixed(1)}"/></svg><div><b>${esc(r.score)}</b></div></div>
      </div>
      <div class="va-tabs" role="tablist">${r.areas.map((a) => `<button type="button" role="tab" class="${a.id === area.id ? 'is-on' : ''}" aria-selected="${a.id === area.id}" data-va-tab="${a.id}">${esc(a.name)} ${chip(a.score)}</button>`).join('')}</div>
      <div class="va-body">
        <div class="va-main">${body}${hasWords ? '' : '<div class="va-none">The words in this video could not be read, so the hook and pacing are not scored. This happens with music-only videos, very long videos, or when YouTube blocks the download. Try again in a minute.</div>'}</div>
        <aside class="va-side">
          ${chartHtml(r)}
          ${drops.length ? `<div class="va-box"><h3>Fix these first</h3><ul class="va-fixl">${drops.slice(0, 4).map((m) => `<li><a href="${esc(v.url)}&t=${m.at}s" target="_blank" rel="noopener noreferrer">${esc(clock(m.at))}</a><span>${esc(m.note)}</span></li>`).join('')}</ul></div>` : ''}
          <div class="va-box"><h3>Make your own version</h3><p class="va-p">The Manager reads this video's topic and look, then plans one like it for your channel, with these fixes.</p><button type="button" class="va-btn is-pri" data-va-like>${I.spark}Make one like this</button></div>
        </aside>
      </div>
    </div>
    <p class="va-note">The scores compare this video with what faceless videos that break out have in common. They are a guide for what to fix, not a forecast of views.</p>`
  }

  function render() {
    root.innerHTML = `<div class="va">${state === 'work' ? workHtml() : state === 'done' && result ? doneHtml() : askHtml()}</div>`
    bind()
    if (state === 'done') requestAnimationFrame(() => {
      root.querySelectorAll('[data-va-bar]').forEach((b) => { b.style.width = b.dataset.vaBar + '%' })
      const ring = root.querySelector('[data-va-ring]')
      if (ring) ring.style.strokeDashoffset = ring.dataset.vaRing
    })
  }
  /** Redraw only the step list while working, so the page doesn't flicker. */
  function renderSteps() {
    const ol = root.querySelector('[data-va-steps]')
    if (!ol) return render()
    ol.innerHTML = stepsHtml()
    const box = root.querySelector('[data-va-skipbox]')
    if (box) { box.innerHTML = step === 1 ? 'Taking long? <button type="button" data-va-skip>Score the title and thumbnail only</button>' : ''; box.querySelector('[data-va-skip]')?.addEventListener('click', () => { skipWords = true }) }
    const t = root.querySelector('.va-wv b')
    if (t && hint?.title) { t.textContent = hint.title; root.querySelector('.va-wv span').textContent = [hint.uploader, hint.duration ? clock(hint.duration) : ''].filter(Boolean).join(' · ') }
  }

  function bind() {
    root.querySelector('[data-va-form]')?.addEventListener('submit', (e) => { e.preventDefault(); start(root.querySelector('[data-va-link]').value) })
    root.querySelectorAll('[data-va-again]').forEach((b) => b.addEventListener('click', () => {
      // Already analyzed: show the saved result straight away ("Analyze again" reads it afresh).
      const saved = recent().find((x) => x.url === b.dataset.vaAgain)?.result
      if (!saved?.areas?.length) return start(b.dataset.vaAgain)
      run++
      result = saved; link = saved.video.url; state = 'done'; error = ''; picked = -1; copied = ''
      render()
    }))
    root.querySelector('[data-va-skip]')?.addEventListener('click', () => { skipWords = true })
    root.querySelectorAll('[data-va-tab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.vaTab; render() }))
    root.querySelector('[data-va-new]')?.addEventListener('click', () => { state = 'ask'; link = ''; error = ''; result = null; render(); root.querySelector('[data-va-link]')?.focus() })
    root.querySelector('[data-va-redo]')?.addEventListener('click', () => start(result.video.url, true))
    root.querySelector('[data-va-like]')?.addEventListener('click', () => { try { window.agentsChat?.chats?.likeVideo?.(result.video.url) } catch (_) {} })
    root.querySelectorAll('[data-va-copy]').forEach((b) => b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(b.dataset.vaCopy) } catch (_) {}
      copied = b.dataset.vaCopy
      b.textContent = 'Copied'
    }))
    const pick = (i) => {
      picked = picked === i ? -1 : i
      root.querySelectorAll('[data-va-pin]').forEach((p) => p.classList.toggle('is-on', Number(p.dataset.vaPin) === picked))
      root.querySelectorAll('[data-va-mom]').forEach((p) => p.classList.toggle('is-on', Number(p.dataset.vaMom) === picked))
    }
    root.querySelectorAll('[data-va-pin]').forEach((p) => p.addEventListener('click', () => { pick(Number(p.dataset.vaPin)); root.querySelector(`[data-va-mom="${p.dataset.vaPin}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }))
    root.querySelectorAll('[data-va-mom]').forEach((p) => p.addEventListener('mouseenter', () => { if (picked !== Number(p.dataset.vaMom)) pick(Number(p.dataset.vaMom)) }))
  }

  async function start(raw, fresh = false) {
    const url = String(raw || '').trim()
    const id = youtubeVideoId(url)
    link = url
    if (!id) { error = url ? 'That is not a YouTube video link. Paste the link from the address bar or the Share button.' : 'Paste a YouTube video link first.'; state = 'ask'; return render() }
    const clean = 'https://www.youtube.com/watch?v=' + id
    const me = ++run
    const live = () => me === run
    tab = 'title'; state = 'work'; error = ''; step = 0; stepNote = ''; hint = null; result = null; skipWords = false; picked = -1; copied = ''
    render()
    try {
      // The words take longest, so start them straight away alongside the video's details.
      const wordsP = readWords(clean, { stop: () => skipWords || !live(), onStatus: () => {} }).catch(() => '')
      hint = await getApi().then((api) => api.download.info(clean)).catch(() => null)
      if (!live()) return
      step = 1
      renderSteps()
      const srt = await wordsP
      if (!live()) return
      step = 2
      renderSteps()
      const out = await analyzeVideo({ url: clean, transcript: srt, hint: hint ? { title: hint.title, uploader: hint.uploader, duration: hint.duration } : null, fresh })
      if (!live()) return
      result = out
      state = 'done'
      remember(out)
      render()
      root.closest('.panel')?.scrollTo?.({ top: 0 })
    } catch (e) {
      if (!live()) return
      state = 'ask'
      error = e?.message || 'Could not analyze that video. Try again in a minute.'
      render()
    }
  }

  render()
  return { analyze: (url) => start(url), render }
}
