/**
 * A yes/no question in TubeOps' own pop-up, instead of the browser's confirm() box.
 *
 *   if (!(await confirmDialog({ title: 'Delete Tales of Hellas?', body: '…', confirm: 'Delete channel', danger: true }))) return
 *
 * Resolves true when confirmed; false on Cancel, Escape or a click outside. Focus goes to Cancel first (the safe
 * choice) and back to where it was afterwards.
 */
const CSS = `
.tcf{position:fixed;inset:0;z-index:40000;display:grid;place-items:center;padding:20px;background:rgba(0,0,0,.72);animation:tcf-in .12s ease-out}
.tcf-box{width:min(420px,100%);box-sizing:border-box;display:flex;flex-direction:column;gap:10px;padding:22px;border-radius:18px;background:#1b1b1c;border:1px solid rgba(255,255,255,.12);box-shadow:0 24px 60px rgba(0,0,0,.5);color:#f4f4f5;font-family:inherit}
.tcf-box h2{margin:0;font-size:1.15rem;font-weight:600;line-height:1.3}
.tcf-box p{margin:0;color:#a1a1aa;font-size:.88rem;line-height:1.5}
.tcf-f{display:flex;justify-content:flex-end;gap:8px;margin-top:10px}
.tcf-btn{display:inline-flex;align-items:center;justify-content:center;height:38px;padding:0 16px;border-radius:999px;border:1px solid rgba(255,255,255,.12);background:#232324;color:#f4f4f5;font:inherit;font-size:.86rem;font-weight:500;cursor:pointer;white-space:nowrap}
.tcf-btn:hover{background:#2c2c2e}
.tcf-btn.is-primary{background:#fff;color:#161616;border-color:#fff}
.tcf-btn.is-danger{background:#b42318;border-color:#b42318;color:#fff}
.tcf-btn.is-danger:hover{background:#c8321f}
.tcf-btn:focus-visible{outline:2px solid #fff;outline-offset:2px}
@keyframes tcf-in{from{opacity:0}to{opacity:1}}
`

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

function ensureCss() {
  if (document.getElementById('tcf-css')) return
  const st = document.createElement('style')
  st.id = 'tcf-css'
  st.textContent = CSS
  document.head.appendChild(st)
}

/** A message with one OK button, instead of the browser's alert() box. Resolves when it's closed. */
export function alertDialog({ title = '', body = '', ok = 'OK' } = {}) {
  return confirmDialog({ title: title || body, body: title ? body : '', confirm: ok, cancel: '' }).then(() => undefined)
}

export function confirmDialog({ title = 'Are you sure?', body = '', confirm = 'OK', cancel = 'Cancel', danger = false } = {}) {
  ensureCss()
  const back = document.activeElement
  const wrap = document.createElement('div')
  wrap.className = 'tcf'
  wrap.innerHTML = `<div class="tcf-box" role="alertdialog" aria-modal="true" aria-labelledby="tcf-t"${body ? ' aria-describedby="tcf-b"' : ''}>
    <h2 id="tcf-t">${esc(title)}</h2>${body ? `<p id="tcf-b">${esc(body)}</p>` : ''}
    <div class="tcf-f">${cancel ? `<button type="button" class="tcf-btn" data-tcf="0">${esc(cancel)}</button>` : ''}<button type="button" class="tcf-btn ${danger ? 'is-danger' : 'is-primary'}" data-tcf="1">${esc(confirm)}</button></div>
  </div>`
  document.body.appendChild(wrap)
  return new Promise((resolve) => {
    const done = (yes) => {
      document.removeEventListener('keydown', onKey, true)
      wrap.remove()
      try { back?.focus?.() } catch (_) {}
      resolve(yes)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false) }
      if (e.key === 'Tab') {
        // Keep focus on the two buttons while the question is open.
        const btns = [...wrap.querySelectorAll('button')]
        const i = btns.indexOf(document.activeElement)
        e.preventDefault()
        btns[(i + (e.shiftKey ? btns.length - 1 : 1)) % btns.length].focus()
      }
    }
    document.addEventListener('keydown', onKey, true)
    wrap.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tcf]')
      if (b) done(b.dataset.tcf === '1')
      else if (e.target === wrap) done(false)
    })
    ;(wrap.querySelector('[data-tcf="0"]') || wrap.querySelector('[data-tcf="1"]')).focus()
  })
}
