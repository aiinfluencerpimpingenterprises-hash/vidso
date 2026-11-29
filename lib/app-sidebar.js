/**
 * The app's left sidebar, laid out like vidIQ's: one inset panel the full
 * height of the window with the logo and the collapse button on top, then
 * New video and the main sections, Upgrade, the AI-apps connector, More
 * tools, the chats under "Recents", and the account at the bottom. It shows
 * on every page and collapses to an icon rail (⌘B). Phones keep the top bar
 * and its menu drawer instead.
 */
import { panelArchived } from './app-chrome.js'
import { resolveUserPlan } from './whop-map.js'
import { withCompedPlan } from './comped.js'
import { planDisplayName } from './entitlements.js'

const S = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`
// One icon family (Lucide style, like vidIQ's), all on the same 24px grid and 2px stroke.
const ICONS = {
  newvid: S('<path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.4 2.6a1.9 1.9 0 0 1 3 3l-9 9a2 2 0 0 1-.9.5l-2.9.8a.5.5 0 0 1-.6-.6l.8-2.9a2 2 0 0 1 .5-.9z"/>'),
  agents: S('<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z"/>'),
  manual: S('<path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3z"/><path d="m6.2 5.3 3.1 3.9M12.4 3.4l3.1 4"/><path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  edit: S('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 12h18M3 7.5h4M3 16.5h4M17 7.5h4M17 16.5h4"/>'),
  brand: S('<rect x="2" y="7" width="20" height="15" rx="2"/><path d="m17 2-5 5-5-5"/>'),
  files: S('<path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/>'),
  research: S('<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>'),
  upgrade: S('<path d="M4.5 16.5c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.7-.8.7-2.1-.1-2.9a2.2 2.2 0 0 0-2.9-.1z"/><path d="m12 15-3-3a22 22 0 0 1 2-4A12.9 12.9 0 0 1 22 2c0 2.7-.8 7.5-6 11a22.4 22.4 0 0 1-4 2z"/><path d="M9 12H4s.6-3 2-4c1.6-1.1 5 0 5 0M12 15v5s3-.6 4-2c1.1-1.6 0-5 0-5"/>'),
  side: S('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/>'),
  home: S('<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>'),
  visuals: S('<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 16l5-4 4 3 3-2 6 4"/>'),
  stock: S('<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9l5 3-5 3z"/>'),
  analyze: S('<path d="M4 19V11M10 19V5M16 19v-6M21 19H3"/>'),
  videos: S('<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 9h18M8 4v5M16 4v5"/>'),
  plus: S('<path d="M12 5v14M5 12h14"/>'),
  chev: S('<path d="m9 18 6-6-6-6"/>'),
  bubble: S('<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z"/>'),
  gear: S('<path d="M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.3a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.7.7l-.2.4a2 2 0 0 0 .7 2.7l.2.1a2 2 0 0 1 1 1.7v.5a2 2 0 0 1-1 1.8l-.2.1a2 2 0 0 0-.7 2.7l.2.4a2 2 0 0 0 2.7.7l.2-.1a2 2 0 0 1 2 0l.4.3a2 2 0 0 1 1 1.7v.2a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.3a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.7-.7l.2-.4a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.8v-.5a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.7l-.2-.4a2 2 0 0 0-2.7-.7l-.2.1a2 2 0 0 1-2 0l-.4-.3a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>'),
}
/** Claude and ChatGPT marks for the "AI apps" pill (simple, monochrome). */
const CLAUDE = '<i class="as-app" style="background:#d97757"><svg viewBox="0 0 24 24" fill="#fff"><path d="M12 2.5l1.6 6.2 6.2-2.3-4.4 4.9 5.1 3.9-6.4.2.9 6.4L12 16.4l-3 5.3.9-6.4-6.4-.2 5.1-3.9-4.4-4.9 6.2 2.3z"/></svg></i>'
const OPENAI = '<i class="as-app" style="background:#fff"><svg viewBox="0 0 24 24" fill="none" stroke="#111" stroke-width="1.8"><circle cx="12" cy="12" r="6.5"/><path d="M12 5.5v13M6.4 8.8l11.2 6.4M6.4 15.2l11.2-6.4"/></svg></i>'

/** The sections, grouped by what you do there (Nov 2026 redesign). `soon` items are shown but not built yet. */
export const SIDE_GROUPS = [
  { name: 'Make', items: [{ panel: 'manual', name: 'AI visuals', icon: 'visuals' }, { panel: 'manual', name: 'Stock footage', icon: 'stock', stock: true }, { panel: 'edit', name: 'Editor', icon: 'edit' }] },
  { name: 'Grow', items: [{ panel: 'research', name: 'Analyzer', icon: 'analyze' }] },
  { name: 'Yours', items: [{ panel: 'files', name: 'Videos', icon: 'videos' }, { panel: 'brand', name: 'Channels', icon: 'brand' }] },
]
export const SIDE_ITEMS = SIDE_GROUPS.flatMap((g) => g.items).filter((x) => x.panel && !x.stock)
/** "More tools": the single-purpose tools, shown when their page exists and isn't archived. */
export const MORE_TOOLS = [
  { panel: 'clipper', name: 'Clipping' },
  { panel: 'captions', name: 'AI Captions' },
  { panel: 'voiceover', name: 'AI Voiceover' },
  { panel: 'reframe', name: 'AI Reframe' },
  { panel: 'editor', name: 'Video Editor' },
  { panel: 'downloader', name: 'Video Downloader' },
  { panel: 'commentary', name: 'Video Commentary' },
  { panel: 'files', name: 'My Files' },
]

const KEY = 'tubeops_agents_side' // shared with the old chats sidebar, so the choice carries over
const TOOLS_KEY = 'tubeops_side_tools'

const CSS = `
#app-side{display:none}
@media (min-width:861px){
  :root{--side-w:256px}
  html.side-min{--side-w:68px}
  .main.has-side{flex-direction:row}
  .main.has-side>.content{flex:1;min-width:0}
  /* Full height: the sidebar runs up beside the top bar, which starts at its edge. */
  .app-topnav{margin-left:var(--side-w);width:auto!important}
  /* Animate only once the page has settled, so loading doesn't slide the top bar in over the sidebar. */
  html.side-ready .app-topnav{transition:margin-left .32s cubic-bezier(.32,.72,0,1),background .2s ease}
  .app-topnav .topnav-logo{display:none!important}
  #app-side{position:relative;z-index:5;display:flex;flex:none;width:var(--side-w);height:100dvh;margin-top:calc(-1 * var(--app-chrome-h,44px));padding:8px 0 8px 8px;box-sizing:border-box;transition:width .32s cubic-bezier(.32,.72,0,1);font-family:var(--app-font,Inter,system-ui,sans-serif)}
  #app-side .as-in{position:relative;display:flex;flex:1;min-width:0;min-height:0;overflow:hidden;border-radius:16px;background:#111113;border:1px solid rgba(255,255,255,.07)}
  /* The content keeps one fixed layout; folding only narrows the panel over it, so nothing jumps. */
  #app-side .as-wrap{display:flex;flex-direction:column;flex:none;width:238px;min-height:0;padding:12px 8px 10px;box-sizing:border-box}
  #app-side .as-head{display:flex;align-items:center;gap:6px;padding:0 46px 14px 9px;min-height:36px}
  #app-side .as-logo{display:flex;align-items:center;gap:8px;color:#fff;text-decoration:none;font:500 16px var(--font-wordmark,var(--app-font));letter-spacing:-.01em;white-space:nowrap;overflow:hidden}
  #app-side .as-logo img{width:26px;height:26px;flex:none;object-fit:contain}
  #app-side .as-ico{display:grid;place-items:center;width:36px;height:36px;flex:none;border:0;border-radius:8px;background:transparent;color:rgba(255,255,255,.55);cursor:pointer}
  #app-side .as-toggle{position:absolute;z-index:2;top:12px;right:8px;transition:top .32s cubic-bezier(.32,.72,0,1),right .32s cubic-bezier(.32,.72,0,1)}
  #app-side .as-nav{transition:padding-top .32s cubic-bezier(.32,.72,0,1)}
  #app-side .as-ico:hover{background:rgba(255,255,255,.06);color:#fff}
  #app-side .as-ico svg{width:22px;height:22px}
  #app-side .as-nav{display:flex;flex-direction:column;gap:2px}
  #app-side .as-item{display:flex;align-items:center;gap:14px;width:100%;height:42px;padding:0 10px;border:0;border-radius:11px;background:transparent;color:rgba(255,255,255,.9);font:400 15px/1 var(--app-font,Inter,system-ui,sans-serif);text-align:left;text-decoration:none;cursor:pointer;white-space:nowrap}
  #app-side .as-item svg{width:22px;height:22px;flex:none;color:rgba(255,255,255,.92)}
  #app-side .as-item:hover{background:rgba(255,255,255,.05);color:#fff}
  #app-side .as-item.is-on{background:rgba(255,255,255,.08);color:#fff}
  #app-side .as-item.is-on svg{color:#fff}
  #app-side .as-item.is-up,#app-side .as-item.is-up svg{color:var(--acc)}
  #app-side .as-item.is-up:hover{background:rgba(var(--glow),.08)}
  #app-side .as-pill{display:flex;align-items:center;justify-content:center;gap:9px;height:38px;margin:12px 0 4px;padding:0 12px;border-radius:999px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.06);color:#fff;font:500 13px var(--app-font,Inter,system-ui,sans-serif);text-decoration:none;white-space:nowrap;overflow:hidden}
  #app-side .as-pill:hover{background:rgba(255,255,255,.1)}
  #app-side .as-apps{display:flex;flex:none}
  #app-side .as-app{display:grid;place-items:center;width:20px;height:20px;border-radius:50%;border:2px solid #1c1c1f}
  #app-side .as-app+.as-app{margin-left:-6px}
  #app-side .as-app svg{width:12px;height:12px}
  #app-side .as-more{display:flex;align-items:center;gap:6px;width:100%;height:32px;margin-top:10px;padding:0 10px;border:0;border-radius:8px;background:transparent;color:rgba(255,255,255,.45);font:400 13px var(--app-font,Inter,system-ui,sans-serif);text-align:left;cursor:pointer;white-space:nowrap}
  #app-side .as-more:hover{color:#fff}
  #app-side .as-more svg{width:14px;height:14px;transition:transform .2s}
  #app-side .as-more[aria-expanded="true"] svg{transform:rotate(90deg)}
  #app-side .as-tools{display:flex;flex-direction:column;gap:1px;padding:2px 0 4px}
  #app-side .as-tool{display:block;width:100%;height:32px;padding:0 10px 0 47px;border:0;border-radius:8px;background:transparent;color:rgba(255,255,255,.7);font:400 13px/32px var(--app-font,Inter,system-ui,sans-serif);text-align:left;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #app-side .as-tool:hover{background:rgba(255,255,255,.05);color:#fff}
  #app-side .as-tool.is-on{background:rgba(255,255,255,.08);color:#fff}
  #app-side .as-label{padding:18px 10px 6px;font-size:13px;color:rgba(255,255,255,.4);white-space:nowrap}
  #app-side .as-chats{flex:1;min-height:0;overflow-y:auto;scrollbar-width:none;display:flex;flex-direction:column;gap:2px}
  #app-side .as-chats::-webkit-scrollbar{display:none}
  #app-side .as-chat{position:relative;display:flex;align-items:center;gap:8px;width:100%;height:42px;flex:none;padding:0 10px;border:0;border-radius:11px;background:transparent;color:rgba(255,255,255,.9);font:400 15px var(--app-font,Inter,system-ui,sans-serif);text-align:left;cursor:pointer}
  #app-side .as-chat span{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #app-side .as-chat svg{width:16px;height:16px;flex:none;color:rgba(255,255,255,.35);opacity:0;transition:opacity .15s}
  #app-side .as-chat:hover{background:rgba(255,255,255,.05);color:#fff}
  #app-side .as-chat:hover svg,#app-side .as-chat.is-on svg{opacity:1}
  #app-side .as-chat.is-on{background:rgba(255,255,255,.08);color:#fff}
  #app-side .as-busy{width:7px;height:7px;flex:none;border-radius:50%;background:var(--acc);box-shadow:0 0 0 3px rgba(var(--glow),.2);color:var(--acc-ink)}
  #app-side .as-empty{padding:6px 10px;font-size:12.5px;color:rgba(255,255,255,.38)}
  #app-side .as-me{display:flex;align-items:center;gap:14px;margin-top:auto;padding:10px 10px 2px;border:0;border-top:1px solid rgba(255,255,255,.06);background:transparent;color:#fff;text-align:left;cursor:pointer;white-space:nowrap}
  #app-side .as-me>svg{width:22px;height:22px;flex:none;color:rgba(255,255,255,.7)}
  #app-side .as-me:hover>svg{color:#fff}
  #app-side .as-me span{display:flex;flex-direction:column;gap:2px;min-width:0}
  #app-side .as-me b{font:400 15px var(--app-font,Inter,system-ui,sans-serif);overflow:hidden;text-overflow:ellipsis}
  #app-side .as-me small{font-size:12px;color:rgba(255,255,255,.45)}
  #app-side .as-fade{transition:opacity .22s ease .1s}
  /* Folded: the panel narrows to an icon rail; labels fade, the collapse button slides under the logo. */
  html.side-min #app-side .as-fade{opacity:0;pointer-events:none;transition:opacity .12s ease}
  html.side-min #app-side .as-toggle{top:54px;right:11px}
  html.side-min #app-side .as-nav{padding-top:44px}
  /* New video lives in the sidebar, so the Agents header drops its own button. */
  #panel-agents .ag-pill[data-ag-new]{display:none!important}
  /* The sections live in the sidebar now; the top bar keeps the credits and account. */
  .app-topnav .topnav-primary{display:none!important}
  /* The Agents page drops its own chats column: the app sidebar has the chats. */
  #panel-agents .ag-app:not(.is-ed){grid-template-columns:minmax(0,1fr)!important}
  #panel-agents .ag-app:not(.is-ed)>.ag-side{display:none!important}
  /* ── Nov 2026 redesign: a flat rail on the page's edge with grouped sections, like InVideo ── */
  :root{--side-w:232px}
  html.side-min{--side-w:60px}
  #app-side{padding:0}
  #app-side .as-in{border-radius:0;border:0;border-right:1px solid rgba(255,255,255,.07);background:#0d0d0c}
  #app-side .as-wrap{width:232px;padding:14px 10px 10px}
  #app-side .as-head{padding:0 40px 14px 8px;min-height:32px}
  #app-side .as-logo{font:400 17px var(--font-wordmark,Lora,Georgia,serif);gap:9px}
  #app-side .as-logo img{width:22px;height:22px}
  #app-side .as-ico{width:30px;height:30px} #app-side .as-ico svg{width:16px;height:16px}
  #app-side .as-toggle{top:14px;right:8px}
  #app-side .as-nav{gap:1px}
  #app-side .as-item{gap:10px;height:34px;padding:0 9px;border-radius:8px;color:#8b8882;font:500 13px/1 var(--app-font,Inter,system-ui,sans-serif)}
  #app-side .as-item svg{width:16px;height:16px;color:currentColor;stroke-width:1.8}
  #app-side .as-item:hover{background:#191817;color:#f5f2ec}
  #app-side .as-item.is-on{background:#201f1d;color:#f5f2ec}
  #app-side .as-item.is-soon{cursor:default;color:#5f5c57} #app-side .as-item.is-soon:hover{background:none;color:#5f5c57}
  #app-side .as-item i{margin-left:auto;padding:2px 5px;border-radius:4px;background:#201f1d;font:500 9.5px 'JetBrains Mono',ui-monospace,Menlo,monospace;font-style:normal;letter-spacing:.04em;text-transform:uppercase;color:#8b8882}
  #app-side .as-cap{padding:16px 9px 5px;font:500 10.5px 'JetBrains Mono',ui-monospace,Menlo,monospace;letter-spacing:.08em;text-transform:uppercase;color:#5f5c57;white-space:nowrap}
  #app-side .as-caprow{display:flex;align-items:center;justify-content:space-between;padding-right:4px}
  #app-side .as-plus{display:grid;place-items:center;width:22px;height:22px;border:0;border-radius:6px;background:none;color:#8b8882;cursor:pointer} #app-side .as-plus:hover{background:#201f1d;color:#f5f2ec} #app-side .as-plus svg{width:13px;height:13px}
  #app-side .as-chats{gap:1px}
  #app-side .as-chat{height:30px;padding:0 9px;border-radius:8px;color:#8b8882;font:400 12.5px var(--app-font,Inter,system-ui,sans-serif)}
  #app-side .as-chat:hover{background:#191817;color:#f5f2ec} #app-side .as-chat.is-on{background:#201f1d;color:#f5f2ec}
  #app-side .as-chat svg{width:13px;height:13px}
  #app-side .as-empty{padding:4px 9px;font-size:12px;color:#5f5c57}
  #app-side .as-plan{display:block;width:100%;margin-top:10px;padding:11px 12px;border:1px solid rgba(255,255,255,.07);border-radius:12px;background:#131312;color:#8b8882;text-align:left;cursor:pointer;font:400 12px var(--app-font,Inter,system-ui,sans-serif)}
  #app-side .as-plan:hover{border-color:rgba(255,255,255,.13)}
  #app-side .as-r{display:flex;justify-content:space-between;align-items:baseline;gap:8px;white-space:nowrap}
  #app-side .as-r b{font:500 14px 'JetBrains Mono',ui-monospace,Menlo,monospace;color:#f5f2ec}
  #app-side .as-meter{display:block;height:3px;border-radius:2px;background:#2a2927;margin:8px 0 9px;overflow:hidden} #app-side .as-meter i{display:block;height:100%;background:#f5f2ec}
  #app-side .as-pill{height:32px;margin:8px 0 0;border-radius:9px;background:none;border:1px solid rgba(255,255,255,.07);color:#c8c5bf;font-size:12px}
  #app-side .as-pill:hover{background:#191817}
  #app-side .as-me{gap:10px;margin-top:8px;padding:9px 9px 0;border-top:0}
  #app-side .as-me>svg{width:16px;height:16px} #app-side .as-me b{font-size:12.5px;font-weight:500} #app-side .as-me small{font-size:11px;color:#8b8882}
  html.side-min #app-side .as-toggle{top:50px;right:15px}
  html.side-min #app-side .as-nav{padding-top:38px}
  html.side-min #app-side .as-cap{height:9px;padding:8px 0 0;overflow:hidden}
}
@media (prefers-reduced-motion:reduce){#app-side,#app-side .as-fade,.app-topnav{transition:none!important}}
`

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

export function initAppSidebar({ main, getUser } = {}) {
  if (!main || document.getElementById('app-side')) return null
  const style = document.createElement('style')
  style.id = 'app-side-style'
  style.textContent = CSS
  document.head.appendChild(style)
  const el = document.createElement('aside')
  el.id = 'app-side'
  el.setAttribute('aria-label', 'Sidebar')
  main.insertBefore(el, main.firstChild)
  main.classList.add('has-side')

  let min = false
  try { min = localStorage.getItem(KEY) === 'min' } catch (_) {}
  document.documentElement.classList.toggle('side-min', min)
  let toolsOpen = false
  try { toolsOpen = localStorage.getItem(TOOLS_KEY) === '1' } catch (_) {}

  const activePanel = () => String(document.querySelector('.content > .panel.active')?.id || '').replace(/^panel-/, '')
  const chats = () => { try { return window.agentsChat?.chats?.list?.() || { live: null, past: [] } } catch (_) { return { live: null, past: [] } } }
  const tools = () => MORE_TOOLS.filter((t) => document.getElementById('panel-' + t.panel) && !panelArchived(t.panel))
  const logoSrc = () => document.querySelector('.topnav-logo img')?.getAttribute('src') || '/tubeops-logo-white.png'

  function render() {
    const now = activePanel()
    // AI visuals and Stock footage are the same workspace in two modes.
    const stockOn = (() => { try { return !!window.fvStockMode?.() } catch (_) { return false } })()
    const here = (x) => now === x.panel && (x.panel !== 'manual' || !!x.stock === stockOn)
    const list = chats()
    const user = (() => { try { return getUser?.() } catch (_) { return null } })()
    const name = user?.name || user?.full_name || user?.email || 'Your account'
    let tier = null
    try { tier = user ? resolveUserPlan(withCompedPlan(user)).tier : null } catch (_) {}
    const plan = tier ? planDisplayName(tier) : user ? 'No plan' : 'Not signed in'
    const label = min ? 'Open sidebar' : 'Close sidebar'
    // Credits left this month, with how much video that is (8 credits a minute).
    const left = Number(user?.studio_credits_remaining), cap = Number(user?.studio_credits_limit)
    const credits = tier && Number.isFinite(left) ? { left: Math.max(0, Math.round(left)).toLocaleString('en-US'), pct: cap > 0 ? Math.max(0, Math.min(100, Math.round((left / cap) * 100))) : null, note: `About ${Math.floor(Math.max(0, left) / 8)} min of video` } : null
    const chatRow = (c, attr) => `<button type="button" class="as-chat${c.on ? ' is-on' : ''}" ${attr} title="${esc(c.title)}"><span>${esc(c.title)}</span>${c.busy ? '<i class="as-busy" title="The team is working"></i>' : ICONS.bubble}</button>`
    const rows = [
      list.live ? chatRow(list.live, 'data-as-live') : '',
      ...list.past.map((c) => chatRow(c, `data-as-chat="${esc(c.id)}"`)),
    ].join('')
    el.innerHTML = `<div class="as-in">
      <button type="button" class="as-ico as-toggle" data-as-toggle aria-label="${label}" title="${label} (⌘B)" aria-expanded="${!min}">${ICONS.side}</button>
      <div class="as-wrap">
      <div class="as-head">
        <a class="as-logo" href="/agents" data-as-home aria-label="TubeOps home"><img src="${esc(logoSrc())}" alt=""><span class="as-fade">TubeOps</span></a>
      </div>
      <nav class="as-nav" aria-label="Main">
        <button type="button" class="as-item${now === 'agents' ? ' is-on' : ''}" data-as-home title="Home"${now === 'agents' ? ' aria-current="page"' : ''}>${ICONS.home}<span class="as-fade">Home</span></button>
        ${SIDE_GROUPS.map((g) => `<div class="as-cap as-fade">${g.name}</div>${g.items.map((x) => x.soon
          ? `<span class="as-item is-soon" title="${x.name}: coming soon">${ICONS[x.icon]}<span class="as-fade">${x.name}</span><i class="as-fade">Soon</i></span>`
          : `<button type="button" class="as-item${here(x) ? ' is-on' : ''}" data-as-panel="${x.panel}"${x.panel === 'manual' ? ` data-as-stock="${x.stock ? 1 : 0}"` : ''} title="${x.name}"${here(x) ? ' aria-current="page"' : ''}>${ICONS[x.icon]}<span class="as-fade">${x.name}</span></button>`).join('')}`).join('')}
      </nav>
      <div class="as-cap as-fade as-caprow">Recent<button type="button" class="as-plus" data-as-new title="New chat" aria-label="New chat">${ICONS.plus}</button></div>
      <div class="as-chats as-fade" role="group" aria-label="Your chats">${rows || '<div class="as-empty">Your chats show up here.</div>'}</div>
      ${credits ? `<button type="button" class="as-plan as-fade" data-as-upgrade title="Plans and credits"><span class="as-r"><span>Credits</span><b>${esc(credits.left)}</b></span>${credits.pct != null ? `<span class="as-meter"><i style="width:${credits.pct}%"></i></span>` : ''}<span class="as-r"><span>${esc(credits.note)}</span><span>${esc(plan)}</span></span></button>` : ''}
      <a class="as-pill as-fade" href="/connect" target="_blank" rel="noopener"><span class="as-apps">${CLAUDE}${OPENAI}</span>Use TubeOps in AI apps</a>
      <button type="button" class="as-me" data-as-me title="Settings">${ICONS.gear}<span class="as-fade"><b>${esc(String(name).slice(0, 40))}</b><small>${esc(plan)}</small></span></button>
      </div>
    </div>`
    bind()
  }

  function bind() {
    el.querySelector('[data-as-toggle]')?.addEventListener('click', toggle)
    el.querySelectorAll('[data-as-home]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); try { window.switchPanel?.('agents', document.getElementById('nav-agents')) } catch (_) {} ; render() }))
    el.querySelector('[data-as-new]')?.addEventListener('click', () => { try { window.agentsChat?.chats?.newChat?.() } catch (_) {} })
    el.querySelectorAll('[data-as-panel]').forEach((b) => b.addEventListener('click', () => {
      const p = b.dataset.asPanel
      if (b.dataset.asStock != null) { try { window.fvSetStockMode?.(b.dataset.asStock === '1') } catch (_) {} }
      try { window.switchPanel?.(p, document.getElementById('nav-' + p)) } catch (_) {}
      render()
    }))
    el.querySelector('[data-as-upgrade]')?.addEventListener('click', () => { try { window.openPaywall?.({ force: true, reason: 'upgrade' }) } catch (_) {} })
    el.querySelector('[data-as-live]')?.addEventListener('click', () => { try { window.agentsChat?.chats?.openLive?.() } catch (_) {} ; render() })
    el.querySelectorAll('[data-as-chat]').forEach((b) => b.addEventListener('click', () => { try { window.agentsChat?.chats?.open?.(b.dataset.asChat) } catch (_) {} ; render() }))
    el.querySelector('[data-as-me]')?.addEventListener('click', () => { try { window.openAccountSettings?.() } catch (_) {} })
  }

  function toggle() {
    min = !min
    try { localStorage.setItem(KEY, min ? 'min' : 'full') } catch (_) {}
    document.documentElement.classList.toggle('side-min', min)
    const b = el.querySelector('[data-as-toggle]')
    if (b) { const l = min ? 'Open sidebar' : 'Close sidebar'; b.setAttribute('aria-label', l); b.title = l + ' (⌘B)'; b.setAttribute('aria-expanded', String(!min)) }
  }

  // ⌘B / Ctrl+B anywhere except while typing.
  document.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || String(e.key).toLowerCase() !== 'b') return
    const t = e.target
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
    e.preventDefault()
    e.stopImmediatePropagation()
    toggle()
  }, true)

  let queued = 0
  const soon = () => { if (queued) return; queued = requestAnimationFrame(() => { queued = 0; render() }) }
  window.addEventListener('vidso:chats', soon)
  window.addEventListener('vidso:agents', soon) // the workspace mode (AI visuals / Stock footage) lights the right item
  // Redraw when the page changes, so the current section is lit.
  new MutationObserver(soon).observe(main.querySelector('.content') || main, { attributes: true, subtree: false, childList: false, attributeFilter: ['class'] })
  const content = main.querySelector('.content')
  if (content) for (const p of content.querySelectorAll(':scope > .panel')) new MutationObserver(soon).observe(p, { attributes: true, attributeFilter: ['class'] })

  render()
  requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.add('side-ready')))
  const api = { render, toggle, isMin: () => min }
  window.appSidebar = api
  return api
}
