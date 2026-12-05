/**
 * The video card Claude and ChatGPT show inside the chat (MCP Apps, the same wiring as the Eromify connector's
 * media viewer): tools that return a video declare `_meta.ui.resourceUri`, the host loads this page from
 * resources/read into a sandboxed frame and hands it the tool's structuredContent. While the video is being made
 * the card asks video_status itself every few seconds, then plays the finished MP4 with its thumbnail.
 *
 * Claude caches ui:// pages by address: change VIDEO_CARD_URI (v2, v3…) when the page changes. ChatGPT keeps the
 * address on old messages, so it gets one that never changes, and every address serves the current page.
 */

export const VIDEO_CARD_MIME = 'text/html;profile=mcp-app'
export const VIDEO_CARD_URI = 'ui://tubeops/video-card-v3.html'
export const OPENAI_VIDEO_CARD_URI = 'ui://tubeops/video-card.html'
export const VIDEO_CARD_URIS = [OPENAI_VIDEO_CARD_URI, 'ui://tubeops/video-card-v1.html', 'ui://tubeops/video-card-v2.html', VIDEO_CARD_URI]

/** Where the card may load videos and pictures from (finished videos, thumbnails, drawn scenes). */
export const VIDEO_CARD_CSP = {
  resourceDomains: [
    'https://www.tubeops.pro',
    'https://tubeops.pro',
    'https://*.tubeops.pro',
    'https://*.r2.dev',
    'https://*.r2.cloudflarestorage.com',
    'https://*.up.railway.app',
    'https://*.supabase.co',
    'https://*.fal.media',
    'https://*.fal.run',
    'https://storage.googleapis.com',
    // Claude's own font (Anthropic Sans), which the card uses so it looks part of the chat.
    'https://assets.claude.ai',
  ],
  connectDomains: [],
}

/** Tool _meta that makes Claude (ui.resourceUri) and ChatGPT (openai/outputTemplate) show the card. */
export function videoCardToolMeta(invoking = 'Working…', invoked = 'Done') {
  return {
    ui: { resourceUri: VIDEO_CARD_URI, visibility: ['model', 'app'] },
    'ui/resourceUri': VIDEO_CARD_URI,
    'openai/outputTemplate': OPENAI_VIDEO_CARD_URI,
    'openai/widgetAccessible': true,
    'openai/toolInvocation/invoking': invoking,
    'openai/toolInvocation/invoked': invoked,
  }
}

/** What a card tool's structuredContent holds (the card reads these; extra fields are allowed). */
export const VIDEO_CARD_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: 'string' },
    video_id: { type: 'string' },
    status: { type: 'string' },
    step: { type: 'string' },
    progress: { type: 'number' },
    title: { type: 'string' },
    aspect: { type: 'string' },
    length: { type: 'string' },
    channel: { type: 'string' },
    videoUrl: { type: 'string' },
    thumbnailUrl: { type: 'string' },
    thumbnailAspect: { type: 'string' },
    error: { type: 'string' },
  },
  additionalProperties: true,
}

export function videoCardResources() {
  return VIDEO_CARD_URIS.map((uri) => ({
    uri,
    name: 'TubeOps video',
    description: 'Plays a TubeOps video in the chat, with its thumbnail, and shows progress while it is made.',
    mimeType: VIDEO_CARD_MIME,
  }))
}

export function readVideoCard(uri) {
  if (!VIDEO_CARD_URIS.includes(uri)) return null
  return {
    contents: [{
      uri,
      mimeType: VIDEO_CARD_MIME,
      text: VIDEO_CARD_HTML,
      _meta: {
        ui: { csp: VIDEO_CARD_CSP, prefersBorder: false },
        'openai/widgetPrefersBorder': false,
        'openai/widgetCSP': { connect_domains: VIDEO_CARD_CSP.connectDomains, resource_domains: VIDEO_CARD_CSP.resourceDomains },
        'openai/widgetDescription': 'The TubeOps video: a player once it is finished, its thumbnail, and its progress while it is being made.',
      },
    }],
  }
}

export const VIDEO_CARD_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="light dark" />
<title>TubeOps</title>
<style>
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
/* color-scheme must match the chat: if it differs, the browser paints a white box behind the frame. */
:root { color-scheme: light dark; --text: #1d1d1f; --muted: #86868b; --line: rgba(0,0,0,.08); --soft: rgba(0,0,0,.04); --red: #e5322d; --radius: 12px; }

:root[data-theme="light"] { color-scheme: light; }
:root[data-theme="dark"] { color-scheme: dark; --text: #f2f2f2; --muted: rgba(255,255,255,.5); --line: rgba(255,255,255,.1); --soft: rgba(255,255,255,.05); }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --text: #f2f2f2; --muted: rgba(255,255,255,.5); --line: rgba(255,255,255,.1); --soft: rgba(255,255,255,.05); } }
/* Claude hands the card its colours and font (hostContext.styles); ours are the fallback elsewhere. */
html, body { background: transparent; color: var(--color-text-primary, var(--text)); font: 13px/1.45 var(--font-sans, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif); overflow: visible; }
#root { max-width: 640px; }
.media { position: relative; border-radius: var(--radius); overflow: hidden; background: transparent; }
.media video, .media img { display: block; width: 100%; height: 100%; object-fit: cover; background: transparent; }
.wide { width: 100%; aspect-ratio: 16 / 9; }
.tall { width: min(100%, 300px); aspect-ratio: 9 / 16; }
/* No box of our own while it is made: just the spinner, step and bar on the chat itself. */
.wait { background: transparent; border: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 20px; text-align: center; }
.wait.wide, .wait.tall { aspect-ratio: auto; min-height: 0; width: auto; align-items: flex-start; padding: 6px 0; }
.wait .bar { width: 220px; }
.spin { width: 20px; height: 20px; border: 2px solid var(--line); border-top-color: var(--red); border-radius: 50%; animation: spin .8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.bar { width: 70%; max-width: 260px; height: 3px; border-radius: 2px; background: var(--line); overflow: hidden; }
.bar i { display: block; height: 100%; background: var(--red); transition: width .6s ease; }
.step { color: var(--color-text-primary, var(--text)); font-size: 13px; }
.sub { color: var(--color-text-secondary, var(--muted)); font-size: 12px; }
.err { color: var(--red); }
.title { margin-top: 10px; font-size: 14px; font-weight: 600; }
.meta { margin-top: 2px; color: var(--color-text-secondary, var(--muted)); font-size: 12px; }
.links { margin-top: 8px; display: flex; gap: 14px; flex-wrap: wrap; }
.links a { color: var(--color-text-secondary, var(--muted)); font-size: 12px; text-decoration: none; cursor: pointer; }
.links a:hover { color: var(--red); }
.thumb { margin-top: 14px; }
.thumb .label { color: var(--color-text-secondary, var(--muted)); font-size: 12px; margin-bottom: 6px; }
.thumb .media { width: min(100%, 360px); aspect-ratio: 16 / 9; }
.thumb .media.tall { width: min(100%, 200px); aspect-ratio: 9 / 16; }
.thumb .wait { width: min(100%, 360px); min-height: 90px; flex-direction: row; }
</style>
</head>
<body>
<div id="root"><div class="media wide wait"><div class="spin"></div><div class="sub">Loading…</div></div></div>
<script>
(function () {
  'use strict';
  var root = document.getElementById('root');
  var rpcId = 1;
  var pending = {};
  var ready = false;
  var queued = null;
  var data = null;
  var shownVideo = '';
  var pollTimer = null;
  var pollBusy = false;
  var pollStarted = 0;
  var POLL_MS = 8000;
  var POLL_MAX_MS = 45 * 60 * 1000;
  var lastW = 0, lastH = 0;

  function oai() { try { return window.openai || null; } catch (_) { return null; } }
  function post(msg) { try { window.parent.postMessage(msg, '*'); } catch (_) {} }
  function request(method, params, ms) {
    var id = rpcId++;
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { if (pending[id]) { delete pending[id]; reject(new Error('timeout')); } }, ms || 3000);
      pending[id] = { resolve: function (v) { clearTimeout(t); resolve(v); }, reject: function (e) { clearTimeout(t); reject(e); } };
      post({ jsonrpc: '2.0', id: id, method: method, params: params || {} });
    });
  }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function size() {
    var h = Math.ceil(Math.max(root.scrollHeight, root.offsetHeight, 1)) + 4;
    var w = Math.ceil(Math.max(root.scrollWidth, root.offsetWidth, 1));
    if (w === lastW && h === lastH) return;
    lastW = w; lastH = h;
    post({ jsonrpc: '2.0', method: 'ui/notifications/size-changed', params: { width: w, height: h } });
  }
  function sizeSoon() { size(); [80, 300, 900, 2000].forEach(function (t) { setTimeout(size, t); }); }
  function openLink(url) {
    var o = oai();
    if (o && typeof o.openExternal === 'function') { try { o.openExternal({ href: url }); return; } catch (_) {} }
    request('ui/open-link', { url: url }, 3000).catch(function () { try { window.open(url, '_blank', 'noopener'); } catch (_) {} });
  }
  function callTool(name, args) {
    var o = oai();
    if (o && typeof o.callTool === 'function') return Promise.resolve(o.callTool(name, args));
    return request('tools/call', { name: name, arguments: args }, 30000);
  }
  function has(d) { return d && typeof d === 'object' && (d.kind === 'tubeops-video' || d.video_id || d.videoUrl); }
  function extract(r) {
    if (!r || typeof r !== 'object') return null;
    if (has(r.structuredContent)) return r.structuredContent;
    if (r.result) { var a = extract(r.result); if (a) return a; }
    if (r.params) { var b = extract(r.params); if (b) return b; }
    if (has(r)) return r;
    var blocks = r.content || [];
    for (var i = 0; i < blocks.length; i++) {
      if (blocks[i] && blocks[i].type === 'text') { try { var p = JSON.parse(blocks[i].text); if (has(p.card)) return p.card; } catch (_) {} }
    }
    return null;
  }
  function errorText(r) {
    try { var b = (r.content || []).filter(function (c) { return c.type === 'text'; })[0]; return (b && b.text || '').slice(0, 220); } catch (_) { return ''; }
  }
  function tall(d) { return d && d.aspect === '9:16'; }
  function metaLine(d) {
    return [d.length, d.aspect, d.channel].filter(Boolean).join(' · ');
  }
  function linksHtml(d) {
    var out = [];
    if (d.videoUrl) out.push('<a data-href="' + esc(d.videoUrl) + '">Download MP4</a>');
    if (d.thumbnailUrl) out.push('<a data-href="' + esc(d.thumbnailUrl) + '">Download thumbnail</a>');
    if (d.youtubeUrl) out.push('<a data-href="' + esc(d.youtubeUrl) + '">Open on YouTube</a>');
    return out.length ? '<div class="links">' + out.join('') + '</div>' : '';
  }
  function thumbHtml(d) {
    if (d.thumbnailUrl) {
      return '<div class="thumb"><div class="label">Thumbnail</div><div class="media' + (d.thumbnailAspect === '9:16' ? ' tall' : '') + '"><img alt="Thumbnail" src="' + esc(d.thumbnailUrl) + '" /></div></div>';
    }
    if (d.thumbnail === 'drawing') return '<div class="thumb"><div class="label">Thumbnail</div><div class="media wait"><div class="spin"></div><div class="sub">Drawing…</div></div></div>';
    return '';
  }
  function bindLinks() {
    root.querySelectorAll('a[data-href]').forEach(function (a) {
      a.addEventListener('click', function (e) { e.preventDefault(); openLink(a.getAttribute('data-href')); });
    });
    root.querySelectorAll('img').forEach(function (img) { img.onload = size; img.onerror = size; });
  }
  function render(d) {
    data = d;
    if (d.only === 'thumbnail') {
      stopPoll();
      root.innerHTML = d.thumbnailUrl
        ? thumbHtml(d).replace('class="thumb"', 'class="thumb" style="margin-top:0"') + '<div class="links"><a data-href="' + esc(d.thumbnailUrl) + '">Download thumbnail</a></div>'
        : '<div class="thumb" style="margin-top:0"><div class="media wait"><div class="spin"></div><div class="sub">Drawing the thumbnail…</div></div></div>';
      bindLinks(); sizeSoon();
      if (!d.thumbnailUrl) startPoll(d, 'thumb');
      return;
    }
    var shape = tall(d) ? 'tall' : 'wide';
    var title = d.title ? '<div class="title">' + esc(d.title) + '</div>' : '';
    var meta = metaLine(d) ? '<div class="meta">' + esc(metaLine(d)) + '</div>' : '';
    if (d.videoUrl) {
      stopPoll();
      if (shownVideo === d.videoUrl && root.querySelector('video')) {
        // Keep the player (and where it is) when only the thumbnail or links changed.
        var rest = root.querySelector('.after');
        if (rest) rest.innerHTML = title + meta + linksHtml(d) + thumbHtml(d);
        bindLinks(); sizeSoon();
        return;
      }
      shownVideo = d.videoUrl;
      var poster = d.thumbnailAspect === d.aspect && d.thumbnailUrl ? ' poster="' + esc(d.thumbnailUrl) + '"' : '';
      root.innerHTML = '<div class="media ' + shape + '"><video controls playsinline preload="metadata"' + poster + ' src="' + esc(d.videoUrl) + '#t=0.1"></video></div><div class="after">' + title + meta + linksHtml(d) + thumbHtml(d) + '</div>';
      var v = root.querySelector('video');
      v.addEventListener('loadedmetadata', sizeSoon);
      v.addEventListener('error', function () {
        var m = root.querySelector('.media');
        if (m) m.outerHTML = '<div class="media ' + shape + ' wait"><div class="sub err">The video could not play here.</div><div class="sub">Use Download MP4 below.</div></div>';
        sizeSoon();
      });
      bindLinks(); sizeSoon();
      return;
    }
    var status = d.status || 'running';
    var box;
    if (status === 'error' || status === 'cancelled') {
      stopPoll();
      box = '<div class="media ' + shape + ' wait"><div class="step err">' + esc(status === 'cancelled' ? 'Cancelled' : 'Stopped') + '</div>' + (d.error ? '<div class="sub">' + esc(d.error) + '</div>' : '') + '</div>';
    } else if (d.waiting_for) {
      startPoll(d);
      box = '<div class="media ' + shape + ' wait"><div class="step">Waiting for your ' + esc(d.waiting_for) + '</div><div class="sub">Reply in the chat to change it or carry on.</div></div>';
    } else {
      var pct = Math.max(3, Math.min(99, Number(d.progress) || 0));
      box = '<div class="media ' + shape + ' wait"><div class="spin"></div><div class="step">' + esc(d.step || 'Making the video') + '</div><div class="bar"><i style="width:' + pct + '%"></i></div>' + (d.detail ? '<div class="sub">' + esc(d.detail) + '</div>' : '') + '</div>';
      startPoll(d);
    }
    shownVideo = '';
    root.innerHTML = box + '<div class="after">' + title + meta + thumbHtml(d) + '</div>';
    bindLinks(); sizeSoon();
  }
  function stopPoll() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } pollBusy = false; }
  function startPoll(d, what) {
    if (pollTimer || !d.video_id) return;
    pollStarted = Date.now();
    pollTimer = setInterval(function () {
      if (pollBusy) return;
      if (Date.now() - pollStarted > POLL_MAX_MS) { stopPoll(); return; }
      pollBusy = true;
      callTool('video_status', { video_id: d.video_id }).then(function (r) {
        pollBusy = false;
        var next = extract(r);
        if (!next || next.video_id !== d.video_id) return;
        if (what === 'thumb') { if (next.thumbnailUrl) render({ only: 'thumbnail', video_id: d.video_id, thumbnailUrl: next.thumbnailUrl, thumbnailAspect: next.thumbnailAspect }); return; }
        render(next);
      }).catch(function () { pollBusy = false; });
    }, POLL_MS);
  }
  function onResult(r) {
    if (!ready) { queued = r; return; }
    if (r && r.isError) {
      var t = errorText(r);
      if (!data) root.innerHTML = '<div class="media wide wait"><div class="sub err">' + esc(t || 'Something went wrong.') + '</div></div>';
      sizeSoon();
      return;
    }
    var d = extract(r);
    if (d) render(d);
  }
  var lastOut = '';
  function fromOpenAi() {
    var o = oai();
    var out = o && (o.toolOutput || o.tool_output);
    if (!out) return;
    var key = '';
    try { key = JSON.stringify(out).slice(0, 2000); } catch (_) {}
    if (key === lastOut) return;
    lastOut = key;
    onResult(out);
  }
  var fontsDone = false;
  function applyTheme(ctx) {
    var c = ctx && ctx.hostContext ? ctx.hostContext : ctx;
    if (!c) return;
    var t = c.theme;
    if (t === 'dark' || t === 'light') document.documentElement.setAttribute('data-theme', t);
    var st = c.styles || {};
    var vars = st.variables || {};
    Object.keys(vars).forEach(function (k) { if (vars[k] != null) document.documentElement.style.setProperty(k, vars[k]); });
    var fonts = st.css && st.css.fonts;
    if (fonts && !fontsDone) { fontsDone = true; var el = document.createElement('style'); el.textContent = fonts; document.head.appendChild(el); }
  }
  window.addEventListener('message', function (e) {
    var msg = e.data;
    if (msg && msg.data && msg.data.jsonrpc === '2.0') msg = msg.data;
    if (!msg || msg.jsonrpc !== '2.0') return;
    if (msg.id != null && pending[msg.id] && !msg.method) {
      var p = pending[msg.id]; delete pending[msg.id];
      if (msg.error) p.reject(msg.error); else p.resolve(msg.result);
      return;
    }
    var m = msg.method || '';
    if (m === 'ui/notifications/tool-result' || m === 'ui/tool-result') onResult(msg.params || msg.result || msg);
    else if (m === 'ui/notifications/host-context-changed') applyTheme(msg.params);
    else if (m === 'ui/notifications/tool-cancelled') { if (!data) root.innerHTML = '<div class="media wide wait"><div class="sub">Cancelled.</div></div>'; sizeSoon(); }
    else if (m === 'ui/resource-teardown' && msg.id != null) { stopPoll(); post({ jsonrpc: '2.0', id: msg.id, result: {} }); }
  });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(size).observe(root);
  function go() {
    ready = true;
    if (queued) { var q = queued; queued = null; onResult(q); }
    if (oai()) {
      applyTheme({ theme: oai().theme });
      window.addEventListener('openai:set_globals', fromOpenAi);
      fromOpenAi();
      setInterval(fromOpenAi, 700);
    }
    sizeSoon();
  }
  request('ui/initialize', {
    appInfo: { name: 'TubeOps video', version: '3.0.0' },
    appCapabilities: { availableDisplayModes: ['inline'] },
    protocolVersion: '2026-01-26',
  }, 2500).then(function (res) { applyTheme(res); }).catch(function () {}).then(function () {
    post({ jsonrpc: '2.0', method: 'ui/notifications/initialized', params: {} });
    go();
  });
})();
</script>
</body>
</html>`
