/**
 * Some channel banners were saved with black bars drawn into the picture (the image model
 * pads a wide picture to fit its frame). Filling a card with one of those shows the bars,
 * so find them, cut them out once per banner, and show the cut picture instead.
 */

/** Solid black rows at the top and bottom of RGBA pixels. Returns rows to cut, or zeros. */
export function findBars(px, w, h) {
  const black = (y) => {
    let sum = 0
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const l = px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114
      if (l > 34) return false
      sum += l
    }
    return sum / w < 12
  }
  const most = Math.floor(h * 0.35)
  let top = 0; while (top < most && black(top)) top++
  let bottom = 0; while (bottom < most && black(h - 1 - bottom)) bottom++
  // Reaching the limit means the picture itself is dark there, not a bar. A row or two is just a dark edge.
  const bar = (n) => (n >= most || n < h * 0.02 ? 0 : Math.min(most, n + 2))
  return { top: bar(top), bottom: bar(bottom) }
}

const done = new Map() // banner address → the address to show (the same one when there is nothing to cut)
const jobs = new Map()

/** The picture to show for a banner: the cut one once it is ready. */
export const bannerSrc = (url) => done.get(url) || url || ''

/** Attributes for a banner image: hidden until checked the first time, then shown straight away. */
export const bannerTrimAttr = (url) => (!/^https?:/.test(url || '') || done.has(url) ? '' : ' data-trim style="opacity:0"')

async function cut(url) {
  // A fresh request: a copy cached by a plain <img> can lack the header that allows reading pixels.
  const r = await fetch(url, { mode: 'cors', credentials: 'omit', cache: 'reload', signal: AbortSignal.timeout(8000) })
  if (!r.ok) return url
  const bmp = await createImageBitmap(await r.blob())
  const W = bmp.width; const H = bmp.height
  const probe = document.createElement('canvas')
  probe.width = 64; probe.height = H
  const g = probe.getContext('2d', { willReadFrequently: true })
  g.drawImage(bmp, 0, 0, 64, H)
  const bars = findBars(g.getImageData(0, 0, 64, H).data, 64, H)
  if (!bars.top && !bars.bottom) return url
  const out = document.createElement('canvas')
  out.width = W; out.height = H - bars.top - bars.bottom
  out.getContext('2d').drawImage(bmp, 0, -bars.top)
  const blob = await new Promise((res) => out.toBlob(res, 'image/jpeg', 0.92))
  return blob ? URL.createObjectURL(blob) : url
}

/** Check every banner marked by bannerTrimAttr inside `root`, then show it. */
export function trimBanners(root) {
  root?.querySelectorAll?.('img[data-trim]').forEach((im) => {
    const url = im.getAttribute('src')
    im.removeAttribute('data-trim')
    if (!jobs.has(url)) jobs.set(url, cut(url).catch(() => url).then((to) => { done.set(url, to); return to }))
    jobs.get(url).then((to) => { if (to !== url) im.src = to; im.style.opacity = '' })
  })
}
