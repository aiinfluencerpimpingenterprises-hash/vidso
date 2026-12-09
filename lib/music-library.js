/**
 * Background music for videos and daily series, sorted by niche, as FacelessReels-style presets: pick several and a
 * video gets one of them at random.
 *
 * Every track is by Kevin MacLeod (incompetech.com), free under Creative Commons Attribution 4.0, which allows
 * monetized YouTube videos as long as the video's description credits the track (musicCredit; lib/youtube-auto.js
 * adds it to every upload that uses one). Picked 2026-12-09 from incompetech's catalogue: instrumental, 2 to 5½
 * minutes, steady enough to sit under narration. Files are our copies on Cloudflare (MUSIC_BASE), downloaded from
 * incompetech.com/music/royalty-free/mp3-royaltyfree/ and renamed to plain file names.
 */

// Uploaded 2026-12-09 as the folder "TubeOps music upload" (from the Desktop), so the tracks sit one folder deeper.
export const MUSIC_BASE = 'https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/TubeOps%20music%20upload/music'

/** The niches the presets are sorted by: the five channel types, then two moods any channel can use. */
export const MUSIC_NICHES = [
  { id: 'history', name: 'History', note: 'Epic, ancient and medieval' },
  { id: 'documentary', name: 'Documentary', note: 'Serious and cinematic' },
  { id: 'education', name: 'Education', note: 'Light and curious' },
  { id: 'kids', name: 'Kids', note: 'Playful and gentle' },
  { id: 'storytelling', name: 'Storytelling', note: 'Fantasy and adventure' },
  { id: 'mystery', name: 'Mystery', note: 'Eerie and suspenseful' },
  { id: 'calm', name: 'Calm', note: 'Ambient and reflective' },
]

/** id, title (as incompetech names it), niche, length, incompetech's mood tags, and its file under MUSIC_BASE. */
export const MUSIC_LIBRARY = [
  { id: 'km-crusade', title: "Crusade", niche: 'history', length: '3:19', feel: "Dark, Epic, Somber, Suspenseful", file: 'history/crusade.mp3' },
  { id: 'km-death-of-kings', title: "Death of Kings", niche: 'history', length: '2:24', feel: "Dark, Epic, Somber", file: 'history/death-of-kings.mp3' },
  { id: 'km-tempting-secrets', title: "Tempting Secrets", niche: 'history', length: '3:02', feel: "Dark, Epic, Uplifting, Somber", file: 'history/tempting-secrets.mp3' },
  { id: 'km-hero-down', title: "Hero Down", niche: 'history', length: '3:34', feel: "Epic, Intense, Somber", file: 'history/hero-down.mp3' },
  { id: 'km-minima', title: "Minima", niche: 'history', length: '3:34', feel: "Driving, Epic, Intense, Mysterious, Suspenseful", file: 'history/minima.mp3' },
  { id: 'km-curse-of-the-scarab', title: "Curse of the Scarab", niche: 'history', length: '5:27', feel: "Dark, Epic, Action, Driving", file: 'history/curse-of-the-scarab.mp3' },
  { id: 'km-stay-the-course', title: "Stay the Course", niche: 'documentary', length: '4:32', feel: "Suspenseful, Dark, Calming", file: 'documentary/stay-the-course.mp3' },
  { id: 'km-immersed', title: "Immersed", niche: 'documentary', length: '4:09', feel: "Calming, Mystical, Relaxed, Somber", file: 'documentary/immersed.mp3' },
  { id: 'km-river-of-io', title: "River of Io", niche: 'documentary', length: '4:09', feel: "Driving, Mysterious, Suspenseful", file: 'documentary/river-of-io.mp3' },
  { id: 'km-floating-cities', title: "Floating Cities", niche: 'documentary', length: '3:04', feel: "Somber, Relaxed, Mystical, Calming", file: 'documentary/floating-cities.mp3' },
  { id: 'km-danse-morialta', title: "Danse Morialta", niche: 'documentary', length: '3:56', feel: "Calming, Relaxed, Somber, Uplifting", file: 'documentary/danse-morialta.mp3' },
  { id: 'km-promises-to-keep', title: "Promises to Keep", niche: 'documentary', length: '5:04', feel: "Calming, Somber, Uplifting", file: 'documentary/promises-to-keep.mp3' },
  { id: 'km-pleasant-porridge', title: "Pleasant Porridge", niche: 'education', length: '2:51', feel: "Calming, Grooving, Relaxed", file: 'education/pleasant-porridge.mp3' },
  { id: 'km-getting-it-done', title: "Getting it Done", niche: 'education', length: '3:30', feel: "Bright, Grooving, Relaxed", file: 'education/getting-it-done.mp3' },
  { id: 'km-werq', title: "Werq", niche: 'education', length: '2:42', feel: "Bright, Grooving, Relaxed", file: 'education/werq.mp3' },
  { id: 'km-bleeping-demo', title: "Bleeping Demo", niche: 'education', length: '3:34', feel: "Bright, Grooving, Relaxed", file: 'education/bleeping-demo.mp3' },
  { id: 'km-almost-new', title: "Almost New", niche: 'education', length: '3:23', feel: "Bright, Calming, Mysterious", file: 'education/almost-new.mp3' },
  { id: 'km-neon-laser-horizon', title: "Neon Laser Horizon", niche: 'education', length: '2:59', feel: "Grooving, Bright, Uplifting", file: 'education/neon-laser-horizon.mp3' },
  { id: 'km-teddy-bear-waltz', title: "Teddy Bear Waltz", niche: 'kids', length: '3:15', feel: "Bouncy, Bright, Relaxed", file: 'kids/teddy-bear-waltz.mp3' },
  { id: 'km-glitter-blast', title: "Glitter Blast", niche: 'kids', length: '2:58', feel: "Bouncy, Bright, Grooving", file: 'kids/glitter-blast.mp3' },
  { id: 'km-onion-capers', title: "Onion Capers", niche: 'kids', length: '2:15', feel: "Bouncy, Bright, Relaxed", file: 'kids/onion-capers.mp3' },
  { id: 'km-doobly-doo', title: "Doobly Doo", niche: 'kids', length: '3:28', feel: "Bouncy, Bright, Relaxed", file: 'kids/doobly-doo.mp3' },
  { id: 'km-digital-lemonade', title: "Digital Lemonade", niche: 'kids', length: '3:00', feel: "Bouncy, Bright, Relaxed", file: 'kids/digital-lemonade.mp3' },
  { id: 'km-flying-kerfuffle', title: "Flying Kerfuffle", niche: 'kids', length: '4:10', feel: "Bouncy, Bright, Uplifting", file: 'kids/flying-kerfuffle.mp3' },
  { id: 'km-enchanted-journey', title: "Enchanted Journey", niche: 'storytelling', length: '4:30', feel: "Bright, Calming, Mystical, Uplifting", file: 'storytelling/enchanted-journey.mp3' },
  { id: 'km-frost-waltz', title: "Frost Waltz", niche: 'storytelling', length: '2:15', feel: "Calming, Mysterious, Mystical", file: 'storytelling/frost-waltz.mp3' },
  { id: 'km-midnight-tale', title: "Midnight Tale", niche: 'storytelling', length: '2:42', feel: "Calming, Relaxed", file: 'storytelling/midnight-tale.mp3' },
  { id: 'km-the-pyre', title: "The Pyre", niche: 'storytelling', length: '3:53', feel: "Eerie, Epic, Mystical, Somber", file: 'storytelling/the-pyre.mp3' },
  { id: 'km-magistar', title: "Magistar", niche: 'storytelling', length: '3:12', feel: "Driving, Epic, Mystical", file: 'storytelling/magistar.mp3' },
  { id: 'km-melodie-victoria', title: "Melodie Victoria", niche: 'storytelling', length: '4:01', feel: "Bright, Calming, Mystical", file: 'storytelling/melodie-victoria.mp3' },
  { id: 'km-scp-x5x-outer-thoughts', title: "SCP-x5x (Outer Thoughts)", niche: 'mystery', length: '3:36', feel: "Dark, Mysterious, Somber", file: 'mystery/scp-x5x-outer-thoughts.mp3' },
  { id: 'km-scp-x6x-hopes', title: "SCP-x6x (Hopes)", niche: 'mystery', length: '3:30', feel: "Dark, Mysterious, Somber", file: 'mystery/scp-x6x-hopes.mp3' },
  { id: 'km-vanishing', title: "Vanishing", niche: 'mystery', length: '3:55', feel: "Dark, Eerie, Mysterious", file: 'mystery/vanishing.mp3' },
  { id: 'km-myst-on-the-moor', title: "Myst on the Moor", niche: 'mystery', length: '3:49', feel: "Dark, Eerie, Mystical", file: 'mystery/myst-on-the-moor.mp3' },
  { id: 'km-ossuary-3-words', title: "Ossuary 3 - Words", niche: 'mystery', length: '3:57', feel: "Dark, Eerie, Mysterious", file: 'mystery/ossuary-3-words.mp3' },
  { id: 'km-secrets-of-the-schoolyard', title: "Secrets of the Schoolyard", niche: 'mystery', length: '2:58', feel: "Dark, Mysterious", file: 'mystery/secrets-of-the-schoolyard.mp3' },
  { id: 'km-morning', title: "Morning", niche: 'calm', length: '2:33', feel: "Bright, Calming, Relaxed", file: 'calm/morning.mp3' },
  { id: 'km-evening', title: "Evening", niche: 'calm', length: '3:06', feel: "Bright, Calming, Relaxed", file: 'calm/evening.mp3' },
  { id: 'km-dreamer', title: "Dreamer", niche: 'calm', length: '3:24', feel: "Calming, Relaxed", file: 'calm/dreamer.mp3' },
  { id: 'km-fresh-air', title: "Fresh Air", niche: 'calm', length: '4:54', feel: "Calming, Relaxed", file: 'calm/fresh-air.mp3' },
  { id: 'km-mana-two-part-1', title: "Mana Two - Part 1", niche: 'calm', length: '3:54', feel: "Calming, Relaxed", file: 'calm/mana-two-part-1.mp3' },
  { id: 'km-late-night-radio', title: "Late Night Radio", niche: 'calm', length: '4:24', feel: "Calming, Relaxed", file: 'calm/late-night-radio.mp3' },
]

export const musicUrl = (track) => (track ? `${MUSIC_BASE}/${track.file}` : '')
export const trackById = (id) => MUSIC_LIBRARY.find((t) => t.id === id) || null
export const tracksFor = (niche) => MUSIC_LIBRARY.filter((t) => t.niche === niche)
/** The library track a music link plays, or null (older music from elsewhere has no credit to give). */
export const trackForUrl = (url) => MUSIC_LIBRARY.find((t) => musicUrl(t) === String(url || '')) || null

/** The credit Kevin MacLeod asks for in a YouTube video's description, as incompetech.com words it. */
export function musicCredit(track) {
  if (!track) return ''
  return `Music: "${track.title}" Kevin MacLeod (incompetech.com)\nLicensed under Creative Commons: By Attribution 4.0\nhttps://creativecommons.org/licenses/by/4.0/`
}

/** The tracks a new channel of this genre starts with: its own niche's presets. */
export const defaultMusicFor = (genre) => tracksFor(MUSIC_NICHES.some((n) => n.id === genre) ? genre : 'calm').map((t) => t.id)
