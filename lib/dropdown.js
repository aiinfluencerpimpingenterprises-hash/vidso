/**
 * TubeOps' own dropdown, in place of the browser's <select> (which looks like the operating system's menu, not the app).
 *
 * Drop-in: ddHtml() takes the attributes the <select> had (id, data-*) and puts them on a hidden input that holds
 * the value, and a pick fires `input` and `change` on it, so code that read `.value` or listened for `change` keeps
 * working. The menu opens in a layer above the page (fixed to the button), so a step that scrolls can't cut it off.
 * Keys: Enter/Space/↓ open it, ↑/↓/Home/End move, Enter picks, Esc or Tab closes.
 */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const CHEV = '<svg class="tdd-chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>'

/**
 * A dropdown. options: [{ v, l, group?, style?, note? }] (a `group` starts a labelled section; `style` is inline CSS
 * for that option, e.g. a font preview). attrs: the <select>'s own attributes, e.g. 'id="x" data-bs-niche'.
 */
export function ddHtml({ options = [], value = '', attrs = '', label = '', className = '', placeholder = 'Choose…' } = {}) {
  ensureDropdowns()
  const cur = options.find((o) => String(o.v) === String(value))
  let group = null
  const items = options.map((o) => {
    let head = ''
    if (o.group && o.group !== group) { group = o.group; head = `<div class="tdd-group" role="presentation">${esc(o.group)}</div>` }
    const on = String(o.v) === String(value)
    return `${head}<button type="button" class="tdd-opt${on ? ' is-on' : ''}" role="option" aria-selected="${on}" data-v="${esc(o.v)}"${o.style ? ` style="${esc(o.style)}"` : ''}><span>${esc(o.l)}</span>${o.note ? `<small>${esc(o.note)}</small>` : ''}<i aria-hidden="true">✓</i></button>`
  }).join('')
  return `<div class="tdd${className ? ' ' + className : ''}"><input type="hidden" ${attrs} value="${esc(value)}"><button type="button" class="tdd-btn" aria-haspopup="listbox" aria-expanded="false"${label ? ` aria-label="${esc(label)}"` : ''}><span class="tdd-val"${cur?.style ? ` style="${esc(cur.style)}"` : ''}>${esc(cur ? cur.l : placeholder)}</span>${CHEV}</button><template class="tdd-items">${items}</template></div>`
}

const CSS = `
.tdd{position:relative;min-width:0}
.tdd-btn{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;height:40px;padding:0 12px 0 14px;border-radius:10px;border:1px solid rgba(255,255,255,.1);background:#141415;color:#f2f2f1;font:inherit;font-size:14px;text-align:left;cursor:pointer}
.tdd-btn:hover{border-color:rgba(255,255,255,.2)} .tdd-btn:focus-visible{outline:2px solid #fff;outline-offset:2px}
.tdd-btn[aria-expanded="true"]{border-color:rgba(255,255,255,.3)}
.tdd-val{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tdd-chev{flex:0 0 auto;opacity:.6;transition:transform .15s} .tdd-btn[aria-expanded="true"] .tdd-chev{transform:rotate(180deg)}
.tdd-pop{position:fixed;z-index:2147483000;display:flex;flex-direction:column;gap:1px;padding:6px;border-radius:12px;border:1px solid rgba(255,255,255,.12);background:#1b1b1c;box-shadow:0 18px 48px rgba(0,0,0,.55);overflow-y:auto;overscroll-behavior:contain;font-family:Inter,system-ui,-apple-system,sans-serif}
.tdd-pop .tdd-group{padding:10px 10px 4px;font-size:11px;font-weight:500;letter-spacing:.04em;text-transform:uppercase;color:rgba(255,255,255,.4)}
.tdd-pop .tdd-opt{display:flex;align-items:center;gap:10px;width:100%;min-height:36px;padding:6px 10px;border:0;border-radius:8px;background:none;color:#f2f2f1;font-size:14px;text-align:left;cursor:pointer}
.tdd-pop .tdd-opt span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tdd-pop .tdd-opt small{color:rgba(255,255,255,.45);font-size:12px}
.tdd-pop .tdd-opt i{font-style:normal;font-size:13px;opacity:0}
.tdd-pop .tdd-opt:hover,.tdd-pop .tdd-opt:focus-visible{background:rgba(255,255,255,.07);outline:none}
.tdd-pop .tdd-opt.is-on{background:rgba(255,255,255,.1)} .tdd-pop .tdd-opt.is-on i{opacity:1}
`

let installed = false
let openDd = null // the .tdd whose menu is open
let pop = null // the open menu, in <body>

function close({ focus = false } = {}) {
  if (!openDd) return
  const btn = openDd.querySelector('.tdd-btn')
  btn?.setAttribute('aria-expanded', 'false')
  pop?.remove()
  pop = null
  const was = openDd
  openDd = null
  if (focus) was.querySelector('.tdd-btn')?.focus()
}

function place(dd) {
  const r = dd.querySelector('.tdd-btn').getBoundingClientRect()
  const below = window.innerHeight - r.bottom - 12
  const above = r.top - 12
  const up = below < 220 && above > below
  const room = Math.max(140, Math.min(340, up ? above : below))
  pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - Math.max(r.width, 220) - 8)) + 'px'
  pop.style.minWidth = Math.max(r.width, 220) + 'px'
  pop.style.maxWidth = Math.max(r.width, 360) + 'px'
  pop.style.maxHeight = room + 'px'
  if (up) { pop.style.top = ''; pop.style.bottom = window.innerHeight - r.top + 6 + 'px' } else { pop.style.bottom = ''; pop.style.top = r.bottom + 6 + 'px' }
}

function open(dd) {
  if (openDd === dd) return close({ focus: true })
  close()
  openDd = dd
  pop = document.createElement('div')
  pop.className = 'tdd-pop'
  pop.setAttribute('role', 'listbox')
  const lbl = dd.querySelector('.tdd-btn')?.getAttribute('aria-label')
  if (lbl) pop.setAttribute('aria-label', lbl)
  pop.innerHTML = dd.querySelector('.tdd-items')?.innerHTML || ''
  document.body.appendChild(pop)
  place(dd)
  dd.querySelector('.tdd-btn').setAttribute('aria-expanded', 'true')
  const on = pop.querySelector('.tdd-opt.is-on') || pop.querySelector('.tdd-opt')
  on?.scrollIntoView({ block: 'nearest' })
  on?.focus({ preventScroll: true })
}

function pick(opt) {
  const dd = openDd
  if (!dd) return
  const v = opt.dataset.v
  const input = dd.querySelector('input[type="hidden"]')
  const val = dd.querySelector('.tdd-val')
  val.textContent = opt.querySelector('span')?.textContent || ''
  val.setAttribute('style', opt.getAttribute('style') || '')
  // Keep the saved list in step, for the next time it opens.
  const tpl = dd.querySelector('.tdd-items')
  if (tpl) {
    const box = document.createElement('div')
    box.innerHTML = tpl.innerHTML
    box.querySelectorAll('.tdd-opt').forEach((o) => { const on = o.dataset.v === v; o.classList.toggle('is-on', on); o.setAttribute('aria-selected', String(on)) })
    tpl.innerHTML = box.innerHTML
  }
  close({ focus: true })
  input.value = v
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

/** Load the styles and listen once, for every dropdown on the page. */
export function ensureDropdowns() {
  if (installed || typeof document === 'undefined') return
  installed = true
  const st = document.createElement('style')
  st.id = 'tdd-style'
  st.textContent = CSS
  document.head.appendChild(st)
  document.addEventListener('click', (e) => {
    const btn = e.target.closest?.('.tdd-btn')
    if (btn) { e.preventDefault(); return open(btn.closest('.tdd')) }
    const opt = e.target.closest?.('.tdd-pop .tdd-opt')
    if (opt) { e.preventDefault(); return pick(opt) }
    if (pop && !e.target.closest?.('.tdd-pop')) close()
  }, true)
  document.addEventListener('keydown', (e) => {
    const btn = e.target.closest?.('.tdd-btn')
    if (btn && !openDd && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); return open(btn.closest('.tdd')) }
    if (!pop) return
    const opts = [...pop.querySelectorAll('.tdd-opt')]
    const i = opts.indexOf(document.activeElement)
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return close({ focus: true }) }
    if (e.key === 'Tab') return close()
    const go = (k) => { e.preventDefault(); const t = opts[Math.max(0, Math.min(opts.length - 1, k))]; t?.focus(); t?.scrollIntoView({ block: 'nearest' }) }
    if (e.key === 'ArrowDown') return go(i + 1)
    if (e.key === 'ArrowUp') return go(i - 1)
    if (e.key === 'Home') return go(0)
    if (e.key === 'End') return go(opts.length - 1)
  }, true)
  // A page that moves under an open menu would leave it behind: close it (its own scrolling is fine).
  window.addEventListener('scroll', (e) => { if (pop && !pop.contains(e.target)) close() }, true)
  window.addEventListener('resize', () => close())
}

export const _test = { esc }
