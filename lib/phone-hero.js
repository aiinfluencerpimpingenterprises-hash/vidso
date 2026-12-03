/**
 * The phone start screen, shared by the landing page (home/index.html) and the app's Create page
 * (lib/channel-creator.js): a glowing grid, a carousel of the five channel types, and panels that open
 * under the prompt box. Styles are in lib/phone-hero.css; nothing here shows above 640px.
 */
export const PHONE_CATS = [
  { id: 'history', name: 'History', note: 'Bring the past back to life' },
  { id: 'education', name: 'Education', note: 'Make a hard idea easy to get' },
  { id: 'kids', name: 'Kids', note: 'Playful, gentle and easy to follow' },
  { id: 'storytelling', name: 'Storytelling', note: 'One gripping tale in each video' },
  // Documentary's card is the AI launch-day picture made for it (3 Dec 2026), in the newer upload folder.
  { id: 'documentary', name: 'Documentary', note: 'Real footage and photos', poster: 'https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/TubeOps%20documentary%20upload/tubeops-cloudflare-upload/site/img/card-documentary.jpg', video: 'https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/TubeOps%20documentary%20upload/tubeops-cloudflare-upload/site/vid/card-documentary.mp4' },
]
const PHONE = '(max-width:640px)'
export const isPhone = () => !!(typeof window !== 'undefined' && window.matchMedia && window.matchMedia(PHONE).matches)
const still = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)

/**
 * Where a card sits when `active` is in the middle: centre, right, left, or hidden at the back. `ids` is the
 * carousel's own list (both pages use PHONE_CATS).
 */
export const cardPlace = (id, active, ids = PHONE_CATS.map((c) => c.id)) => {
  const n = ids.length
  const at = (x) => Math.max(0, ids.indexOf(x))
  const d = (at(id) - at(active) + n) % n
  return d === 0 ? 'c' : d === 1 ? 'r' : d === n - 1 ? 'l' : 'h'
}
/** A card's picture and film: its own, or the shared ones named after it. */
const cardPoster = (c) => c.poster || `https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/site/img/card-${c.id}.jpg`
const cardVideo = (c) => c.video || `https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/site/vid/card-${c.id}.mp4`

// left %, top %, size px, seconds, delay
const SPARKS = [[7, 12, 2, 7, 0], [18, 34, 3, 9, -3], [29, 8, 2, 8, -5], [38, 58, 2, 10, -1], [47, 22, 2, 7, -4], [57, 70, 3, 9, -6], [64, 14, 2, 8, -2], [73, 46, 2, 10, -7], [82, 26, 3, 8, -5], [91, 62, 2, 9, -1], [12, 74, 2, 10, -8], [88, 8, 2, 7, -3]]
export const phoneBgHtml = () => `<div class="ph-bg" aria-hidden="true"><div class="ph-glow"></div><div class="ph-grid"></div>${SPARKS.map(([x, y, s, t, d]) => `<i style="left:${x}%;top:${y}%;width:${s}px;height:${s}px;animation-duration:${t}s;animation-delay:${d}s"></i>`).join('')}</div>`

export const phoneCardsHtml = (active, cats = PHONE_CATS) => `<div class="ph-cards" role="group" aria-label="Channel type">${cats.map((c) => {
  const p = cardPlace(c.id, active, cats.map((x) => x.id))
  return `<button type="button" class="ph-card" data-ph-card="${c.id}" data-p="${p}" aria-pressed="${p === 'c'}"${p === 'h' ? ' tabindex="-1" aria-hidden="true"' : ''}><video muted loop playsinline preload="none" poster="${cardPoster(c)}" data-ph-src="${cardVideo(c)}" aria-hidden="true"></video><span>${c.name}</span></button>`
}).join('')}</div>`

const I = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
export const PHONE_ICONS = {
  plus: I('<path d="M12 5v14M5 12h14"/>'),
  type: I('<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>'),
  up: I('<path d="M12 19V5M6 11l6-6 6 6"/>'),
}
export const phoneButtonsHtml = () => `<button type="button" class="ph-ico" data-ph-open="add" aria-label="Add to your channel" aria-haspopup="dialog" aria-expanded="false">${PHONE_ICONS.plus}</button><button type="button" class="ph-ico ph-type" data-ph-open="type" aria-label="Choose a channel type" aria-haspopup="dialog" aria-expanded="false">${PHONE_ICONS.type}</button>`

export const phoneSheetsHtml = (active, cats = PHONE_CATS) => `<div class="ph-sheet" data-ph-sheet="type" role="dialog" aria-label="Channel type" hidden><h3>What kind of channel?</h3><div role="radiogroup" aria-label="Channel type">${cats.map((c) => `<button type="button" class="ph-row${c.id === active ? ' is-on' : ''}" role="radio" aria-checked="${c.id === active}" data-ph-cat="${c.id}"><img src="${cardPoster(c)}" alt="" loading="lazy" decoding="async"><span><b>${c.name}</b><small>${c.note}</small></span></button>`).join('')}</div></div><div class="ph-sheet" data-ph-sheet="add" role="dialog" aria-label="Add to your channel" hidden><h3>Add to your channel</h3><button type="button" class="ph-row" data-ph-do="reference"><i>${I('<path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1 1"/><path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1-1"/>')}</i><span><b>A channel you like</b><small>Paste its YouTube link as a reference</small></span></button><button type="button" class="ph-row" data-ph-do="auto"><i>${I('<path d="M12 3l1.9 5.6 5.6 1.9-5.6 1.9L12 18l-1.9-5.6-5.6-1.9 5.6-1.9z"/>')}</i><span><b>Let agent choose</b><small>The Manager suggests an idea for this type</small></span></button></div>`

const seen = new WeakMap()
function play(hero) {
  const go = isPhone() && !still() && seen.get(hero) !== false
  hero.querySelectorAll('.ph-card').forEach((b) => {
    const v = b.querySelector('video')
    if (go && b.dataset.p === 'c') {
      if (!v.getAttribute('src')) v.src = v.dataset.phSrc
      v.muted = true
      const p = v.play(); if (p && p.catch) p.catch(() => {})
    } else if (!v.paused) v.pause()
  })
}
/** Show this type: its card comes to the middle and plays, and the glow takes its colour. */
export function setPhoneCat(hero, id) {
  const ids = hero ? [...hero.querySelectorAll('.ph-card')].map((b) => b.dataset.phCard) : []
  if (!hero || !ids.includes(id)) return
  hero.dataset.ph = id
  hero.querySelectorAll('.ph-card').forEach((b) => {
    const p = cardPlace(b.dataset.phCard, id, ids)
    b.dataset.p = p
    b.setAttribute('aria-pressed', String(p === 'c'))
    if (p === 'h') { b.tabIndex = -1; b.setAttribute('aria-hidden', 'true') } else { b.removeAttribute('tabindex'); b.removeAttribute('aria-hidden') }
  })
  hero.querySelectorAll('[data-ph-cat]').forEach((r) => {
    const on = r.dataset.phCat === id
    r.classList.toggle('is-on', on)
    r.setAttribute('aria-checked', String(on))
  })
  play(hero)
}

function close(hero, focus) {
  const open = hero.querySelector('.ph-sheet:not([hidden])')
  if (!open) return false
  open.hidden = true
  hero.classList.remove('ph-open')
  const b = hero.querySelector(`[data-ph-open="${open.dataset.phSheet}"]`)
  b?.setAttribute('aria-expanded', 'false')
  if (focus) b?.focus()
  return true
}
let global = false
/** onPick(id): a type was chosen. onReference / onAuto: the two rows of the "+" panel. */
export function bindPhoneHero(hero, { onPick, onReference, onAuto } = {}) {
  if (!hero || !hero.querySelector('.ph-cards')) return
  const choose = (id) => { if (id !== hero.dataset.ph) setPhoneCat(hero, id); onPick?.(id) }
  hero.querySelectorAll('[data-ph-open]').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation()
    const sheet = hero.querySelector(`[data-ph-sheet="${b.dataset.phOpen}"]`)
    const was = !sheet.hidden
    close(hero)
    if (was) return
    sheet.hidden = false
    hero.classList.add('ph-open')
    b.setAttribute('aria-expanded', 'true')
    ;(sheet.querySelector('.is-on') || sheet.querySelector('button'))?.focus({ preventScroll: true })
    sheet.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' })
  }))
  hero.querySelectorAll('.ph-sheet').forEach((s) => s.addEventListener('click', (e) => e.stopPropagation()))
  hero.querySelectorAll('[data-ph-cat]').forEach((b) => b.addEventListener('click', () => { close(hero, true); choose(b.dataset.phCat) }))
  hero.querySelector('[data-ph-do="reference"]')?.addEventListener('click', () => { close(hero); onReference?.() })
  hero.querySelector('[data-ph-do="auto"]')?.addEventListener('click', () => { close(hero, true); onAuto?.() })
  const cards = hero.querySelector('.ph-cards')
  let x0 = null; let swiped = false
  cards.querySelectorAll('.ph-card').forEach((b) => b.addEventListener('click', () => { if (swiped) { swiped = false; return } choose(b.dataset.phCard) }))
  // A swipe turns the carousel; up and down still scrolls the page (touch-action in the CSS).
  cards.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; swiped = false }, { passive: true })
  cards.addEventListener('touchend', (e) => {
    const dx = x0 == null ? 0 : e.changedTouches[0].clientX - x0
    x0 = null
    if (Math.abs(dx) < 32) return
    swiped = true
    setTimeout(() => { swiped = false }, 350)
    choose(cards.querySelector(`[data-p="${dx < 0 ? 'r' : 'l'}"]`).dataset.phCard)
  }, { passive: true })
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((es) => {
      if (!hero.isConnected) return io.disconnect()
      seen.set(hero, es[es.length - 1].isIntersecting)
      play(hero)
    }, { threshold: 0.2 })
    // Look once now, so the first card doesn't wait for the observer's first report.
    const r = cards.getBoundingClientRect()
    seen.set(hero, r.height > 0 && r.bottom > 0 && r.top < window.innerHeight)
    io.observe(cards)
    play(hero)
  } else play(hero)
  if (global) return
  global = true
  document.addEventListener('click', () => document.querySelectorAll('.ph-open').forEach((h) => close(h)))
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelectorAll('.ph-open').forEach((h) => close(h, true)) })
  window.matchMedia?.(PHONE).addEventListener?.('change', () => document.querySelectorAll('[data-ph]').forEach((h) => { close(h); play(h) }))
}
