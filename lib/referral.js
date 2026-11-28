/*
 * Creator referral links: https://www.tubeops.pro/?ref=NAME (also ?via= or ?a=).
 *
 * The name is kept for 60 days (last link clicked wins) in localStorage and a cookie shared by
 * tubeops.pro and www.tubeops.pro, then sent with checkout. Whop credits the sale to its affiliate
 * with that username (the `a` parameter on the checkout link), and the name is also written into
 * the purchase's metadata so every referred sale shows who sent it.
 *
 * Plain script (not a module) so every page can load it first: <script src="/lib/referral.js"></script>
 */
(function () {
  var KEY = 'tubeops_ref'
  var DAYS = 60
  var NAME = /^[A-Za-z0-9_.-]{2,40}$/

  function cookieDomain() {
    var h = location.hostname
    return h === 'tubeops.pro' || /\.tubeops\.pro$/.test(h) ? '; Domain=.tubeops.pro' : ''
  }

  function save(ref) {
    var rec = JSON.stringify({ ref: ref, at: Date.now() })
    try { localStorage.setItem(KEY, rec) } catch (e) {}
    try {
      document.cookie = KEY + '=' + encodeURIComponent(rec) + '; Path=/; Max-Age=' + (DAYS * 86400) + '; SameSite=Lax' + cookieDomain() + (location.protocol === 'https:' ? '; Secure' : '')
    } catch (e) {}
  }

  function read() {
    var raw = ''
    try { raw = localStorage.getItem(KEY) || '' } catch (e) {}
    if (!raw) {
      var m = document.cookie.match(/(?:^|; )tubeops_ref=([^;]*)/)
      if (m) { try { raw = decodeURIComponent(m[1]) } catch (e) {} }
    }
    try {
      var v = JSON.parse(raw)
      if (v && NAME.test(v.ref) && Date.now() - Number(v.at || 0) < DAYS * 86400000) return v
    } catch (e) {}
    return null
  }

  // A referral link was opened: remember it (the newest link wins), then tidy the address bar.
  try {
    var q = new URLSearchParams(location.search)
    var ref = (q.get('ref') || q.get('via') || q.get('a') || '').trim()
    if (NAME.test(ref)) {
      save(ref)
      ;['ref', 'via', 'a'].forEach(function (k) { q.delete(k) })
      var rest = q.toString()
      history.replaceState(history.state, '', location.pathname + (rest ? '?' + rest : '') + location.hash)
    }
  } catch (e) {}

  window.TubeOpsRef = {
    /** The creator who referred this visitor in the last 60 days, or ''. */
    get: function () { var v = read(); return v ? v.ref : '' },
  }
})()
