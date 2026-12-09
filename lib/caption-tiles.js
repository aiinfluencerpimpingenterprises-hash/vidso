/**
 * The nine caption styles (lib/video-options.js CAPTION_STYLES) as picker tiles, each drawn the way the renderer
 * draws it (Railway src/lib/karaokeAss.js): its font, colours, outline or glow, box, case, and one word or two at a
 * time with the spoken one marked. The Series page draws the same tiles (lib/brand-studio.js).
 *
 *   captionTilesHtml({ current: 'majestic', attr: 'data-ed-cap' })
 */
import { CAPTION_LOOKS, CAPTION_STYLES, captionFx } from './video-options.js'
import { FACELESS_CAPTION_FONT_GROUPS, ensureCaptionGoogleFonts } from './caption-fonts.js'

const FONTS = FACELESS_CAPTION_FONT_GROUPS.flatMap((g) => g.fonts)
const WORDS = ['Behind', 'the', 'attic', 'beams']
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

export const CAPTION_TILE_CSS = `
.ctl-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.ctl{display:flex;flex-direction:column;gap:8px;padding:8px 8px 10px;border-radius:14px;border:2px solid rgba(255,255,255,.07);background:#1c1c1d;color:#f2f2f1;font:inherit;font-size:.82rem;text-align:left;cursor:pointer}
.ctl:hover{border-color:rgba(255,255,255,.2)}
.ctl.is-on{border-color:#f5f2ec}
.ctl b{font-weight:500;padding:0 4px}
.ctl-pic{display:grid;place-items:center;aspect-ratio:16/9;border-radius:10px;background:linear-gradient(#3a3a3a,#6b6b6b);overflow:hidden;text-align:center;padding:0 6px}
.ctl-cap{line-height:1.2}
.ctl-cap span.is-on{color:var(--hl)}
.ctl-cap.is-box span{display:inline-block;padding:0 .22em;border-radius:.28em}
.ctl-cap.is-box span.is-on{color:inherit;background:var(--box)}
.ctl-cap.is-glow span.is-on{text-shadow:0 0 9px var(--hl),0 0 2px var(--hl)}
.ctl-old{margin:0 0 10px;font-size:12.5px;line-height:1.45;color:rgba(255,255,255,.6)}
`

/** The CSS for one style's sample words at a fixed size (`px`), outline and shadow scaled to match. */
export function captionTileCss(L, px = 22) {
  const f = FONTS.find((x) => x.label.toLowerCase() === String(L.font || '').toLowerCase())
  const size = Number(L.size) || 48
  const unit = (v) => (v * px / size).toFixed(2) + 'px'
  const parts = []
  if (L.stroke && Number(L.strokeW) > 0) {
    const w = unit(Number(L.strokeW))
    parts.push([[-1, -1], [1, -1], [-1, 1], [1, 1], [-1, 0], [1, 0], [0, -1], [0, 1]].map(([x, y]) => `calc(${x} * ${w}) calc(${y} * ${w}) 0 ${L.strokeColor || '#000'}`).join(','))
  }
  if (L.shadow || !(L.stroke && Number(L.strokeW) > 0)) parts.push('0 2px 8px rgba(0,0,0,.85), 0 0 2px #000')
  let shadow = parts.join(',')
  if (L.glow) shadow = `0 0 10px ${L.glow},0 0 3px ${L.glow}`
  // Railway draws these bold, except the two thin faces.
  const weight = L.font === 'Cinzel' || L.font === 'Silkscreen' ? 400 : 700
  return `font-family:${f?.css || `'${L.font}', sans-serif`};font-size:${px}px;font-weight:${weight};font-style:${L.italic ? 'italic' : 'normal'};color:${L.color || '#fff'};text-shadow:${shadow};--hl:${L.hl || '#fff'};--box:${L.box || L.hl || '#7c3aed'}`
}

/** One style's sample: one word, or two stacked, with the spoken one marked. */
export function captionTileWords(L, hot = 2) {
  const fx = captionFx(L)
  const g = fx.group === 2 ? 2 : 1
  const at = hot % WORDS.length
  const first = g === 2 ? at - (at % 2) : at
  const tx = (w) => (fx.lower ? w.toLowerCase() : fx.upper || L.upper ? w.toUpperCase() : w)
  return WORDS.slice(first, first + g).map((w, j) => `<span${first + j === at ? ' class="is-on"' : ''}>${esc(tx(w))}</span>`).join(g === 2 ? '<br>' : ' ')
}

/** True for one of the nine styles the pickers offer. */
export const isCaptionStyle = (id) => CAPTION_STYLES.includes(String(id || ''))

/**
 * The picker: the nine styles as tiles, `current` marked. A video on an older look is told so, and keeps that look
 * until one of these is picked.
 */
export function captionTilesHtml({ current = '', attr = 'data-cap', oldName = '' } = {}) {
  try { ensureCaptionGoogleFonts() } catch (_) {}
  const old = current && !isCaptionStyle(current) ? (oldName || CAPTION_LOOKS[current]?.name || 'an older style') : ''
  return `${old ? `<p class="ctl-old">This video uses ${esc(old)}, an older caption style. Pick one of these to change it.</p>` : ''}<div class="ctl-grid" role="radiogroup" aria-label="Caption style">${CAPTION_STYLES.map((id) => {
    const L = CAPTION_LOOKS[id]
    const fx = captionFx(L)
    const on = id === current
    return `<button type="button" class="ctl${on ? ' is-on' : ''}" role="radio" aria-checked="${on}" ${attr}="${esc(id)}"><span class="ctl-pic" aria-hidden="true"><span class="ctl-cap${fx.mode === 'box' ? ' is-box' : ''}${fx.glowWord ? ' is-glow' : ''}" style="${captionTileCss(L)}">${captionTileWords(L)}</span></span><b>${esc(L.name)}</b></button>`
  }).join('')}</div>`
}
