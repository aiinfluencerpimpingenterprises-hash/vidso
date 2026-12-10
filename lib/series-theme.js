/**
 * The Series page's look (Dec 2026 redesign, .design/design-brief.md): TubeOps red (#FF3040) as the one accent,
 * SF Pro Display, raised dark surfaces with lit top edges, a red 3D CTA, ringed + checked selections, switches,
 * a segmented step bar, skeletons and an empty state.
 *
 * Every rule is scoped to the Series page (#panel-series / #series-root, or the page's dropdown menus and toasts
 * while it is open), so the Channels page, which shares lib/brand-studio.js and its CSS, is untouched. It is one
 * layer on top of brand-studio.js's CSS and replaces that file's stacked "New look", "2026 refresh" and
 * "Channels v3" rounds for this page. Caption previews keep their own inline fonts.
 */

const S = '#series-root'
// Menus and toasts are mounted on <body>, outside the panel: they follow the theme only while Series is open.
const OPEN = 'html:has(#panel-series.active)'
const CHECK = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='3.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5.5 12.5l4 4 9-9'/%3E%3C/svg%3E\")"

export const SERIES_CSS = `
/* ───────── Tokens ───────── */
#panel-series,${OPEN} .tdd-pop,${OPEN} .bs-toast{
  --font-ui:"SF Pro Display",-apple-system,BlinkMacSystemFont,"Helvetica Neue",system-ui,"Inter",sans-serif;
  --app-font:var(--font-ui);
  --red-300:#FF8D96;--red-400:#FF5966;--red-500:#FF3040;--red-600:#E02A38;--red-700:#BF2430;--red-800:#991D26;--red-900:#66131A;
  --red-rgb:255,48,64;
  --red-tint-06:rgba(var(--red-rgb),.06);--red-tint-10:rgba(var(--red-rgb),.10);--red-tint-14:rgba(var(--red-rgb),.14);
  --red-tint-20:rgba(var(--red-rgb),.20);--red-tint-32:rgba(var(--red-rgb),.32);
  --acc:var(--red-500);--acc-hi:#FF4553;--acc-ink:#FFFFFF;--glow:255,48,64;
  --bg:#0B0B0C;--surface-1:#121214;--surface-2:#18181A;--surface-3:#1F1F22;--surface-4:#27272B;--glass:rgba(28,28,31,.78);
  --text-1:#F5F2EC;--text-2:rgba(245,242,236,.72);--text-3:rgba(245,242,236,.50);--text-4:rgba(245,242,236,.34);
  --border-subtle:rgba(255,255,255,.06);--border:rgba(255,255,255,.09);--border-strong:rgba(255,255,255,.14);--border-hover:rgba(255,255,255,.20);
  --edge-top:inset 0 1px 0 rgba(255,255,255,.06);
  --edge-media:linear-gradient(130deg,rgba(255,255,255,.20) 11%,rgba(255,255,255,.05) 50%,rgba(255,255,255,.15) 89%);
  --ok:#3DD68C;--ok-tint:rgba(61,214,140,.14);--warn:#F5B83D;--warn-tint:rgba(245,184,61,.14);--err:#FF6B6B;
  --r-xs:6px;--r-sm:8px;--r-md:10px;--r-lg:14px;--r-xl:18px;--r-2xl:22px;--r-pill:999px;
  --shadow-card:inset 0 1px 0 rgba(255,255,255,.04),0 12px 32px -16px rgba(0,0,0,.7);
  --shadow-raise:0 2px 4px rgba(0,0,0,.25),0 12px 28px -12px rgba(0,0,0,.6);
  --shadow-modal:inset 0 1px 0 rgba(255,255,255,.07),0 24px 64px -16px rgba(0,0,0,.8);
  --shadow-cta:inset 0 1px 0 rgba(255,255,255,.28),inset 0 -3px 0 var(--red-700),0 6px 16px -6px rgba(var(--red-rgb),.55),0 2px 4px rgba(0,0,0,.35);
  --shadow-cta-hover:inset 0 1px 0 rgba(255,255,255,.34),inset 0 -3px 0 var(--red-700),0 8px 24px -6px rgba(var(--red-rgb),.70),0 2px 4px rgba(0,0,0,.35);
  --ring:0 0 0 2px var(--bg),0 0 0 4px rgba(var(--red-rgb),.75);
  --dur-fast:120ms;--dur:180ms;--dur-slow:260ms;
  --ease-out:cubic-bezier(.22,1,.36,1);--ease-in:cubic-bezier(.4,0,1,1);--ease-swift:cubic-bezier(.2,0,0,1);--ease-spring:cubic-bezier(.34,1.56,.64,1);
  --mask-ring:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);
}

/* ───────── Base type ───────── */
${S} .bs{--bs-ink:var(--text-1);--bs-mute:var(--text-3);--bs-line:var(--border);--bs-card:var(--surface-2);--bs-dim:var(--text-3);
  color:var(--text-1);font-family:var(--font-ui);-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;font-feature-settings:"kern" 1;letter-spacing:-.006em}
html body ${S} :is(h1,h2,h3){font-family:var(--font-ui)!important;font-weight:600!important;font-style:normal;text-transform:none!important;color:var(--text-1)!important}
html body ${S} h1{margin:0!important;font-size:30px!important;line-height:34px!important;letter-spacing:-.03em!important}
html body ${S} .bs-panel h2{margin:0;font-size:22px!important;line-height:28px!important;letter-spacing:-.022em!important}
html body ${S} :is(.bs-quick,.bs-sr-empty) h2{margin:0;font-size:18px!important;line-height:24px!important;letter-spacing:-.015em!important}
${S} .bs-sub{margin:8px 0 0;max-width:620px;font-size:15px;line-height:22px;color:var(--text-2)}
${S} :is(.bs-ep small,.bs-v-t,.bs-mcount,.bs-cost,.bs-step i,.bs-range output){font-variant-numeric:tabular-nums}
${S} svg{flex:none}

/* ───────── Shared control behaviour ───────── */
${S} :is(.bs-btn,.bs-chip,.bs-ep,.bs-genre,.bs-style,.bs-vcard,.bs-ctile,.bs-look,.bs-mode,.bs-sw,.bs-step,.bs-switch,.bs-vplay,.bs-play,.bs-yt-acct,.bs-mrow,.bs-qmore,.tdd-btn,.bs-crumb2 button){
  cursor:pointer;-webkit-tap-highlight-color:transparent;
  transition:background-color var(--dur-fast) var(--ease-out),border-color var(--dur-fast) var(--ease-out),color var(--dur-fast) var(--ease-out),box-shadow var(--dur-fast) var(--ease-out),transform var(--dur) var(--ease-out),opacity var(--dur-fast),filter var(--dur-fast)}
${S} :is(button,summary,a,[role="radio"],[role="switch"],[tabindex="0"]):focus-visible{outline:none!important;box-shadow:var(--ring)!important}
${S} :is(.bs-btn,.bs-chip):disabled{opacity:.45;cursor:not-allowed;pointer-events:none;transform:none}

/* ───────── Buttons ───────── */
${S} .bs-btn{position:relative;isolation:isolate;display:inline-flex;align-items:center;justify-content:center;gap:8px;height:38px;padding:0 16px;border-radius:var(--r-md);
  border:1px solid var(--border);background:var(--surface-3);box-shadow:var(--edge-top);color:var(--text-1);
  font:600 14px/16px var(--font-ui);letter-spacing:-.005em;white-space:nowrap;filter:none}
${S} .bs-btn svg{width:16px;height:16px}
${S} .bs-btn:hover{background:var(--surface-4);border-color:var(--border-hover)}
${S} .bs-btn:active{transform:scale(.98);background:#2C2C30}
/* Primary: red with a gloss line on top and a darker lip at the bottom (Higgsfield's 3D CTA). */
${S} .bs-btn.is-primary{border:0;color:#fff;background:linear-gradient(180deg,#FF4553 0%,#FF3040 55%,#F22E3D 100%);box-shadow:var(--shadow-cta);text-shadow:0 1px 0 rgba(120,0,10,.25)}
${S} .bs-btn.is-primary:hover{background:linear-gradient(180deg,#FF4553 0%,#FF3040 55%,#F22E3D 100%);box-shadow:var(--shadow-cta-hover);filter:brightness(1.04)}
${S} .bs-btn.is-primary:active{transform:translateY(1px) scale(.985);box-shadow:inset 0 1px 0 rgba(255,255,255,.18),inset 0 -1px 0 var(--red-700),0 2px 8px -4px rgba(var(--red-rgb),.5)}
${S} .bs-btn.is-primary:disabled{background:#2A2A2E;color:rgba(245,242,236,.38);box-shadow:none;text-shadow:none;opacity:1}
${S} .bs-btn.is-primary:focus-visible{box-shadow:var(--shadow-cta),var(--ring)!important}
/* Small labels on red use the deeper red so white text stays readable (4.6:1). */
${S} :is(.bs-sr-acts,.bs-crumb2) .bs-btn.is-primary{background:linear-gradient(180deg,#EE3442 0%,var(--red-600) 100%)}
/* Busy: keep the label, add a spinner. */
${S} .bs-btn[aria-busy="true"]::before{content:"";width:14px;height:14px;border-radius:50%;border:2px solid currentColor;border-right-color:transparent;animation:bsSpin .8s linear infinite;opacity:.9}
/* Ghost */
${S} :is(.bs-nav>.bs-btn:not(.is-primary),[data-bs-back],[data-bs-sedit].bs-btn,[data-bs-stoggle].bs-btn:not(.is-primary),[data-bs-scapx],.bs-quick-f [data-bs-sclose]){background:transparent;border-color:transparent;box-shadow:none;color:var(--text-2)}
${S} :is(.bs-nav>.bs-btn:not(.is-primary),[data-bs-back],[data-bs-sedit].bs-btn,[data-bs-stoggle].bs-btn:not(.is-primary),[data-bs-scapx],.bs-quick-f [data-bs-sclose]):hover{background:rgba(255,255,255,.06);border-color:transparent;color:var(--text-1)}
${S} :is(.bs-nav>.bs-btn:not(.is-primary),[data-bs-back],[data-bs-sedit].bs-btn,[data-bs-stoggle].bs-btn:not(.is-primary),[data-bs-scapx],.bs-quick-f [data-bs-sclose]):active{background:rgba(255,255,255,.09)}
/* Soft red: secondary emphasis. */
${S} :is([data-bs-smake],[data-bs-snow],[data-bs-suggest],[data-bs-supgrade]).bs-btn,${S} .bs-sr-line.is-ask .bs-qmore{background:var(--red-tint-10);border:1px solid var(--red-tint-20);box-shadow:none;color:var(--red-300);text-shadow:none;filter:none}
${S} :is([data-bs-smake],[data-bs-snow],[data-bs-suggest],[data-bs-supgrade]).bs-btn:hover,${S} .bs-sr-line.is-ask .bs-qmore:hover{background:var(--red-tint-14);border-color:var(--red-tint-32);color:#FFC2C7}
${S} :is([data-bs-smake],[data-bs-snow],[data-bs-suggest],[data-bs-supgrade]).bs-btn:active{transform:scale(.98);background:var(--red-tint-20)}
${S} :is([data-bs-smake],[data-bs-snow],[data-bs-suggest]).bs-btn:disabled{background:var(--red-tint-06);color:var(--red-300)}
${S} .bs-btn.bs-btn-lg{height:46px;padding:0 22px;border-radius:12px;font-size:15px;margin-top:0}
${S} .bs-btn.bs-btn-lg svg{width:18px;height:18px}
/* The credit estimate inside a make-now button (Higgsfield's "Generate ✦ 80"). */
${S} .bs-cost{display:inline-flex;align-items:center;height:16px;margin-left:2px;padding-left:9px;border-left:1px solid rgba(255,255,255,.32);font-weight:500;opacity:.86}
${S} .bs-btn:disabled .bs-cost{border-left-color:currentColor;opacity:.6}
/* Inline text actions */
${S} .bs-qmore{display:inline-flex;align-items:center;border:0;background:none;padding:0;color:var(--text-2);font:500 13px/18px var(--font-ui);text-decoration:underline;text-decoration-color:rgba(245,242,236,.28);text-underline-offset:3px;border-radius:4px}
${S} .bs-qmore:hover{color:var(--text-1);text-decoration-color:currentColor}

/* ───────── Inputs ───────── */
${S} :is(.bs-input,.bs-select,.bs-qin,.tdd-btn){box-sizing:border-box;height:42px;padding:0 14px;border-radius:12px;background:rgba(0,0,0,.28);border:1px solid var(--border);
  box-shadow:inset 0 1px 2px rgba(0,0,0,.35);color:var(--text-1);font:400 14px/20px var(--font-ui);letter-spacing:-.006em;outline:none}
${S} :is(.bs-input,.bs-qin)::placeholder{color:var(--text-4)}
${S} :is(.bs-input,.bs-select,.bs-qin,.tdd-btn):hover{border-color:var(--border-strong)}
${S} :is(.bs-input,.bs-select,.bs-qin):focus,${S} .tdd-btn[aria-expanded="true"]{outline:none!important;border-color:rgba(var(--red-rgb),.7)!important;box-shadow:inset 0 1px 2px rgba(0,0,0,.35),0 0 0 4px rgba(var(--red-rgb),.18)!important}
${S} .tdd-btn:focus-visible{outline:none!important;border-color:rgba(var(--red-rgb),.7)!important;box-shadow:inset 0 1px 2px rgba(0,0,0,.35),0 0 0 4px rgba(var(--red-rgb),.18)!important}
${S} :is(.bs-input,.bs-qin)[aria-invalid="true"]{border-color:var(--err);box-shadow:0 0 0 4px rgba(255,107,107,.16)}
${S} textarea:is(.bs-input,.bs-qin){height:auto;padding:11px 14px;line-height:20px;resize:vertical}
${S} input[type="search"].bs-input{padding-left:38px;background:rgba(0,0,0,.28) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23F5F2EC' stroke-opacity='.5' stroke-width='2' stroke-linecap='round'%3E%3Ccircle cx='11' cy='11' r='7'/%3E%3Cpath d='m20 20-3.5-3.5'/%3E%3C/svg%3E") 13px 50%/16px no-repeat}
${S} input[type="time"].bs-qin{font-variant-numeric:tabular-nums;color-scheme:dark}
${S} .tdd-btn{padding:0 12px 0 14px}
${S} .tdd-chev{opacity:.55;transition:transform var(--dur) var(--ease-out)}
${S} .bs-label,${S} .bs-quick small,${S} .bs-wz-approve>small,${S} .bs-srow .bs-label{font:500 13px/16px var(--font-ui);letter-spacing:0;text-transform:none;color:var(--text-2)}
${S} .bs-field{gap:6px}
${S} .bs-quick small{display:block;margin-top:12px}
${S} .bs-range input[type="range"]{accent-color:var(--red-500)}
${S} .bs-range output{font-size:13px;color:var(--text-3)}
/* Custom colour: the picked colour inside a rainbow ring, so it never reads as one more white swatch. */
${S} :is(.bs-range,.bs-sws) input[type="color"]{flex:none;width:28px;height:28px;padding:0;border:0;border-radius:50%;background:conic-gradient(#ff3b30,#ffd400,#4ade80,#00e5ff,#5b6cff,#ff4fa3,#ff3b30);overflow:hidden;cursor:pointer;transition:transform var(--dur-fast) var(--ease-out)}
${S} :is(.bs-range,.bs-sws) input[type="color"]:hover{transform:scale(1.08)}
${S} :is(.bs-range,.bs-sws) input[type="color"]::-webkit-color-swatch-wrapper{padding:3px}
${S} :is(.bs-range,.bs-sws) input[type="color"]::-webkit-color-swatch{box-shadow:0 0 0 2px var(--bg)}
${S} :is(.bs-range,.bs-sws) input[type="color"]::-webkit-color-swatch{border:0;border-radius:50%}
${S} :is(.bs-range,.bs-sws) input[type="color"]::-moz-color-swatch{border:0;border-radius:50%}
/* "More options" on Captions: the fields inside the disclosure get the same spacing as the step's own fields. */
${S} .bs-cap-more>.bs-field+.bs-field{margin-top:16px}
${S} .bs-cap-more>.bs-note{margin-top:14px}
/* Dropdown menu (on <body>) */
${OPEN} .tdd-pop{padding:6px;border-radius:14px;border:1px solid var(--border-strong);background:var(--glass);-webkit-backdrop-filter:blur(24px) saturate(160%);backdrop-filter:blur(24px) saturate(160%);box-shadow:var(--shadow-modal);font-family:var(--font-ui)}
${OPEN} .tdd-pop .tdd-opt{min-height:36px;border-radius:8px;color:var(--text-1);font-size:14px;transition:background var(--dur-fast)}
${OPEN} .tdd-pop .tdd-opt:hover,${OPEN} .tdd-pop .tdd-opt:focus-visible{background:rgba(255,255,255,.06)}
${OPEN} .tdd-pop .tdd-opt.is-on{background:transparent;font-weight:500}
${OPEN} .tdd-pop .tdd-opt.is-on i{color:var(--red-500);font-weight:700}
${OPEN} .tdd-pop .tdd-group{font-size:11.5px;font-weight:600;letter-spacing:.02em;color:var(--text-4)}

/* ───────── Chips ───────── */
${S} .bs-chip{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 12px;border-radius:var(--r-pill);background:rgba(255,255,255,.04);border:1px solid var(--border);color:var(--text-2);font:500 13px/16px var(--font-ui);letter-spacing:0}
${S} .bs-chip svg{width:13px;height:13px}
${S} .bs-chip:hover{background:rgba(255,255,255,.07);border-color:var(--border-hover);color:var(--text-1)}
${S} .bs-chip:active{transform:scale(.97)}
${S} .bs-chip.is-on,${S} .bs-chip[aria-pressed="true"],${S} .bs-chip[aria-selected="true"]{background:var(--red-tint-14);border-color:rgba(var(--red-rgb),.55);color:#FFD6DA;box-shadow:inset 0 1px 0 rgba(255,255,255,.06);font-weight:500}
${S} .bs-chip.is-on::before{content:"";width:12px;height:12px;margin-left:-2px;background:${CHECK} center/12px no-repeat;opacity:.9}
${S} .bs-chip[role="tab"].is-on::before{display:none}
${S} .bs-chip.is-locked{opacity:.55;border-style:dashed}
${S} .bs-mcount{display:inline-grid;place-items:center;min-width:18px;height:18px;margin-left:2px;padding:0 5px;border-radius:999px;background:rgba(255,255,255,.1);font:600 11px/1 var(--font-ui);font-style:normal;color:var(--text-1)}
${S} .bs-chip.is-on .bs-mcount{background:var(--red-500);color:#fff}
${S} .bs-about-tools .bs-chip{height:28px;padding:0 10px;font-size:12.5px}

/* ───────── Switches ───────── */
${S} .bs-switch{position:relative;flex:none;width:40px;height:24px;padding:0;border:0;border-radius:999px;background:#3A3A3F;box-shadow:inset 0 1px 2px rgba(0,0,0,.25)}
${S} .bs-switch i{position:absolute;top:2px;left:2px;width:20px;height:20px;border-radius:999px;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.35),0 2px 6px rgba(0,0,0,.25);transform-origin:left center;transition:transform var(--dur-slow) var(--ease-swift)}
${S} .bs-switch:hover{background:#45454B}
${S} .bs-switch[aria-checked="true"]{background:var(--red-500)}
${S} .bs-switch[aria-checked="true"]:hover{background:#FF4553}
${S} .bs-switch[aria-checked="true"] i{transform:translateX(16px);transform-origin:right center}
${S} .bs-switch:active i{transform:scaleX(1.14)}
${S} .bs-switch[aria-checked="true"]:active i{transform:translateX(16px) scaleX(1.14)}
${S} .bs-switch:focus-visible{box-shadow:0 0 0 4px rgba(var(--red-rgb),.22)!important}
${S} .bs-toggle{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:40px;font:500 14px/20px var(--font-ui);color:var(--text-1)}
${S} .bs-quick .bs-toggle{margin-top:6px;padding:10px 14px;border-radius:12px;background:rgba(255,255,255,.03);border:1px solid var(--border-subtle)}
${S} .bs-quick .bs-toggle small{margin:0;font:500 14px/20px var(--font-ui);color:var(--text-1)}

/* ───────── Page header (list) ───────── */
${S} .bs.bs-series{padding-top:8px;padding-bottom:56px}
${S} .bs-crumb2{gap:8px;min-height:32px;font:400 13px/16px var(--font-ui);color:var(--text-3)}
${S} .bs-crumb2 button:not(.bs-btn){margin:0 -6px;padding:6px;border-radius:8px;color:var(--text-2);font:inherit}
${S} .bs-crumb2 button:not(.bs-btn):hover{color:var(--text-1);background:rgba(255,255,255,.05)}
${S} .bs-crumb2 b{font-weight:500;color:var(--text-1)}
${S} .bs-sr-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px 24px;flex-wrap:wrap;margin:clamp(16px,3.6vh,40px) 0 28px}
${S} .bs-sr-head>div{min-width:0;flex:1 1 360px}
${S} .bs-sr-head .bs-btn{flex:none}
/* Page and step headings in the landing page's serif (Lora), like its headings. */
html body ${S} .bs-sr-head h1{font-family:'Lora',Georgia,'Times New Roman',serif!important;font-weight:400!important;letter-spacing:-.025em!important}
html body ${S} .bs-panel h2{font-family:'Lora',Georgia,'Times New Roman',serif!important;font-weight:500!important;letter-spacing:-.015em!important}

/* ───────── Series grid and cards ───────── */
${S} .bs-series .bs-eps{grid-template-columns:repeat(auto-fill,minmax(min(100%,290px),1fr));gap:16px;max-width:none}
${S} .bs-series .bs-ep{position:relative;gap:4px;padding:8px 8px 14px;border-radius:var(--r-xl);
  background:linear-gradient(180deg,rgba(255,255,255,.035),rgba(255,255,255,.012) 60%),var(--surface-2);border:1px solid var(--border);
  box-shadow:var(--edge-top),0 16px 40px -24px rgba(0,0,0,.8);color:var(--text-1)}
${S} .bs-series .bs-ep:hover{transform:translateY(-2px);border-color:var(--border-hover);box-shadow:var(--edge-top),0 24px 48px -20px rgba(0,0,0,.85)}
${S} .bs-series .bs-sr-card.is-on{border-color:var(--border);box-shadow:var(--edge-top),0 16px 40px -24px rgba(0,0,0,.8),inset 0 -40px 60px -40px rgba(var(--red-rgb),.18)}
${S} .bs-series .bs-sr-card.is-on:hover{border-color:var(--border-hover);box-shadow:var(--edge-top),0 24px 48px -20px rgba(0,0,0,.85),inset 0 -40px 60px -40px rgba(var(--red-rgb),.22)}
${S} .bs-series .bs-ep-pic.is-ban{aspect-ratio:2.2;margin:0 0 10px;border-radius:var(--r-lg);overflow:hidden;background:#141416}
${S} .bs-series .bs-ep-pic.is-ban>img:first-child{border-radius:0;transition:transform 400ms var(--ease-out),opacity .25s}
${S} .bs-series .bs-sr-card:hover .bs-ep-pic.is-ban>img:first-child{transform:scale(1.035)}
/* Gradient hairline over the media (Higgsfield's card border). */
${S} .bs-series .bs-ep-pic::after{content:"";position:absolute;inset:0;z-index:1;border-radius:inherit;padding:1px;pointer-events:none;background:var(--edge-media);
  -webkit-mask:var(--mask-ring);-webkit-mask-composite:xor;mask:var(--mask-ring);mask-composite:exclude}
/* The old rules make this a flex column with align-items:baseline, so the name sized to its full text and ran past
   the card (hard cut, no "…"). Stretch it so the name gets the card's width and its own ellipsis can show. */
${S} .bs-series .bs-ep-row{gap:3px;padding:0 8px;align-items:stretch;min-width:0}
${S} .bs-series .bs-ep-row strong{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:600 15px/20px var(--font-ui);letter-spacing:-.01em;color:var(--text-1)}
${S} .bs-series .bs-ep-row small{font:400 12.5px/18px var(--font-ui);color:var(--text-3);white-space:normal}
${S} .bs-series .bs-sr-line{display:block;margin:2px 8px 0;padding:0;font:400 12.5px/18px var(--font-ui);color:var(--text-2)}
${S} .bs-series .bs-sr-line.is-bad{color:var(--err)}
${S} .bs-series .bs-sr-line.is-ask{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:6px;padding:8px 8px 8px 10px;border-radius:var(--r-sm);background:var(--red-tint-10);border:1px solid var(--red-tint-14);color:#FFD6DA}
${S} .bs-series .bs-sr-line.is-ask .bs-qmore{flex:none;height:28px;margin:0;padding:0 10px;border-radius:var(--r-sm);font:600 12.5px/1 var(--font-ui);text-decoration:none}
${S} .bs-series .bs-sr-acts{gap:6px;margin:auto 8px 0;padding-top:12px;border-top:1px solid var(--border-subtle)}
/* Actions sit on the card's bottom edge so a row of cards lines up; the line above keeps 10px clear of them. */
${S} .bs-series .bs-sr-card>:nth-last-child(2){margin-bottom:10px}
/* Every card has the same two action rows, pinned to its bottom: the card's main action full width on top (Turn on
   when off, Make one now when on), then Open channel, Settings and Turn off. Cards in a row are equal height
   (grid stretch), so the buttons line up across the row whatever text sits above them. */
${S} .bs-series .bs-sr-acts{display:flex;flex-wrap:wrap;align-items:center}
${S} .bs-series .bs-sr-acts .bs-btn{height:32px;padding:0 10px;border-radius:var(--r-sm);font-size:13px;font-weight:500}
${S} .bs-series .bs-sr-acts .bs-btn.is-primary{font-weight:600}
${S} .bs-series .bs-sr-acts :is([data-bs-smake],[data-bs-stoggle].is-primary){order:-1;flex:1 0 100%;height:34px}
${S} .bs-series .bs-sr-acts [data-bs-stoggle]:not(.is-primary){margin-left:auto}
/* Status pill on the banner */
${S} .bs-ep-yt{left:10px;bottom:10px;z-index:2;display:inline-flex;align-items:center;gap:6px;height:22px;padding:0 9px 0 8px;box-sizing:border-box;border-radius:999px;
  background:rgba(10,10,11,.62);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,.10);
  font:600 11.5px/14px var(--font-ui);letter-spacing:.02em;color:var(--text-1)}
${S} .bs-ep-yt::before{content:"";flex:none;width:6px;height:6px;border-radius:50%;background:rgba(255,255,255,.35)}
${S} .bs-sr-card.is-on .bs-ep-yt::before{background:var(--red-500);box-shadow:0 0 0 3px rgba(var(--red-rgb),.22);animation:srPulse 2s ease-in-out infinite}
${S} .bs-ep-yt.is-bad{color:var(--text-2)}
${S} .bs-ep-yt.is-warn{color:#FFE2A8}
${S} .bs-ep-yt.is-warn::before{background:var(--warn);box-shadow:0 0 0 3px rgba(245,184,61,.2)}
${S} .bs-ep-yt.is-ask{background:rgba(10,10,11,.62);color:#FFD6DA}
${S} .bs-ep-yt.is-ask::before{background:var(--red-500)}
@keyframes srPulse{0%,100%{opacity:1}50%{opacity:.55}}
/* "Create new series": a slim full-width strip after the cards ("add another"), not a card-sized empty box. It is
   still a big, clear target, and it doesn't stretch any card row. Plus on the left, title and helper beside it. */
${S} .bs-series .bs-ep.is-new{grid-column:1/-1;order:99;display:grid;grid-template-columns:auto auto;grid-template-rows:auto auto;column-gap:14px;row-gap:1px;align-content:center;justify-content:center;justify-items:start;
  min-height:76px;padding:12px 20px;border:1px dashed rgba(255,255,255,.16);background:transparent;box-shadow:none;text-align:left}
${S} .bs-series .bs-ep.is-new .bs-ep-pic{grid-row:1/3;align-self:center;width:auto;min-height:0;aspect-ratio:auto;margin:0;border:0;background:none;overflow:visible}
${S} .bs-series .bs-ep.is-new .bs-ep-pic::after{display:none}
${S} .bs-series .bs-ep.is-new strong{align-self:end}
${S} .bs-series .bs-ep.is-new small{align-self:start}
${S} .bs-series .bs-ep-plus{width:44px;height:44px;border:0;border-radius:50%;background:var(--surface-3);box-shadow:var(--edge-top),0 8px 20px -10px rgba(0,0,0,.7);color:var(--text-1);transition:background var(--dur) var(--ease-out),color var(--dur) var(--ease-out),transform var(--dur) var(--ease-out)}
${S} .bs-series .bs-ep-plus svg{width:20px;height:20px}
${S} .bs-series .bs-ep.is-new strong{padding:0;font:600 14px/20px var(--font-ui);color:var(--text-1)}
${S} .bs-series .bs-ep.is-new small{padding:0;font:400 12.5px/18px var(--font-ui);color:var(--text-3)}
${S} .bs-series .bs-ep.is-new:hover{transform:none;border-color:rgba(var(--red-rgb),.55);background:var(--red-tint-06);box-shadow:none}
${S} .bs-series .bs-ep.is-new:hover .bs-ep-plus{background:var(--red-tint-14);color:var(--red-400);transform:scale(1.04)}
${S} .bs-series .bs-ep.is-new:active{transform:scale(.99)}
/* Skeleton cards while the list loads (shown only after 300ms, so a fast load never flashes them) */
${S} .bs-series .bs-ep.bs-skel-card{pointer-events:none;animation:srIn var(--dur-slow) var(--ease-out) 300ms both}
${S} .bs-skel{position:relative;display:block;overflow:hidden;background:#1A1A1D;border-radius:10px}
${S} .bs-skel::after{content:"";position:absolute;inset:0;transform:translateX(-100%);background:linear-gradient(90deg,transparent,rgba(255,255,255,.06),transparent);animation:srSkel 1.4s ease-in-out infinite}
${S} .bs-skel.is-ban{aspect-ratio:2.2;margin-bottom:12px;border-radius:var(--r-lg)}
${S} .bs-skel.is-l1{width:58%;height:14px;margin:2px 8px 8px}
${S} .bs-skel.is-l2{width:82%;height:11px;margin:0 8px 16px}
${S} .bs-skel-acts{display:flex;gap:6px;margin:0 8px;padding-top:12px;border-top:1px solid var(--border-subtle)}
${S} .bs-skel-acts .bs-skel{width:96px;height:32px;border-radius:var(--r-sm)} ${S} .bs-skel-acts .bs-skel+.bs-skel{width:72px}
@keyframes srSkel{to{transform:translateX(100%)}}
@keyframes srIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
/* Empty state (no series yet): hero and how it works, centred in the page height so there is no void below. */
${S} .bs-sr-hero{position:relative;isolation:isolate;display:flex;flex-direction:column;justify-content:flex-start;gap:clamp(32px,5vh,56px);padding-top:clamp(8px,3vh,32px);padding-bottom:clamp(8px,4vh,40px);animation:srIn var(--dur-slow) var(--ease-out) both}
${S} .bs-sr-hero-c{display:flex;flex-direction:column;align-items:center;text-align:center}
/* The gradient fill paints only inside the box, so the box keeps room for descenders (y, p) below the last line. */
html body ${S} .bs-sr-hero h1{margin:0 0 -.14em!important;padding-bottom:.22em;max-width:1000px;font-family:'Lora',Georgia,'Times New Roman',serif!important;font-size:clamp(38px,4.2vw,62px)!important;line-height:1.04!important;letter-spacing:-.025em!important;font-weight:400!important;text-wrap:balance;
  background:linear-gradient(180deg,#FFFFFF 30%,rgba(245,242,236,.72));-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent}
${S} .bs-sr-hero-p{max-width:560px;margin:12px 0 0;font:400 16px/24px var(--font-ui);color:var(--text-2)}
${S} .bs-sr-hero-acts{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:center;gap:10px;margin-top:22px}
/* "Start on a channel you already have": a ghost button that opens its channel list (a native disclosure). */
${S} .bs-sr-add.bs-sr-hero-add{position:relative;margin:0;font-size:13px}
${S} .bs-sr-add.bs-sr-hero-add>summary{height:46px;margin:0;padding:0 18px;border-radius:12px;font:600 14px/1 var(--font-ui);color:var(--text-1);background:rgba(255,255,255,.04);border:1px solid var(--border);box-shadow:var(--edge-top)}
${S} .bs-sr-add.bs-sr-hero-add>summary::before{display:none}
${S} .bs-sr-add.bs-sr-hero-add>summary:hover{background:rgba(255,255,255,.08);border-color:var(--border-hover)}
${S} .bs-sr-add.bs-sr-hero-add[open]>summary{border-color:var(--border-hover)}
${S} .bs-sr-add.bs-sr-hero-add .bs-chips{position:absolute;left:50%;top:calc(100% + 8px);z-index:5;transform:translateX(-50%);width:max-content;max-width:min(420px,90vw);justify-content:center;padding:10px;border-radius:14px;background:var(--glass);-webkit-backdrop-filter:blur(24px) saturate(160%);backdrop-filter:blur(24px) saturate(160%);border:1px solid var(--border-strong);box-shadow:var(--shadow-modal)}
${S} .bs-sr-pill{display:inline-flex;align-items:center;gap:8px;max-width:100%;margin:18px 0 0;padding:6px 12px 6px 7px;border-radius:999px;background:rgba(255,255,255,.04);border:1px solid var(--border-subtle);font:400 12.5px/17px var(--font-ui);color:var(--text-3);text-align:left}
${S} .bs-sr-pill i{display:grid;place-items:center;flex:none;width:18px;height:18px;border-radius:50%;background:rgba(255,255,255,.08);font:600 11px/1 var(--font-ui);font-style:normal;color:var(--text-2)}
/* The banner: a wide red panel (like a launch banner). Words and buttons on the left; on the right a canvas of a
   series at work: today's episode, an agent's note, a line to the episodes still to come, the brief, the post. */
${S} .bs-srb{position:relative;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.05fr);width:100%;max-width:1240px;margin:0 auto;height:clamp(300px,46vh,440px);border-radius:28px;overflow:hidden;isolation:isolate;container-type:inline-size;
  background:radial-gradient(rgba(255,255,255,.07) 1px,transparent 1.4px) 0 0/18px 18px,linear-gradient(105deg,#FF3B4E 0%,#D61F45 38%,#8E1745 72%,#4A1038 100%);
  box-shadow:0 0 0 1px rgba(255,255,255,.08),0 40px 90px -40px rgba(var(--red-rgb),.55),0 30px 70px -30px rgba(0,0,0,.9);animation:srIn var(--dur-slow) var(--ease-out) both}
${S} .bs-srb-c{position:relative;z-index:2;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;padding:0 0 0 clamp(24px,4.4cqw,56px);text-align:left}
${S} .bs-srb-eyebrow{margin:0 0 clamp(8px,1.4vh,14px);font:600 clamp(11px,1cqw,13px)/1 var(--font-ui);letter-spacing:.22em;text-transform:uppercase;color:rgba(255,255,255,.86)}
html body ${S} .bs-srb h1{margin:0 0 -.14em!important;padding-bottom:.18em;max-width:none;font-family:'Lora',Georgia,'Times New Roman',serif!important;font-weight:500!important;font-size:clamp(24px,min(3.3cqw,5.6vh),46px)!important;line-height:1.04!important;letter-spacing:-.03em!important;
  background:none!important;-webkit-text-fill-color:#fff!important;color:#fff!important;text-shadow:0 2px 24px rgba(80,0,20,.25)}
${S} .bs-srb-p{max-width:30em;margin:clamp(8px,1.6vh,16px) 0 0;font:400 clamp(13px,1.25cqw,16px)/1.5 var(--font-ui);color:rgba(255,255,255,.84)}
${S} .bs-srb .bs-sr-hero-acts{justify-content:flex-start;margin-top:clamp(12px,2.6vh,24px)}
${S} .bs-srb .bs-sr-add.bs-sr-hero-add .bs-chips{left:0;transform:none}
${S} .bs-srb-go.bs-btn{height:clamp(40px,5.4vh,48px);padding:0 20px;border:0;border-radius:12px;background:#fff;color:#14070B;font:600 15px/1 var(--font-ui);box-shadow:0 10px 28px -10px rgba(40,0,10,.55)}
${S} .bs-srb-go.bs-btn:hover{background:#fff;filter:none;transform:translateY(-1px)}
${S} .bs-srb-go svg{color:#FF3040}
${S} .bs-srb .bs-sr-add.bs-sr-hero-add>summary{height:clamp(40px,5.4vh,48px);background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.28);color:#fff}
${S} .bs-srb .bs-sr-pill{max-width:min(100%,30em);background:rgba(0,0,0,.18);border-color:rgba(255,255,255,.16);color:rgba(255,255,255,.8)}
/* The canvas pieces, placed in percent of the right half so they scale with the banner. */
${S} .bs-srb-canvas{position:relative;min-width:0;height:100%;font-family:var(--font-ui)}
${S} .bs-srb-canvas>*{position:absolute;margin:0}
${S} .bs-srb-lab{display:inline-flex;align-items:center;gap:6px;font:500 clamp(11px,1.05cqw,14px)/1 var(--font-ui);color:rgba(255,255,255,.9)}
${S} .bs-srb-lab svg{width:1.15em;height:1.15em}
${S} .bs-srb-lab.is-a{left:6%;top:7%}
${S} .bs-srb-lab.is-b{left:66%;top:7%}
${S} .bs-srb-ep{overflow:hidden;border-radius:clamp(12px,1.6cqw,20px);border:clamp(3px,.4cqw,5px) solid #FF8A97;background:#2a0a14;box-shadow:0 24px 50px -20px rgba(30,0,10,.7)}
${S} .bs-srb-ep img{display:block;width:100%;height:100%;object-fit:cover}
${S} .bs-srb-ep.is-main{left:6%;top:15%;width:54%;aspect-ratio:16/9;transform:rotate(-1.5deg)}
${S} .bs-srb-ep.is-main img{object-position:50% 50%}
${S} .bs-srb-play{position:absolute;left:50%;top:50%;display:grid;place-items:center;width:18%;aspect-ratio:1;transform:translate(-50%,-50%);border-radius:50%;background:rgba(255,255,255,.92);box-shadow:0 8px 20px rgba(0,0,0,.35)}
${S} .bs-srb-play::after{content:"";width:38%;aspect-ratio:1;margin-left:8%;background:#FF3040;clip-path:polygon(12% 0,100% 50%,12% 100%)}
${S} .bs-srb-ep.is-main figcaption{position:absolute;left:5%;top:7%;display:flex;align-items:center;gap:8px;padding:6px 10px 6px 6px;border-radius:12px;background:rgba(20,4,10,.45);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,.25);color:#fff}
${S} .bs-srb-ep.is-main figcaption svg{width:clamp(20px,2.4cqw,30px);height:clamp(20px,2.4cqw,30px);flex:none}
${S} .bs-srb-ep.is-main figcaption span{display:flex;flex-direction:column;gap:1px;min-width:0}
${S} .bs-srb-ep.is-main figcaption b{font:600 clamp(11px,1.15cqw,14px)/1.15 var(--font-ui)}
${S} .bs-srb-ep.is-main figcaption small{font:400 clamp(10px,.95cqw,12px)/1.2 var(--font-ui);opacity:.85}
${S} .bs-srb-ep.is-b,${S} .bs-srb-ep.is-c{width:30%;aspect-ratio:16/9;border-width:clamp(2px,.3cqw,4px)}
${S} .bs-srb-ep.is-b{left:66%;top:15%;transform:rotate(2.5deg)}
${S} .bs-srb-ep.is-c{left:68%;top:45%;transform:rotate(-2deg)}
${S} .bs-srb-ep.is-b img{object-position:50% 50%}
${S} .bs-srb-ep.is-c img{object-position:50% 50%}
${S} .bs-srb-ep.is-b figcaption,${S} .bs-srb-ep.is-c figcaption{position:absolute;left:8%;bottom:6%;padding:3px 7px;border-radius:7px;background:rgba(20,4,10,.55);font:600 clamp(9px,.9cqw,11.5px)/1.2 var(--font-ui);color:#fff}
${S} .bs-srb-bubble{z-index:3;left:30%;top:70%;display:flex;flex-direction:column;gap:3px;padding:10px 14px;border-radius:12px;background:#FF5C6E;box-shadow:0 14px 30px -14px rgba(40,0,10,.7);color:#fff}
${S} .bs-srb-bubble b{font:500 clamp(10px,1cqw,12.5px)/1 var(--font-ui);opacity:.8}
${S} .bs-srb-bubble span{font:600 clamp(11px,1.1cqw,14px)/1.2 var(--font-ui);white-space:nowrap}
${S} .bs-srb-line{left:59%;top:22%;width:8%;height:12%;overflow:visible;fill:none;stroke:#FF8A97;stroke-width:3;stroke-linecap:round}
${S} .bs-srb-dot{width:clamp(9px,1.1cqw,14px);aspect-ratio:1;border-radius:50%;background:#FF8A97;box-shadow:0 0 0 3px rgba(255,138,151,.25)}
${S} .bs-srb-dot.is-1{left:calc(59% - .7%);top:calc(22% + 12% - 1.6%)}
${S} .bs-srb-dot.is-2{left:calc(67% - .9%);top:calc(22% - 1.6%)}
html body ${S} .bs-srb-note{z-index:2;left:-2%;bottom:-9%;width:27%;padding:clamp(10px,1.4cqw,18px);border-radius:6px;background:#FFC9D0;box-shadow:0 18px 36px -18px rgba(40,0,10,.7);transform:rotate(-4deg);
  font-family:'Caveat',cursive!important;font-weight:600!important;font-size:clamp(15px,1.7cqw,22px)!important;line-height:1.15!important;color:#4A1022}
${S} .bs-srb-posted{z-index:3;right:4%;bottom:9%;display:inline-flex;align-items:center;gap:8px;padding:8px 14px 8px 8px;border-radius:999px;background:rgba(255,255,255,.95);box-shadow:0 14px 30px -12px rgba(30,0,10,.6);font:600 clamp(11px,1.1cqw,13.5px)/1 var(--font-ui);color:#14070B;white-space:nowrap}
${S} .bs-srb-posted svg{width:clamp(18px,2cqw,24px);height:clamp(18px,2cqw,24px)}
${S} .bs-srb-cursor{width:clamp(14px,1.5cqw,20px);height:clamp(14px,1.5cqw,20px);fill:#FFD9DE;filter:drop-shadow(0 2px 4px rgba(0,0,0,.35))}
${S} .bs-srb-cursor.is-1{z-index:4;left:27%;top:66%;transform:rotate(-12deg)}
${S} .bs-srb-cursor.is-2{z-index:4;left:93%;bottom:20%}
@media (max-width:900px){
  ${S} .bs-srb{grid-template-columns:minmax(0,1fr);height:auto;padding:28px 0}
  ${S} .bs-srb-canvas{display:none}
  html body ${S} .bs-srb h1{font-size:34px!important}
}
/* How it works: three cards, each with the agent bots that do that step (Artist; Script, Voice and Editor; Publish). */
${S} .bs-sr-how{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:clamp(24px,3.2vw,52px);width:100%;max-width:1040px;margin:0 auto;padding:0;list-style:none}
${S} .bs-sr-how li{display:flex;flex-direction:column;justify-content:space-between;gap:12px;aspect-ratio:4/3;min-width:0;padding:clamp(14px,2.2vh,22px);border-radius:18px;background:rgba(255,255,255,.025);border:1px solid var(--border-subtle);box-shadow:var(--edge-top)}
${S} .bs-sr-bots{display:flex;align-items:center;flex:none;padding-left:8px}
${S} .bs-sr-bots svg{width:clamp(36px,6vh,52px);height:clamp(36px,6vh,52px);margin-left:-8px;flex:none;filter:drop-shadow(0 6px 10px rgba(0,0,0,.45))}
${S} .bs-sr-how li>span:last-child{display:flex;flex-direction:column;gap:3px;min-width:0}
${S} .bs-sr-how b{font:600 clamp(13.5px,2vh,16px)/1.3 var(--font-ui);color:var(--text-1)}
${S} .bs-sr-how small{font:400 clamp(12px,1.7vh,13.5px)/1.4 var(--font-ui);color:var(--text-3)}
/* One screen, no scrolling (desktop): the empty page fills the window under the top bar, and every size follows the
   window's height as well as its width, so the headline, banner and steps all fit. */
@media (min-width:901px){
  .content:has(> #panel-series.active .bs-series.is-empty){padding-top:0;padding-bottom:0;overflow-y:hidden}
  ${S} .bs.bs-series.is-empty{display:flex;flex-direction:column;height:calc(100dvh - var(--app-chrome-h,64px));padding-top:clamp(10px,2.6vh,28px);padding-bottom:clamp(12px,3vh,32px);overflow:hidden}
  ${S} .bs-series.is-empty .bs-crumb2{flex:none}
  ${S} .bs-series.is-empty .bs-sr-hero{flex:1;min-height:0;justify-content:center;gap:clamp(14px,3.6vh,44px);padding:0}
  ${S} .bs-series.is-empty .bs-sr-hero-acts{margin-top:clamp(10px,2.6vh,24px)}
  ${S} .bs-series.is-empty .bs-sr-hero-acts .bs-btn-lg{height:clamp(40px,5.6vh,50px)}
  ${S} .bs-series.is-empty .bs-sr-pill{margin-top:clamp(8px,1.8vh,18px)}
  ${S} .bs-series.is-empty .bs-sr-how{max-width:min(1100px,calc(clamp(104px,24vh,250px) * 4 / 3 * 3 + 2 * clamp(24px,3.2vw,52px)))}
  /* The cards keep their picture's shape: the row narrows until three of them fit the height left. */
}
/* A faint dot grid behind the whole Series page (like the banner's), fixed so it doesn't scroll with the page. */
.content:has(> #panel-series.active){background-image:radial-gradient(rgba(255,255,255,.075) 1px,transparent 1.5px);background-size:22px 22px;background-attachment:local}
/* No red glow behind the Series page. */
#panel-series.content-glow::before{display:none}
@media (max-width:640px){
  html body ${S} .bs-sr-hero h1{font-size:36px!important;line-height:1.06!important}
  ${S} .bs-sr-hero h1 br{display:none}
  ${S} .bs-sr-hero-p{font-size:15px;line-height:22px}
  ${S} .bs-sr-hero-acts{flex-direction:column;align-items:stretch;width:100%}
  ${S} .bs-sr-hero-acts .bs-btn,${S} .bs-sr-add.bs-sr-hero-add>summary{width:100%;justify-content:center}
  ${S} .bs-sr-hero{min-height:0;justify-content:flex-start;gap:32px;margin-top:12px}
  ${S} .bs-sr-how{grid-template-columns:minmax(0,1fr)}
  ${S} .bs-sr-how li{aspect-ratio:auto;flex-direction:row;align-items:center;justify-content:flex-start}
}
/* Plan-limit notice and "start on a channel you have" */
${S} .bs-sr-cap{gap:10px;margin:24px 0 6px;padding:18px 20px 18px 22px;border-radius:16px;border:1px solid var(--border);background:var(--surface-2);box-shadow:inset 3px 0 0 var(--red-500),var(--edge-top)}
${S} .bs-sr-cap b{font:600 15px/20px var(--font-ui);letter-spacing:-.01em;color:var(--text-1)}
${S} .bs-sr-cap p{font:400 13.5px/20px var(--font-ui);color:var(--text-2)}
${S} .bs-sr-cap-acts .bs-btn{height:32px;padding:0 12px;border-radius:var(--r-sm);font-size:13px}
${S} .bs-sr-add{margin-top:28px;font:400 13px/18px var(--font-ui);color:var(--text-2)}
${S} :is(.bs-sr-add,.bs-cap-more)>summary{display:inline-flex;align-items:center;gap:8px;margin:0 0 12px;padding:6px 10px 6px 8px;border-radius:var(--r-sm);list-style:none;font:500 13px/18px var(--font-ui);color:var(--text-2);cursor:pointer;transition:background var(--dur-fast),color var(--dur-fast)}
${S} :is(.bs-sr-add,.bs-cap-more)>summary::-webkit-details-marker{display:none}
${S} :is(.bs-sr-add,.bs-cap-more)>summary::before{content:"";width:6px;height:6px;margin:0 3px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(-45deg);transition:transform var(--dur) var(--ease-out)}
${S} :is(.bs-sr-add,.bs-cap-more)[open]>summary::before{transform:rotate(45deg)}
${S} :is(.bs-sr-add,.bs-cap-more)>summary:hover{color:var(--text-1);background:rgba(255,255,255,.05)}

/* ───────── Modal (Daily series settings) ───────── */
${S} .bs-player{background:rgba(0,0,0,.64);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}
${S} .bs-quick{width:min(520px,calc(100vw - 32px));gap:8px;padding:24px;border-radius:var(--r-2xl);background:var(--glass);-webkit-backdrop-filter:blur(28px) saturate(160%);backdrop-filter:blur(28px) saturate(160%);border:1px solid var(--border-strong);box-shadow:var(--shadow-modal);color:var(--text-1)}
${S} .bs-quick>h2{margin-bottom:2px}
${S} .bs-yt-sub,${S} .bs-yt-note{font:400 13px/19px var(--font-ui);color:var(--text-3)}
${S} .bs-yt-note.is-bad,${S} .bs-yt-msg.is-bad,${S} .bs-note.is-bad{color:var(--err)}
${S} .bs-yt-msg{font:500 13px/18px var(--font-ui);color:var(--text-2)}
${S} .bs-yt-row{gap:8px;font:500 13px/18px var(--font-ui);color:var(--text-2)}
${S} .bs-yt-row .bs-qin,${S} .bs-yt-row .tdd-btn{height:40px}
${S} .bs-yt-row>label{font:500 13px/16px var(--font-ui);color:var(--text-2)}
/* Music footer: the count wraps as a line of its own; "Pick all …" and "No music" never break mid-phrase. */
${S} .bs-mfoot{flex-wrap:wrap;row-gap:6px}
${S} .bs-mfoot>span:last-child{white-space:nowrap}
${S} .bs-quick-f{gap:8px;margin-top:16px;padding-top:16px;border-top:1px solid var(--border-subtle)}
${S} .bs-quick-f .bs-sp{flex:1}
${S} .bs-sr-now{gap:8px;margin:8px 0 4px;padding:14px;border-radius:var(--r-lg);border:1px solid var(--red-tint-20);background:linear-gradient(180deg,var(--red-tint-06),rgba(var(--red-rgb),.02));box-shadow:var(--edge-top)}
${S} .bs-sr-now-h small{margin:0;font:600 14px/20px var(--font-ui);color:var(--text-1)}
${S} .bs-sr-now-h .bs-btn{height:32px;padding:0 12px;border-radius:var(--r-sm);font-size:13px}
${S} .bs-sr-hist{gap:6px;font:400 12.5px/18px var(--font-ui);color:var(--text-3)}
${S} .bs-sr-hist b{font-weight:500;color:var(--text-2)}
${S} .bs-sr-hist .is-bad{color:var(--err)}

/* ───────── Wizard: top bar and step bar ───────── */
${S} .bs-top{row-gap:14px}
${S} .bs-top-left{gap:10px}
${S} [data-bs-back].bs-btn{height:32px;padding:0 12px 0 8px;gap:4px;border-radius:var(--r-sm);font-size:13px;font-weight:500}
${S} .bs-top-left,${S} .bs-top-right{min-height:36px;align-items:center}
/* The top bar's Create series (last step) is the same action as "Create without one" below: kept secondary and small,
   so the step has one red CTA (Create and make it now) and the bar doesn't change height. */
${S} .bs-top-right .bs-btn.is-primary{height:34px;padding:0 14px;border:1px solid var(--border);border-radius:var(--r-sm);background:var(--surface-3);box-shadow:var(--edge-top);color:var(--text-1);text-shadow:none;font-size:13px}
${S} .bs-top-right .bs-btn.is-primary:hover{background:var(--surface-4);border-color:var(--border-hover);box-shadow:var(--edge-top);filter:none}
${S} .bs-top-right .bs-btn.is-primary:active{transform:scale(.98);box-shadow:var(--edge-top)}
${S} .bs-name{padding:4px 6px;font:600 17px/22px var(--font-ui);letter-spacing:-.015em;color:var(--text-1)}
${S} .bs-steps{position:relative;gap:0;padding:4px;border-radius:14px;background:rgba(255,255,255,.035);border:1px solid var(--border-subtle);box-shadow:var(--edge-top);scrollbar-width:none}
${S} .bs-steps::-webkit-scrollbar{display:none}
${S} .bs-step{position:relative;flex:none;gap:8px;height:34px;padding:0 12px 0 6px;border-radius:10px;background:transparent;color:var(--text-3);font:500 13px/16px var(--font-ui);box-shadow:none}
${S} .bs-step+.bs-step{margin-left:16px}
${S} .bs-step+.bs-step::before{content:"";position:absolute;left:-14px;top:50%;width:12px;height:2px;margin-top:-1px;border-radius:2px;background:rgba(255,255,255,.08);pointer-events:none}
${S} .bs-step.is-done+.bs-step::before{background:rgba(var(--red-rgb),.5)}
${S} .bs-step i{width:22px;height:22px;border-radius:50%;background:rgba(255,255,255,.06);color:var(--text-2);font:600 11.5px/1 var(--font-ui);transition:background var(--dur) var(--ease-out),box-shadow var(--dur) var(--ease-out)}
${S} .bs-step:hover{background:rgba(255,255,255,.05);color:var(--text-1)}
${S} .bs-step:active{transform:scale(.98)}
${S} .bs-step.is-on{background:rgba(255,255,255,.08);color:var(--text-1);box-shadow:var(--edge-top)}
${S} .bs-step.is-on i{background:var(--red-500);color:#fff;box-shadow:0 0 0 3px rgba(var(--red-rgb),.18)}
${S} .bs-step.is-done{color:var(--text-2)}
${S} .bs-step.is-done i{background:var(--red-tint-14);color:var(--red-400);font-weight:700}

/* ───────── Wizard: panel, fields, nav ───────── */
${S} .bs-edit{gap:24px}
${S} .bs-panel{gap:14px}
${S} .bs-host{gap:10px;font:400 14px/20px var(--font-ui);color:var(--text-2)}
${S} .bs-note{font:400 13px/19px var(--font-ui);color:var(--text-3)}
${S} .bs-nav{align-items:center;padding-top:14px;border-top:1px solid var(--border-subtle)}
${S} .bs-nav .bs-btn.is-primary svg{width:16px;height:16px;margin-right:-4px;transition:transform var(--dur) var(--ease-out)}
${S} .bs-nav .bs-btn.is-primary:hover svg{transform:translateX(2px)}
${S} .bs-mkbtns{gap:8px}

/* ───────── Pickers: genre, style, voice, captions, presets, modes ───────── */
${S} :is(.bs-genre,.bs-style,.bs-vcard,.bs-ctile,.bs-look,.bs-mode){position:relative;border:1px solid var(--border);background:var(--surface-2);box-shadow:var(--edge-top);color:var(--text-1)}
${S} :is(.bs-genre,.bs-style,.bs-ctile){border-radius:var(--r-lg);overflow:hidden}
${S} :is(.bs-vcard,.bs-look,.bs-mode){border-radius:var(--r-lg)}
${S} :is(.bs-genre,.bs-style,.bs-vcard,.bs-ctile,.bs-look,.bs-mode):hover{transform:translateY(-1px);border-color:var(--border-hover)}
${S} :is(.bs-genre,.bs-style,.bs-vcard,.bs-ctile,.bs-look,.bs-mode):active{transform:scale(.985)}
/* Selected: a 2px ring, light at the top and full red at the bottom, plus a red check badge. Hover never does this. */
${S} :is(.bs-genre,.bs-style,.bs-vcard,.bs-ctile,.bs-look,.bs-mode).is-on{border-color:rgba(var(--red-rgb),.38)!important;background:linear-gradient(180deg,rgba(var(--red-rgb),.02),rgba(var(--red-rgb),.07)),var(--surface-2);box-shadow:0 12px 32px -16px rgba(var(--red-rgb),.45),var(--edge-top)}
${S} :is(.bs-genre,.bs-style,.bs-vcard,.bs-ctile,.bs-look,.bs-mode).is-on::before{content:"";position:absolute;inset:0;z-index:3;border-radius:inherit;padding:2px;pointer-events:none;
  background:linear-gradient(to bottom,rgba(var(--red-rgb),.42),var(--red-500));-webkit-mask:var(--mask-ring);-webkit-mask-composite:xor;mask:var(--mask-ring);mask-composite:exclude}
${S} :is(.bs-genre,.bs-style,.bs-ctile,.bs-look,.bs-mode).is-on::after{content:"";position:absolute;top:8px;right:8px;z-index:4;width:22px;height:22px;border-radius:50%;
  background:var(--red-500) ${CHECK} center/12px no-repeat;box-shadow:0 2px 8px rgba(var(--red-rgb),.5),inset 0 1px 0 rgba(255,255,255,.3);pointer-events:none}
${S} :is(.bs-look,.bs-mode).is-on::after{top:6px;right:6px;width:18px;height:18px;background-size:10px}
${S} .bs-vcheck{top:10px;right:10px;width:22px;height:22px;border-radius:50%;background:var(--red-500);color:transparent;font-size:0;
  background-image:${CHECK};background-position:center;background-size:12px;background-repeat:no-repeat;box-shadow:0 2px 8px rgba(var(--red-rgb),.5),inset 0 1px 0 rgba(255,255,255,.3)}
/* Genre cards: full-bleed clip, label on a bottom scrim, media zoom on hover. */
${S} .bs-genre{padding:0}
${S} .bs-genre :is(img,video){opacity:.82;transition:transform 400ms var(--ease-out),opacity var(--dur)}
${S} .bs-genre:hover :is(img,video),${S} .bs-genre.is-on :is(img,video){opacity:1}
${S} .bs-genre:hover :is(img,video){transform:scale(1.035)}
${S} .bs-genre span{left:0;right:0;bottom:0;z-index:2;padding:22px 12px 9px;background:linear-gradient(transparent,rgba(0,0,0,.72));font:600 14px/18px var(--font-ui);letter-spacing:-.01em;text-shadow:0 1px 2px rgba(0,0,0,.5)}
/* Style tiles */
${S} .bs-style{gap:0;padding:6px 6px 0;font:500 13px/18px var(--font-ui)}
${S} .bs-style img{border-radius:10px;background:#111}
${S} .bs-style>span{display:flex;align-items:center;gap:6px;min-width:0;padding:8px 4px 9px}
${S} .bs-sug{display:inline-flex;align-items:center;height:18px;margin-left:auto;padding:0 7px;border-radius:999px;background:var(--red-tint-14);color:var(--red-300);font:600 10.5px/1 var(--font-ui);font-style:normal;letter-spacing:.01em;white-space:nowrap}
/* The lists are fixed-height scrolling grids. Tiles clip their media (overflow:hidden), which drops their automatic
   minimum height to 0, so "auto" rows shrank into stripes. Rows take each tile's full height and the list scrolls. */
${S} .bs-styles,${S} .bs-vcards{padding:3px;grid-auto-rows:max-content;align-content:start}
${S} .bs-style img{flex:none;height:auto}
/* Voice cards */
${S} .bs-vcard{gap:10px;padding:12px}
${S} .bs-vface{width:36px;height:36px;flex-basis:36px;box-shadow:inset 0 1px 0 rgba(255,255,255,.25),0 4px 12px -4px rgba(0,0,0,.6)}
${S} .bs-vcard-top b{font:600 14px/18px var(--font-ui);letter-spacing:-.01em}
${S} .bs-vcard-top span{font:400 12px/16px var(--font-ui);color:var(--text-3)}
${S} :is(.bs-vplay,.bs-play){display:grid;place-items:center;flex:0 0 32px;width:32px;height:32px;padding:0;border:0;border-radius:50%;background:var(--surface-3);box-shadow:var(--edge-top),0 0 0 1px var(--border);color:var(--text-1)}
${S} :is(.bs-vplay,.bs-play):hover{background:var(--surface-4)}
${S} :is(.bs-vplay,.bs-play):active{transform:scale(.94)}
${S} .bs-vcard-play:has(.bs-vwave.is-playing) .bs-vplay{background:var(--red-500);box-shadow:0 4px 12px -4px rgba(var(--red-rgb),.6),inset 0 1px 0 rgba(255,255,255,.25);color:#fff}
${S} .bs-vwave i{background:rgba(255,255,255,.22)}
${S} .bs-vwave i.on{background:var(--red-500)}
${S} .bs-vcard.is-on .bs-vwave i:not(.on){background:rgba(255,255,255,.3)}
/* Caption tiles: the caption rendering is untouched; the frame gets the shared states. */
${S} .bs-ctile{gap:8px;padding:6px 6px 10px;font:500 13px/18px var(--font-ui)}
/* The sample (fixed 22px type, one or two lines, up to ~102×59px across its word cycle) must always fit its box.
   The box never shrinks below the sample plus padding, and on short windows the fitted grid no longer squeezes rows
   below their content (the old minmax(0,1fr) rows cut the second line off); the step's body scrolls instead. */
${S} .bs-ctile-pic{box-sizing:border-box;min-height:76px;padding:8px 6px;border-radius:10px}
${S} .bs-edit.is-fit .bs-ctiles{min-height:auto;margin-bottom:0;grid-template-rows:repeat(3,minmax(max-content,1fr))}
${S} .bs-edit.is-fit .bs-ctile-pic{min-height:76px}
/* Short windows: the fitted step squeezed the genre cards to 44px strips (min 96px for two rows) and the music list
   to a single row. Genre rows keep at least 80px; on short windows the Music step scrolls as one page instead of
   shrinking its list (its body was overflow:hidden, so the list was all that could give). */
${S} .bs-edit.is-fit .bs-genres{min-height:150px}
/* Fit mode keeps the compact mode cards (the base rule's 12px padding made the Video step overflow by a few px). */
${S} .bs-edit.is-fit .bs-mode{padding:9px 12px}
/* A closed "More options" keeps no bottom margin (it made the Captions step scroll by 12px for nothing). */
${S} .bs-cap-more:not([open])>summary{margin-bottom:0}
@media (max-height:860px){
  ${S} .bs-edit.is-fit .bs-pbody:has(> .bs-mlist){overflow-y:auto}
  ${S} .bs-edit.is-fit .bs-mlist{flex:none;max-height:none;overflow:visible}
}
/* The wizard uses the window's height. lib/brand-studio.js fitEditor() sizes the editor to the space left on screen,
   then takes off whatever still overflows, which was the page's own bottom padding (.content 48px + .bs 40px):
   the editor came out ~90px short with empty black below the footer. On Series in fit mode that padding goes,
   so the editor reaches the bottom of the window (fitEditor keeps its own 22px margin). */
html:has(#panel-series.active .bs-edit.is-fit) .content{padding-bottom:0}
/* The page's scrollbar came and went between steps (Make now overflowed by a few px), moving the centred column
   ~8px. Its space is always kept on Series, so the column sits at the same x on every step. */
html:has(#panel-series.active) .content{scrollbar-gutter:stable}
/* Root cause of the column shifting on some steps: the app's background scrim (.content.content-scrim::before) is
   inset -12px on every side, so .content could scroll 12px sideways, and a focus or scrollIntoView (Next, the step
   tabs) scrolled it, moving the whole page. On Series the scrim stays inside the page horizontally. */
html:has(#panel-series.active) .content::before{left:0;right:0}
${S} .bs:has(> .bs-edit.is-fit){padding-bottom:0}
/* Scroll areas (the step body and the style/voice/music lists) fade out at the bottom only while there is more to
   scroll, and the fade is gone at the end, so a cut row reads as "more below" and the last row is never left
   half-faded. A scroll-driven animation moves --sr-fade from 40px to 0 over the last 24px of scroll; a box that
   doesn't scroll has no timeline and keeps the initial 0 (no fade). No extra bottom padding: it made boxes that
   fit scroll by a few px, which switched the fade on over content that was all there. */
@property --sr-fade{syntax:"<length>";inherits:false;initial-value:0px}
@keyframes srFadeOut{from{--sr-fade:40px}to{--sr-fade:0px}}
${S} :is(.bs-edit.is-fit .bs-pbody,.bs-edit.is-fit .bs-mlist,.bs-styles,.bs-vcards){
  -webkit-mask-image:linear-gradient(#000 calc(100% - var(--sr-fade)),transparent);mask-image:linear-gradient(#000 calc(100% - var(--sr-fade)),transparent)}
@supports (animation-timeline:scroll()){
  ${S} :is(.bs-edit.is-fit .bs-pbody,.bs-edit.is-fit .bs-mlist,.bs-styles,.bs-vcards){animation:srFadeOut linear both;animation-timeline:scroll(self);animation-range:calc(100% - 24px) 100%}
}
@supports not (animation-timeline:scroll()){
  ${S} :is(.bs-edit.is-fit .bs-pbody,.bs-edit.is-fit .bs-mlist,.bs-styles,.bs-vcards){--sr-fade:28px}
}
/* The Daily series box scrolls on short screens: its Cancel/Save footer stays pinned at the bottom (solid, with a
   fade above it), so the cut is always under the fade and Save is always in reach. */
${S} .bs-player>.bs-quick .bs-quick-f{position:sticky;bottom:-24px;z-index:2;margin:16px -24px -24px;padding:16px 24px 24px;background:#1C1C1F;border-radius:0 0 var(--r-2xl) var(--r-2xl)}
${S} .bs-player>.bs-quick .bs-quick-f::before{content:"";position:absolute;left:0;right:0;bottom:100%;height:28px;background:linear-gradient(rgba(28,28,31,0),#1C1C1F);pointer-events:none;opacity:var(--sr-qfade)}
/* The fade shows only while there is more to scroll (same scroll-driven trick as above; a box that fits has none). */
@property --sr-qfade{syntax:"<number>";inherits:true;initial-value:0}
@keyframes srQFade{from{--sr-qfade:1}to{--sr-qfade:0}}
@supports (animation-timeline:scroll()){${S} .bs-player>.bs-quick{animation:srQFade linear both;animation-timeline:scroll(self);animation-range:calc(100% - 24px) 100%}}
@supports not (animation-timeline:scroll()){${S} .bs-player>.bs-quick{--sr-qfade:1}}
@media (max-width:640px){${S} .bs-player>.bs-quick .bs-quick-f{bottom:-20px;margin:16px -20px -20px;padding:16px 20px 20px;border-radius:0 0 18px 18px}}
/* Rows start on a clean edge when scrolled (snap), so the cut always falls inside the fade, not across a label. */
${S} .bs-edit.is-fit :is(.bs-styles,.bs-vcards){scroll-snap-type:y proximity;scroll-padding-top:3px}
${S} .bs-edit.is-fit :is(.bs-style,.bs-vcard){scroll-snap-align:start}
${S} .bs-ctile b{font-weight:500;padding:0 4px}
${S} .bs-look{padding:8px;font:500 12.5px/16px var(--font-ui)}
${S} .bs-look>span:first-child{border-radius:8px}
${S} .bs-mode{gap:3px;padding:12px;background:var(--surface-2)}
${S} .bs-mode b{font:600 13.5px/18px var(--font-ui);padding-right:20px}
${S} .bs-mode span{font:400 12px/16px var(--font-ui);color:var(--text-3)}
/* Colour swatches */
${S} .bs-sws{gap:10px;padding:4px}
${S} .bs-sw{width:28px;height:28px;border:1px solid rgba(255,255,255,.18);box-shadow:inset 0 1px 0 rgba(255,255,255,.2)}
${S} .bs-sw:hover{transform:scale(1.08)}
${S} .bs-sw.is-on{border-color:transparent;box-shadow:0 0 0 2px var(--bg),0 0 0 4px var(--red-500)}
/* Music rows */
${S} .bs-mrow{gap:10px;padding:6px 8px 6px 6px;border-radius:12px;border:1px solid var(--border);background:var(--surface-2);box-shadow:var(--edge-top)}
${S} .bs-mrow:hover{border-color:var(--border-hover);background:#1B1B1E}
${S} .bs-mrow.is-on{border-color:rgba(var(--red-rgb),.5);background:linear-gradient(180deg,var(--red-tint-06),rgba(var(--red-rgb),.03)),var(--surface-2)}
${S} .bs-mpick b{font:500 14px/18px var(--font-ui)}
${S} .bs-mpick small{font:400 12px/16px var(--font-ui);color:var(--text-3)}
${S} .bs-mbox{border-radius:7px;border:1.5px solid rgba(255,255,255,.28);color:transparent;font-size:0;transition:background var(--dur-fast),border-color var(--dur-fast)}
${S} .bs-mrow.is-on .bs-mbox{background:var(--red-500) ${CHECK} center/12px no-repeat;border-color:var(--red-500);box-shadow:0 2px 6px rgba(var(--red-rgb),.4)}
${S} .bs-mfoot{font:400 13px/18px var(--font-ui);color:var(--text-3)}
/* YouTube accounts */
${S} .bs-yt-acct{gap:10px;min-height:46px;padding:8px 12px;border-radius:12px;border:1px solid var(--border);background:var(--surface-2);box-shadow:var(--edge-top);color:var(--text-1);font:500 14px/18px var(--font-ui)}
${S} .bs-yt-acct:hover:not(:disabled){border-color:var(--border-hover);background:#1B1B1E}
${S} .bs-yt-acct.is-on{border-color:rgba(var(--red-rgb),.6);background:linear-gradient(180deg,var(--red-tint-06),rgba(var(--red-rgb),.03)),var(--surface-2);box-shadow:inset 0 0 0 1px rgba(var(--red-rgb),.45),var(--edge-top)}
${S} .bs-yt-acct.is-on::after{content:"";flex:none;width:20px;height:20px;border-radius:50%;background:var(--red-500) ${CHECK} center/11px no-repeat}
${S} .bs-yt-acct img{width:28px;height:28px}
${S} .bs-yt-acct em{color:var(--warn)}
${S} .bs-yt-acct:disabled{opacity:.6;cursor:not-allowed}
${S} .bs-srow{gap:10px;flex-wrap:wrap}
${S} .bs-field>[data-bs-sconnect]{align-self:flex-start}

/* ───────── Preview panel ───────── */
${S} .bs-preview{gap:12px;padding:12px;border-radius:var(--r-2xl);background:linear-gradient(180deg,rgba(255,255,255,.03),transparent 50%),var(--surface-1);border:1px solid var(--border);box-shadow:var(--edge-top),0 24px 60px -32px rgba(0,0,0,.8)}
${S} .bs-preview .bs-frame{border-radius:var(--r-lg);box-shadow:0 0 0 1px rgba(255,255,255,.06),0 18px 40px -20px rgba(0,0,0,.8)}
${S} .bs-preview .bs-frame::after{content:"";position:absolute;inset:0;z-index:3;border-radius:inherit;padding:1px;pointer-events:none;background:var(--edge-media);-webkit-mask:var(--mask-ring);-webkit-mask-composite:xor;mask:var(--mask-ring);mask-composite:exclude}
${S} .bs-frame-empty{border:1px dashed rgba(255,255,255,.12)!important;background:rgba(255,255,255,.015);box-shadow:none!important;font:400 13px/19px var(--font-ui);color:var(--text-3)}
${S} .bs-frame-empty::after{display:none}
/* Rows split by hairlines across the label and value columns; the narrow third column (play button) has none, so
   every line ends at the same place. */
/* Rows are a fixed 32px; the dividers are painted by the container every 32px, so each line spans the whole row
   (label, value and the Voice row's play button), and the play button sits inside its row at the right edge. */
${S} .bs-pv-rows{gap:0 12px;grid-auto-rows:32px;align-items:center;padding:0 8px;
  background:repeating-linear-gradient(to bottom,transparent 0 31px,var(--border-subtle) 31px 32px);background-size:100% 32px;background-repeat:repeat-y;
  -webkit-mask-image:linear-gradient(#000 calc(100% - 1px),transparent calc(100% - 1px));mask-image:linear-gradient(#000 calc(100% - 1px),transparent calc(100% - 1px))}
${S} .bs-pv-rows>:is(span,b){display:block;line-height:32px;border:0}
${S} .bs-pv-rows>i{width:26px}
${S} .bs-pv-rows span{font:400 12.5px/32px var(--font-ui);letter-spacing:0;text-transform:none;color:var(--text-3)}
${S} .bs-pv-rows b{font:500 13.5px/32px var(--font-ui);color:var(--text-1)}
${S} .bs-pv-rows .bs-play{width:26px;height:26px;flex-basis:26px;justify-self:end;align-self:center}
${S} .bs-pv-rows .bs-play svg{width:10px;height:10px}

/* ───────── Toast (on <body>, only while Series is open) ───────── */
${OPEN} .bs-toast{display:flex;align-items:center;gap:10px;max-width:min(520px,calc(100vw - 32px));padding:10px 14px;border-radius:12px;background:#1E1E21;border:1px solid var(--border-strong);box-shadow:var(--shadow-raise);color:var(--text-1);font:500 13.5px/19px var(--font-ui);letter-spacing:-.006em;animation:srToast 200ms var(--ease-out) both}
${OPEN} .bs-toast::before{content:"";flex:none;width:8px;height:8px;border-radius:50%;background:var(--red-500);box-shadow:0 0 0 3px rgba(var(--red-rgb),.2)}
@keyframes srToast{from{opacity:0;transform:translate(-50%,8px)}to{opacity:1;transform:translate(-50%,0)}}

/* ───────── Responsive ───────── */
@media (max-width:1060px){${S} .bs-edit{gap:16px}}
@media (max-width:760px){${S} .bs-series .bs-eps{gap:12px}}
@media (max-width:640px){
  html body ${S} h1{font-size:26px!important;line-height:30px!important}
  html body ${S} .bs-panel h2{font-size:20px!important;line-height:26px!important}
  ${S} .bs-sub{font-size:14px;line-height:20px}
  ${S} .bs-sr-head{margin:14px 0 20px}
  ${S} .bs-sr-head .bs-btn{width:100%}
  /* The header button already creates a series: no second, screen-tall dashed tile on a phone. */
  ${S} .bs-series:has(.bs-sr-head .bs-btn) .bs-ep.is-new{display:none}
  /* Create series (the wizard) had no side padding on phones: cards and fields touched the screen edge. */
  ${S} .bs:not(.bs-chan){padding-left:16px;padding-right:16px}
  /* Three caption tiles a row left a 92px box for a sample up to 102px wide: two a row on phones. */
  ${S} .bs-ctiles{grid-template-columns:repeat(2,minmax(0,1fr))}
  /* Schedule: the time zone wraps under the time instead of shrinking to "New York …". */
  ${S} .bs-srow .tdd{flex:1 1 100%;min-width:0}
  /* Music: a track's feel tags wrap to a second line instead of trailing off. */
  ${S} .bs-mpick small{white-space:normal;overflow:visible}
  ${S} .bs-series .bs-eps{grid-template-columns:minmax(0,1fr)}
  ${S} .bs-series .bs-sr-acts [data-bs-stoggle]{margin-left:0}
  ${S} .bs-step{padding:0 8px 0 6px}
  ${S} .bs-step+.bs-step{margin-left:12px}
  ${S} .bs-step+.bs-step::before{left:-11px;width:10px}
  ${S} .bs-quick{padding:20px;border-radius:18px}
  ${S} .bs-nav{flex-wrap:wrap}
  ${S} .bs-mkbtns{width:100%} ${S} .bs-mkbtns .bs-btn{flex:1 1 auto}
}
/* Touch: at least 44px to hit, without changing how things look. */
@media (pointer:coarse){
  ${S} :is(.bs-sr-acts .bs-btn,[data-bs-back],.bs-chip,.bs-vplay,.bs-play,.bs-switch,.bs-sw)::after{content:"";position:absolute;left:50%;top:50%;width:max(100%,44px);height:max(100%,44px);transform:translate(-50%,-50%)}
  ${S} :is(.bs-chip,.bs-vplay,.bs-play,.bs-sw){position:relative}
}
@media (prefers-reduced-motion:reduce){
  ${S} *,${OPEN} .bs-toast{animation-duration:1ms!important;animation-iteration-count:1!important;transition-duration:120ms!important}
  ${S} :is(.bs-ep,.bs-genre,.bs-style,.bs-vcard,.bs-ctile,.bs-look,.bs-mode,.bs-sw,.bs-ep-plus):hover,${S} :is(.bs-genre:hover,.bs-sr-card:hover) :is(img,video){transform:none!important}
  ${S} .bs-skel::after,${S} .bs-sr-card.is-on .bs-ep-yt::before{animation:none!important}
}
`
