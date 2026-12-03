import {
  FEATURE_ROWS,
  TIERS,
  TRUST_LINE,
  formatPrice,
  isAnnualCycle,
  planView,
  popularTier,
  rowIncluded,
} from '/lib/pricing.js'

const ICO_ON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>'

function esc(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]))
}

/** The bot on each plan's card: the same shapes as the crew (lib/agents-chat.js), in a pale tint of their own colour. */
const BOTS = {
  plus: { c: '#d3e2ff', ey: 17.5, body: '<rect x="4" y="11" width="32" height="20" rx="10" transform="rotate(-8 20 20)"/>' },
  pro: { c: '#ffd6db', ey: 19.9, body: '<g transform="translate(-9.01 -4.47) scale(.58)"><rect x="48.4" y="16" width="3.2" height="14" rx="1.6"/><circle cx="50" cy="16" r="4.5"/><path d="M22 38c0-6 3-9 9-9.6 12-1 26-1 38 0 6 .6 9 3.6 9 9.6v24c0 6-3 9-9 9.6-12 1-26 1-38 0-6-.6-9-3.6-9-9.6z"/></g>' },
  studio: { c: '#fff1b8', ey: 16, body: '<circle cx="20" cy="10" r="6.5"/><circle cx="29.51" cy="16.91" r="6.5"/><circle cx="25.88" cy="28.09" r="6.5"/><circle cx="14.12" cy="28.09" r="6.5"/><circle cx="10.49" cy="16.91" r="6.5"/><circle cx="20" cy="20" r="10"/>' },
  agency: { c: '#cdeedb', ey: 16, body: '<rect x="7" y="7" width="26" height="26" rx="8" transform="rotate(-12 20 20)"/>' },
}
const botHtml = (tier) => {
  const b = BOTS[tier]
  return `<span class="pc-bot" aria-hidden="true"><svg viewBox="0 0 40 40"><g fill="${b.c}" stroke="${b.c}">${b.body}</g><g class="eyes" fill="#141414"><rect x="15.6" y="${b.ey}" width="3.6" height="7.2" rx="1.8"/><rect x="21.4" y="${b.ey}" width="3.6" height="7.2" rx="1.8"/></g></svg></span>`
}

const visibleRows = () => FEATURE_ROWS.filter((row) => !row.hidden)
const inEvery = (row) => TIERS.every((t) => rowIncluded(row, t))

// Numbers that differ by plan ("Channels 3").
export function specRows(tier) {
  return visibleRows().filter((row) => row.type === 'value').map((row) => ({ label: row.label, value: String(row[tier]) }))
}

/** What every plan has: said once, under the cards. */
export function sharedFeatures() {
  return visibleRows().filter((row) => row.type === 'check' && inEvery(row)).map((row) => row.label)
}

/** What sets a plan apart: its length, channels and support, then any feature not every plan has. */
export function planPoints(tier) {
  const v = Object.fromEntries(specRows(tier).map((r) => [r.label, r.value]))
  const extra = visibleRows().filter((row) => row.type === 'check' && !inEvery(row) && rowIncluded(row, tier)).map((row) => row.label)
  return [
    `Videos up to ${v['Max video length']}`,
    v.Channels === '1' ? '1 channel' : `${v.Channels} channels`,
    `${v.Support} support`,
    ...extra,
  ]
}

function cardHtml(tier, opts) {
  const plan = planView(tier)
  const paywall = opts.variant === 'paywall'
  const ctaAttrs = paywall
    ? `type="button" class="btn btn-secondary" data-tier="${esc(plan.checkoutKey)}"`
    : 'type="button" class="btn" data-signup="1"'
  const points = planPoints(tier).map((label) => `<li class="feat-row">${ICO_ON}<span>${esc(label)}</span></li>`).join('')
  return `<article class="${paywall ? 'paywall-plan' : 'plan'} pc" data-plan="${esc(tier)}">
    <div class="pc-h">${botHtml(tier)}
      <div class="p-name"><span class="pn">${esc(plan.name)}</span><span class="tag">Most popular</span></div>
      <p class="pd">${esc(plan.tagline)}</p>
      <div class="p-price">
        <div class="price"><s class="was">$${esc(formatPrice(plan.monthly))}</s><span class="amt">$${esc(formatPrice(plan.monthly))}</span><span class="per">/mo</span></div>
        <span class="bill">Billed monthly</span>
      </div>
      <button ${ctaAttrs}><span data-plan-cta>${esc(plan.cta.replace(/\s*→$/, ''))}</span><span class="pct">${plan.percentOff}% off</span></button>
    </div>
    <div class="pc-b">
      <p class="pc-cr"><b>${esc(plan.credits.replace(' / month', ''))} credits</b> a month</p>
      <ul class="pc-use">
        ${plan.shortsFirst
          ? `<li><b>${esc(plan.shortsStill)} Shorts</b> with still scenes<small>30 seconds each</small></li>
        <li>or <b>${esc(plan.shortsAnimated)}</b> fully animated Shorts</li>
        <li>or <b>one long-form video</b> up to ${esc(plan.longest)} min</li>`
          : `<li><b>${esc(plan.tenMinute)} long-form video${plan.tenMinute === 1 ? '' : 's'}</b> with still scenes<small>10 minutes each</small></li>
        ${plan.animatedFive
          ? `<li>or <b>${esc(plan.animatedFive)}</b> fully animated long-form video${plan.animatedFive === 1 ? '' : 's'}<small>5 minutes each</small></li>`
          : `<li>or <b>${esc(plan.shortsAnimated)}</b> fully animated Shorts<small>30 seconds each</small></li>`}
        <li>or <b>${esc(plan.shortsStill)} Shorts</b><small>30 seconds each</small></li>`}
        ${plan.documentaries ? `<li>or <b>${esc(plan.documentaries)}</b> documentar${plan.documentaries === 1 ? 'y' : 'ies'}<small>10 minutes each, real footage</small></li>` : ''}
      </ul>
      <ul class="feat">${points}</ul>
    </div>
  </article>`
}

const sharedHtml = () => `<section class="pc-all" aria-label="Every plan includes"><h3>Every plan includes</h3><ul>${sharedFeatures().map((label) => `<li>${ICO_ON}<span>${esc(label)}</span></li>`).join('')}</ul></section>`

function applyCycle(root, cycle) {
  const annual = isAnnualCycle(cycle)
  const pop = popularTier(cycle)
  const cardSel = root.querySelector('.paywall-plan') ? '.paywall-plan' : '.plan'
  root.querySelectorAll(cardSel).forEach((card) => {
    const tier = card.getAttribute('data-plan')
    const view = planView(tier)
    card.classList.toggle('is-annual', annual)
    card.classList.toggle('pop', tier === pop)
    const amt = card.querySelector('.amt')
    const bill = card.querySelector('.bill')
    if (amt) amt.textContent = '$' + (annual ? formatPrice(view.annualPerMonth) : formatPrice(view.monthly))
    if (bill) bill.textContent = annual ? view.billedLabel : 'Billed monthly'
    const btn = card.querySelector('[data-tier], [data-signup]')
    if (btn && card.classList.contains('paywall-plan')) {
      const on = tier === pop
      btn.classList.toggle('btn-primary', on)
      btn.classList.toggle('btn-secondary', !on)
    }
  })
}

/** The plan picked on the landing page before signing up (read by the app's plans popup). */
export const PICKED_PLAN_KEY = 'tubeops_picked_plan'

/** The picked plan if it was picked in the last 3 days. */
export function pickedPlan() {
  try {
    const v = JSON.parse(localStorage.getItem(PICKED_PLAN_KEY) || 'null')
    if (v && TIERS.includes(v.tier) && Date.now() - (Number(v.at) || 0) < 3 * 86400e3) return v
  } catch (_) {}
  return null
}

export function mountPricing(root, opts = {}) {
  if (!root) return null
  const variant = opts.variant === 'paywall' ? 'paywall' : 'landing'
  root.classList.add('pc-grid')
  root.innerHTML = TIERS.map((tier) => cardHtml(tier, { variant })).join('')
  if (!root.nextElementSibling?.classList.contains('pc-all')) root.insertAdjacentHTML('afterend', sharedHtml())
  applyCycle(root, opts.cycle || 'monthly')

  // Landing: remember the plan (and billing cycle) so the app opens checkout for it after sign-up.
  root.querySelectorAll('[data-signup]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const card = btn.closest('[data-plan]')
      try { localStorage.setItem(PICKED_PLAN_KEY, JSON.stringify({ tier: card?.getAttribute('data-plan') || '', cycle: card?.classList.contains('is-annual') ? 'annual' : 'monthly', at: Date.now() })) } catch (_) {}
      if (typeof window.vidsoOpenSignup === 'function') window.vidsoOpenSignup()
      else location.href = '/signup'
    })
  })
  if (typeof opts.onCta === 'function') {
    root.querySelectorAll('[data-tier]').forEach((btn) => {
      btn.addEventListener('click', () => opts.onCta(btn.getAttribute('data-tier')))
    })
  }

  return {
    setCycle(cycle) { applyCycle(root, cycle) },
  }
}

export function bindLandingToggle(toggleRoot, plansRoot) {
  if (!toggleRoot || !plansRoot) return
  const thumb = toggleRoot.querySelector('.bill-thumb') || document.getElementById('billThumb')
  function moveThumb(btn) {
    if (!thumb || !btn) return
    thumb.style.width = btn.offsetWidth + 'px'
    thumb.style.transform = 'translateX(' + (btn.offsetLeft - 4) + 'px)'
  }
  function sync() {
    const on = toggleRoot.querySelector('.bill-tg.active') || toggleRoot.querySelector('.bill-tg')
    moveThumb(on)
  }
  toggleRoot.querySelectorAll('.bill-tg').forEach((btn) => {
    btn.addEventListener('click', () => {
      toggleRoot.querySelectorAll('.bill-tg').forEach((el) => el.classList.remove('active'))
      btn.classList.add('active')
      moveThumb(btn)
      applyCycle(plansRoot, btn.getAttribute('data-cycle'))
    })
  })
  window.addEventListener('resize', sync)
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(sync)
  requestAnimationFrame(sync)
}

export { TRUST_LINE, applyCycle }
