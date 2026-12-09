/**
 * Caption looks and background music shared by the server (lib/tubeops-mcp.js, lib/series.js) and the browser
 * (the Series page in lib/brand-studio.js). No server-only imports here.
 */

/** Caption looks, as in the app's caption picker (dashboard FV_CAPTION_LOOKS). */
export const CAPTION_LOOKS = {
  // The caption styles offered in the Captions step (lib/brand-studio.js), in its order. Railway draws the spoken word
  // on its own (mode 'word', or 'box' for a coloured box behind it), one word at a time or two stacked (group).
  // Sizes: Railway draws size × (the frame's short side / 720), so on 1080p these come out at 66–75px: about 6–7% of a
  // wide video's height and 66–75px on a 1080×1920 Short, the middle of what caption guides give (4–8% of the height
  // for wide video; 60–75px for Shorts). One-word styles a little bigger than two-line ones.
  bold_stroke: { name: 'Bold Stroke', font: 'TikTok Sans', size: 48, color: '#ffffff', hl: '#ffffff', shadow: false, stroke: true, strokeColor: '#000000', strokeW: 6, upper: true, mode: 'word', group: 1 },
  red_highlight: { name: 'Red Highlight', font: 'TikTok Sans', size: 45, color: '#ffffff', hl: '#ff2b2b', shadow: true, stroke: false, upper: true, mode: 'word', group: 2, glowWord: true },
  sleek: { name: 'Sleek', font: 'Montserrat', size: 45, color: '#ffffff', hl: '#ffffff', shadow: false, stroke: false, glow: '#ffffff', upper: true, mode: 'word', group: 2 },
  karaoke_box: { name: 'Karaoke', font: 'Montserrat', size: 45, color: '#ffffff', hl: '#ffffff', box: '#7c3aed', shadow: true, stroke: false, upper: true, mode: 'box', group: 2 },
  majestic: { name: 'Majestic', font: 'Anton', size: 50, color: '#ffffff', hl: '#ffffff', shadow: true, stroke: false, upper: true, italic: true, mode: 'word', group: 2 },
  beast_word: { name: 'Beast', font: 'Luckiest Guy', size: 48, color: '#ffffff', hl: '#ffffff', shadow: false, stroke: true, strokeColor: '#000000', strokeW: 7, upper: true, italic: true, mode: 'word', group: 1 },
  elegant: { name: 'Elegant', font: 'Cinzel', size: 48, color: '#ffffff', hl: '#ffffff', shadow: true, stroke: false, mode: 'word', group: 1 },
  pixel: { name: 'Pixel', font: 'Silkscreen', size: 44, color: '#ffffff', hl: '#ffffff', shadow: false, stroke: true, strokeColor: '#000000', strokeW: 4, upper: true, mode: 'word', group: 1 },
  clarity: { name: 'Clarity', font: 'Montserrat', size: 48, color: '#ffffff', hl: '#ffffff', shadow: true, stroke: false, lower: true, mode: 'word', group: 1 },
  bold: { name: 'Bold yellow', font: 'Montserrat', size: 66, color: '#ffffff', hl: '#ffd400', shadow: false, stroke: true, strokeColor: '#000000', strokeW: 4 },
  clean: { name: 'Clean white', font: 'Montserrat', size: 58, color: '#ffffff', hl: '#ffffff', shadow: true, stroke: false },
  outline: { name: 'Heavy outline', font: 'Anton', size: 70, color: '#ffffff', hl: '#ff3b30', shadow: false, stroke: true, strokeColor: '#000000', strokeW: 6 },
  doc: { name: 'Documentary', font: 'Montserrat', size: 54, color: '#ffffff', hl: '#ffffff', shadow: true, stroke: false },
  comic: { name: 'Comic pop', font: 'Bangers', size: 66, color: '#ffffff', hl: '#00e5ff', shadow: false, stroke: true, strokeColor: '#000000', strokeW: 4 },
  mono: { name: 'Minimal', font: 'Montserrat', size: 50, color: '#ffffff', hl: '#ffffff', shadow: true, stroke: false },
  hormozi: { name: 'Hormozi', font: 'Anton', size: 66, color: '#ffffff', hl: '#2bdc6c', shadow: true, stroke: true, strokeColor: '#000000', strokeW: 3, upper: true },
  beast: { name: 'MrBeast', font: 'Luckiest Guy', size: 68, color: '#ffd400', hl: '#3dff6e', shadow: false, stroke: true, strokeColor: '#000000', strokeW: 8, upper: true },
  karaoke: { name: 'Karaoke', font: 'Montserrat', size: 56, color: '#ffffff', hl: '#ffd400', shadow: true, stroke: true, strokeColor: '#000000', strokeW: 3 },
  cinematic: { name: 'Cinematic', font: 'Montserrat', size: 58, color: '#f5efe0', hl: '#e8c77a', shadow: true, stroke: false },
  minimal: { name: 'Modern minimal', font: 'Montserrat', size: 58, color: '#ffffff', hl: '#ff5a72', shadow: true, stroke: false },
  casefile: { name: 'Case file', font: 'Permanent Marker', size: 56, color: '#f2efe6', hl: '#ff4d4d', shadow: true, stroke: false },
  neon: { name: 'Neon', font: 'Anton', size: 66, color: '#ffffff', hl: '#29f0ff', shadow: true, stroke: true, strokeColor: '#6a00ff', strokeW: 4, upper: true },
  kids: { name: 'Kids bubbly', font: 'Baloo 2', size: 66, color: '#ffffff', hl: '#ffcf2e', shadow: false, stroke: true, strokeColor: '#5b2bd1', strokeW: 6 },
  explainer: { name: 'Explainer', font: 'Baloo 2', size: 100, color: '#ffffff', hl: '#ffffff', shadow: true, stroke: true, strokeColor: '#000000', strokeW: 3, y: 0.78, noPunct: true },
}
export const DEFAULT_CAPTIONS = 'bold'

/** The caption styles the Captions step shows, in order (the ones Railway draws word by word). */
export const CAPTION_STYLES = ['bold_stroke', 'red_highlight', 'sleek', 'karaoke_box', 'majestic', 'beast_word', 'elegant', 'pixel', 'clarity']

/**
 * What a caption look adds to a video's caption settings beyond font, size and colours: its height and punctuation,
 * and for the word-by-word styles how Railway draws them (src/lib/karaokeAss.js buildStyledAss in the backend).
 */
export function captionFx(look) {
  if (!look) return {}
  const out = {}
  if (look.y) { out.y = look.y; out.noPunct = !!look.noPunct }
  if (look.mode) {
    Object.assign(out, { mode: look.mode, group: look.group || 1, upper: !!look.upper, lower: !!look.lower, italic: !!look.italic, glowWord: !!look.glowWord })
    if (look.glow) out.glow = look.glow
    if (look.box) out.box = look.box
  }
  return out
}

/** Background music, as the app's music picker (dashboard FV_MUSIC). */
export const MUSIC = [
  { id: 'pulse', name: 'Pulse Drive', url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3' },
  { id: 'groove', name: 'Night Groove', url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3' },
  { id: 'energy', name: 'High Energy', url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3' },
  { id: 'chill', name: 'Chill Wave', url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-8.mp3' },
  { id: 'cinematic', name: 'Cinematic Rise', url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-16.mp3' },
  { id: 'algorithms', name: 'Algorithms', url: 'https://files.freemusicarchive.org/storage-freemusicarchive-org/music/ccCommunity/Chad_Crouch/Arps/Chad_Crouch_-_Algorithms.mp3' },
]
