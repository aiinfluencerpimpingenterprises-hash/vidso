/**
 * Studio: the manual side of TubeOps. Every step the agents do, laid out in
 * order, each showing where the current video stands and opening the tool to
 * do that step by hand (or handing it back to the agent).
 *
 * The step list and status text are pure (tested); initStudioHub renders into
 * the Studio panel and talks to the dashboard through window bridges.
 */

import { MAX_VIDEO_SECONDS, VIDEO_LENGTHS } from './entitlements.js'
import { AGENTS, agentSvg, botSvg } from './agents-chat.js'
import { audioPlayerHtml } from './audio-player.js'
import { VISUAL_STYLES, VISUAL_MODES, SCENE_PACES, styleSample, visualStyleById } from './visual-styles.js'
import { progressFrom, videoPlan, makeTimeLabel, durationSeconds } from './studio-flow.js'
import { bandLabel, checkRetention } from './retention-check.js'

const BY_ID = Object.fromEntries(AGENTS.map((a) => [a.id, a]))

export const MANUAL_STEPS = [
  { id: 'script', agent: 'script', name: 'Script', does: 'Describe the video or paste your own script, then read it section by section.', tool: 'Script' },
  { id: 'title', agent: 'title', name: 'Title', does: 'Pick one of five title options or write your own.', tool: 'Title options' },
  { id: 'voice', agent: 'voice', name: 'Voiceover', does: 'Pick the narrator and listen to the narration.', tool: 'Voice' },
  { id: 'scenes', agent: 'agent', name: 'Scenes', does: 'Pick the art style, then redraw or animate any scene on the timeline.', tool: 'Scene editor' },
  { id: 'thumbnail', agent: 'thumbnail', name: 'Thumbnail', does: 'Design the thumbnail yourself, from a prompt or your own image.', tool: 'Thumbnail Generator' },
  { id: 'edit', agent: 'editor', name: 'Captions, music and render', does: 'Set the caption style and music in the editor, then render the MP4.', tool: 'Scene editor' },
  { id: 'publish', agent: 'publish', name: 'Publish', does: 'Write the description, tags and chapters to paste into YouTube Studio.' },
]

export const MORE_TOOLS = [
  { panel: 'editor', name: 'Video Editor', note: 'Multi-track editing for any clip' },
  { panel: 'voiceover', name: 'AI Voiceover', note: 'Record narration from any text' },
  { panel: 'captions', name: 'AI Captions', note: 'Burn captions into a video' },
  { panel: 'reframe', name: 'AI Reframe', note: 'Turn 16:9 into 9:16' },
  { panel: 'clipper', name: 'Clipping', note: 'Cut highlights from long videos' },
  { panel: 'ranking', name: 'Ranking', note: 'Find the moments worth clipping' },
  { panel: 'downloader', name: 'Video Downloader', note: 'Save a video from a link' },
  { panel: 'commentary', name: 'Video Commentary', note: 'Add a voice over someone\'s clip' },
  { panel: 'files', name: 'My Files', note: 'Everything you have made' },
]

export const LENGTHS = VIDEO_LENGTHS.map((d) => [d.id, d.label])

function clock(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0))
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}

/**
 * Where a step stands for the current video: { state: 'done'|'working'|'stuck'|'todo', text }.
 * `st` is window.fvAgentsState(), `proj` is window.fvSceneProject().
 */
export function stepStatus(step, st, proj) {
  const crew = st?.crew?.[step.agent] || {}
  if (crew.state === 'working') return { state: 'working', text: crew.text || `${BY_ID[step.agent]?.name || 'The agent'} is on it` }
  if (crew.state === 'stuck' || crew.state === 'error') return { state: 'stuck', text: crew.text || 'Stopped' }
  const s = st?.script
  switch (step.id) {
    case 'script':
      return s ? { state: 'done', text: `${Number(s.words || 0).toLocaleString('en-US')} words${s.title ? ` · “${s.title}”` : ''}` } : { state: 'todo', text: 'Not started' }
    case 'title':
      return s?.options?.length ? { state: 'done', text: `Using “${s.title}” · ${s.options.length} options` } : { state: 'todo', text: s ? 'No options yet' : 'Needs a script' }
    case 'voice':
      return st?.media?.voiceover ? { state: 'done', text: `Recorded · ${clock(st.media.duration)}` } : { state: 'todo', text: s ? 'Not recorded' : 'Needs a script' }
    case 'scenes':
      if (proj?.scenes?.length) return { state: 'done', text: `${proj.scenes.length} scenes in ${proj.styleName || 'your style'} · ${proj.scenes.filter((x) => x.clip).length} animated` }
      if (st?.media?.clips) return { state: 'done', text: `${st.media.clips} clips placed` }
      return { state: 'todo', text: st?.media ? 'No scenes yet' : 'Needs the narration' }
    case 'thumbnail':
      return st?.thumb?.url ? { state: 'done', text: st.thumb.style ? `Designed · ${st.thumb.style}` : 'Designed' } : { state: 'todo', text: 'Not designed' }
    case 'edit':
      if (st?.renderUrl) return { state: 'done', text: 'Rendered' }
      return { state: 'todo', text: st?.hasMedia ? 'Ready to render' : 'Needs the narration and scenes' }
    case 'publish':
      if (st?.publish?.description) return { state: 'done', text: `Description and ${(st.publish.tags || []).length} tags ready` }
      return { state: 'todo', text: st?.renderUrl ? 'Ready to publish' : 'After the render' }
    default:
      return { state: 'todo', text: '' }
  }
}

const CSS = `
.cf{--cf-ink:#f2f2f1;--cf-mute:rgba(242,242,241,.56);--cf-line:rgba(255,255,255,.08);--cf-card:#161617;--cf-card2:#1d1d1e;--cf-acc:var(--acc);max-width:1320px;margin:0 auto;padding:4px 4px 48px;color:var(--cf-ink);font-family:Inter,system-ui,-apple-system,sans-serif}
.cf-steps{display:flex;align-items:center;gap:10px;margin:2px 0 26px;font-size:.84rem;color:var(--cf-mute)}
.cf-step{display:inline-flex;align-items:center;gap:8px;border:0;background:none;color:inherit;font:inherit;cursor:pointer;padding:0}
.cf-step i{width:22px;height:22px;border-radius:50%;display:grid;place-items:center;font-style:normal;font-size:.72rem;font-weight:600;background:#262627;color:var(--cf-mute)}
.cf-step.is-on{color:var(--cf-ink)}.cf-step.is-on i{background:var(--acc);color:var(--acc-ink)}
.cf-step.is-done i{background:#22b864;color:#fff}
.cf-step:disabled{opacity:.4;cursor:not-allowed}
.cf-sep{width:28px;height:1px;background:var(--cf-line)}
.cf-kicker{font-size:.72rem;letter-spacing:.12em;text-transform:uppercase;color:var(--acc);font-weight:500;margin:0 0 8px}
.cf-h1{margin:0;font-family:Lora,Georgia,serif;font-weight:500;font-size:clamp(2rem,3.6vw,3rem);letter-spacing:-.015em;line-height:1.05}
.cf-h1 em{font-style:normal;color:var(--acc)}
.cf-lead{margin:10px 0 24px;color:var(--cf-mute);font-size:.98rem;max-width:640px;line-height:1.5}
.cf-cols{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:22px;align-items:start}
.cf-card{background:var(--cf-card);border:1px solid var(--cf-line);border-radius:20px;padding:18px}
.cf-label{display:flex;justify-content:space-between;align-items:baseline;margin:0 0 8px;font-size:.78rem;color:var(--cf-mute)}
.cf-tabs{display:inline-flex;gap:4px;padding:4px;border-radius:999px;background:#202021;margin-bottom:14px}
.cf-tab{height:34px;padding:0 16px;border-radius:999px;border:0;background:none;color:var(--cf-mute);font:inherit;font-size:.86rem;cursor:pointer}
.cf-tab.is-on{background:#fff;color:#141414;font-weight:500}
.cf-text,.cf-input{width:100%;box-sizing:border-box;border-radius:14px;border:1px solid var(--cf-line);background:#101011;color:var(--cf-ink);font:inherit;font-size:.95rem;line-height:1.6;padding:14px 16px}
.cf-text{resize:vertical;min-height:300px}
.cf-text:focus,.cf-input:focus{outline:none;border-color:rgba(255,255,255,.32)}
.cf-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:44px;padding:0 20px;border-radius:999px;border:1px solid var(--cf-line);background:#232324;color:var(--cf-ink);font:inherit;font-size:.92rem;font-weight:500;cursor:pointer;white-space:nowrap;text-decoration:none}
.cf-btn:hover{background:#2c2c2d}
.cf-btn.is-primary{background:var(--acc);border-color:var(--acc);color:var(--acc-ink);font-weight:500}
.cf-btn.is-primary:hover{filter:brightness(1.08)}
.cf-btn[disabled]{opacity:.45;cursor:default;filter:none}
.cf-btn:focus-visible,.cf-tab:focus-visible,.cf-brand:focus-visible,.cf-opt:focus-visible,.cf-chip:focus-visible{outline:2px solid #fff;outline-offset:2px}
.cf-row{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:16px}
.cf-hint{font-size:.82rem;color:var(--cf-mute)}
.cf-err{margin-top:12px;padding:10px 14px;border-radius:12px;background:rgba(245,165,36,.12);color:#fbbf24;font-size:.88rem}
.cf-chips{display:flex;flex-wrap:wrap;gap:6px}
.cf-chip{height:32px;padding:0 13px;border-radius:999px;border:1px solid var(--cf-line);background:#1f1f20;color:var(--cf-ink);font:inherit;font-size:.82rem;cursor:pointer}
.cf-chip.is-on{background:#fff;color:#141414;border-color:#fff;font-weight:500}
.cf-brands{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:14px}
.cf-brand{display:flex;flex-direction:column;border-radius:18px;border:1px solid var(--cf-line);background:var(--cf-card);overflow:hidden;color:var(--cf-ink);font:inherit;text-align:left;cursor:pointer;padding:0}
.cf-brand:hover{border-color:rgba(255,255,255,.22)}
.cf-brand.is-on{border-color:var(--acc);box-shadow:0 0 0 1px var(--acc)}
.cf-brand img{width:100%;aspect-ratio:16/9;object-fit:cover;display:block;background:#0c0c0c}
.cf-brand-b{padding:12px 14px 14px;display:flex;flex-direction:column;gap:8px}
.cf-brand-b b{font-size:1rem}
.cf-tags{display:flex;flex-wrap:wrap;gap:6px}
.cf-tags span{font-size:.74rem;padding:3px 9px;border-radius:999px;background:#242425;color:var(--cf-mute)}
.cf-new{display:flex;align-items:center;justify-content:center;gap:8px;min-height:200px;border-radius:18px;border:1px dashed rgba(255,255,255,.18);background:none;color:var(--cf-mute);font:inherit;cursor:pointer}
.cf-new:hover{color:var(--cf-ink);border-color:rgba(255,255,255,.35)}
.cf-side .cf-brand{cursor:default}
.cf-voice{display:flex;align-items:center;gap:10px;margin-top:10px;padding:10px 12px;border-radius:14px;background:#202021}
.cf-play{flex:0 0 32px;width:32px;height:32px;border-radius:50%;border:0;background:var(--acc);color:var(--acc-ink);display:grid;place-items:center;cursor:pointer}
.cf-voice span{font-size:.86rem;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cf-set{display:grid;grid-template-columns:330px minmax(0,1fr);gap:22px;align-items:start}
.cf-opt{display:flex;flex-direction:column;gap:2px;width:100%;padding:12px 14px;border-radius:14px;border:1px solid var(--cf-line);background:#1b1b1c;color:var(--cf-ink);font:inherit;text-align:left;cursor:pointer;margin-bottom:8px}
.cf-opt b{font-size:.9rem}.cf-opt span{font-size:.78rem;color:var(--cf-mute)}
.cf-opt.is-on{border-color:var(--acc);background:rgba(255,48,64,.08)}
.cf-sub{margin:18px 0 8px;font-size:.72rem;letter-spacing:.1em;text-transform:uppercase;color:var(--cf-mute)}
.cf-dir{max-height:420px;overflow:auto;font-size:.92rem;line-height:1.65;color:#dcdcda;padding-right:6px}
.cf-dir b{display:block;color:var(--cf-ink);margin:12px 0 2px;font-size:.86rem}
.cf-shape{display:flex;gap:4px;margin-top:10px;overflow:hidden}
.cf-shape i{flex:1;height:30px;border-radius:5px;background:#26262a}
.cf-shape i.is-anim{background:rgba(255,48,64,.45)}
.cf-stats{display:flex;gap:18px;flex-wrap:wrap;margin-top:10px;font-size:.84rem;color:var(--cf-mute)}
.cf-stats b{color:var(--cf-ink)}
.cf-run{display:grid;grid-template-columns:330px minmax(0,1fr);gap:22px;align-items:start}
.cf-pct{display:flex;align-items:baseline;justify-content:space-between}
.cf-pct b{font-size:2rem;font-weight:600}
.cf-bar{height:6px;border-radius:6px;background:#26262a;margin:10px 0 14px;overflow:hidden}
.cf-bar i{display:block;height:100%;background:var(--acc);border-radius:inherit;transition:width .6s;color:var(--acc-ink)}
.cf-pipe{display:flex;flex-direction:column;gap:2px}
.cf-p{display:flex;gap:11px;align-items:flex-start;padding:9px 8px;border-radius:12px}
.cf-p.is-now{background:#212122}
.cf-p .ag-blob{width:28px;height:28px;flex:0 0 28px}
.cf-p[data-state=idle] .ag-blob{opacity:.3;filter:grayscale(1)}
.cf-p[data-state=working] .ag-blob{animation:agHop 1s ease-in-out infinite}
.cf-p-t{display:flex;flex-direction:column;min-width:0;flex:1}
.cf-p-t b{font-size:.9rem}.cf-p-t span{font-size:.76rem;color:var(--cf-mute);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cf-p em{font-style:normal;font-size:.7rem;font-weight:600;letter-spacing:.06em;text-transform:uppercase;padding:3px 8px;border-radius:999px;align-self:center}
.cf-p em.ok{color:#4ade80}.cf-p em.turn{background:var(--acc);color:var(--acc-ink)}.cf-p em.stuck{color:#fbbf24}
.cf-live{border-radius:18px;background:repeating-linear-gradient(135deg,#151516 0 14px,#19191a 14px 28px);border:1px solid var(--cf-line);min-height:360px;padding:16px;display:flex;flex-direction:column;gap:12px}
.cf-live-tag{align-self:flex-start;font-size:.72rem;font-weight:600;letter-spacing:.08em;padding:4px 10px;border-radius:999px;background:#0e0e0f;color:#fff}
.cf-live-tag i{display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--acc);margin-right:6px;animation:cfPulse 1.2s infinite;color:var(--acc-ink)}
.cf-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px}
.cf-grid img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:8px;display:block;background:#111}
.cf-media{width:100%;border-radius:14px;background:#000;display:block}
.cf-turn{padding:16px;border-radius:16px;border:1px solid var(--acc);background:rgba(255,48,64,.07)}
.cf-turn b{display:block;font-size:1.02rem;margin-bottom:4px}
.cf-using{display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:.8rem;color:var(--cf-mute);margin:6px 0 16px}
.cf-using span{padding:4px 10px;border-radius:999px;background:#202021;color:var(--cf-ink)}
.cf-more{margin-top:40px}
.cf-tools{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px}
.cf-tool{display:flex;flex-direction:column;gap:3px;padding:14px;border-radius:16px;background:var(--cf-card);border:1px solid var(--cf-line);color:var(--cf-ink);font:inherit;text-align:left;cursor:pointer}
.cf-tool b{font-size:.9rem}.cf-tool span{font-size:.78rem;color:var(--cf-mute)}
@keyframes cfPulse{50%{opacity:.3}}
@media (max-width:980px){.cf-cols,.cf-set,.cf-run{grid-template-columns:minmax(0,1fr)}}
@media (prefers-reduced-motion:reduce){.cf-p .ag-blob,.cf-live-tag i{animation:none!important}}
/* ── New look (Nov 2026): same type, sizes and blue accent as the Agents page ── */
.cf{--cf-ink:#ededec;--cf-mute:#8d8d8b;--cf-line:rgba(255,255,255,.08);--cf-card:#1a1a1b;--cf-card2:#202021;--cf-acc:var(--acc);max-width:1080px;font-family:Inter,system-ui,-apple-system,sans-serif}
.cf-steps{font-size:12.5px;margin:2px 0 22px;gap:8px}
.cf-step{gap:7px}
.cf-step i{width:20px;height:20px;font-size:10.5px;font-weight:500}
.cf-step.is-on i{background:var(--acc);box-shadow:0 0 0 1px var(--acc);color:var(--acc-ink)}
.cf-sep{width:22px}
.cf-kicker{font-size:11px;letter-spacing:.08em;color:var(--cf-mute);font-weight:500;margin-bottom:6px}
.cf-h1{font:500 26px/1.2 Inter,system-ui,sans-serif;letter-spacing:-.015em}
.cf-h1 em{color:inherit}
.cf-lead{font-size:13.5px;margin:8px 0 20px}
.cf-card{border-radius:16px;padding:16px}
.cf-label{font-size:12px}
.cf-tab{height:30px;padding:0 13px;font-size:13px;border-radius:8px}
.cf-text,.cf-input{border-radius:10px;font-size:14px;background:#141415}
.cf-btn{height:36px;padding:0 15px;border-radius:9px;font-size:13.5px;font-weight:500}
.cf-btn.is-primary{background:var(--acc);border-color:var(--acc);color:var(--acc-ink);font-weight:500}
.cf-btn.is-primary:hover{background:var(--acc-hi);color:var(--acc-ink)}
.cf-chip{height:30px;padding:0 11px;border-radius:8px;font-size:12.5px}
.cf-hint{font-size:12.5px}
.cf-brand,.cf-new{border-radius:14px}
.cf-brand.is-on{border-color:var(--acc);box-shadow:0 0 0 1px var(--acc)}
.cf-tags span{font-size:11px}
.cf-opt{border-radius:11px;padding:10px 12px}
.cf-opt b{font-size:13.5px;font-weight:500}.cf-opt span{font-size:12px}
.cf-opt.is-on{border-color:var(--acc);background:rgba(var(--glow),.08)}
.cf-sub{font-size:11px;letter-spacing:.08em}
.cf-play{background:var(--acc);box-shadow:0 0 0 1px var(--acc);color:var(--acc-ink)}
.cf-stats{font-size:12.5px}
.cf-shape i.is-anim{background:rgba(var(--glow),.45)}
.cf-turn{border-color:var(--acc);background:rgba(var(--glow),.07)}
.cf-tab.is-on,.cf-chip.is-on{font-weight:500}

/* ── 2026 refresh: glass cards, bigger type, segmented tabs, red glow actions ── */
.cf{--cf-line:rgba(255,255,255,.08);--cf-card:#141416;--cf-card2:#1b1b1e;max-width:1120px}
.cf-steps{font-size:13px;margin:4px 0 26px;gap:10px}
.cf-step{color:rgba(255,255,255,.45)}
.cf-step.is-on{color:#fff}
.cf-step i{width:24px;height:24px;font-size:11.5px;border-radius:8px;background:rgba(255,255,255,.06)}
.cf-step.is-on i{background:var(--acc);box-shadow:0 6px 16px -6px rgba(0,0,0,.7);color:var(--acc-ink)}
.cf-kicker{font-size:12.5px;letter-spacing:0;text-transform:none;color:var(--acc);font-weight:500;margin-bottom:8px}
.cf-h1{font:550 36px/1.12 Inter,system-ui,sans-serif;letter-spacing:-.04em;color:#fff}
.cf-lead{font-size:15.5px;color:rgba(255,255,255,.55);margin:10px 0 28px;max-width:620px}
.cf-card{border-radius:24px;padding:22px;background:linear-gradient(180deg,rgba(255,255,255,.05),rgba(255,255,255,.015));border:1px solid rgba(255,255,255,.08);box-shadow:0 30px 70px -30px rgba(0,0,0,.8),inset 0 1px 0 rgba(255,255,255,.05)}
.cf-label{font-size:13px;font-weight:500;color:rgba(255,255,255,.55)}
.cf-tabs{display:inline-flex;padding:4px;gap:2px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.07)}
.cf-tab{height:34px;padding:0 15px;font-size:13.5px;border-radius:9px;border:0;background:transparent;color:rgba(255,255,255,.55)}
.cf-tab.is-on{background:rgba(255,255,255,.12);color:#fff;font-weight:500;box-shadow:inset 0 1px 0 rgba(255,255,255,.08)}
.cf-text,.cf-input{border-radius:14px;font-size:15px;background:rgba(0,0,0,.25);border:1px solid rgba(255,255,255,.08);padding:14px 16px;transition:border-color .15s,box-shadow .15s}
.cf-text:focus,.cf-input:focus{border-color:rgba(255,72,96,.5);box-shadow:0 0 0 4px rgba(var(--glow),.08);outline:none}
.cf-chip{height:34px;padding:0 14px;border-radius:999px;font-size:13px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);transition:background .15s}
.cf-chip:hover{background:rgba(255,255,255,.1)}
.cf-chip.is-on{background:#fff;color:#111;border-color:#fff}
.cf-btn{height:40px;padding:0 18px;border-radius:12px;font-size:14px;font-weight:500;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);transition:background .15s,filter .15s}
.cf-btn:hover{background:rgba(255,255,255,.11)}
.cf-btn.is-primary{background:var(--acc);border:0;color:var(--acc-ink);font-weight:500;box-shadow:0 10px 28px -8px rgba(0,0,0,.7),inset 0 1px 0 rgba(255,255,255,.25)}
.cf-btn.is-primary:hover{background:var(--acc);filter:brightness(1.08);color:var(--acc-ink)}
.cf-btn.is-primary:disabled{opacity:.45;box-shadow:none}
.cf-hint{font-size:13px;color:rgba(255,255,255,.45)}
.cf-brand,.cf-new{border-radius:20px;overflow:hidden;background:linear-gradient(180deg,rgba(255,255,255,.05),rgba(255,255,255,.015));border:1px solid rgba(255,255,255,.08)}
.cf-brand.is-on{border-color:var(--acc);box-shadow:0 0 0 1px var(--acc),0 16px 40px -14px rgba(0,0,0,.45)}
.cf-tags span{border-radius:999px;font-size:11.5px;padding:3px 9px;background:rgba(255,255,255,.06)}
.cf-opt{border-radius:16px;padding:14px 16px;background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.08);transition:border-color .15s,background .15s}
.cf-opt:hover{background:rgba(255,255,255,.06)}
.cf-opt b{font-size:14.5px;font-weight:500}.cf-opt span{font-size:12.5px}
.cf-opt.is-on{border-color:var(--acc);background:rgba(var(--glow),.08);box-shadow:0 0 0 1px var(--acc)}
.cf-sub{font-size:12.5px;letter-spacing:0;text-transform:none;font-weight:500;color:rgba(255,255,255,.5)}
/* Studio like the reference: identity header, uppercase section titles, image cards with a check */
.cf-hero{position:relative;display:flex;flex-direction:column;gap:26px;margin:0 0 34px;isolation:isolate}
.cf-hero::before{content:"";position:absolute;inset:-90px -60px -30px;z-index:-1;background:var(--bg) center 30%/cover no-repeat;opacity:.18;filter:blur(40px) saturate(1.1);-webkit-mask-image:radial-gradient(70% 90% at 25% 10%,#000 20%,transparent 75%);mask-image:radial-gradient(70% 90% at 25% 10%,#000 20%,transparent 75%);pointer-events:none}
.cf-crumb{display:flex;align-items:center;gap:8px;font-size:13px;color:rgba(255,255,255,.4)}
.cf-crumb svg{width:14px;height:14px}
.cf-crumb i{font-style:normal;opacity:.6}
.cf-crumb b{font-weight:400;color:rgba(255,255,255,.8)}
.cf-ws .cf-crumb{margin:0 0 16px;font-size:14px;min-width:0} .cf-crumb button{flex:none;padding:4px 0;border:0;background:none;color:rgba(255,255,255,.7);font:inherit;cursor:pointer} .cf-crumb button:hover{color:#fff} .cf-crumb button:focus-visible{outline:2px solid #fff;outline-offset:3px;border-radius:4px}
.cf-crumb b{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cf-id{display:flex;align-items:center;gap:22px;min-width:0}
.cf-ava{position:relative;flex:none;width:88px;height:88px;padding:0;border:0;border-radius:50%;overflow:visible;background:none;cursor:pointer}
.cf-ava img{width:100%;height:100%;border-radius:50%;object-fit:cover;box-shadow:0 0 0 1px rgba(255,255,255,.12),0 16px 36px -12px rgba(0,0,0,.8)}
.cf-ava i{position:absolute;right:0;bottom:2px;display:grid;place-items:center;width:26px;height:26px;border-radius:50%;background:#1c1c1f;border:1px solid rgba(255,255,255,.14);color:rgba(255,255,255,.75)}
.cf-ava i svg,.cf-pen svg{width:12px;height:12px}
.cf-idt{display:flex;flex-direction:column;gap:10px;min-width:0}
.cf-name{display:flex;align-items:center;gap:10px;min-width:0}
.cf-name h1{margin:0;font:600 34px/1.05 "SF Pro Display",-apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif;letter-spacing:-.01em;text-transform:uppercase;color:#f2f2f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cf-pen{flex:none;display:grid;place-items:center;width:28px;height:28px;padding:0;border-radius:50%;border:1px solid rgba(255,255,255,.12);background:transparent;color:rgba(255,255,255,.55);cursor:pointer}
.cf-pen:hover{color:#fff;border-color:rgba(255,255,255,.25)}
.cf-idsub{display:flex;flex-direction:column;gap:3px}
.cf-idsub small{font-size:12px;color:rgba(255,255,255,.4)}
.cf-idsub span{font-size:14px;color:rgba(255,255,255,.82)}
.cf-sec{margin:0 0 6px;font:600 20px/1.2 "SF Pro Display",-apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif;letter-spacing:0;text-transform:uppercase;color:#f2f2f0}
.cf-sech{margin:0 0 18px;font-size:13px;color:rgba(255,255,255,.45)}
/* Channel picks as image cards, three across */
.cf-brands{grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px}
.cf-brand{position:relative;padding:6px;border-radius:16px;background:#141416;border:1px solid rgba(255,255,255,.08);transition:border-color .15s,background .15s}
.cf-brand:hover{border-color:rgba(255,255,255,.2);background:#18181b}
.cf-brand img{border-radius:11px}
.cf-brand-b{padding:10px 6px 4px;gap:6px}
.cf-brand-b b{font-size:14px;font-weight:500}
.cf-brand.is-on{border-color:var(--acc);box-shadow:0 0 0 1px var(--acc)}
.cf-brand.is-on::after{content:"";position:absolute;top:14px;right:14px;width:22px;height:22px;border-radius:7px;background:var(--acc) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='3.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12.5l4.5 4.5L19 7.5'/%3E%3C/svg%3E") center/14px no-repeat;color:var(--acc-ink)}
.cf-new{min-height:190px;flex-direction:column;border-radius:16px;border:1.5px dashed rgba(255,255,255,.14);color:rgba(255,255,255,.55);font-size:14px}
.cf-new:hover{border-color:rgba(var(--glow),.5);color:#fff}
/* Settings rows like the reference's topic rows */
.cf-opt{display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;text-align:left;position:relative;padding:12px 40px 12px 14px;border-radius:12px;background:#141416;border:1px solid rgba(255,255,255,.07)}
.cf-opt.is-on{border-color:var(--acc);background:rgba(var(--glow),.05);box-shadow:0 0 0 1px var(--acc)}
.cf-opt.is-on::after{content:"";position:absolute;right:12px;top:50%;margin-top:-10px;width:20px;height:20px;border-radius:6px;background:var(--acc) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='3.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12.5l4.5 4.5L19 7.5'/%3E%3C/svg%3E") center/13px no-repeat;color:var(--acc-ink)}
.cf-opt b{font-size:13.5px;font-weight:500}
.cf-opt span{font-size:12px;color:rgba(255,255,255,.45)}
@media (max-width:640px){.cf-ava{width:64px;height:64px}.cf-name h1{font-size:24px}.cf-id{gap:14px}}
/* Script, settings and run steps: calm sections like the reference */
.cf-link{border:0;background:none;padding:4px 6px;border-radius:8px;color:rgba(255,255,255,.6);font:500 13px Inter,system-ui,sans-serif;cursor:pointer}
.cf-link:hover{color:#fff;background:rgba(255,255,255,.05)}
.cf-sbar{display:flex;align-items:center;gap:12px;padding:12px 16px;margin-bottom:14px;border-radius:14px;background:#141416;border:1px solid rgba(255,255,255,.07);font-size:13px;color:rgba(255,255,255,.55)}
.cf-sbar b{color:#fff;font-weight:500}
.cf-sp{flex:1}
.cf-parts{display:flex;flex-direction:column;gap:10px}
.cf-part{padding:14px 16px 10px;border-radius:16px;background:#141416;border:1px solid rgba(255,255,255,.07);transition:border-color .15s}
.cf-part:focus-within{border-color:rgba(var(--glow),.5)}
.cf-part-h{display:flex;align-items:baseline;gap:10px;margin-bottom:6px}
.cf-part-h em{font-style:normal;font-size:12px;color:var(--acc);font-variant-numeric:tabular-nums}
.cf-part-h b{font-size:14px;font-weight:500;color:#f2f2f0}
.cf-ptext{display:block;width:100%;min-height:0;resize:none;overflow:hidden;padding:0;border:0;outline:0;background:transparent;color:rgba(255,255,255,.78);font:400 14px/1.65 Inter,system-ui,sans-serif}
.cf-stack{display:flex;flex-direction:column;gap:14px}
.cf-blk{padding:18px;border-radius:18px;background:#141416;border:1px solid rgba(255,255,255,.07)}
.cf-blk-h{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:12px}
.cf-blk-h b{font-size:14px;font-weight:500;color:#f2f2f0}
.cf-blk-h span{font-size:12.5px;color:rgba(255,255,255,.45)}
.cf-blk-h .cf-link{margin-left:auto}
.cf-rows{display:flex;flex-direction:column;gap:8px}
.cf-row2{display:flex;align-items:center;gap:12px;width:100%;padding:12px 14px;border-radius:12px;border:1px solid rgba(255,255,255,.07);background:rgba(255,255,255,.02);color:rgba(255,255,255,.78);font:400 14px/1.35 Inter,system-ui,sans-serif;text-align:left;cursor:pointer;transition:border-color .15s,background .15s}
.cf-row2:hover{border-color:rgba(255,255,255,.16)}
.cf-row2.is-on{border-color:var(--acc);background:rgba(var(--glow),.05);color:#fff;box-shadow:0 0 0 1px var(--acc)}
.cf-radio{flex:none;width:18px;height:18px;border-radius:50%;border:1.5px solid rgba(255,255,255,.25)}
.cf-row2.is-on .cf-radio{border:0;background:var(--acc) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='3.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12.5l4.5 4.5L19 7.5'/%3E%3C/svg%3E") center/12px no-repeat;color:var(--acc-ink)}
.cf-lookrow{display:flex;align-items:center;gap:16px;width:100%;padding:8px;border-radius:14px;border:1px solid rgba(255,255,255,.07);background:rgba(255,255,255,.02);color:inherit;font:inherit;text-align:left;cursor:pointer}
.cf-lookrow:hover{border-color:rgba(255,255,255,.16)}
.cf-lookrow img{width:180px;aspect-ratio:16/9;object-fit:cover;border-radius:10px}
.cf-lookrow span{display:flex;flex-direction:column;gap:4px}
.cf-lookrow b{font-size:15px;font-weight:500}
.cf-lookrow small{font-size:12.5px;color:rgba(255,255,255,.45)}
.cf-sgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px;max-height:460px;overflow:auto;margin-top:12px;padding:2px}
.cf-scard{position:relative;display:flex;flex-direction:column;gap:8px;padding:5px;border-radius:14px;border:1px solid rgba(255,255,255,.07);background:rgba(255,255,255,.02);color:rgba(255,255,255,.75);font:400 12.5px Inter,system-ui,sans-serif;text-align:left;cursor:pointer}
.cf-scard img{width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:10px}
.cf-scard span{padding:0 4px 4px}
.cf-scard:hover{border-color:rgba(255,255,255,.18)}
.cf-scard.is-on{border-color:var(--acc);box-shadow:0 0 0 1px var(--acc);color:#fff}
.cf-scard.is-on::after{content:"";position:absolute;top:11px;right:11px;width:20px;height:20px;border-radius:6px;background:var(--acc) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='3.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12.5l4.5 4.5L19 7.5'/%3E%3C/svg%3E") center/12px no-repeat;color:var(--acc-ink)}
.cf-opts3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.cf-blk-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}
.cf-blk-3 .cf-blk-h{margin-bottom:8px}
.cf-seg{display:inline-flex;flex-wrap:wrap;gap:2px;padding:3px;border-radius:11px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.06)}
.cf-seg button{height:30px;padding:0 12px;border:0;border-radius:8px;background:transparent;color:rgba(255,255,255,.55);font:400 12.5px Inter,system-ui,sans-serif;cursor:pointer;white-space:nowrap}
.cf-seg button:hover{color:#fff}
.cf-seg button.is-on{background:rgba(255,255,255,.12);color:#fff;font-weight:500}
.cf-seg-wrap{display:flex}
.cf-shape{display:flex;flex-wrap:wrap;gap:3px}
.cf-shape i{width:10px;height:22px;border-radius:3px;background:rgba(255,255,255,.12)}
.cf-shape i.is-anim{background:var(--acc);color:var(--acc-ink)}
.cf-using{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 16px;font-size:0}
.cf-using span{height:26px;display:inline-flex;align-items:center;padding:0 10px;border-radius:999px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.07);font-size:12px;color:rgba(255,255,255,.7)}
.cf-status{padding:18px 20px;border-radius:18px;background:#141416;border:1px solid rgba(255,255,255,.07);margin-bottom:14px}
.cf-status-t{display:flex;align-items:center;gap:16px;margin-bottom:14px}
.cf-status-t>b{font:600 30px/1 "SF Pro Display",-apple-system,Inter,sans-serif;color:#fff;font-variant-numeric:tabular-nums}
.cf-status-t>span{display:flex;flex-direction:column;gap:3px;min-width:0;flex:1}
.cf-status-t strong{font-size:14px;font-weight:500;color:#f2f2f0}
.cf-status-t small{font-size:12.5px;color:rgba(255,255,255,.5)}
.cf-status-t>em{font-style:normal;font-size:12.5px;color:rgba(255,255,255,.45);white-space:nowrap}
.cf-bar2{height:6px;border-radius:99px;background:rgba(255,255,255,.07);overflow:hidden}
.cf-bar2 i{display:block;height:100%;border-radius:99px;background:var(--acc);transition:width .5s ease;color:var(--acc-ink)}
.cf-run2{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:14px;align-items:start}
.cf-live2{min-height:340px;padding:16px;border-radius:18px;background:#141416;border:1px solid rgba(255,255,255,.07)}
.cf-live2 .cf-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px;margin-top:12px}
.cf-live2 .cf-grid img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:9px}
.cf-live2 .cf-media{width:100%;border-radius:12px;margin:12px 0}
.cf-live2 video.cf-media{margin-top:0;background:#000}
div.cf-media{background:none;border-radius:0}
.cf-live2 .cf-hint{font-size:13px;color:rgba(255,255,255,.55)}
.cf-live-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;min-height:260px;text-align:center}
.cf-live-empty p{font-size:13px;color:rgba(255,255,255,.4)}
.cf-dots{display:flex;gap:6px}
.cf-dots i{width:8px;height:8px;border-radius:50%;background:var(--acc);opacity:.3;animation:cfDot 1.2s ease-in-out infinite;color:var(--acc-ink)}
.cf-dots i:nth-child(2){animation-delay:.2s}.cf-dots i:nth-child(3){animation-delay:.4s}
@keyframes cfDot{50%{opacity:1;transform:translateY(-3px)}}
.cf-pipe2{display:flex;flex-direction:column;gap:4px;padding:10px;border-radius:18px;background:#141416;border:1px solid rgba(255,255,255,.07)}
.cf-p2{display:flex;align-items:center;gap:10px;padding:8px;border-radius:11px}
.cf-p2.is-now{background:rgba(255,255,255,.04)}
.cf-p2-ico{flex:none;display:grid;place-items:center;width:28px;height:28px}
.cf-p2-ico svg,.cf-p2-ico .ag-blob{width:26px;height:26px}
.cf-p2[data-state="idle"] .cf-p2-ico{opacity:.35}
.cf-p2-t{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1}
.cf-p2-t b{font-size:13px;font-weight:500;color:#f2f2f0}
.cf-p2[data-state="idle"] .cf-p2-t b{color:rgba(255,255,255,.5)}
.cf-p2-t small{font-size:11.5px;color:rgba(255,255,255,.42);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cf-p2>em{flex:none;display:inline-flex;align-items:center;gap:5px;font-style:normal;font-size:11px;color:rgba(255,255,255,.35)}
.cf-p2>em.is-done{color:rgba(255,255,255,.6)}
.cf-p2>em.is-work,.cf-p2>em.is-turn,.cf-p2>em.is-stuck{color:var(--acc)}
.cf-p2>em.is-work i{width:6px;height:6px;border-radius:50%;background:var(--acc);animation:cfDot 1.2s ease-in-out infinite;color:var(--acc-ink)}
.cf-pipe2 .cf-link{align-self:flex-start;margin-top:6px}
@media (max-width:1100px){.cf-run2{grid-template-columns:minmax(0,1fr)}.cf-blk-3{grid-template-columns:minmax(0,1fr)}}
@media (max-width:640px){.cf-opts3{grid-template-columns:minmax(0,1fr)}.cf-lookrow img{width:120px}}
/* Voice picker in Video settings */
.cf-vgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;max-height:420px;overflow:auto;padding:2px}
.cf-vgrid.is-one{grid-template-columns:minmax(0,340px);max-height:none}
.cf-vcard{position:relative;display:flex;align-items:center;gap:8px;padding:6px 10px 6px 6px;border-radius:14px;background:rgba(255,255,255,.02);border:1px solid rgba(255,255,255,.07);transition:border-color .15s,background .15s}
.cf-vcard:hover{border-color:rgba(255,255,255,.16)}
.cf-vcard.is-on{border-color:var(--acc);box-shadow:0 0 0 1px var(--acc);background:rgba(var(--glow),.04)}
.cf-vpick{flex:1;min-width:0;display:flex;align-items:center;gap:12px;padding:6px;border:0;border-radius:10px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
div.cf-vpick{cursor:default}
.cf-vorb{flex:none;width:38px;height:38px;border-radius:50%;background:radial-gradient(circle at 32% 28%,hsl(var(--h) 100% 88%) 0%,hsl(var(--h) 85% 62%) 32%,hsl(var(--h) 80% 42%) 70%,hsl(var(--h) 75% 22%) 100%);box-shadow:inset -3px -5px 10px rgba(0,0,0,.35)}
.cf-vtxt{display:flex;flex-direction:column;gap:2px;min-width:0}
.cf-vtxt b{font-size:14px;font-weight:500;color:#f2f2f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cf-vtxt small{font-size:12px;color:rgba(255,255,255,.42);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cf-vplay{flex:none;display:grid;place-items:center;width:32px;height:32px;border-radius:50%;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);color:#fff;cursor:pointer}
.cf-vplay svg{width:13px;height:13px}
.cf-vplay:hover{background:rgba(255,255,255,.1)}
.cf-vplay.is-playing{background:var(--acc);border-color:var(--acc);color:var(--acc-ink)}
/* Step rail (like a vertical stepper): content on the left, steps on the right with Back / Next */
.cf.cf-shell{max-width:1280px;display:grid;grid-template-columns:minmax(0,1fr) 250px;gap:48px;align-items:start}
.cf-mainc{min-width:0}
.cf-rail{position:sticky;top:96px;display:flex;flex-direction:column;gap:28px;padding-top:6px}
.cf-rsteps{display:flex;flex-direction:column;gap:22px}
.cf-rstep{position:relative;display:flex;align-items:center;gap:14px;padding:0;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.cf-rstep:disabled{cursor:not-allowed;opacity:.45}
.cf-rstep+.cf-rstep::before{content:"";position:absolute;left:19px;top:-22px;width:2px;height:22px;border-radius:2px;background:rgba(255,255,255,.1)}
.cf-rstep.is-lit+.cf-rstep.is-lit::before{background:var(--acc);color:var(--acc-ink)}
.cf-rdot{flex:none;display:grid;place-items:center;width:40px;height:40px;border-radius:50%;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);color:rgba(255,255,255,.55);transition:background .2s,color .2s,box-shadow .2s}
.cf-rdot svg{width:17px;height:17px}
.cf-rstep:hover:not(:disabled) .cf-rdot{background:rgba(255,255,255,.09);color:#fff}
.cf-rstep.is-done .cf-rdot{background:rgba(var(--glow),.14);border-color:rgba(var(--glow),.4);color:#ff8a9a}
.cf-rstep.is-on .cf-rdot{background:var(--acc);border-color:transparent;color:var(--acc-ink);box-shadow:0 0 0 5px rgba(var(--glow),.14),0 10px 26px -6px rgba(0,0,0,.75)}
.cf-rtxt{display:flex;flex-direction:column;gap:2px;min-width:0}
.cf-rtxt small{font-size:12px;color:rgba(255,255,255,.4);font-weight:500}
.cf-rtxt b{font-size:15px;font-weight:550;color:rgba(255,255,255,.62);letter-spacing:-.01em}
.cf-rstep.is-on .cf-rtxt b,.cf-rstep.is-done .cf-rtxt b{color:#fff}
.cf-rnav{display:flex;gap:10px}
.cf-rback{flex:none;display:grid;place-items:center;width:48px;height:48px;border-radius:14px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.05);color:#fff;cursor:pointer;transition:background .15s}
.cf-rback svg{width:18px;height:18px}
.cf-rback:hover:not(:disabled){background:rgba(255,255,255,.1)}
.cf-rnext{flex:1;height:48px;border-radius:14px;border:0;background:var(--acc);color:var(--acc-ink);font:500 15px Inter,system-ui,sans-serif;cursor:pointer;box-shadow:0 12px 30px -8px rgba(0,0,0,.7),inset 0 1px 0 rgba(255,255,255,.25);transition:filter .15s,transform .15s}
.cf-rnext:hover:not(:disabled){filter:brightness(1.08);transform:translateY(-1px)}
.cf-rback:disabled,.cf-rnext:disabled{opacity:.35;cursor:not-allowed;box-shadow:none;transform:none}
.cf-shell .cf-cols{grid-template-columns:minmax(0,1fr) 300px}
@media (max-width:1100px){.cf.cf-shell{grid-template-columns:minmax(0,1fr);gap:22px}.cf-rail{position:static;order:-1;flex-direction:row;align-items:center;justify-content:space-between;gap:16px;padding:0}.cf-rsteps{flex-direction:row;gap:10px;overflow-x:auto}.cf-rstep+.cf-rstep::before{display:none}.cf-rstep .cf-rtxt small{display:none}.cf-rtxt b{font-size:13px;white-space:nowrap}.cf-rdot{width:32px;height:32px}.cf-rnav{flex:none}.cf-rback,.cf-rnext{height:40px}.cf-rback{width:40px}.cf-rnext{padding:0 18px}}
/* Phones: Back / Next / Generate sit in a bar fixed to the bottom of the screen (the rail above is too narrow for them). */
@media (max-width:640px){.cf-rstep:not(.is-on) .cf-rtxt{display:none}.cf-shell .cf-rnav{position:fixed;left:0;right:0;bottom:0;z-index:60;display:flex;gap:10px;padding:10px 16px calc(10px + env(safe-area-inset-bottom));background:rgba(11,11,12,.94);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border-top:1px solid rgba(255,255,255,.07)}.cf-shell .cf-rnav .cf-rnext{flex:1}.cf.cf-shell{padding-bottom:84px}.cf.cf-shell>.cf-rail{z-index:70}}
@media (max-width:640px){.cf-h1{font-size:27px}.cf-lead{font-size:14px}.cf-card{padding:16px;border-radius:20px}}
/* Script step: one calm box with tabs, length (with a Custom slider), upload and per-part AI rewrite */
.cf-hero::before{display:none}
.cf-hero{gap:16px;margin-bottom:30px}
.cf-banner{position:relative;width:100%;aspect-ratio:6.2/1;min-height:120px;max-height:210px;border-radius:16px;overflow:hidden;background:#141416;-webkit-mask-image:linear-gradient(180deg,#000 45%,transparent 100%);mask-image:linear-gradient(180deg,#000 45%,transparent 100%)}
.cf-banner img{display:block;width:100%;height:100%;object-fit:cover;object-position:center 35%}
.cf-hero .cf-id{position:relative;margin-top:0;padding-left:0;align-items:center}
.cf-hero .cf-ava{cursor:default;display:block}
.cf-hero .cf-ava img{box-shadow:0 0 0 4px #0b0b0c,0 16px 36px -12px rgba(0,0,0,.8)}
.cf-hero .cf-idt{padding-top:0}
.cf-wbox{padding:16px;border-radius:18px;background:#141416;border:1px solid rgba(255,255,255,.07)}
.cf-wtabs{margin-bottom:14px}
.cf-wtext{display:block;width:100%;box-sizing:border-box;min-height:120px;resize:vertical;padding:12px 14px;border-radius:12px;border:1px solid rgba(255,255,255,.07);background:rgba(0,0,0,.22);color:#ededec;font:400 14px/1.6 Inter,system-ui,sans-serif;transition:border-color .15s}
.cf-wtext.is-tall{min-height:300px}
.cf-wtext:focus{outline:none;border-color:rgba(255,255,255,.22)}
.cf-wtext::placeholder{color:rgba(255,255,255,.3)}
.cf-wfoot{margin-top:14px}
.cf-wlen{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.cf-wlab{font-size:12.5px;color:rgba(255,255,255,.45);min-width:46px}
.cf-slide{display:flex;align-items:center;gap:14px;margin:14px 0 0 58px;max-width:460px}
.cf-slide b{flex:none;min-width:52px;font-size:13px;font-weight:500;color:#ededec;text-align:right;font-variant-numeric:tabular-nums}
.cf-slide input{flex:1;-webkit-appearance:none;appearance:none;height:4px;border-radius:4px;background:linear-gradient(90deg,var(--acc) var(--p,0%),rgba(255,255,255,.1) var(--p,0%));outline:none;cursor:pointer;color:var(--acc-ink)}
.cf-slide input::-webkit-slider-thumb{-webkit-appearance:none;width:16px;height:16px;border-radius:50%;background:#fff;border:0;box-shadow:0 1px 4px rgba(0,0,0,.5)}
.cf-slide input::-moz-range-thumb{width:16px;height:16px;border-radius:50%;background:#fff;border:0}
.cf-slide input:focus-visible::-webkit-slider-thumb{outline:2px solid #fff;outline-offset:2px}
.cf-slide-ends{display:flex;justify-content:space-between;max-width:394px;margin:6px 0 0 58px;font-size:11.5px;color:rgba(255,255,255,.32)}
.cf-wgo{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-top:16px;padding-top:14px;border-top:1px solid rgba(255,255,255,.06)}
.cf-wgo .cf-btn svg{width:14px;height:14px}
.cf-wbusy{display:flex;align-items:center;gap:14px;padding:18px 6px}
.cf-wbusy span:last-child{display:flex;flex-direction:column;gap:3px}
.cf-wbusy b{font-size:14px;font-weight:500;color:#ededec}
.cf-wbusy small{font-size:12.5px;color:rgba(255,255,255,.45)}
.cf-wfile{display:flex;align-items:center;gap:10px;margin-bottom:10px;padding:9px 12px;border-radius:10px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.06);font-size:12.5px;color:rgba(255,255,255,.5)}
.cf-wfile svg{width:15px;height:15px;flex:none}
.cf-wfile b{font-weight:500;color:rgba(255,255,255,.8)}
.cf-wfile .cf-link{margin-left:auto}
.cf-drop{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;min-height:230px;padding:24px;border-radius:14px;border:1.5px dashed rgba(255,255,255,.12);background:rgba(0,0,0,.18);text-align:center;cursor:pointer;transition:border-color .15s,background .15s}
.cf-drop:hover,.cf-drop.is-over{border-color:rgba(var(--glow),.55);background:rgba(var(--glow),.03)}
.cf-drop.is-busy{cursor:progress}
.cf-drop-ico{display:grid;place-items:center;width:42px;height:42px;margin-bottom:6px;border-radius:12px;background:rgba(255,255,255,.05);color:rgba(255,255,255,.7)}
.cf-drop-ico svg{width:20px;height:20px}
.cf-drop b{font-size:13.5px;font-weight:500;color:#ededec}
.cf-drop small{font-size:12px;color:rgba(255,255,255,.4)}
/* Script parts: word count and a quiet "Rewrite with AI" on each */
.cf-part-h{align-items:center}
.cf-pwords{margin-left:auto;font-size:11.5px;color:rgba(255,255,255,.3);font-variant-numeric:tabular-nums}
.cf-prw{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 9px;border-radius:8px;border:1px solid transparent;background:transparent;color:rgba(255,255,255,.45);font:400 12px Inter,system-ui,sans-serif;cursor:pointer;transition:color .15s,background .15s,border-color .15s}
.cf-prw svg{width:12px;height:12px}
.cf-prw:hover,.cf-prw.is-on{color:#fff;background:rgba(255,255,255,.05);border-color:rgba(255,255,255,.08)}
.cf-prw.is-on svg,.cf-prw:hover svg{color:var(--acc)}
.cf-pbusy{display:inline-flex;align-items:center;gap:8px;font-size:12px;color:rgba(255,255,255,.5)}
.cf-part.is-busy .cf-ptext{opacity:.45}
.cf-part.is-rw{border-color:rgba(255,255,255,.14)}
.cf-rwbar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:10px;padding-top:10px;border-top:1px solid rgba(255,255,255,.06)}
.cf-rwq{display:flex;gap:6px;flex-wrap:wrap}
.cf-rwq button{height:28px;padding:0 11px;border-radius:8px;border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.03);color:rgba(255,255,255,.65);font:400 12.5px Inter,system-ui,sans-serif;cursor:pointer}
.cf-rwq button:hover{color:#fff;background:rgba(255,255,255,.08)}
.cf-rwin{flex:1;min-width:220px;display:flex;align-items:center;gap:6px;height:32px;padding:0 4px 0 11px;border-radius:9px;border:1px solid rgba(255,255,255,.08);background:rgba(0,0,0,.25)}
.cf-rwin:focus-within{border-color:rgba(255,255,255,.22)}
.cf-rwin input{flex:1;min-width:0;border:0;outline:0;background:transparent;color:#ededec;font:400 12.5px Inter,system-ui,sans-serif}
.cf-rwin input::placeholder{color:rgba(255,255,255,.3)}
.cf-rwin input:focus,.cf-rwin input:focus-visible{outline:none;box-shadow:none;border:0}
.cf-rwsend{display:grid;place-items:center;width:26px;height:26px;border-radius:7px;border:0;background:var(--acc);color:var(--acc-ink);cursor:pointer}
.cf-rwsend svg{width:12px;height:12px}
.cf-part .cf-err{margin-top:8px}
/* Video settings: every block says what it is for */
.cf-blk .cf-blk-h{margin-bottom:4px}
.cf-blk-d{margin:0 0 12px;font-size:12.5px;line-height:1.5;color:rgba(255,255,255,.42)}
.cf-opts3.is-2{grid-template-columns:repeat(2,minmax(0,1fr))}
.cf-frame{flex-direction:row;align-items:center;gap:12px}
.cf-opt .cf-ftxt{display:flex;flex-direction:column;gap:2px;min-width:0;font-size:inherit;color:#ededec}
.cf-opt .cf-ftxt>span{font-size:12px;color:rgba(255,255,255,.45)}
.cf-fshape{flex:none;width:30px;height:17px;border-radius:3px;border:1.5px solid rgba(255,255,255,.45)}
.cf-fshape.is-tall{width:13px;height:22px;margin:0 8px}
.cf-frame.is-on .cf-fshape{border-color:var(--acc)}
.cf-caps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.cf-cap{position:relative;display:flex;flex-direction:column;gap:8px;padding:6px 6px 9px;border-radius:12px;border:1px solid rgba(255,255,255,.07);background:#141416;color:inherit;font:inherit;text-align:left;cursor:pointer;transition:border-color .15s}
.cf-cap:hover{border-color:rgba(255,255,255,.18)}
.cf-cap.is-on{border-color:var(--acc);box-shadow:0 0 0 1px var(--acc)}
.cf-cap-demo{display:grid;place-items:center;height:58px;border-radius:8px;background:linear-gradient(160deg,#2a2a30,#151518);font-size:17px;font-weight:700;letter-spacing:.01em;white-space:nowrap;overflow:hidden}
.cf-cap-demo em{font-style:normal}
.cf-cap-n{padding:0 4px;font-size:12.5px;color:rgba(255,255,255,.6)}
.cf-cap.is-on .cf-cap-n{color:#fff}
@media (max-width:760px){.cf-caps{grid-template-columns:repeat(2,minmax(0,1fr))}.cf-opts3.is-2{grid-template-columns:minmax(0,1fr)}.cf-slide,.cf-slide-ends{margin-left:0}}

/* Header like the reference: the channel's banner fills the top of the page, dim, and fades into it */
.cf.cf-shell{position:static}
/* The banner is placed against the page itself (.content, right under the top bar), so nothing between may be a positioning box. */
#panel-manual.content-glow,#panel-manual.content-glow>#studio-root{position:static}
#panel-manual.content-glow::before{content:none}
.cf-shell>.cf-mainc,.cf-shell>.cf-rail{position:relative;z-index:1}
/* Narrow screens put the steps above the page: drop the desktop rail's 96px offset so they don't sit on the header. */
@media (max-width:1100px){.cf-shell>.cf-rail{top:0}}
/* Full bleed, like a hero: pinned to the page area itself, so it starts right under the top bar and
   meets the sidebar and the window edge whatever the page's padding is, and scrolls with the page. */
.cf-bg{position:absolute;z-index:0;top:0;left:0;right:0;height:640px;overflow:hidden;pointer-events:none;-webkit-mask-image:linear-gradient(180deg,#000 62%,transparent 100%);mask-image:linear-gradient(180deg,#000 62%,transparent 100%)}
@media (max-width:768px){.cf-bg{height:560px}}
/* Like Higgsfield: the banner runs to the very top of the window and the top bar floats over it,
   see-through until the page scrolls (the Create page does the same). */
html:has(#panel-manual.active .cf-bg) #app-chrome{position:absolute;top:0;left:0;right:0;z-index:60;pointer-events:none}
html:has(#panel-manual.active .cf-bg) #app-chrome>*{pointer-events:auto}
html:has(#panel-manual.active .cf-bg) .app-topnav{background:transparent!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
html.nav-scrolled:has(#panel-manual.active .cf-bg) .app-topnav{background:rgba(11,11,12,.86)!important;-webkit-backdrop-filter:blur(12px)!important;backdrop-filter:blur(12px)!important}
html:has(#panel-manual.active .cf-bg) .content{padding-top:calc(var(--app-chrome-h,44px) + 28px)}
@media (max-width:768px){html:has(#panel-manual.active .cf-bg) .content{padding-top:calc(var(--app-chrome-h,44px) + 16px)}}
@media (min-width:861px){html:has(#panel-manual.active .cf-bg) #app-side{margin-top:0}}
.cf-bg{height:720px}
/* Desktop: the breadcrumb lives in the top bar, in line with the credits and profile; the page starts with the banner. */
.topnav-crumb{position:absolute;top:0;bottom:0;left:calc(36px + max(0px, (100vw - var(--side-w,256px) - 64px - 1280px) / 2));z-index:2;display:flex;align-items:center;gap:8px;font-size:13px;color:rgba(255,255,255,.42);white-space:nowrap;pointer-events:auto;transition:left .32s cubic-bezier(.32,.72,0,1)}
.topnav-crumb[hidden]{display:none}
.topnav-crumb svg{width:14px;height:14px}
.topnav-crumb i{font-style:normal;opacity:.6}
.topnav-crumb b{font-weight:400;color:rgba(255,255,255,.85)}
.topnav-crumb button{display:inline-flex;align-items:center;gap:6px;padding:0;border:0;background:none;color:inherit;font:inherit;cursor:pointer}
.topnav-crumb button:hover{color:#fff}
@media (max-width:860px){.topnav-crumb{display:none!important}}
.cf-bg img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center 40%;opacity:0;transition:opacity .6s ease}
.cf-bg img.is-in{opacity:.78}
.cf-bg::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(11,11,12,.35) 0,rgba(11,11,12,0) 22%,rgba(11,11,12,.35) 70%,#0b0b0c 100%),linear-gradient(90deg,rgba(11,11,12,.5),rgba(11,11,12,.05) 50%,rgba(11,11,12,.4))}
.cf-bg.is-busy{background:linear-gradient(100deg,rgba(255,255,255,0) 30%,rgba(255,255,255,.035) 50%,rgba(255,255,255,0) 70%) 0 0/200% 100%;animation:cfBgWait 2.4s linear infinite}
@keyframes cfBgWait{to{background-position:-200% 0}}
.cf-hero{gap:30px;margin:0 0 40px}
.cf-hero .cf-id{margin-top:0;padding-left:0;gap:26px}
.cf-hero .cf-ava{width:120px;height:120px}
.cf-hero .cf-ava img{box-shadow:0 0 0 1px rgba(255,255,255,.12),0 18px 40px -14px rgba(0,0,0,.85)}
.cf-hero .cf-idt{padding-top:0;gap:12px}
.cf-hero .cf-name{padding-bottom:12px;border-bottom:1px solid rgba(255,255,255,.1)}
.cf-hero .cf-name h1{font-size:40px}
@media (max-width:760px){.cf-hero .cf-ava{width:76px;height:76px}.cf-hero .cf-name h1{font-size:26px}.cf-hero .cf-id{gap:16px}.cf-bg{height:400px}}

/* Retention check: a quiet summary line that opens into a list of checks, each with a fix */
.cf-rc{margin:0 0 14px;border-radius:14px;background:#141416;border:1px solid rgba(255,255,255,.07);font-size:12.5px;color:rgba(255,255,255,.55)}
.cf-rc-h{display:flex;align-items:center;gap:10px;width:100%;padding:11px 14px;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.cf-rc-ring{position:relative;width:40px;height:40px;flex:none}
.cf-rc-ring svg{width:40px;height:40px;transform:rotate(-90deg)}
.cf-rc-ring circle{fill:none;stroke-width:3.5}
.cf-rc-ring .bg{stroke:rgba(255,255,255,.08)}
.cf-rc-ring .fg{stroke:var(--acc);stroke-linecap:round;transition:stroke-dashoffset .5s ease}
.cf-rc-ring.is-strong .fg{stroke:rgba(255,255,255,.85)}
.cf-rc-ring b{position:absolute;inset:0;display:grid;place-items:center;font:500 12.5px/1 Inter,system-ui,sans-serif;color:#f2f2f1}
.cf-rc-h .cf-rc-hb{display:flex;flex-direction:column;gap:2px;min-width:0;flex:none}
.cf-rc-h .cf-rc-hb span{font-size:12px;color:rgba(255,255,255,.45)}
.cf-rc-pills{display:flex;flex-wrap:wrap;gap:5px;justify-content:flex-end}
.cf-rc-pill{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 8px;border-radius:999px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.06);font-size:11px;color:rgba(255,255,255,.55);white-space:nowrap}
.cf-rc-pill i{width:6px;height:6px;border-radius:50%;background:rgba(255,255,255,.35)}
.cf-rc-pill.is-fix i{background:var(--acc);color:var(--acc-ink)}
.cf-rc-pill.is-ok i{background:rgba(255,255,255,.7)}
/* attention map: the whole video as one bar, the drift spots in red */
.cf-rc-map{margin:2px 0 6px;padding:10px 0 4px}
.cf-rc-map small{display:flex;justify-content:space-between;font-size:11px;color:rgba(255,255,255,.35)}
.cf-rc-bar{position:relative;height:26px;margin:7px 0 5px;border-radius:7px;background:repeating-linear-gradient(90deg,rgba(255,255,255,.05) 0 2px,transparent 2px 6px),rgba(255,255,255,.03);overflow:hidden}
.cf-rc-seg{position:absolute;top:0;bottom:0;background:linear-gradient(180deg,rgba(var(--glow),.55),rgba(var(--glow),.3));border-left:1px solid rgba(var(--glow),.9);border-right:1px solid rgba(var(--glow),.9);cursor:default}
.cf-rc-seg.is-ok{background:linear-gradient(180deg,rgba(255,255,255,.2),rgba(255,255,255,.1));border-color:rgba(255,255,255,.35)}
.cf-rc-tick{position:absolute;top:0;bottom:0;width:1px;background:rgba(255,255,255,.16)}
.cf-rc-parts{position:relative;height:14px}
.cf-rc-parts span{position:absolute;top:0;transform:translateX(2px);font-size:10.5px;color:rgba(255,255,255,.35);white-space:nowrap}
.cf-rc-ico{display:grid;place-items:center;flex:none;width:18px;height:18px;margin-top:1px;border-radius:50%;background:rgba(255,255,255,.06);color:rgba(255,255,255,.55)}
.cf-rc-ico svg{width:10px;height:10px}
.cf-rc-row.is-fix .cf-rc-ico{background:rgba(var(--glow),.16);color:var(--acc)}
.cf-rc-row.is-ok .cf-rc-ico{background:rgba(255,255,255,.1);color:#fff}
.cf-rc-row.is-good .cf-rc-t b{color:rgba(255,255,255,.6)}
.cf-rc-row.is-good .cf-rc-t p{color:rgba(255,255,255,.38)}
@media (max-width:640px){.cf-rc-pills{display:none}}
.cf-rc-h b{font-weight:500;color:rgba(255,255,255,.85)}
.cf-rc-h .cf-sp{flex:1}
.cf-rc-h .cf-rc-chev{width:14px;height:14px;flex:none;color:rgba(255,255,255,.35);transition:transform .2s}
.cf-rc.is-open .cf-rc-h .cf-rc-chev{transform:rotate(180deg)}
.cf-rc-list{padding:0 14px 10px}
.cf-rc-row{display:flex;align-items:flex-start;gap:10px;padding:9px 0;border-top:1px solid rgba(255,255,255,.05)}
.cf-rc-dot{flex:none;width:7px;height:7px;margin-top:5px;border-radius:50%;background:rgba(255,255,255,.22)}
.cf-rc-row.is-ok .cf-rc-dot{background:rgba(255,255,255,.5)}
.cf-rc-row.is-fix .cf-rc-dot{background:var(--acc);color:var(--acc-ink)}
.cf-rc-t{flex:1;min-width:0;line-height:1.45}
.cf-rc-t b{font-weight:500;color:rgba(255,255,255,.8)}
.cf-rc-t em{font-style:normal;margin-left:6px;color:rgba(255,255,255,.35);font-family:'JetBrains Mono',ui-monospace,monospace;font-size:11px}
.cf-rc-t p{margin:2px 0 0;color:rgba(255,255,255,.5)}
.cf-rc-t q{display:block;margin-top:3px;color:rgba(255,255,255,.38);font-style:italic}
.cf-rc-fix{flex:none;height:26px;padding:0 9px;border:0;border-radius:7px;background:transparent;color:var(--acc);font:400 12px/1 Inter,system-ui,sans-serif;cursor:pointer;white-space:nowrap}
.cf-rc-fix:hover{background:rgba(var(--glow),.1)}
.cf-rc-fix:disabled{color:rgba(255,255,255,.3);cursor:default;background:transparent}
.cf-rc-ai{display:flex;align-items:center;gap:10px;padding:10px 0 2px;border-top:1px solid rgba(255,255,255,.05)}
.cf-rc-ai button{height:28px;padding:0 11px;border-radius:8px;border:1px solid rgba(255,255,255,.1);background:transparent;color:rgba(255,255,255,.75);font:400 12px/1 Inter,system-ui,sans-serif;cursor:pointer}
.cf-rc-ai button:hover{border-color:rgba(255,255,255,.2);color:#fff}
.cf-rc-ai button:disabled{opacity:.5;cursor:default}
.cf-rc-sub{margin:8px 0 2px;font-size:11.5px;color:rgba(255,255,255,.4)}
.cf-rc-note{margin:8px 0 0;font-size:11px;line-height:1.5;color:rgba(255,255,255,.32)}
.cf-rc-lock{display:flex;align-items:center;gap:10px;padding:11px 14px}
.cf-rc-lock .cf-sp{flex:1}
.cf-rc-lock button{border:0;background:transparent;color:var(--acc);font:400 12px Inter,system-ui,sans-serif;cursor:pointer;padding:0}
/* Stock footage mode of the same workspace */
.cf-ws.is-stock .cf-only-ai,.cf-ws:not(.is-stock) .cf-only-stock{display:none!important}
/* The clip list needs the full width: the step list drops below it. */
.cf-ws.is-stock .cf-run2{grid-template-columns:minmax(0,1fr)}
.cf-shots{display:flex;flex-direction:column;border:1px solid var(--cf-line);border-radius:14px;background:var(--cf-card);margin-top:14px;overflow:hidden}
.cf-shots-h{display:flex;align-items:baseline;gap:10px;padding:12px 14px;font-size:13px} .cf-shots-h span{color:var(--cf-mute);font-size:12px}
.cf-shot{display:grid;grid-template-columns:42px 120px minmax(0,1fr) auto;gap:10px 14px;align-items:center;padding:10px 14px;border-top:1px solid var(--cf-line)}
.cf-shot.is-on{background:rgba(255,255,255,.03)}
.cf-shot time{font:400 11.5px 'JetBrains Mono',ui-monospace,Menlo,monospace;color:var(--cf-mute)}
.cf-shot-pic{width:120px;aspect-ratio:16/9;object-fit:cover;border-radius:7px;background:#111;display:block}
.cf-shot-t{min-width:0} .cf-shot-t b{display:block;font-weight:500;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap} .cf-shot-t small{font-size:11.5px;color:var(--cf-mute)}
.cf-shot-find{grid-column:1/-1;display:flex;gap:8px} .cf-shot-find .cf-input{flex:1;min-width:0;height:40px;padding:0 12px;border-radius:10px;font-size:13.5px} .cf-shot-find .cf-btn{height:40px;border-radius:10px}
.cf-shot-res{grid-column:1/-1;display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px}
.cf-shot-res button{padding:0;border:1px solid transparent;border-radius:8px;background:none;cursor:pointer;overflow:hidden} .cf-shot-res button:hover,.cf-shot-res button:focus-visible{border-color:#f5f2ec;outline:none}
.cf-shot-res img,.cf-shot-res video{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;background:#111}
.cf-shots>.cf-link{padding:12px 14px;text-align:left;border-top:1px solid var(--cf-line)}
@media (max-width:640px){.cf-shot{grid-template-columns:38px 84px minmax(0,1fr)}.cf-shot-pic{width:84px}.cf-shot>.cf-link{grid-column:2/-1;justify-self:start}}
/* ── Nov 2026 redesign: the AI visuals workspace. Otto's chat on the left, the steps on the right (InVideo's layout) ── */
html:has(#panel-manual.active) .content{padding:0!important}
.cf-ws{display:grid;grid-template-columns:304px minmax(0,1fr);align-items:start;min-height:calc(100dvh - var(--app-chrome-h,44px))}
.ow{position:sticky;top:0;z-index:3;display:flex;flex-direction:column;height:calc(100dvh - var(--app-chrome-h,44px));border-right:1px solid rgba(255,255,255,.07);background:#0d0d0c;font-family:Inter,system-ui,-apple-system,sans-serif;color:#f5f2ec;min-width:0}
.ow-head{display:flex;align-items:center;gap:8px;height:46px;flex:none;padding:0 14px;border-bottom:1px solid rgba(255,255,255,.07);font-size:12.5px}
.ow-head svg{width:16px;height:16px;flex:none} .ow-head b{font-weight:500}
.ow-open{margin-left:auto;border:0;background:none;color:#8b8882;font:inherit;font-size:11.5px;cursor:pointer} .ow-open:hover{color:#f5f2ec}
.ow-feed{flex:1;min-height:0;display:flex;flex-direction:column;gap:14px;padding:14px;overflow-y:auto;scrollbar-width:thin}
.ow-msg{font-size:12.5px;line-height:1.5;color:#c8c5bf;overflow-wrap:anywhere} .ow-msg b{display:block;margin-bottom:2px;font-weight:500;font-size:12px;color:#f5f2ec}
.ow-msg.is-stuck{color:#e6b450} .ow-msg.is-busy{color:#8b8882}
.ow-me{align-self:flex-end;max-width:88%;padding:8px 11px;border-radius:12px 12px 3px 12px;background:#2a2927;font-size:12.5px;line-height:1.45;overflow-wrap:anywhere}
.ow-sug{display:flex;flex-wrap:wrap;gap:6px;padding:0 14px 10px;flex:none}
.ow-sug button{height:26px;padding:0 10px;border:1px solid rgba(255,255,255,.13);border-radius:999px;background:none;color:#c8c5bf;font:inherit;font-size:11.5px;cursor:pointer;white-space:nowrap} .ow-sug button:hover{color:#f5f2ec;border-color:rgba(255,255,255,.25)}
.ow-comp{display:flex;align-items:center;gap:6px;margin:0 12px 12px;padding:5px 5px 5px 12px;border:1px solid rgba(255,255,255,.13);border-radius:12px;background:#191817;flex:none}
.ow-comp:focus-within{border-color:rgba(255,255,255,.3)}
.ow-comp input{flex:1;min-width:0;height:32px;border:0;background:none;color:#f5f2ec;font:inherit;font-size:13px;outline:none} .ow-comp input::placeholder{color:#5f5c57}
.ow-comp button{display:grid;place-items:center;width:30px;height:30px;flex:none;border:0;border-radius:8px;background:#f5f2ec;color:#0d0d0c;cursor:pointer} .ow-comp button:disabled{opacity:.4;cursor:default} .ow-comp button svg{width:13px;height:13px}
.ow-open:focus-visible,.ow-sug button:focus-visible,.ow-comp button:focus-visible{outline:2px solid #fff;outline-offset:2px}
.ow-main{min-width:0;padding:22px 30px 56px}
/* The steps run across the top of the work area instead of down a right-hand rail. */
.cf-ws .cf.cf-shell{grid-template-columns:minmax(0,1fr);gap:22px;max-width:1040px}
.cf-ws .cf-rail{position:static;order:-1;flex-direction:row;align-items:center;justify-content:space-between;gap:16px;padding:0}
.cf-ws .cf-rsteps{flex-direction:row;gap:6px;overflow-x:auto}
.cf-ws .cf-rsteps::before,.cf-ws .cf-rsteps::after{display:none!important}
.cf-ws .cf-rstep{gap:8px;padding:6px 10px;border-radius:8px;white-space:nowrap} .cf-ws .cf-rstep.is-on{background:#201f1d}
.cf-ws .cf-rstep small{display:none} .cf-ws .cf-rdot{width:22px!important;height:22px!important;box-shadow:none!important} .cf-ws .cf-rdot svg{width:11px!important;height:11px!important}
.cf-ws .cf-rtxt span{font-size:12.5px!important}
.cf-ws .cf-rnav{flex:none;margin:0} .cf-ws .cf-rnext,.cf-ws .cf-rback{height:36px!important;border-radius:9px!important;font-size:13px!important} .cf-ws .cf-rnext{min-width:120px;flex:none}
@media (max-width:1000px){.cf-ws{grid-template-columns:minmax(0,1fr)}.ow{position:static;height:auto;border-right:0;border-bottom:1px solid rgba(255,255,255,.07)}.ow-feed{max-height:150px}.ow-main{padding:16px 14px 80px}}

/* ── Workspace v2: chat on the left, the work on the right (InVideo's agent view), Vidrush's cost box, one gold accent ── */
.cf-ws{--cw-gold:var(--acc,#F5F2EC);--cw-gold-ink:#0d0d0c;--cw-gold-soft:rgba(var(--glow,245,242,236),.1);--cw-panel:#161615;--cw-card:#1c1c1a;--cw-line:rgba(255,255,255,.08);--cw-mute:#8b8985;--cw-good:#6fcf97;grid-template-columns:minmax(300px,372px) minmax(0,1fr)}
.cf-ws .ow{background:var(--cw-panel)}
.ow-ava{display:inline-grid;place-items:center;width:20px;height:20px;flex:none} .ow-ava svg{width:20px!important;height:20px!important}
.ow-sub{color:#5f5d5a;font-size:11.5px}
.cf-ws .ow-feed{gap:16px;padding:16px 14px}
.cf-ws .ow-msg{font-size:13px} .cf-ws .ow-msg b{display:flex;align-items:center;gap:8px;margin-bottom:6px}
.cf-ws .ow-me{padding:9px 12px;border-radius:12px;background:#232321;font-size:13px}
.ow-status{display:flex;flex-direction:column;gap:7px;padding:11px 12px;border-radius:11px;border:1px solid var(--cw-line);background:var(--cw-card)}
.ow-status b{display:flex;align-items:center;gap:8px;font-weight:500;font-size:12.5px;color:#f3ece1} .ow-status b span{margin-left:auto;font:400 11.5px 'JetBrains Mono',ui-monospace,Menlo,monospace;color:var(--cw-mute)}
.ow-status small{font-size:12px;color:#c6c4c0;overflow-wrap:anywhere}
.ow-spin{width:12px;height:12px;flex:none;border-radius:50%;border:1.5px solid var(--cw-gold);border-top-color:transparent;animation:cwSpin .9s linear infinite}
.ow-pbar{height:3px;border-radius:9px;background:rgba(255,255,255,.08);overflow:hidden} .ow-pbar i{display:block;height:100%;border-radius:9px;background:var(--cw-gold);transition:width .5s}
.ow-steps{display:flex;flex-wrap:wrap;gap:4px 11px;font-size:11.5px;color:#5f5d5a} .ow-steps .is-done{color:#c6c4c0} .ow-steps .is-done::before{content:"✓ ";color:var(--cw-good)} .ow-steps .is-now{color:var(--cw-gold)}
.cf-ws .ow-comp{flex-direction:column;align-items:stretch;gap:2px;padding:8px 8px 7px 12px;border-radius:14px;background:var(--cw-card)}
.cf-ws .ow-comp input{height:34px}
.ow-compf{display:flex;align-items:center;gap:8px} .ow-compf small{flex:1;min-width:0;font-size:11.5px;color:#5f5d5a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
@keyframes cwSpin{to{transform:rotate(360deg)}}
/* steps as tabs across the top of the work area */
.cf-ws .ow-main{padding:0 0 56px}
.cf-ws .cf.cf-shell{max-width:none;gap:0}
.cf-ws .cf-rail{position:sticky;top:0;z-index:2;padding:8px 22px 0;border-bottom:1px solid var(--cw-line);background:#0d0d0c;align-items:flex-end}
.cf-ws .cf-rsteps{gap:2px}
.cf-ws .cf-rstep{padding:8px 11px 10px;border-radius:0;border-bottom:2px solid transparent;background:none!important;color:var(--cw-mute)}
.cf-ws .cf-rstep.is-on{border-bottom-color:var(--cw-gold);color:#f3ece1}
.cf-ws .cf-rstep .cf-rdot{background:none!important;border:0!important;color:inherit!important;width:16px!important;height:16px!important}
.cf-ws .cf-rstep.is-done .cf-rdot{color:var(--cw-good)!important}
.cf-ws .cf-rnav{padding-bottom:8px}
.cf-ws .cf-rnext{background:var(--cw-gold)!important;color:var(--cw-gold-ink)!important;box-shadow:none!important;padding:0 16px} .cf-ws .cf-rnext small{font:500 11.5px 'JetBrains Mono',ui-monospace,Menlo,monospace;opacity:.8}
.cf-ws .cf-mainc{padding:20px 26px 0;max-width:1120px}
.cf-ws .cf-hero{margin-bottom:6px} .cf-ws .cf-id{align-items:center!important} .cf-ws .cf-ava{width:40px!important;height:40px!important}
.cf-ws .cf-hero .cf-name h1{font-size:24px!important;line-height:1.2!important}
/* settings as rows: what it is on the left, the choices on the right */
.cf-ws .cf-stack{gap:0}
.cf-ws .cf-blk{display:grid;grid-template-columns:150px minmax(0,1fr);gap:6px 18px;padding:16px 0;border:0;border-top:1px solid var(--cw-line);border-radius:0;background:none}
.cf-ws .cf-blk>.cf-blk-h{grid-column:1;grid-row:1/span 6;display:flex;flex-direction:column;align-items:flex-start;gap:4px;margin:0}
.cf-ws .cf-blk>.cf-blk-h b{font-weight:500;font-size:13.5px;color:#f3ece1} .cf-ws .cf-blk>.cf-blk-h span{font-size:11.5px;color:var(--cw-mute)}
.cf-ws .cf-blk>:not(.cf-blk-h){grid-column:2;min-width:0}
.cf-ws .cf-blk-d{margin:0 0 4px;font-size:12.5px;color:var(--cw-mute)}
.cf-ws .cf-opt.is-on,.cf-ws .cf-row2.is-on,.cf-ws .cf-scard.is-on,.cf-ws .cf-cap.is-on{border-color:var(--cw-gold)!important;background:var(--cw-gold-soft)!important;box-shadow:none!important}
.cf-ws .cf-opt.is-on b{color:var(--cw-gold)} .cf-ws .cf-row2.is-on .cf-radio{border-color:var(--cw-gold)!important;background:var(--cw-gold)!important}
.cf-ws .cf-seg button.is-on{background:var(--cw-gold-soft)!important;color:var(--cw-gold)!important}
.cf-ws .cf-btn.is-primary{background:var(--cw-gold)!important;border-color:var(--cw-gold)!important;color:var(--cw-gold-ink)!important}
.cw-kv{display:grid;grid-template-columns:auto 1fr auto;gap:7px 9px;align-items:baseline;font-size:12.5px;max-width:420px}
.cw-kv span{color:var(--cw-mute)} .cw-kv i{border-bottom:1px dotted rgba(255,255,255,.16);transform:translateY(-3px)} .cw-kv b{font:500 12px 'JetBrains Mono',ui-monospace,Menlo,monospace;color:#f3ece1;text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:190px}
.cw-go{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;margin-top:10px;font-size:12px;color:var(--cw-mute)}
.cw-go em{font-style:normal;font-weight:500;font-size:11px;padding:2px 8px;border-radius:99px} .cw-go em.is-ok{background:rgba(111,207,151,.14);color:var(--cw-good)} .cw-go em.is-no{background:rgba(232,160,138,.14);color:#e8a08a}
/* making it: preview and what is happening, then the scene strip */
.cw{display:flex;flex-direction:column;gap:14px;margin-top:10px}
.cw-stage{display:grid;grid-template-columns:minmax(0,1fr) 290px;gap:14px;align-items:start}
.cw-view{position:relative;border-radius:12px;overflow:hidden;background:#000;aspect-ratio:16/9;max-width:100%}
.cw-view img,.cw-video{display:block;width:100%;height:100%;object-fit:contain;background:#000}
.cw-tc{position:absolute;left:10px;bottom:10px;padding:3px 8px;border-radius:6px;background:rgba(0,0,0,.72);font:500 11.5px 'JetBrains Mono',ui-monospace,Menlo,monospace;color:#f3ece1}
.cw-wait{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:12px;text-align:center;color:var(--cw-mute);font-size:13px;padding:20px;background:#111110} .cw-wait p{margin:0}
.cw-insp{display:flex;flex-direction:column;gap:12px;min-width:0}
.cw-box{border:1px solid var(--cw-line);border-radius:12px;background:var(--cw-panel);padding:13px}
.cw-box h3{display:flex;margin:0 0 9px;font:500 11px 'JetBrains Mono',ui-monospace,Menlo,monospace;letter-spacing:.06em;text-transform:uppercase;color:var(--cw-mute)} .cw-box h3 span{margin-left:auto;text-transform:none;letter-spacing:0}
.cw-now{margin:0 0 9px;font-size:12.5px;line-height:1.45;color:#c6c4c0;overflow-wrap:anywhere} .cw-now b{font:500 20px Inter,system-ui,sans-serif;color:#f3ece1;margin-right:9px}
.cw-bar{height:3px;border-radius:9px;background:rgba(255,255,255,.08);overflow:hidden} .cw-bar i{display:block;height:100%;border-radius:9px;background:var(--cw-gold);transition:width .5s}
.cw-steps{list-style:none;margin:11px 0 0;padding:0;display:flex;flex-direction:column;gap:6px;font-size:12.5px;color:#5f5d5a}
.cw-steps li{display:flex;align-items:center;gap:9px} .cw-steps li[data-state=done]{color:#c6c4c0} .cw-steps li.is-now{color:#f3ece1}
.cw-steps i{display:grid;place-items:center;width:15px;height:15px;flex:none;border-radius:50%;border:1.5px solid rgba(255,255,255,.16);font-style:normal;font-size:9px;line-height:1}
.cw-steps i.is-done{border-color:transparent;background:rgba(111,207,151,.16);color:var(--cw-good)} .cw-steps i.is-work{border-color:var(--cw-gold);border-top-color:transparent;animation:cwSpin .9s linear infinite} .cw-steps i.is-turn{border-color:var(--cw-gold);color:var(--cw-gold)}
.cw-acts{display:flex;flex-wrap:wrap;gap:7px;margin-top:13px} .cw-acts .cf-btn{height:34px;border-radius:9px;font-size:12.5px;padding:0 12px}
.cw-box>.cf-link{margin-top:11px;font-size:12px;padding:0}
.cw-tl{display:flex;flex-direction:column;gap:8px;padding:12px;border:1px solid var(--cw-line);border-radius:12px;background:var(--cw-panel)}
.cw-track{display:grid;grid-template-columns:58px minmax(0,1fr);gap:10px;align-items:center} .cw-track>span{font:500 10.5px 'JetBrains Mono',ui-monospace,Menlo,monospace;letter-spacing:.06em;text-transform:uppercase;color:#5f5d5a}
.cw-scenes{display:flex;gap:3px;overflow-x:auto;scrollbar-width:thin;padding-bottom:2px}
.cw-scenes button{flex:0 0 84px;padding:0;border:2px solid transparent;border-radius:6px;background:none;overflow:hidden;cursor:pointer;opacity:.72} .cw-scenes button:hover{opacity:1} .cw-scenes button.is-on{opacity:1;border-color:var(--cw-gold)}
.cw-scenes img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover}
.cw-scenes button:focus-visible{outline:2px solid #fff;outline-offset:1px}
.cw-empty{height:34px;display:flex;align-items:center;padding:0 10px;border-radius:7px;font-size:12px;color:#5f5d5a;background:repeating-linear-gradient(135deg,rgba(255,255,255,.035) 0 6px,transparent 6px 12px)}
.cw-voice{min-width:0}
@media (max-width:1180px){.cw-stage{grid-template-columns:minmax(0,1fr)}}
@media (max-width:1000px){.cf-ws{grid-template-columns:minmax(0,1fr)}.cf-ws .ow-feed{max-height:220px}.cf-ws .ow-main{padding:0 0 80px}.cf-ws .cf-mainc{padding:16px 14px 0}.cf-ws .cf-rail{padding:6px 12px 0;flex-wrap:wrap}}
@media (max-width:640px){.cf-ws .cf-blk{grid-template-columns:minmax(0,1fr)}.cf-ws .cf-blk>.cf-blk-h{grid-row:auto}.cf-ws .cf-blk>:not(.cf-blk-h){grid-column:1}.cw-track{grid-template-columns:minmax(0,1fr)}.cw-scenes button{flex-basis:68px}}
@media (prefers-reduced-motion:reduce){.ow-spin,.cw-steps i.is-work{animation:none}}

`

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const call = (name, ...args) => { try { return window[name]?.(...args) } catch (e) { return e?.message || 'Something went wrong.' } }
/** Lengths this user's plan allows (falls back to the full list before the app is ready). */
const lengthChoices = () => { try { const c = window.fvDurationChoices?.(); return Array.isArray(c) && c.length ? c : LENGTHS } catch (_) { return LENGTHS } }
const words = (t) => String(t || '').trim().split(/\s+/).filter(Boolean).length

/** The live pipeline, in channel.farm's order, built from the crew state. */
export function pipeline(st, proj) {
  const crew = st?.crew || {}
  const pr = progressFrom(crew, { delivered: !!st?.renderUrl })
  const by = Object.fromEntries(pr.steps.map((x) => [x.agent, x]))
  const mediaDone = !!(st?.media?.voiceover || st?.hasMedia)
  const scenesDone = !!(proj?.scenes?.length || st?.media?.clips)
  const rendering = by.editor?.state === 'working'
  const turn = mediaDone && scenesDone && !st?.renderUrl && !rendering && by.editor?.state !== 'stuck'
  const rows = [
    { id: 'script', agent: 'script', name: 'Script', state: by.script.state === 'idle' && st?.script ? 'done' : by.script.state, text: st?.script ? `${Number(st.script.words || 0).toLocaleString('en-US')} words` : by.script.text || 'Waiting' },
    { id: 'voice', agent: 'voice', name: 'Voiceover', state: mediaDone ? 'done' : by.voice.state, text: by.voice.text || (mediaDone ? 'Narration recorded' : 'Reads the script aloud') },
    { id: 'visuals', agent: 'agent', name: 'Visuals', state: scenesDone ? 'done' : by.agent.state, text: by.agent.text || (st?.scenes ? `${st.scenes.drawn || 0} of ${st.scenes.total || '?'} scenes drawn` : 'One scene for every line') },
    { id: 'thumbnail', agent: 'thumbnail', name: 'Thumbnail', state: st?.thumb?.url ? 'done' : by.thumbnail.state, text: by.thumbnail.text || (st?.thumb?.url ? 'Designed' : 'Designs the click') },
    { id: 'editor', agent: 'editor', name: 'Timeline editor', state: turn ? 'turn' : rendering || st?.renderUrl ? 'done' : 'idle', text: turn ? 'Check the scenes, then render' : 'Your review before the cut' },
    { id: 'render', agent: 'editor', name: 'Assembly + audio', state: st?.renderUrl ? 'done' : rendering ? 'working' : by.editor.state === 'stuck' ? 'stuck' : 'idle', text: rendering ? by.editor.text || 'Rendering' : st?.renderUrl ? 'Your MP4 is ready' : 'Captions, music, the MP4' },
    { id: 'publish', agent: 'publish', name: 'Description', state: st?.publish?.description ? 'done' : by.publish.state, text: st?.publish?.description ? 'Description and tags ready' : 'Title, tags and chapters' },
  ]
  const done = rows.filter((r) => r.state === 'done').length
  return { rows, percent: st?.renderUrl ? 100 : Math.round(((done + rows.filter((r) => r.state === 'working').length * 0.4) / rows.length) * 100), turn }
}

// The order things really happen in: the description and the thumbnail only need the script, so they are made
// alongside the voice and are often ready before it.
const CREW_ORDER = ['script', 'publish', 'thumbnail', 'voice', 'visuals', 'render']
/** The steps the video waits for. The other two run beside them and never take over the stage. */
const CREW_MAIN = ['script', 'voice', 'visuals', 'render']
/** How much of the work each step is (100 in all). */
const CREW_WEIGHT = { script: 15, publish: 3, thumbnail: 7, voice: 20, visuals: 40, render: 15 }
const CREW_NEXT = { script: 'Getting started', voice: 'Getting ready to record the narration', visuals: 'Getting the scenes ready', render: 'Getting ready to put it all together' }

/** The crew while a video is made: the rows in their real order, who is on it now, and how far it is. */
export function crewNow(st, proj) {
  const by = Object.fromEntries(pipeline(st, proj).rows.map((r) => [r.id, { ...r }]))
  const rows = CREW_ORDER.map((id) => by[id])
  const main = CREW_MAIN.map((id) => by[id])
  let now = main.find((r) => r.state === 'working')
  // Titles and the script check belong to the script, which is already marked done by then.
  const titling = st?.crew?.title?.state === 'working'
  if (!now && st?.script && (titling || ['hook', 'title', 'retention'].includes(st?.stage))) {
    now = by.script
    now.text = titling ? st.crew.title.text || 'Writing the title' : 'Checking the script keeps people watching'
  }
  // Between two steps nobody has started yet: it is the next one's turn, and it says so.
  if (!now) {
    now = main.find((r) => r.state !== 'done')
    if (now) now.text = CREW_NEXT[now.id]
  }
  if (now) now.state = 'working'
  else now = rows.find((r) => r.state === 'working') || rows.find((r) => r.state !== 'done') || rows[rows.length - 1]
  const total = Number(st?.scenes?.total) || 0
  const share = (r) => {
    if (r.state === 'done') return 1
    if (r.state !== 'working') return 0
    // Scenes are most of the work, so they count one by one (joining or animating them is the rest).
    if (r.id === 'visuals') return total ? Math.min(1, (Number(st.scenes.drawn) || 0) / total) * 0.85 : 0.03
    return 0.4
  }
  const percent = Math.round(rows.reduce((n, r) => n + CREW_WEIGHT[r.id] * share(r), 0))
  return { rows, now, percent: Math.max(1, Math.min(99, percent)) }
}

/**
 * What an unfinished episode's pop-up says, and the one thing to do next.
 * kind: making | failed | render | review | draft. act: retry | resume | render | open | ''.
 */
export function episodeStatus(st, proj) {
  const pl = pipeline(st, proj)
  const making = !!(st?.running || st?.busyScript)
  const crew = making ? crewNow(st, proj) : null
  const rows = crew ? crew.rows : pl.rows.filter((r) => r.id !== 'editor')
  const now = crew ? crew.now : rows.find((r) => r.state === 'working') || rows.find((r) => r.state !== 'done') || rows[rows.length - 1]
  const base = { percent: crew ? crew.percent : Math.min(99, pl.percent), rows, now: now?.id || '' }
  if (making) return { ...base, kind: 'making', title: 'Making your video', text: now?.text || 'Working…', act: '' }
  if (st?.failed) return { ...base, kind: 'failed', title: 'This video stopped', text: st.failed.msg || 'Something went wrong.', act: 'retry' }
  if (st?.runStatus === 'error') return { ...base, kind: 'failed', title: 'This video stopped', text: st.runError || 'Something went wrong.', act: 'open' }
  if (rows.find((r) => r.id === 'render')?.state === 'stuck') return { ...base, kind: 'render', title: 'This video stopped', text: st?.crew?.editor?.text || 'Something went wrong while rendering.', act: 'resume' }
  if (pl.turn) return { ...base, kind: 'review', title: 'Almost done', text: 'The narration and scenes are ready. Put them together to finish the video.', act: 'render' }
  return { ...base, kind: 'draft', title: 'Not finished yet', text: 'This episode was started but not made.', act: 'open' }
}

/**
 * What the "making" pop-up shows on its stage: the agent in focus and the real work to show for it
 * (script words, drawn scenes, the thumbnail). `key` changes only when the stage must be redrawn.
 */
export function crewStage(st, s) {
  const ok = (u) => /^(https?:|blob:|\/)/.test(String(u || ''))
  const images = (st?.scenes?.images || []).filter(ok)
  const rows = s?.rows || []
  let focus = rows.find((r) => r.id === s?.now) || rows[0] || { id: 'script', agent: 'script', text: '' }
  // Narration and scenes are made together: once pictures arrive, they are the thing to watch.
  const drawing = rows.find((r) => r.id === 'visuals' && r.state === 'working')
  if (drawing && images.length && focus.id === 'voice') focus = drawing
  const secs = (st?.script?.sections || []).map((x) => String(x?.text || '').trim()).filter(Boolean)
  const text = secs[secs.length - 1] || ''
  const thumb = ok(st?.thumb?.url) ? st.thumb.url : ''
  const mode = focus.id === 'script' ? (text ? 'script' : 'brief')
    : focus.id === 'voice' ? 'voice'
    : focus.id === 'visuals' ? (images.length ? 'scenes' : 'sketch')
    : focus.id === 'thumbnail' ? 'thumb'
    : focus.id === 'render' ? 'cut' : 'publish'
  const key = mode + '|' + (mode === 'scenes' ? images.length + images[images.length - 1] : mode === 'script' ? secs.length + ':' + text.length : mode === 'thumb' ? thumb : mode === 'cut' ? Math.min(4, images.length) : '')
  return {
    mode, key, focus: focus.id, agent: focus.agent, say: focus.text || s?.text || 'Working…', text, first: secs[0] || '',
    images, drawn: Math.max(Number(st?.scenes?.drawn) || 0, images.length), total: Number(st?.scenes?.total) || 0,
    thumb, topic: String(st?.script?.title || st?.topic || ''),
  }
}

export function initStudioHub({ root } = {}) {
  if (!root) return null
  if (!document.getElementById('sh-style')) {
    const el = document.createElement('style')
    el.id = 'sh-style'
    el.textContent = CSS
    document.head.appendChild(el)
  }
  const state = () => { try { return window.fvAgentsState?.() || null } catch (_) { return null } }
  const project = () => { try { return window.fvSceneProject?.() || null } catch (_) { return null } }
  const profiles = () => { try { return window.agentsChat?.profiles?.list() || [] } catch (_) { return [] } }
  const activeId = () => { try { return window.agentsChat?.profiles?.activeId() || '' } catch (_) { return '' } }

  // The workspace: Otto's chat stays on the left while the steps redraw on the right.
  const page = root
  page.classList.add('cf-ws')
  const otto = document.createElement('aside')
  otto.className = 'ow'
  otto.setAttribute('aria-label', 'Manager')
  root = document.createElement('div')
  root.className = 'ow-main'
  page.append(otto, root)

  /** Stock footage mode: real clips matched to the script instead of AI-drawn scenes. */
  const stock = () => call('fvStockMode') === true
  let shotPick = -1      // the shot whose clip is being replaced
  let shotQ = ''
  let shotFound = null   // search results for that shot
  let shotBusy = false
  let shotErr = ''
  let shotsAll = false
  let view = ''          // '' = decide from the video's state | 'brand' | 'script' | 'settings' | 'run'
  let mode = 'write'     // script: 'write' | 'paste' | 'upload'
  let customLen = false  // the Custom length slider is open
  let fileName = ''      // the script file the user uploaded
  let fileBusy = false
  let rwOpen = -1        // the script part whose AI rewrite bar is open
  let rwNote = ''
  let rcOpen = null      // the retention check list is open (null = open when something needs fixing)
  let rcAi = null        // { busy, spots, error, key } from the AI pass
  const rwBusy = {}      // part index → what it is being rewritten as
  let topic = ''
  let paste = ''
  let secDraft = {}
  const secTimers = {}
  /** Write one edited section to the script (fvState) and forget the draft. */
  const saveSec = (key) => {
    clearTimeout(secTimers[key])
    if (!(key in secDraft)) return
    const text = secDraft[key]
    delete secDraft[key]
    call('fvStudioEditSection', Number(key), text)
  }
  /** Save every pending edit, e.g. before leaving the script step or making the video. */
  const flushSecs = () => { Object.keys(secDraft).forEach(saveSec) }
  const err = {}
  let audio = null
  const barCuts = new Map() // banner src → { top, bottom } % of black bars to crop (null while measuring)
  let playing = ''
  let started = false
  let showStyles = false
  let showVoices = false
  let styleGroup = ''

  function viewNow(st) {
    if (view) return view
    if (st?.renderUrl || st?.running || st?.media?.voiceover || started) return 'run'
    if (st?.script) return 'settings'
    return profiles().length > 1 && !activeId() ? 'brand' : 'script'
  }
  const go = (v) => { flushSecs(); view = v; render(); try { root.scrollIntoView({ block: 'start' }) } catch (_) {} }
  /** A step is ticked only when it is really done, and "Make it" opens only once there is a script or a run. */
  const STEP_ICONS = {
    brand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
    script: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="8" cy="8" r="2.2"/><circle cx="16" cy="8" r="2.2"/><circle cx="8" cy="16" r="2.2"/><circle cx="16" cy="16" r="2.2"/></svg>',
    run: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9z"/><path d="M19 15l.8 2.2 2.2.8-2.2.8L19 21l-.8-2.2-2.2-.8 2.2-.8z" opacity=".7"/></svg>',
  }
  const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
  /** The step rail on the right: one row per step, the current one lit, done ones ticked, with Back and Next under it.
   *  A step is ticked only when it is really done, and "Make it" opens only once there is a script or a run. */
  const stepper = (v, st) => {
    const order = [['brand', 'Channel'], ['script', 'Script'], ['settings', stock() ? 'Voice and captions' : 'Voice and look'], ['run', 'Make the video']]
    const running = !!(st?.renderUrl || st?.running || st?.media?.voiceover || started)
    const done = { brand: profiles().length > 0, script: !!st?.script, settings: running, run: !!st?.renderUrl }
    const open = { brand: true, script: true, settings: true, run: running || !!st?.script }
    const at = order.findIndex(([k]) => k === v)
    const prev = at > 0 ? order[at - 1][0] : ''
    // Next moves on only once this step is done: a script must exist before Video settings.
    const ready = { brand: true, script: !!st?.script, settings: false, run: false }
    const next = ready[v] && at < order.length - 1 ? order[at + 1][0] : ''
    return `<aside class="cf-rail" aria-label="Steps"><nav class="cf-rsteps">${order.map(([k, l], i) => {
      const on = k === v
      const tick = !on && done[k]
      const lit = i < at || on
      return `<button type="button" class="cf-rstep${on ? ' is-on' : tick ? ' is-done' : ''}${lit ? ' is-lit' : ''}" data-cf-go="${k}"${open[k] ? '' : ' disabled title="Write or paste the script first"'}${on ? ' aria-current="step"' : ''}><span class="cf-rdot">${tick ? CHECK : STEP_ICONS[k]}</span><span class="cf-rtxt"><small>Step ${i + 1}</small><b>${l}</b></span></button>`
    }).join('')}</nav>
    <div class="cf-rnav"><button type="button" class="cf-rback" ${prev ? `data-cf-go="${prev}"` : 'disabled'} aria-label="Back"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M11 6l-6 6 6 6"/></svg></button>${v === 'settings' && st?.script ? `<button type="button" class="cf-rnext" data-cf-generate>Make video${costNow().cost ? ` <small>· ${costNow().cost.toLocaleString('en-US')} credits</small>` : ''}</button>` : v === 'run' ? '' : `<button type="button" class="cf-rnext" ${next ? `data-cf-go="${next}"` : 'disabled title="Write or paste the script first"'}>Next</button>`}</div></aside>`
  }
  /** The header every step shares: breadcrumb, the channel's look as an avatar, the video's name, and what it's for. */
  function headHtml(st, v) {
    const p = profiles().find((x) => x.id === activeId())
    const style = visualStyleById(p?.visualStyle) || visualStyleById(st?.visual?.style) || VISUAL_STYLES[0]
    const img = styleSample(style.id, p?.genre)
    const ava = p?.avatarUrl || img
    // The heading is the video's title once there is one; before that, the channel it's for (not a "New video" placeholder).
    const title = st?.script?.title || (v !== 'brand' && topic.trim()) || ''
    const name = title || p?.name || 'Your next video'
    const sub = title
      ? (p ? ['Channel', p.name + (p.niche ? ' · ' + p.niche : '')] : stock() ? ['Footage', 'Real stock clips · no channel picked'] : ['Look', style.name + ' · no channel picked'])
      : (p ? ['Niche', p.niche || (stock() ? 'Stock footage' : style.name)] : stock() ? ['Footage', 'Real stock clips · no channel picked'] : ['Look', style.name + ' · no channel picked'])
    const pencil = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>'
    return `<div class="cf-crumb"><button type="button" data-cf-back>‹ ${esc(p ? p.name : 'Home')}</button><i>/</i><b>${esc(title || 'New episode')}</b></div>
    <header class="cf-hero">
      <div class="cf-id">
        <span class="cf-ava"><img src="${esc(ava)}" alt=""></span>
        <div class="cf-idt">
          <div class="cf-name"><h1 title="${esc(name)}">${esc(name)}</h1>${st?.script || v === 'brand' || !title ? '' : `<button type="button" class="cf-pen" data-cf-go="script" aria-label="Edit">${pencil}</button>`}</div>
          <div class="cf-idsub"><small>${esc(sub[0])}</small><span>${esc(sub[1])}</span></div>
        </div>
      </div>
    </header>`
  }
  /** The channel's own banner as a dim, full-width background behind the header (never its profile picture). */
  const bgSeen = new Set() // banners already shown once: no fade-in on every redraw
  function bgHtml() {
    const p = profiles().find((x) => x.id === activeId())
    if (!p) return ''
    if (!p.bannerUrl) call('fvEnsureChannelBanner', p.id)
    const busy = !p.bannerUrl && !!call('fvBannerBusy', p.id)
    return `<div class="cf-bg${p.bannerUrl ? ' has-img' : ''}${busy ? ' is-busy' : ''}" aria-hidden="true">${p.bannerUrl ? `<img src="${esc(p.bannerUrl)}" alt=""${bgSeen.has(p.bannerUrl) ? ' class="is-in"' : ` onload="this.classList.add('is-in')"`}>` : ''}</div>`
  }
  /**
   * Banners made before we asked for 16:9 came back as a 16:9 picture padded to 21:9 with black bars,
   * which showed as a dark band across the top of Studio. Find solid dark bars along the top and bottom
   * (once per image) and crop them away with object-view-box.
   */
  function trimBars(im, src) {
    const apply = (cut) => { if (cut && (cut.top || cut.bottom)) im.style.objectViewBox = `inset(${cut.top}% 0% ${cut.bottom}% 0%)` }
    if (barCuts.has(src)) return apply(barCuts.get(src))
    barCuts.set(src, null)
    const probe = new Image()
    probe.crossOrigin = 'anonymous'
    probe.onload = () => {
      try {
        const w = 48
        const h = Math.max(8, Math.round((probe.naturalHeight / probe.naturalWidth) * w * 2))
        const c = document.createElement('canvas')
        c.width = w; c.height = h
        const g = c.getContext('2d', { willReadFrequently: true })
        g.drawImage(probe, 0, 0, w, h)
        const px = g.getImageData(0, 0, w, h).data
        const dark = (y) => {
          let sum = 0; let max = 0
          for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; const l = (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114); sum += l; if (l > max) max = l }
          return sum / w < 14 && max < 40
        }
        let top = 0; while (top < h * 0.3 && dark(top)) top++
        let bot = 0; while (bot < h * 0.3 && dark(h - 1 - bot)) bot++
        const pct = (n) => (n >= h * 0.03 ? Math.round(((n + 0.5) / h) * 1000) / 10 : 0)
        const cut = { top: pct(top), bottom: pct(bot) }
        barCuts.set(src, cut)
        const live = root.querySelector('.cf-bg img')
        if (live && live.getAttribute('src') === src) { if (cut.top || cut.bottom) live.style.objectViewBox = `inset(${cut.top}% 0% ${cut.bottom}% 0%)` }
      } catch (_) { /* the image host doesn't allow reading pixels: leave it as it is */ }
    }
    probe.src = src
  }
  const errHtml = (k) => (err[k] ? `<div class="cf-err">${esc(err[k] === 'SIGN_IN' ? 'Sign in to make a video.' : err[k])}</div>` : '')

  function brandCard(p, st, { pick = false } = {}) {
    const style = visualStyleById(p?.visualStyle) || visualStyleById(st?.visual?.style) || VISUAL_STYLES[0]
    const voice = (st?.voices || []).find((v) => v.id === (p?.voiceId || st?.voiceId))
    const tag = pick ? 'button type="button"' : 'div'
    const close = pick ? 'button' : 'div'
    return `<${tag} class="cf-brand${pick && p?.id === activeId() ? ' is-on' : ''}"${pick ? ` data-cf-brand="${esc(p.id)}"` : ''}><img src="${esc(styleSample(style.id))}" alt="" loading="lazy"><span class="cf-brand-b"><b>${esc(p?.name || 'This video')}</b><span class="cf-tags"><span>${esc(style.name)}</span>${voice ? `<span>${esc(voice.name)}</span>` : ''}<span>${esc(p?.aspect || st?.aspect || '16:9')}</span></span></span></${close}>`
  }

  function brandView(st) {
    const list = profiles()
    return `<h2 class="cf-sec">Choose a channel</h2><p class="cf-sech">The channel sets the voice, visual style and captions for this video.</p>
      <div class="cf-brands">${list.map((p) => brandCard(p, st, { pick: true })).join('')}<button type="button" class="cf-new" data-cf-newbrand>+ New channel</button></div>
      ${list.length ? '' : '<p class="cf-hint" style="margin-top:14px">No channel yet. You can skip this and use the default look.</p>'}
      <div class="cf-row"><button type="button" class="cf-btn is-primary" data-cf-go="script">Continue to the script →</button></div>`
  }

  const SPARK = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9z"/><path d="M19 15l.8 2.2 2.2.8-2.2.8L19 21l-.8-2.2-2.2-.8 2.2-.8z" opacity=".7"/></svg>'
  const RW = [['redo', 'Rewrite'], ['shorter', 'Shorter'], ['longer', 'Longer'], ['punchier', 'Punchier']]
  /** The longest custom length this plan allows, in minutes (3 to 10). */
  const maxMins = () => { const cap = Number(call('fvDurationCap')); return Math.max(3, Math.min(MAX_VIDEO_SECONDS, Number.isFinite(cap) ? cap : MAX_VIDEO_SECONDS) / 60 | 0) }
  /** Length: the preset chips, then Custom, which opens a 3 to 10 minute slider. */
  function lengthHtml(st) {
    const list = lengthChoices()
    const preset = list.some(([id]) => id === st?.durationId)
    const custom = customLen || (!!st?.durationId && !preset)
    const max = maxMins()
    const mins = Math.min(max, Math.max(3, Math.round(durationSeconds(st?.durationId) / 60)))
    return `<div class="cf-wlen"><span class="cf-wlab">Length</span><div class="cf-seg">${list.map(([id, l]) => `<button type="button" class="${!custom && st?.durationId === id ? 'is-on' : ''}" data-cf-len="${id}">${esc(l)}</button>`).join('')}<button type="button" class="${custom ? 'is-on' : ''}" data-cf-custom>Custom</button></div></div>
      ${custom ? `<div class="cf-slide"><input type="range" min="3" max="${max}" step="1" value="${mins}" id="cf-len-range" aria-label="Video length in minutes" style="--p:${((mins - 3) / Math.max(1, max - 3)) * 100}%"><b id="cf-len-val">${mins} min</b></div><div class="cf-slide-ends"><span>3 min</span><span>${max} min</span></div>` : ''}`
  }
  /** The plan includes the retention check (Studio and Agency). Local preview has no user, so it shows. */
  const rcAllowed = () => { try { return window.fvHasFeature ? window.fvHasFeature('retention_score') !== false : true } catch (_) { return true } }
  /** Retention check for the script as it is now (edits included), with fixes the Script agent can make. */
  function retentionHtml(st) {
    const sc = st?.script
    if (!sc?.sections?.length) return ''
    const CHEV = '<svg class="cf-rc-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>'
    const RC_ICO = {
      good: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
      ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M6 12h12"/></svg>',
      fix: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M12 6v7M12 18h.01"/></svg>',
    }
    if (!rcAllowed()) {
      return `<div class="cf-rc"><div class="cf-rc-lock"><b style="font-weight:500;color:rgba(255,255,255,.8)">Retention check</b><span>Finds where viewers drift and fixes those parts.</span><span class="cf-sp"></span><button type="button" data-cf-rc-upgrade>On Studio and Agency</button></div></div>`
    }
    const sections = sc.sections.map((x, i) => ({ heading: x.heading, text: secDraft[i] ?? x.text }))
    const proj = project()
    const r = checkRetention({ title: sc.title, sections, duration: st?.media?.duration || 0, scenes: proj?.scenes || null })
    const toFix = r.checks.filter((c) => c.status !== 'good')
    const open = rcOpen == null ? toFix.some((c) => c.status === 'fix') : rcOpen
    const head = toFix.length ? `${bandLabel(r.band)} · ${toFix.length} to look at` : bandLabel(r.band)
    const order = { fix: 0, ok: 1, good: 2 }
    const rows = [...r.checks].sort((a, b) => order[a.status] - order[b.status]).map((c) => {
      const busy = c.part >= 0 && rwBusy[c.part]
      const btn = c.status === 'good' ? ''
        : c.action === 'scenes' ? `<button type="button" class="cf-rc-fix" data-cf-rc-scenes>Open scenes</button>`
        : c.note ? `<button type="button" class="cf-rc-fix" data-cf-rc-fix="${esc(c.id)}"${busy ? ' disabled' : ''}>${busy ? 'Fixing…' : 'Fix part ' + (c.part + 1)}</button>` : ''
      const at = c.status !== 'good' && c.at > 2 ? `<em>${clock(c.at)}</em>` : ''
      return `<div class="cf-rc-row is-${c.status}"><i class="cf-rc-ico">${RC_ICO[c.status]}</i><div class="cf-rc-t"><b>${esc(c.label)}</b>${at}<p>${esc(c.detail)}</p></div>${btn}</div>`
    }).join('')
    const aiKey = sections.map((x) => x.text).join('|').length + ':' + sections.length
    const ai = rcAi && rcAi.key === aiKey ? rcAi : null
    const aiRows = (ai?.spots || []).map((sp, k) => {
      const busy = rwBusy[sp.part]
      return `<div class="cf-rc-row is-fix"><i class="cf-rc-ico">${RC_ICO.fix}</i><div class="cf-rc-t"><b>Part ${sp.part + 1}</b><p>${esc(sp.why)}</p>${sp.quote ? `<q>${esc(sp.quote)}</q>` : ''}</div><button type="button" class="cf-rc-fix" data-cf-rc-spot="${k}"${busy ? ' disabled' : ''}>${busy ? 'Fixing…' : 'Fix part ' + (sp.part + 1)}</button></div>`
    }).join('')
    const aiBlock = `<div class="cf-rc-ai"><button type="button" data-cf-rc-ai${ai?.busy ? ' disabled' : ''}>${ai?.busy ? 'Reading the script…' : ai?.spots ? 'Look again' : 'Find weak moments with AI'}</button>${ai?.error ? `<span>${esc(ai.error)}</span>` : ai?.spots && !ai.spots.length ? '<span>Nothing stood out.</span>' : ''}</div>${aiRows ? `<div class="cf-rc-sub">Moments the Script agent would tighten</div>${aiRows}` : ''}`
    return `<div class="cf-rc${open ? ' is-open' : ''}${r.band === 'weak' ? ' is-weak' : ''}">
      <button type="button" class="cf-rc-h" data-cf-rc-toggle aria-expanded="${open}">${ringHtml(r)}<span class="cf-rc-hb"><b>Retention check</b><span>${esc(head)}</span></span><span class="cf-sp"></span>${open ? '' : `<span class="cf-rc-pills">${r.checks.filter((c) => c.status !== 'good').slice(0, 4).map((c) => `<span class="cf-rc-pill is-${c.status}"><i></i>${esc(c.label)}</span>`).join('')}</span>`}${CHEV}</button>
      ${open ? `<div class="cf-rc-list">${mapHtml(r)}${rows}${aiBlock}<p class="cf-rc-note">Checks the script against the patterns breakout faceless videos share: a hook that proves the title, a turn every minute or two, new details, no wrap-up ending. A guide, not a forecast. Each fix rewrites only that part of the script.</p></div>` : ''}
    </div>`
  }
  /** The score as a ring: red while there is work to do, white when it holds attention well. */
  function ringHtml(r) {
    const c = 2 * Math.PI * 17
    return `<span class="cf-rc-ring${r.band === 'strong' ? ' is-strong' : ''}" aria-label="Score ${r.score} out of 100"><svg viewBox="0 0 40 40"><circle class="bg" cx="20" cy="20" r="17"/><circle class="fg" cx="20" cy="20" r="17" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - r.score / 100)).toFixed(1)}"/></svg><b>${r.score}</b></span>`
  }
  /** The whole video as one bar: where each part starts, and the stretches where viewers may drift. */
  function mapHtml(r) {
    const total = Math.max(1, r.seconds)
    const pct = (sec) => Math.max(0, Math.min(100, (sec / total) * 100))
    const segs = r.checks.filter((c) => c.status !== 'good' && c.len > 0).map((c) => {
      const left = pct(c.at)
      const width = Math.max(1.2, Math.min(100 - left, pct(c.len)))
      return `<span class="cf-rc-seg is-${c.status}" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%" title="${esc(c.label + ' · ' + clock(c.at) + ': ' + c.detail)}"></span>`
    }).join('')
    const ticks = (r.parts || []).slice(1).map((p) => `<span class="cf-rc-tick" style="left:${pct(p.at).toFixed(2)}%"></span>`).join('')
    const labels = (r.parts || []).map((p, i) => `<span style="left:${pct(p.at).toFixed(2)}%">${i + 1}</span>`).join('')
    return `<div class="cf-rc-map"><small><span>Where viewers may drift</span><span>${clock(0)} – ${clock(total)}</span></small><div class="cf-rc-bar">${ticks}${segs}</div><div class="cf-rc-parts" aria-hidden="true">${labels}</div></div>`
  }
  /** Fix one check, or one AI-found moment, by rewriting that part with the fix as the instruction. */
  function rcFix(part, note) {
    if (!(part >= 0) || !note) return
    rewritePart(part, 'note', note)
  }
  async function rcReview() {
    const st = state()
    const sc = st?.script
    if (!sc?.sections?.length) return
    const sections = sc.sections.map((x, i) => ({ heading: x.heading, text: secDraft[i] ?? x.text }))
    const key = sections.map((x) => x.text).join('|').length + ':' + sections.length
    rcAi = { busy: true, key }
    render()
    try {
      const out = await window.fvReviewRetention?.({ title: sc.title, sections })
      rcAi = { key, spots: Array.isArray(out?.spots) ? out.spots : [] }
    } catch (e) {
      rcAi = { key, error: e?.status === 403 ? 'This is on Studio and Agency plans.' : (e?.message || 'Could not read the script right now.') }
    }
    render()
  }

  function scriptView(st) {
    const sc = st?.script
    const working = st?.busyScript || st?.crew?.script?.state === 'working'
    const voice = (st?.voices || []).find((v) => v.id === st?.voiceId)
    let main
    if (working) {
      main = `<div class="cf-wbox is-busy"><div class="cf-wbusy"><span class="cf-dots"><i></i><i></i><i></i></span><span><b>Writing your script</b><small>${esc(st?.crew?.script?.text || 'The Script agent is writing it now…')}</small></span></div></div>`
    } else if (sc) {
      const total = sc.sections.reduce((n, x, i) => n + words(secDraft[i] ?? x.text), 0)
      main = `<div class="cf-sbar"><span><b>${total.toLocaleString('en-US')}</b> words · about ${Math.max(1, Math.round(total / 150))} min · ${sc.sections.length} parts</span><span class="cf-sp"></span><span class="cf-hint">Click any line to edit it</span><button type="button" class="cf-link" data-cf-fresh>Start over</button></div>
        ${retentionHtml(st)}
        <div class="cf-parts">${sc.sections.map((x, i) => {
          const busy = rwBusy[i]
          const open = rwOpen === i && !busy
          return `<div class="cf-part${busy ? ' is-busy' : ''}${open ? ' is-rw' : ''}"><div class="cf-part-h"><em>${String(i + 1).padStart(2, '0')}</em><b>${esc(x.heading || 'Part ' + (i + 1))}</b><span class="cf-pwords">${words(secDraft[i] ?? x.text)} words</span>${busy ? `<span class="cf-pbusy"><span class="cf-dots"><i></i><i></i><i></i></span>${esc(busy)}…</span>` : `<button type="button" class="cf-prw${open ? ' is-on' : ''}" data-cf-rw="${i}" title="Rewrite this part with AI">${SPARK}<span>Rewrite with AI</span></button>`}</div>
            <textarea class="cf-ptext" rows="1" data-cf-sec="${i}" aria-label="${esc(x.heading || 'Part ' + (i + 1))}"${busy ? ' disabled' : ''}>${esc(secDraft[i] ?? x.text)}</textarea>
            ${open ? `<div class="cf-rwbar"><div class="cf-rwq">${RW.map(([k, l]) => `<button type="button" data-cf-rwgo="${k}">${l}</button>`).join('')}</div><div class="cf-rwin"><input type="text" id="cf-rw-note" placeholder="Or say what to change, e.g. add a surprising stat" value="${esc(rwNote)}" maxlength="400"><button type="button" class="cf-rwsend" data-cf-rwgo="note" aria-label="Rewrite">${SPARK}</button></div></div>` : ''}
            ${err['rw' + i] ? `<div class="cf-err">${esc(err['rw' + i] === 'SIGN_IN' ? 'Sign in to rewrite with AI.' : err['rw' + i])}</div>` : ''}</div>`
        }).join('')}</div>
        ${errHtml('script')}`
    } else {
      const tabs = [['write', 'Write with AI'], ['paste', 'Paste script'], ['upload', 'Upload file']]
      let inner
      if (mode === 'write') {
        inner = `<textarea class="cf-wtext" id="cf-topic" placeholder="What's the video about? e.g. The rise and fall of Blockbuster">${esc(topic)}</textarea>
          <div class="cf-wfoot">${lengthHtml(st)}</div>
          ${errHtml('script')}
          <div class="cf-wgo"><span class="cf-hint">The Script agent writes it in parts. You can edit or rewrite any part after.</span><button type="button" class="cf-btn is-primary" data-cf-write>${SPARK}Write the script</button></div>`
      } else if (mode === 'paste') {
        inner = `${fileName ? `<div class="cf-wfile"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/></svg><span>From <b>${esc(fileName)}</b>. Check it, then continue.</span><button type="button" class="cf-link" data-cf-unfile>Remove</button></div>` : ''}
          <textarea class="cf-wtext is-tall" id="cf-paste" placeholder="Paste your narration. Blank lines split it into parts.">${esc(paste)}</textarea>
          ${errHtml('script')}
          <div class="cf-wgo"><span class="cf-hint" id="cf-paste-count">${words(paste).toLocaleString('en-US')} words · about ${Math.max(1, Math.round(words(paste) / 150))} min</span><button type="button" class="cf-btn is-primary" data-cf-paste${words(paste) ? '' : ' disabled'}>Use this script →</button></div>`
      } else {
        inner = `<label class="cf-drop${fileBusy ? ' is-busy' : ''}" id="cf-drop"><input type="file" id="cf-file" accept=".pdf,.txt,.md,.markdown,.rtf,application/pdf,text/plain,text/markdown" hidden>
            <span class="cf-drop-ico">${fileBusy ? '<span class="cf-dots"><i></i><i></i><i></i></span>' : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg>'}</span>
            <b>${fileBusy ? 'Reading the file…' : 'Drop your script here, or click to choose'}</b>
            <small>PDF, TXT or Markdown, up to 20 MB. Blank lines split it into parts.</small></label>
          ${errHtml('script')}`
      }
      main = `<div class="cf-wbox"><div class="cf-seg cf-wtabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" aria-selected="${mode === k}" class="${mode === k ? 'is-on' : ''}" data-cf-mode="${k}">${l}</button>`).join('')}</div>${inner}</div>`
    }
    return `<h2 class="cf-sec">${sc ? 'Your script' : 'Write the script'}</h2><p class="cf-sech">${sc ? 'Read it through, edit any line or rewrite a part with AI, then go to Video settings.' : 'Length, scene count and cost are worked out from the script, so it comes first.'}${voice ? ` Narrator: ${esc(voice.name)}.` : ''}</p>
      ${main}`
  }

  /** Plain text from an uploaded script: PDFs go through pdf.js (loaded on first use), the rest are read as text. */
  let pdfLib = null
  const loadPdfJs = () => pdfLib || (pdfLib = new Promise((resolve, reject) => {
    if (window.pdfjsLib) return resolve(window.pdfjsLib)
    const s = document.createElement('script')
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js'
    s.onload = () => {
      const lib = window.pdfjsLib
      if (!lib) return reject(new Error('The PDF reader did not load.'))
      lib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'
      resolve(lib)
    }
    s.onerror = () => { pdfLib = null; reject(new Error('The PDF reader did not load. Check your connection.')) }
    document.head.appendChild(s)
  }))
  async function fileText(file) {
    if (file.size > 20 * 1024 * 1024) throw new Error('That file is over 20 MB.')
    const isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf'
    if (!isPdf) {
      let text = await file.text()
      if (/\.rtf$/i.test(file.name)) text = text.replace(/\\par[d]?/g, '\n').replace(/\{\\[^{}]*\}|\\[a-z]+-?\d* ?|[{}]/gi, '')
      return text
    }
    const lib = await loadPdfJs()
    const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise
    const pages = []
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n)
      const tc = await page.getTextContent()
      // Rebuild lines from the text runs: a new line when the run says so or the baseline moves,
      // and a blank line (a new part) when the gap is bigger than a normal line.
      let out = ''
      let lastY = null
      let lastH = 12
      for (const it of tc.items) {
        const y = it.transform ? it.transform[5] : null
        if (lastY != null && y != null && Math.abs(y - lastY) > 1) {
          const want = Math.abs(y - lastY) > lastH * 1.8 ? '\n\n' : '\n'
          // pdf.js may already have ended the line (hasEOL); only add what is missing.
          if (!out.endsWith(want)) out += out.endsWith('\n') ? '\n' : want
        }
        out += it.str
        if (it.hasEOL && !out.endsWith('\n')) out += '\n'
        if (y != null) lastY = y
        if (it.height) lastH = it.height
      }
      pages.push(out)
    }
    return pages.join('\n\n')
  }
  /** Tidy text from a file: drop page numbers, join lines broken mid-sentence, keep blank lines as part breaks. */
  const tidyScript = (raw) => String(raw || '')
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((para) => para.split('\n').map((l) => l.trim()).filter((l) => l && !/^(page\s*)?\d{1,4}(\s*(of|\/)\s*\d{1,4})?$/i.test(l)).join(' ').replace(/\s{2,}/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n')
  async function takeFile(file) {
    if (!file || fileBusy) return
    fileBusy = true
    err.script = ''
    render()
    try {
      const text = tidyScript(await fileText(file))
      if (words(text) < 20) throw new Error(/\.pdf$/i.test(file.name) ? 'No text found in that PDF. If it is a scan, paste the script instead.' : 'That file has almost no text in it.')
      paste = text
      fileName = file.name
      mode = 'paste'
    } catch (e) {
      err.script = e?.message || 'Could not read that file.'
    }
    fileBusy = false
    render()
  }
  async function rewritePart(i, how, noteGiven = '') {
    if (rwBusy[i]) return
    flushSecs()
    const note = how === 'note' ? (noteGiven || root.querySelector('#cf-rw-note')?.value || rwNote).trim() : ''
    if (how === 'note' && !note) { root.querySelector('#cf-rw-note')?.focus(); return }
    rwBusy[i] = noteGiven ? 'Fixing for retention' : ({ redo: 'Rewriting', shorter: 'Making it shorter', longer: 'Making it longer', punchier: 'Making it punchier', note: 'Rewriting' }[how] || 'Rewriting')
    err['rw' + i] = ''
    rwOpen = -1
    rwNote = ''
    render()
    const out = await call('fvStudioRewriteSection', i, how === 'note' ? 'redo' : how, note)
    delete rwBusy[i]
    err['rw' + i] = typeof out === 'string' ? out : ''
    if (err['rw' + i] === 'SIGN_IN') { try { window.vidsoOpenSignup?.() } catch (_) {} }
    render()
  }

  const VC_HUES = [44, 28, 12, 352, 330, 300, 272, 248, 218, 196, 172, 36]
  const voiceHueOf = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return VC_HUES[h % VC_HUES.length] }
  const capWord = (s) => String(s || '').replace(/^./, (c) => c.toUpperCase())
  const voiceTags = (x) => [x.gender, x.accent].filter(Boolean).map(capWord).join(' · ')
  function voiceCard(x, on, pick) {
    const name = x.name || String(x.label || '').split(' · ')[0] || 'Voice'
    const tags = voiceTags(x) || x.desc || ''
    const play = x.preview ? `<button type="button" class="cf-vplay${playing === x.preview ? ' is-playing' : ''}" data-cf-play="${esc(x.preview)}" aria-label="Play ${esc(name)}">${playing === x.preview ? '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>' : '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l12.5-7.5z"/></svg>'}</button>` : ''
    const body = `<span class="cf-vorb" style="--h:${voiceHueOf(x.id + name)}" aria-hidden="true"></span><span class="cf-vtxt"><b>${esc(name)}</b><small>${esc(tags)}</small></span>`
    return `<div class="cf-vcard${on ? ' is-on' : ''}">${pick ? `<button type="button" class="cf-vpick" data-cf-voice="${esc(x.id)}" aria-pressed="${on}" title="${esc(x.desc || name)}">${body}</button>` : `<div class="cf-vpick">${body}</div>`}${play}</div>`
  }
  /** What this video costs and what is left, from the same estimate that is checked before it starts. */
  const costNow = () => { const c = call('fvStudioCost'); return c && typeof c === 'object' ? c : { cost: 0, left: null } }
  const num = (n) => Number(n || 0).toLocaleString('en-US')
  /** The cost before anything is spent (Vidrush's quote box): dotted rows and a clear go / no-go. */
  function costHtml() {
    const { cost, left } = costNow()
    if (!cost) return ''
    const ok = left == null || left >= cost
    return `<section class="cf-blk cw-costblk"><div class="cf-blk-h"><b>Cost</b></div>
      <div class="cw-kv"><span>This video</span><i></i><b>${num(cost)} credits</b>${left != null ? `<span>You have</span><i></i><b>${num(left)} credits</b><span>Left after</span><i></i><b>${num(Math.max(0, left - cost))} credits</b>` : ''}</div>
      <div class="cw-go"><em class="${ok ? 'is-ok' : 'is-no'}">${ok ? 'Good to go' : 'Not enough credits'}</em><span>Nothing is spent until you press Make video.</span></div></section>`
  }

  function settingsView(st, proj) {
    const sc = st?.script
    if (!sc) return `<h2 class="cf-sec">Video settings</h2><p class="cf-sech">Write or paste the script first.</p><div class="cf-row"><button type="button" class="cf-btn is-primary" data-cf-go="script">Go to the script</button></div>`
    const v = st?.visual || {}
    const secs = Math.round((Number(sc.words || 0) / 150) * 60) || durationSeconds(st?.durationId)
    const plan = (() => { try { return videoPlan({ seconds: secs, pace: v.pace || 'normal', mode: v.mode || 'cheapest', text: sc.sections.map((x) => x.text).join(' ') }) } catch (_) { return null } })()
    const style = visualStyleById(v.style) || VISUAL_STYLES[0]
    const looks = call('fvCaptionLooks') || []
    // Title options come back as { title, ... } objects; show their text.
    const opts = [...new Set([sc.title, ...(sc.options || []).map((o) => (typeof o === 'string' ? o : o?.title || ''))].map((t) => String(t || '').trim()).filter(Boolean))]
    const groups = [...new Set(VISUAL_STYLES.map((x) => x.group))]
    const voices = st?.voices || []
    const voice = voices.find((x) => x.id === st?.voiceId) || null
    const seg = (list, attr, cur) => `<div class="cf-seg">${list.map(([id, label]) => `<button type="button" class="${id === cur ? 'is-on' : ''}" ${attr}="${esc(id)}">${esc(label)}</button>`).join('')}</div>`
    return `<h2 class="cf-sec">Video settings</h2><p class="cf-sech">${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')} long · ${Number(sc.words || 0).toLocaleString('en-US')} words. Nothing is made until you press Generate video.</p>
      <div class="cf-stack">
        <section class="cf-blk">
          <div class="cf-blk-h"><b>Title</b></div><p class="cf-blk-d">The video's name on YouTube. These were written from your script; pick one, you can change it later.</p>
          <div class="cf-rows">${opts.map((x) => `<button type="button" class="cf-row2${x === sc.title ? ' is-on' : ''}" data-cf-title="${esc(x)}"><i class="cf-radio" aria-hidden="true"></i><span>${esc(x)}</span></button>`).join('')}</div>
        </section>
        <section class="cf-blk cf-only-stock">
          <div class="cf-blk-h"><b>Footage</b><span>Real stock clips</span></div><p class="cf-blk-d">A real clip is found for each line of your script. Once they're in, you can swap any clip for another one before the video is rendered.</p>
        </section>
        <section class="cf-blk cf-only-ai">
          <div class="cf-blk-h"><b>Look</b><span>${esc(style.name)} · ${esc(style.group)}</span><button type="button" class="cf-link" data-cf-styles>${showStyles ? 'Done' : 'Change style'}</button></div><p class="cf-blk-d">The art style every scene is drawn in.</p>
          ${showStyles
            ? `<div class="cf-seg cf-seg-wrap"><button type="button" class="${styleGroup ? '' : 'is-on'}" data-cf-sgroup="">All</button>${groups.map((g) => `<button type="button" class="${styleGroup === g ? 'is-on' : ''}" data-cf-sgroup="${esc(g)}">${esc(g)}</button>`).join('')}</div>
              <div class="cf-sgrid">${VISUAL_STYLES.filter((x) => !styleGroup || x.group === styleGroup).map((x) => `<button type="button" class="cf-scard${x.id === style.id ? ' is-on' : ''}" data-cf-style="${esc(x.id)}"><img src="${esc(styleSample(x.id))}" alt="" loading="lazy"><span>${esc(x.name)}</span></button>`).join('')}</div>`
            : `<button type="button" class="cf-lookrow" data-cf-styles><img src="${esc(styleSample(style.id))}" alt=""><span><b>${esc(style.name)}</b><small>Every scene is drawn in this style. ${VISUAL_STYLES.length} to choose from.</small></span></button>`}
        </section>
        <section class="cf-blk">
          <div class="cf-blk-h"><b>Voice</b><span>${esc(voice ? voiceTags(voice) || 'Narrator' : (voices.length ? 'Pick a narrator' : 'Voices load once you sign in'))}</span>${voices.length ? `<button type="button" class="cf-link" data-cf-voices>${showVoices ? 'Done' : 'Change voice'}</button>` : ''}</div><p class="cf-blk-d">The narrator who reads your script out loud. Press play to hear a voice.</p>
          ${showVoices
            ? `<div class="cf-vgrid">${voices.map((x) => voiceCard(x, x.id === st?.voiceId, true)).join('')}</div>`
            : voice ? `<div class="cf-vgrid is-one">${voiceCard(voice, true, false)}</div>` : voices.length ? '<button type="button" class="cf-lookrow" data-cf-voices><span><b>Choose a narrator</b><small>Press play on any voice to hear it first.</small></span></button>' : ''}
        </section>
        <section class="cf-blk cf-only-ai">
          <div class="cf-blk-h"><b>Animation</b></div><p class="cf-blk-d">How many scenes move instead of staying still. Moving scenes cost more credits and take longer to make.</p>
          <div class="cf-opts3">${VISUAL_MODES.map((m) => `<button type="button" class="cf-opt${(v.mode || 'cheapest') === m.id ? ' is-on' : ''}" data-cf-vmode="${esc(m.id)}"><b>${esc(m.name)}</b><span>${esc(m.note)}</span></button>`).join('')}</div>
        </section>
        <section class="cf-blk cf-only-ai">
          <div class="cf-blk-h"><b>Scene pace</b></div><p class="cf-blk-d">How long each picture stays on screen before cutting to the next. Faster pace means more scenes.</p>
          <div class="cf-opts3 is-2">${SCENE_PACES.map((x) => `<button type="button" class="cf-opt${(v.pace || 'normal') === x.id ? ' is-on' : ''}" data-cf-pace="${esc(x.id)}"><b>${esc(x.name)}</b><span>A new scene every ${x.seconds}s</span></button>`).join('')}</div>
        </section>
        <section class="cf-blk">
          <div class="cf-blk-h"><b>Frame</b></div><p class="cf-blk-d">The shape of the video, set by where people will watch it.</p>
          <div class="cf-opts3 is-2">${[['16:9', 'Wide · 16:9', 'YouTube videos, fills a computer or TV screen'], ['9:16', 'Tall · 9:16', 'Shorts, fills a phone screen']].map(([id, name, note]) => `<button type="button" class="cf-opt cf-frame${(st?.aspect || '16:9') === id ? ' is-on' : ''}" data-cf-aspect="${id}"><i class="cf-fshape${id === '9:16' ? ' is-tall' : ''}" aria-hidden="true"></i><span class="cf-ftxt"><b>${name}</b><span>${note}</span></span></button>`).join('')}</div>
        </section>
        <section class="cf-blk">
          <div class="cf-blk-h"><b>Captions</b></div><p class="cf-blk-d">The words shown on screen as the narrator speaks. The coloured word is the one being said.</p>
          <div class="cf-caps">${(Array.isArray(looks) ? looks : []).map((l) => `<button type="button" class="cf-cap${st?.captionLook === l.id ? ' is-on' : ''}" data-cf-cap="${esc(l.id)}"><span class="cf-cap-demo" style="font-family:'${esc(l.font)}',Inter,sans-serif;color:${esc(l.base || '#fff')};${l.stroke ? '-webkit-text-stroke:1px #000;paint-order:stroke fill;' : ''}${l.shadow ? 'text-shadow:0 2px 6px rgba(0,0,0,.8);' : ''}"><span>${l.upper ? 'THE' : 'the'} <em style="color:${esc(l.hl || l.color || '#fff')}">${l.upper ? 'REAL' : 'real'}</em> ${l.upper ? 'STORY' : 'story'}</span></span><span class="cf-cap-n">${esc(l.name)}</span></button>`).join('')}</div>
        </section>
        <section class="cf-blk cf-only-ai">
          <div class="cf-blk-h"><b>What gets made</b>${plan ? `<span>${plan.count} scenes · ${plan.animated} animated · about ${esc(makeTimeLabel(plan.minutes).replace('about ', ''))} to make</span>` : '<span>Worked out once the script is in.</span>'}</div><p class="cf-blk-d">One bar per scene, in order. Red bars are the scenes that move.</p>
          ${plan ? `<div class="cf-shape" aria-hidden="true">${plan.scenes.slice(0, 80).map((x) => `<i class="${x.animate ? 'is-anim' : ''}"></i>`).join('')}</div>` : ''}
        </section>
        ${costHtml()}
        ${errHtml('generate')}
      </div>`
  }


  /** The clips on the timeline, each with a way to swap it for another one. */
  function shotsHtml() {
    const all = call('fvStockShots')
    const shots = Array.isArray(all) ? all : []
    if (!shots.length) return ''
    const list = shotsAll ? shots : shots.slice(0, 12)
    const pic = (c, cls = '') => c.preview ? `<img class="${cls}" src="${esc(c.preview)}" alt="" loading="lazy">` : `<video class="${cls}" src="${esc(c.url)}#t=0.5" muted playsinline preload="metadata"></video>`
    const src = { stock: 'Stock library', youtube: 'YouTube', ai: 'AI picture' }
    return `<div class="cf-shots"><div class="cf-shots-h"><b>${shots.length} shots</b><span>${shots.filter((x) => x.source === 'ai').length ? shots.filter((x) => x.source === 'ai').length + ' are AI pictures' : 'All real footage'}</span></div>
      ${list.map((x) => `<div class="cf-shot${shotPick === x.i ? ' is-on' : ''}"><time>${clock(x.start)}</time>${pic(x, 'cf-shot-pic')}<span class="cf-shot-t"><b>${esc(x.query || 'Clip ' + (x.i + 1))}</b><small>${esc(src[x.source] || 'Stock library')}${x.by ? ' · ' + esc(x.by) : ''} · ${Math.max(1, Math.round(x.end - x.start))}s</small></span><button type="button" class="cf-link" data-cf-shot="${x.i}">${shotPick === x.i ? 'Close' : 'Replace'}</button>
        ${shotPick === x.i ? `<form class="cf-shot-find" data-cf-shotfind><label class="sr-only" for="cf-shot-q">Search for another clip</label><input id="cf-shot-q" class="cf-input" placeholder="Search for another clip, e.g. container ship at sea" value="${esc(shotQ)}" autocomplete="off"><button type="submit" class="cf-btn"${shotBusy ? ' disabled' : ''}>${shotBusy ? 'Searching…' : 'Search'}</button></form>
          ${shotErr ? `<div class="cf-err" style="grid-column:1/-1">${esc(shotErr)}</div>` : ''}
          ${shotFound ? (shotFound.length ? `<div class="cf-shot-res">${shotFound.map((c, k) => `<button type="button" data-cf-shotuse="${k}" title="Use this clip">${pic(c)}</button>`).join('')}</div>` : '<div class="cf-hint" style="grid-column:1/-1">No clips found. Try a simpler word.</div>') : ''}` : ''}</div>`).join('')}
      ${shots.length > list.length ? `<button type="button" class="cf-link" data-cf-shotsall>Show all ${shots.length} shots</button>` : ''}</div>`
  }

  let scenePick = -1 // the scene shown in the big preview (-1 = the newest one)
  function runView(st, proj) {
    const pl = pipeline(st, proj)
    const now = pl.rows.find((r) => r.state === 'working' || r.state === 'turn' || r.state === 'stuck') || pl.rows.find((r) => r.state !== 'done') || pl.rows[pl.rows.length - 1]
    const mins = st?.startedAt ? Math.max(0, Math.round((Date.now() - st.startedAt) / 60000)) : 0
    const style = visualStyleById(st?.visual?.style)
    const voice = (st?.voices || []).find((v) => v.id === st?.voiceId)
    const p = profiles().find((x) => x.id === activeId())
    // Scenes with their times once the timeline exists; before that, the pictures as they are drawn.
    const scenes = proj?.scenes?.length ? proj.scenes.filter((x) => x.image).map((x) => ({ image: x.image, start: x.start, text: x.text || '' })) : (st?.scenes?.images || []).map((u) => ({ image: u, start: null, text: '' }))
    const at = scenes.length ? (scenePick >= 0 && scenePick < scenes.length ? scenePick : scenes.length - 1) : -1
    const cur = at >= 0 ? scenes[at] : null
    const stuck = st?.crew?.editor?.state === 'stuck' && (st?.media?.voiceover || st?.hasMedia)
    const statusLine = st?.renderUrl ? 'Ready to download or upload.' : stuck ? (st.crew.editor.text || 'Something went wrong while rendering.') : pl.turn ? (stock() ? 'Check the footage, then render.' : 'Check the scenes, then render the final cut.') : (now.text || 'Working…')
    const view = st?.renderUrl
      ? `<video class="cw-video" controls playsinline preload="metadata" src="${esc(st.renderUrl)}"></video>`
      : cur
        ? `<img src="${esc(cur.image)}" alt="Scene ${at + 1}"><span class="cw-tc">Scene ${at + 1} of ${scenes.length}${cur.start != null ? ' · ' + clock(cur.start) : ''}</span>`
        : `<div class="cw-wait"><span class="cf-dots"><i></i><i></i><i></i></span><p>${esc(now.name)}: scenes show up here as they are drawn.</p></div>`
    let acts = ''
    if (st?.renderUrl) acts = `<a class="cf-btn is-primary" href="${esc(st.renderUrl)}" download target="_blank" rel="noopener">Download video</a><button type="button" class="cf-btn" data-cf-editor="captions">Edit this video</button>${st?.publish?.description ? '' : '<button type="button" class="cf-btn" data-cf-publish>Write the description</button>'}`
    else if (stuck) acts = '<button type="button" class="cf-btn is-primary" data-cf-retry>Try again</button><button type="button" class="cf-btn" data-cf-editor="scenes">Open the editor</button>'
    else if (pl.turn) acts = `<button type="button" class="cf-btn is-primary" data-cf-render>Render the video</button>${stock() ? '' : '<button type="button" class="cf-btn" data-cf-editor="scenes">Open the editor</button>'}`
    const tick = (r) => r.state === 'done' ? '<i class="is-done">✓</i>' : r.state === 'working' ? '<i class="is-work"></i>' : r.state === 'turn' || r.state === 'stuck' ? '<i class="is-turn">!</i>' : '<i></i>'
    return `<div class="cw">
      <div class="cw-stage">
        <div class="cw-view${st?.renderUrl ? ' is-video' : ''}">${view}</div>
        <aside class="cw-insp">
          <section class="cw-box">
            <h3>${st?.renderUrl ? 'Done' : stuck ? 'Needs you' : pl.turn ? 'Your turn' : 'Making it'}<span>${st?.renderUrl ? '' : mins ? mins + ' min so far' : 'just started'}</span></h3>
            <p class="cw-now"><b>${pl.percent}%</b>${esc(statusLine)}</p>
            <div class="cw-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pl.percent}" aria-label="Video progress"><i style="width:${pl.percent}%"></i></div>
            <ol class="cw-steps">${pl.rows.map((r) => `<li class="${r === now ? 'is-now' : ''}" data-state="${esc(r.state)}">${tick(r)}<span>${esc(r.name)}</span></li>`).join('')}</ol>
            ${acts ? `<div class="cw-acts">${acts}</div>` : ''}${errHtml(st?.renderUrl ? 'publish' : pl.turn || stuck ? 'render' : 'generate')}
          </section>
          <section class="cw-box">
            <h3>This video</h3>
            <div class="cw-kv">${p ? `<span>Channel</span><i></i><b>${esc(p.name)}</b>` : ''}${stock() ? '' : style ? `<span>Look</span><i></i><b>${esc(style.name)}</b>` : ''}${voice ? `<span>Narrator</span><i></i><b>${esc(voice.name)}</b>` : ''}<span>Scenes</span><i></i><b>${scenes.length || '–'}</b></div>
            <button type="button" class="cf-link" data-cf-new>Start a new video</button>
          </section>
        </aside>
      </div>
      ${pl.turn && stock() && !st?.renderUrl ? shotsHtml() : ''}
      <div class="cw-tl">
        <div class="cw-track"><span>Scenes</span>${scenes.length ? `<div class="cw-scenes">${scenes.slice(0, 80).map((x, i) => `<button type="button" class="${i === at ? 'is-on' : ''}" data-cw-scene="${i}" title="Scene ${i + 1}${x.text ? ': ' + esc(x.text).slice(0, 120) : ''}"><img src="${esc(x.image)}" alt="" loading="lazy"></button>`).join('')}</div>` : '<div class="cw-empty">Not drawn yet</div>'}</div>
        <div class="cw-track"><span>Voice</span>${st?.media?.voiceover ? `<div class="cw-voice">${audioPlayerHtml(st.media.voiceover)}</div>` : '<div class="cw-empty">Not recorded yet</div>'}</div>
      </div>
    </div>`
  }

  function render() {
    const st = state()
    const proj = project()
    const v = viewNow(st)
    page.classList.toggle('is-stock', stock())
    const act = document.activeElement
    const focusId = act && root.contains(act) ? (act.id || (act.dataset.cfSec != null ? 'sec:' + act.dataset.cfSec : '')) : ''
    const sel = focusId && 'selectionStart' in act ? [act.selectionStart, act.selectionEnd] : null
    const body = v === 'brand' ? brandView(st) : v === 'script' ? scriptView(st) : v === 'settings' ? settingsView(st, proj) : runView(st, proj)
    const bgImg = () => { const im = root.querySelector('.cf-bg img'); if (im) { const src = im.getAttribute('src'); trimBars(im, src); if (im.complete && im.naturalWidth) bgSeen.add(src); else im.addEventListener('load', () => bgSeen.add(src), { once: true }) } }
    root.innerHTML = `<div class="cf cf-shell"><div class="cf-mainc">${headHtml(st, v)}${body}</div>${stepper(v, st)}</div>`
    bgImg()
    if (focusId) {
      const el = focusId.startsWith('sec:') ? root.querySelector(`[data-cf-sec="${focusId.slice(4)}"]`) : root.querySelector('#' + focusId)
      if (el) { el.focus(); if (sel) try { el.setSelectionRange(sel[0], sel[1]) } catch (_) {} }
    }
    bind(v)
  }

  async function run(key, fn) {
    err[key] = ''
    render()
    const out = await fn()
    err[key] = typeof out === 'string' ? out : ''
    if (err[key] === 'SIGN_IN') { try { window.vidsoOpenSignup?.() } catch (_) {} }
    render()
    return !err[key]
  }
  const openEditor = (tab) => { try { window.switchPanel('edit', document.getElementById('nav-edit')) } catch (_) {} ; try { window.videoEditor?.open(tab) } catch (_) {} }

  function bind(v) {
    root.querySelector('[data-cf-back]')?.addEventListener('click', () => {
      const id = activeId()
      if (!id || !profiles().some((x) => x.id === id)) return call('fvOpenHome')
      try { window.switchPanel?.('brand', null) } catch (_) {}
      try { window.brandStudio?.openChannel?.(id) } catch (_) {}
    })
    root.querySelectorAll('[data-cw-scene]').forEach((b) => b.addEventListener('click', () => { scenePick = Number(b.dataset.cwScene); render() }))
    const $ = (q) => root.querySelector(q)
    const on = (q, fn) => root.querySelectorAll(q).forEach((b) => b.addEventListener('click', () => fn(b)))
    on('[data-cf-go]', (b) => go(b.dataset.cfGo))
    on('[data-cf-brand]', (b) => { try { window.agentsChat?.profiles?.use(b.dataset.cfBrand) } catch (_) {} ; go('script') })
    on('[data-cf-newbrand]', () => { try { window.switchPanel('brand', document.getElementById('nav-brand')) } catch (_) {} })
    on('[data-cf-mode]', (b) => { mode = b.dataset.cfMode; err.script = ''; render() })
    on('[data-cf-len]', (b) => { customLen = false; call('fvPickLength', b.dataset.cfLen); render() })
    on('[data-cf-custom]', () => {
      customLen = true
      const st = state()
      if (lengthChoices().some(([id]) => id === st?.durationId)) call('fvApplyCustomDuration', Math.min(maxMins(), Math.max(3, Math.round(durationSeconds(st?.durationId) / 60))), 'min')
      render()
    })
    const range = $('#cf-len-range')
    if (range) {
      const show = () => {
        const n = Number(range.value)
        range.style.setProperty('--p', ((n - 3) / Math.max(1, Number(range.max) - 3)) * 100 + '%')
        const lab = $('#cf-len-val'); if (lab) lab.textContent = n + ' min'
      }
      range.addEventListener('input', () => { show(); call('fvApplyCustomDuration', range.value, 'min') })
      range.addEventListener('change', () => { call('fvApplyCustomDuration', range.value, 'min') })
    }
    const fileIn = $('#cf-file')
    fileIn?.addEventListener('change', () => takeFile(fileIn.files?.[0]))
    const drop = $('#cf-drop')
    if (drop) {
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('is-over') })
      drop.addEventListener('dragleave', () => drop.classList.remove('is-over'))
      drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('is-over'); takeFile(e.dataTransfer?.files?.[0]) })
    }
    on('[data-cf-unfile]', () => { fileName = ''; paste = ''; mode = 'upload'; render() })
    on('[data-cf-rw]', (b) => { const i = Number(b.dataset.cfRw); rwOpen = rwOpen === i ? -1 : i; rwNote = ''; render(); if (rwOpen === i) root.querySelector('#cf-rw-note')?.focus() })
    on('[data-cf-rwgo]', (b) => rewritePart(rwOpen, b.dataset.cfRwgo))
    on('[data-cf-rc-toggle]', (b) => { rcOpen = b.getAttribute('aria-expanded') !== 'true'; render() })
    on('[data-cf-rc-upgrade]', () => { try { window.openPaywall?.({ force: true, reason: 'upgrade' }) } catch (_) {} })
    on('[data-cf-rc-scenes]', () => openEditor('scenes'))
    on('[data-cf-rc-ai]', () => rcReview())
    on('[data-cf-rc-fix]', (b) => {
      const st = state()
      const sc = st?.script
      if (!sc) return
      const r = checkRetention({ title: sc.title, sections: sc.sections.map((x, i) => ({ heading: x.heading, text: secDraft[i] ?? x.text })), duration: st?.media?.duration || 0, scenes: project()?.scenes || null })
      const c = r.checks.find((x) => x.id === b.dataset.cfRcFix)
      if (c) rcFix(c.part, c.note)
    })
    on('[data-cf-rc-spot]', (b) => {
      const sp = rcAi?.spots?.[Number(b.dataset.cfRcSpot)]
      if (sp) rcFix(sp.part, sp.fix + (sp.quote ? ` Start from the line "${sp.quote}". Keep the rest of the part as it is.` : ''))
    })
    const note = $('#cf-rw-note')
    note?.addEventListener('input', () => { rwNote = note.value })
    note?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); rewritePart(rwOpen, 'note') } else if (e.key === 'Escape') { rwOpen = -1; render() } })
    $('#cf-topic')?.addEventListener('input', (e) => { topic = e.target.value })
    $('#cf-paste')?.addEventListener('input', (e) => {
      paste = e.target.value
      const lab = $('#cf-paste-count'); if (lab) lab.textContent = `${words(paste).toLocaleString('en-US')} words · about ${Math.max(1, Math.round(words(paste) / 150))} min`
      const btn = $('[data-cf-paste]'); if (btn) btn.disabled = !words(paste)
    })
    on('[data-cf-write]', () => run('script', () => call('fvStudioWriteScript', topic)))
    on('[data-cf-paste]', async () => { if (await run('script', () => call('fvStudioUseScript', { text: paste, title: (fileName ? fileName.replace(/\.[a-z0-9]+$/i, '') : paste.trim().split('\n')[0]).slice(0, 80) }))) { fileName = ''; go('settings') } })
    on('[data-cf-fresh]', () => { call('fvAgentsReset'); secDraft = {}; rwOpen = -1; started = false; go('script') })
    const fit = (t) => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px' }
    root.querySelectorAll('.cf-ptext').forEach((t) => { fit(t); t.addEventListener('input', () => fit(t)) })
    root.querySelectorAll('[data-cf-sec]').forEach((t) => {
      // Save as you type (after a short pause), not only on blur: a re-draw while the box
      // had focus used to skip the change event and the edit was lost.
      t.addEventListener('input', () => {
        const i = t.dataset.cfSec
        secDraft[i] = t.value
        clearTimeout(secTimers[i])
        secTimers[i] = setTimeout(() => saveSec(i), 400)
      })
      t.addEventListener('change', () => saveSec(t.dataset.cfSec))
    })
    on('[data-cf-voices]', () => { showVoices = !showVoices; if (showVoices) call('fvAgentsLoadVoices'); render() })
    on('[data-cf-voice]', (b) => { call('fvAgentsVoice', b.dataset.cfVoice); showVoices = false; render() })
    on('[data-cf-play]', (b) => {
      const src = b.dataset.cfPlay
      try { audio?.pause() } catch (_) {}
      if (playing === src) { playing = ''; return render() }
      audio = new Audio(src); playing = src
      audio.onended = () => { playing = ''; render() }
      audio.play().catch(() => { playing = ''; render() })
      render()
    })
    on('[data-cf-vmode]', (b) => { call('fvSetVisual', { mode: b.dataset.cfVmode }); render() })
    on('[data-cf-pace]', (b) => { call('fvSetVisual', { pace: b.dataset.cfPace }); render() })
    on('[data-cf-styles]', () => { showStyles = !showStyles; render() })
    on('[data-cf-sgroup]', (b) => { styleGroup = b.dataset.cfSgroup; render() })
    on('[data-cf-style]', (b) => { call('fvSetVisual', { style: b.dataset.cfStyle }); showStyles = false; render() })
    on('[data-cf-cap]', (b) => { call('fvSetCaptionLook', b.dataset.cfCap); render() })
    on('[data-cf-aspect]', (b) => { call('fvSetAspect', b.dataset.cfAspect); render() })
    on('[data-cf-title]', (b) => { call('fvStudioSetTitle', b.dataset.cfTitle); render() })
    on('[data-cf-generate]', async () => {
      flushSecs()
      started = true
      view = 'run'
      // Narration and scenes, plus the thumbnail alongside; the cut waits for the user's review.
      if (await run('generate', () => call('fvStudioMakeMedia'))) call('fvStudioThumbnail', '')
      else { started = false; view = 'settings'; render() }
    })
    on('[data-cf-render]', async () => { if (await run('render', () => call('fvStudioRender'))) setTimeout(() => call('fvPublishAgain'), 1500) })
    on('[data-cf-publish]', () => { call('fvPublishAgain'); render() })
    on('[data-cf-retry]', async () => { await run('render', () => call('fvResumeRender')) })
    on('[data-cf-editor]', (b) => openEditor(b.dataset.cfEditor))
    on('[data-cf-tool]', (b) => window.switchPanel(b.dataset.cfTool))
    root.querySelectorAll('[data-cf-shot]').forEach((b) => b.addEventListener('click', () => {
      const i = Number(b.dataset.cfShot)
      shotPick = shotPick === i ? -1 : i
      shotFound = null; shotErr = ''
      shotQ = shotPick >= 0 ? String((call('fvStockShots') || [])[i]?.query || '') : ''
      render()
      root.querySelector('#cf-shot-q')?.focus()
    }))
    root.querySelector('[data-cf-shotfind]')?.addEventListener('submit', async (e) => {
      e.preventDefault()
      shotQ = root.querySelector('#cf-shot-q')?.value.trim() || ''
      if (!shotQ || shotBusy) return
      shotBusy = true; shotErr = ''; render()
      try { shotFound = await window.fvStockSearch(shotQ) } catch (er) { shotFound = null; shotErr = /token|sign|401/i.test(er?.message || '') ? 'Sign in to search for clips.' : (er?.message || 'The search did not work. Try again.') }
      shotBusy = false; render()
    })
    root.querySelectorAll('[data-cf-shotuse]').forEach((b) => b.addEventListener('click', () => {
      const clip = shotFound?.[Number(b.dataset.cfShotuse)]
      const bad = clip ? call('fvStockReplace', shotPick, clip) : 'That clip is gone.'
      if (bad) { shotErr = bad } else { shotPick = -1; shotFound = null }
      render()
    }))
    on('[data-cf-shotsall]', () => { shotsAll = true; render() })
    on('[data-cf-new]', () => { if (!state()?.script || confirm('Start a new video? A finished one stays in your Library.')) { call('fvAgentsReset'); secDraft = {}; topic = ''; paste = ''; started = false; view = ''; go(profiles().length > 1 ? 'brand' : 'script') } })
    if (v === 'script' || v === 'settings') call('fvAgentsLoadVoices')
  }

  let queued = 0
  const onChange = () => {
    if (queued) return
    queued = setTimeout(() => {
      queued = 0
      // Don't redraw under the user's typing on the script and settings pages.
      const typing = root.contains(document.activeElement) && /TEXTAREA|INPUT/.test(document.activeElement.tagName)
      if (!typing && root.isConnected && root.closest('.panel')?.classList.contains('active')) render()
    }, 150)
  }
  window.addEventListener('vidso:agents', onChange)
  window.addEventListener('vidso:channel-banner', onChange)
  // ── Otto's panel ──
  const SUGGEST = {
    brand: ['Set up a new channel', 'What should I make first?'],
    script: ['Make the hook shorter', 'Make it more story-driven', 'Cut it to 5 minutes'],
    settings: ['Use a deeper voice', 'Pick the best style for this topic', 'Bigger, bolder captions'],
    run: ['Make a new thumbnail', 'Change the captions', 'Give me five more titles'],
  }
  const SUGGEST_STOCK = { ...SUGGEST, settings: ['Use a deeper voice', 'Bigger, bolder captions'] }
  let ottoSending = false
  function drawOtto() {
    const a = window.agentsChat?.otto
    const box = otto.querySelector('#ow-in')
    const typed = box ? box.value : ''
    const had = document.activeElement === box
    const list = a?.feed?.(16) || []
    const busy = ottoSending ? (a?.busy?.() || 'Working on it…') : ''
    const v = viewNow(state())
    const st = state()
    const making = !!(st?.running && !st?.renderUrl)
    const pl = making ? pipeline(st, project()) : null
    const nowRow = pl ? (pl.rows.find((r) => r.state === 'working' || r.state === 'turn' || r.state === 'stuck') || pl.rows.find((r) => r.state !== 'done')) : null
    // While a video is being made its progress is ONE card that updates, not a message per step.
    const statusCard = pl && nowRow ? `<div class="ow-status"><b><i class="ow-spin"></i>${esc(nowRow.name)}<span>${pl.percent}%</span></b><small>${esc(nowRow.text || 'Working…')}</small><div class="ow-pbar"><i style="width:${pl.percent}%"></i></div><div class="ow-steps">${pl.rows.map((r) => `<span class="${r.state === 'done' ? 'is-done' : r === nowRow ? 'is-now' : ''}">${esc(r.name)}</span>`).join('')}</div></div>` : ''
    const voice = (st?.voices || []).find((x) => x.id === st?.voiceId)
    const foot = [st?.script?.words ? Math.max(1, Math.round(st.script.words / 150)) + ' min' : '', st?.aspect || '16:9', voice?.name || ''].filter(Boolean).join(' · ')
    otto.innerHTML = `<div class="ow-head"><span class="ow-ava">${botSvg('manager')}</span><b>Manager</b><span class="ow-sub">your video team</span><button type="button" class="ow-open" data-ow-full>Full chat</button></div>
      <div class="ow-feed">${list.length ? list.map((m) => m.me ? `<div class="ow-me">${esc(m.text)}</div>` : `<div class="ow-msg${m.stuck ? ' is-stuck' : ''}"><b><span class="ow-ava">${botSvg(m.agent || 'manager')}</span>${esc(m.who)}</b>${esc(m.text)}</div>`).join('') : `<div class="ow-msg"><b><span class="ow-ava">${botSvg('manager')}</span>Manager</b>Tell me what to make or what to change, and I'll do it. You can also go through the steps on the right yourself.</div>`}${busy && !statusCard ? `<div class="ow-msg is-busy">${esc(busy)}</div>` : ''}${statusCard}</div>
      <div class="ow-sug">${((stock() ? SUGGEST_STOCK : SUGGEST)[v] || []).map((t) => `<button type="button" data-ow-say="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      <form class="ow-comp" data-ow-form><label class="sr-only" for="ow-in">Message the Manager</label><input id="ow-in" placeholder="Tell the Manager what to change…" autocomplete="off"${ottoSending ? ' disabled' : ''}><div class="ow-compf"><small>${esc(foot)}</small><button type="submit" aria-label="Send"${ottoSending ? ' disabled' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button></div></form>`
    const feed = otto.querySelector('.ow-feed'); feed.scrollTop = feed.scrollHeight
    const now = otto.querySelector('#ow-in')
    if (now) { now.value = typed; if (had) now.focus() }
  }
  async function ottoSay(text) {
    const t = String(text || '').trim()
    if (!t || ottoSending) return
    ottoSending = true
    const box = otto.querySelector('#ow-in'); if (box) box.value = ''
    drawOtto()
    try { await window.agentsChat?.otto?.ask?.(t) } catch (_) {}
    ottoSending = false
    drawOtto()
    render()
  }
  otto.addEventListener('submit', (e) => { e.preventDefault(); ottoSay(otto.querySelector('#ow-in')?.value) })
  otto.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ow-say]')
    if (b) return ottoSay(b.dataset.owSay)
    if (e.target.closest('[data-ow-full]')) { try { window.switchPanel('agents', document.getElementById('nav-agents')) } catch (_) {} }
  })
  let ottoQueued = 0
  window.addEventListener('vidso:otto', () => {
    if (ottoQueued || !page.closest('.panel')?.classList.contains('active')) return
    ottoQueued = requestAnimationFrame(() => { ottoQueued = 0; drawOtto() })
  })
  try { const panel = page.closest('.panel'); if (panel) new MutationObserver(() => { if (panel.classList.contains('active')) drawOtto() }).observe(panel, { attributes: true, attributeFilter: ['class'] }) } catch (_) {}
  drawOtto()
  render()
  /** Open a step directly, e.g. the Script step with its retention check open (from the Agents chat). */
  const openStep = (v, { retention = false } = {}) => { if (retention) rcOpen = true; go(v) }
  /** Start on the script for a fresh video (a video still being made is left alone and shown instead). */
  const newVideo = () => {
    const st = state()
    if (st?.running && !st?.renderUrl) { view = ''; return render() }
    call('fvAgentsReset'); secDraft = {}; topic = ''; paste = ''; started = false; view = ''
    go('script')
  }
  return { render, openStep, newVideo }
}
