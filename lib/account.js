// Who is asking, and what they have paid for. Server-only.
//
// Every server route must see the same account. Drawing and animating scenes used the account as Railway
// returns it, without the plan bought on Whop, while narration and the balance included it. A buyer could
// pay for narration and then be refused scenes, and animation was charged to a different credit month
// (the account's start instead of the plan's), so it never showed in the balance (Nov 2026).
import { withCompedPlan } from './comped.js'
import { withStoredGrant } from './grants.js'

function emailFromJwt(token) {
  try {
    const part = String(token || '').split('.')[1]
    if (!part) return ''
    const json = JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'))
    return String(json.email || json.user_email || '').trim()
  } catch {
    return ''
  }
}

/**
 * Railway's /api/user/me plus the plan saved for this person. When saved plans can't be read this throws
 * a 503 ("try again") rather than treating someone who paid as having no plan.
 */
export async function accountFor(data, token) {
  return withStoredGrant(withCompedPlan({ ...data, email: data?.email || emailFromJwt(token) }), { strict: true })
}
