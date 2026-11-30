/**
 * Visual styles for AI-generated scenes. Each style is a prompt fragment that
 * every scene image in a video shares, so the whole video looks like one piece.
 * Sample images live in https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/styles/<id>.jpg (same subject in each style).
 */

/**
 * The best looks for faceless channels, picked from 223: every stick-figure and anime/manga look, plus the top 50 and ranked best first inside
 * each group: the 15 proven on big faceless channels, then the strongest of the rest
 * (anime, comic, horror, history, explainer). Dropped looks map to the closest one below.
 */
/**
 * Every look that has a prompt and a sample. Only the proven ones below are offered.
 *
 * Writing a prompt for the twelve on offer (tested on Z-Image Turbo, the model that draws the scenes, Nov 2026):
 * - Say HOW it is drawn, never WHAT is drawn. Image models draw every noun: "gothic halls" turned a Utah canyon
 *   and a modern office into cathedrals, "town sets" put a village in a kitchen, "small stars" put stars in it.
 * - Describe one character, never "people", "everyone" or "figures": those words add a crowd.
 * - Anything about a face, skin, hair or body goes in `who` (and `whoFinish`), which is left out when a scene
 *   says "nobody in it". In the main prompt it drew a giant floating head over a pile of dust.
 * `finish` is said again after the scene, `mono` takes colour words out of the scene (a "red T-shirt" is painted
 * red whatever the style says), and `plan` tells the scene planner what this look can't show.
 */
const ALL_STYLES = [
  // Drawn
  { id: 'stick', name: 'Stick figure', group: 'Drawn', prompt: 'simple stick figure doodle, black marker lines on a plain off-white background, minimal flat color accents, hand-drawn explainer style, clean composition' },
  { id: 'doodle', name: 'Crude doodle', group: 'Drawn', prompt: 'friendly hand-drawn doodle illustration, thick black outlines, flat bright colors, simple shapes, explainer-video style on a plain white background' },
  { id: 'flat_whiteboard', name: 'Whiteboard', group: 'Drawn', prompt: 'hand-drawn marker illustration on a plain white background, flat pastel color fills inside black marker outlines, clean and minimal, explainer-video style' },
  { id: 'stickman_cartoon', name: 'Stickman cartoon', group: 'Drawn', prompt: "minimal deadpan cartoon, even black outlines, flat muted colours, simple clear background with few details", who: "the character has a large smooth egg-shaped bald head with peach skin, two tiny dot eyes and a short line for a mouth, thin black line arms and a small simple body in one plain clothing colour", whoFinish: "Every head is a plain peach egg with no hair.", plan: "Everyone in this style is bald with a plain egg-shaped head: tell people apart only by their clothes and what they carry, never by hair, face or age." },
  { id: 'painted_stick', name: 'Painted stick cartoon', group: 'Drawn', prompt: 'simple stick-figure characters in a softly painted, detailed background, black line bodies with round heads, gentle painterly scenery' },
  { id: 'pencil', name: 'Pencil sketch', group: 'Drawn', prompt: "polished black-and-white hand-drawn cartoon, confident smooth dark outlines of even thickness, flat light-grey shading with crisp shadow shapes, pale grey and white background, finished clean line art", who: "an expressive editorial-cartoon face", finish: "The whole picture is black, white and grey only.", mono: true },
  { id: 'chalkboard', name: 'Chalkboard', group: 'Drawn', prompt: 'white and colored chalk drawing on a dark green chalk texture that fills the whole picture, classroom explainer look' },
  { id: 'crayon_stick', name: 'Crayon stick explainer', group: 'Drawn', prompt: 'stick figures drawn in wax crayon on white paper, bright simple color fills, childlike but clear explainer drawing' },
  { id: 'golden_stick', name: 'Golden stick cartoon', group: 'Drawn', prompt: 'clean stick-figure cartoon in warm golden-hour light, soft painted backgrounds, thin black line characters' },
  { id: 'marker_stick', name: 'Marker stick explainer', group: 'Drawn', prompt: 'black marker stick figures on a plain white background, a few bold color accents, quick explainer-video look' },
  { id: 'stick_seminar', name: 'Stick figure seminar', group: 'Drawn', prompt: 'stick figures in a simple classroom or lecture setting, marker lines, light gray shading, clear teaching diagram feel' },
  { id: 'chalk_stick', name: 'Chalkboard stick figures', group: 'Drawn', prompt: 'white chalk stick figures on a dark green chalk texture that fills the whole picture, dusty chalk, smudges' },
  { id: 'inkwash_stick', name: 'Ink & wash stick figures', group: 'Drawn', prompt: 'stick figures in black ink with loose gray watercolor washes, quick and elegant' },
  { id: 'cut_paper_stick', name: 'Cut-paper stick figures', group: 'Drawn', prompt: 'stick figures made from cut colored paper, layered paper shadows, handmade craft look' },
  // Animated
  { id: 'cartoon', name: '2D cartoon', group: 'Animated', prompt: 'hand-drawn 2D cartoon illustration, thick black ink outlines on everything, bold flat colors with simple cel shading, chunky rounded proportions and big expressive cartoon faces, detailed cartoon backgrounds in the same outlined style' },
  { id: '3d', name: '3D animated', group: 'Animated', prompt: "bright 3D animated family film, rich saturated colours, soft global illumination, smooth finely detailed materials, gentle depth of field, polished cinematic render", who: "appealing stylised character design with large expressive eyes and soft rounded features" },
  { id: 'map', name: 'Map animation', group: 'Animated', prompt: 'clean animated political map, satellite terrain relief, colored territories with bold borders, arrows showing movement, documentary map graphic' },
  { id: 'cutout', name: 'Paper cutout', group: 'Animated', prompt: "layered cut-paper illustration seen straight on, every shape cut from thick coloured craft paper with visible fibres, slightly rough edges and small real drop shadows, warm cream, teal, red and tan palette, a simple complete setting from edge to edge", who: "a simple expressive paper face", finish: "Everything is cut from paper." },
  { id: 'flat', name: 'Flat vector', group: 'Animated', prompt: "clean modern vector illustration, bold simple rounded shapes with crisp edges and no outlines, flat colour with a few simple shadow shapes, deep navy, warm orange, yellow and cream palette, a simple complete setting, balanced composition", who: "a small friendly simplified face" },
  // "Comic book art", "graphic novel" and "printed" drew a panel border around many indoor scenes. This wording drew none in 24 test images; naming "walls" in it put a wall behind a beach.
  { id: 'comic', name: 'Comic book', group: 'Animated', prompt: "full-bleed digital illustration with comic-style inking, bold black outlines, solid black shadows, vivid flat colours, halftone dot shading, richly coloured and detailed background, strong contrast, cinematic lighting", who: "realistic proportions and an expressive inked face", finish: "The colour fills the whole background and continues past every edge." },
  { id: 'adult_cartoon', name: 'Adult animated sitcom', group: 'Animated', prompt: 'flat adult animated sitcom style, simple shapes, thin outlines, muted flat colors' },
  { id: 'rubber_hose', name: '1930s cartoon', group: 'Animated', prompt: '1930s rubber hose cartoon, black and white, bouncy limbs, pie-cut eyes, vintage film grain' },
  { id: 'clay', name: 'Clay', group: 'Animated', prompt: "polished 3D toy render, every object is a chunky rounded toy in smooth matte plastic, bright solid colours, seamless pale grey background, soft studio light and soft contact shadows", who: "the character is a rounded toy figurine with big glossy friendly eyes", plan: "This style is a plain studio set: keep each scene to one or two figures and a few objects." },
  { id: 'kids_book', name: 'Kids picture book', group: 'Animated', prompt: "flat 2D children's television cartoon, thin dark outlines, flat soft colours with very little shading, simple layered background of soft painted shapes, gentle and friendly", who: "cute rounded character design with big round eyes" },
  { id: 'paper_diorama', name: 'Paper diorama', group: 'Animated', prompt: "stop-motion film still made entirely of paper craft, crumpled kraft paper, old newsprint and corrugated cardboard, even the sky and the ground are sheets of brown cardboard, layered depth, dim warm side light, dark brown shadows, strictly sepia and brown palette, shallow focus", who: "the character is a paper puppet with a paper face", whoFinish: "The character is a paper puppet, not a real human." },
  { id: 'mannequin', name: 'Mannequin', group: 'Real', prompt: "realistic cinematic 3D render, realistic surroundings and objects, muted grey-blue palette, soft overcast light, calm framing, shallow depth of field", who: "skin is smooth matte charcoal grey, the head is bare, rounded and completely blank, with ordinary real clothes", whoFinish: "The head is smooth, bare and blank, with no eyes, nose, mouth or hair.", plan: "Everyone in this style has a blank head with no face or hair: tell people apart only by their clothes, build and what they carry, show feelings with posture and hands, and call them a figure. Never use the word mannequin." },
  { id: 'collage', name: 'Collage', group: 'Animated', prompt: "editorial magazine collage on warm cream paper, the main subject is a large black-and-white halftone photo cutout with a thin white cut edge, one big flat dark crimson circle behind it, strips of masking tape, a few hand-drawn red marker arrows and scribbles, smaller taped black-and-white photo scraps around it, soft drop shadows", finish: "All photos are black and white; dark crimson is the only colour.", mono: true },
  { id: 'motion_graphic', name: 'Motion graphic', group: 'Animated', prompt: 'clean 2D motion graphics explainer frame, flat characters, smooth shapes, modern brand colors' },
  { id: 'infographic', name: 'Infographic', group: 'Animated', prompt: 'clean infographic illustration, simple icons and charts as shapes, flat colors, no words or numbers' },
  { id: 'isometric', name: 'Isometric', group: 'Animated', prompt: 'isometric 3D diorama, clean miniature world on a floating tile, soft shadows, bright colors' },
  { id: 'pixel', name: 'Pixel art', group: 'Animated', prompt: '16-bit pixel art scene, limited palette, crisp pixels, retro video game look' },
  { id: 'propaganda', name: 'Vintage poster', group: 'Animated', prompt: '1940s vintage poster illustration, bold heroic shapes, limited red cream and navy palette, no lettering' },
  // Anime
  { id: 'ghibli', name: 'Hand-painted anime', group: 'Anime', prompt: 'hand-painted anime film background style, lush nature, soft clouds, gentle warm light' },
  { id: 'anime', name: 'Anime', group: 'Anime', prompt: 'anime illustration, clean line art, cel shading, vibrant colors, detailed background art' },
  { id: 'manga', name: 'Manga', group: 'Anime', prompt: 'black and white manga art, screentone shading, dynamic ink lines' },
  { id: 'retro_anime', name: 'Retro 90s anime', group: 'Anime', prompt: '1990s cel anime, hand-painted cels, slightly faded colors, film grain, retro TV look' },
  { id: 'cinematic_anime', name: 'Cinematic anime', group: 'Anime', prompt: 'cinematic anime film frame, dramatic lighting, detailed painted sky, high-end anime movie look' },
  { id: 'dark_seinen', name: 'Dark seinen ink', group: 'Anime', prompt: 'dark seinen manga ink style, heavy blacks, gritty detailed linework, serious mood' },
  { id: 'chibi', name: 'Chibi', group: 'Anime', prompt: 'cute chibi characters with big heads and small bodies, pastel colors, soft shading' },
  { id: 'anime_storybook', name: 'Anime storybook', group: 'Anime', prompt: 'soft anime storybook illustration, gentle colors, painted backgrounds, warm and calm' },
  { id: 'shonen', name: 'Shonen impact', group: 'Anime', prompt: 'action shonen anime frame, dynamic angle, speed lines, bold shading, high energy' },
  { id: 'neon_cyber_anime', name: 'Neon cyber anime', group: 'Anime', prompt: 'cyberpunk anime frame, neon city lights, rain, magenta and cyan glow' },
  { id: 'slice_of_life', name: 'Pastel slice of life', group: 'Anime', prompt: 'pastel slice-of-life anime, soft daylight, gentle everyday scene, light airy colors' },
  { id: 'anime_noir', name: 'Anime noir', group: 'Anime', prompt: 'black and white anime noir, stark shadows, rain, detective film mood' },
  { id: 'mecha', name: 'Mecha futurist', group: 'Anime', prompt: 'futuristic mecha anime design, large robots, technical panels, dramatic sky' },
  { id: 'flat_anime', name: 'Flat vector anime', group: 'Anime', prompt: 'flat vector anime illustration, clean shapes, no gradients, bold simple colors' },
  { id: 'anime_poster', name: 'Vintage anime poster', group: 'Anime', prompt: 'vintage 1980s anime movie poster style, painted, warm faded colors, dramatic composition, no text' },
  { id: 'sketchbook_anime', name: 'Sketchbook anime', group: 'Anime', prompt: 'anime characters as pencil sketches with light color, visible construction lines, sketchbook page' },
  // Painted
  { id: 'oil', name: 'Historical painting', group: 'Painted', prompt: 'historical oil painting, museum masterpiece, dramatic lighting, rich brushwork, figures in period dress' },
  { id: 'dark_fantasy', name: 'Dark fantasy painting', group: 'Painted', prompt: "frame from a classic hand-drawn animated feature film, elegant dark brown ink outlines, cel shading with one crisp shadow edge, lush hand-painted background with fine detail, cinematic light that matches the time of day, warm light against cooler shadows, thin warm rim light, gentle haze, rich colour", who: "mature realistic proportions, a soft blush on the skin and a natural expressive face", plan: "Name the time of day and the light in every scene (bright morning sun, a lamp, a window, a screen). Daytime scenes must say they are in bright daylight." },
  { id: 'biblical', name: 'Biblical epic', group: 'Painted', prompt: 'biblical epic painting, divine rays of light, dramatic clouds, robed figures, old master style' },
  // Not 'dark_fantasy': that id is Fairy tale and myth, and saved channels use it. "Moonlit" put a moon in every picture and "mist" drew smoke.
  { id: 'grim_fantasy', name: 'Dark fantasy', group: 'Painted', prompt: "painterly dark fantasy illustration, rich textured oil brushwork, dramatic side light with deep shadows and clear bright highlights, main subject well lit and easy to read, medium exposure, desaturated slate blue, grey and umber palette with muted crimson, brooding epic mood", who: "realistic proportions and a weathered, serious face", finish: "The paint runs right off all four edges of the image, with detail still visible in the shadows." },
  { id: 'mythic', name: 'Mythology', group: 'Painted', prompt: 'epic mythological painting, gods and heroes, dramatic sky, rich golden light' },
  { id: 'watercolor', name: 'Watercolor', group: 'Painted', prompt: "detailed ink and watercolour illustration with a warm aged-paper tone, fine brown pen outlines, careful naturalistic drawing, soft transparent washes in muted browns, greys and dusty blues with a little deep red, visible paper grain, calm even light", finish: "Paint reaches every corner." },
  { id: 'renaissance', name: 'Renaissance', group: 'Painted', prompt: 'Italian Renaissance painting, balanced composition, soft sfumato, rich earthy pigments, fresco-like detail' },
  { id: 'ukiyoe', name: 'Ukiyo-e', group: 'Painted', prompt: 'Japanese ukiyo-e woodblock print, flat colors, bold outlines, stylized waves and clouds' },
  // Real
  { id: 'archive', name: 'Archive photos', group: 'Real', prompt: 'old archive photograph, faded colors, dust and scratches, historical record feel' },
  { id: 'anamorphic', name: 'Cinematic realism', group: 'Real', prompt: 'anamorphic widescreen film still, oval bokeh, horizontal lens flares, teal and orange grade' },
  { id: 'cosmic', name: 'Space CGI', group: 'Real', prompt: 'photoreal space CGI render, planets and moons lit by a distant star, deep black space, NASA-style visualization, crisp detail' },
  { id: 'unreal', name: 'Game engine 3D', group: 'Real', prompt: 'photorealistic real-time game engine render, ray-traced lighting, epic detail' },
  { id: 'vhs', name: 'VHS found footage', group: 'Real', prompt: '1980s VHS tape still, scan lines, color bleed, soft blurry analog video' },
  { id: 'noir', name: 'Film noir', group: 'Real', prompt: 'black and white film noir still, hard shadows, venetian blind light, high contrast, 1940s mood' },
  { id: 'epic', name: 'Historical epic', group: 'Real', prompt: 'historical epic movie still, golden hour, huge scale, dust in the air, warm teal and orange grade' },
  { id: 'documentary', name: 'Documentary photo', group: 'Real', prompt: 'realistic documentary photograph, natural light, 35mm lens, true-to-life detail, photojournalism style' },
  { id: 'imax', name: 'Nature documentary', group: 'Real', prompt: 'big-budget nature documentary frame, breathtaking landscape, ultra sharp, golden light' },
  // Dark
  { id: 'eerie', name: 'Eerie liminal', group: 'Dark', prompt: 'eerie empty liminal space, flat fluorescent light, unsettling stillness' },
  { id: 'creepy_sketch', name: 'Creepy sketch', group: 'Dark', prompt: 'unsettling scratchy ink sketch, dark smudges, hollow eyes, old journal page, not gory' },
  { id: 'horror', name: 'Horror film', group: 'Dark', prompt: 'horror movie still, deep shadows, cold desaturated colors, unsettling atmosphere, no gore' },
  { id: 'cyberpunk', name: 'Cyberpunk', group: 'Dark', prompt: 'cyberpunk city at night, rain-soaked streets, neon reflections, dense futuristic signs with no readable text' },
  { id: 'apocalypse', name: 'Post-apocalyptic', group: 'Dark', prompt: 'post-apocalyptic world, overgrown ruins, dusty haze, muted colors' },
]

/**
 * The looks on offer (Nov 2026): the ones small, new faceless channels are breaking out with, best first.
 * From a check of 430 breakout videos under 90 days old (frames looked at, not guessed), on top of the
 * view figures of ~75 established channels. Everything else is retired and maps to the closest one here.
 */
// Nov 2026: the twelve looks Higgsfield's Faceless Studio offers, in its order (the user's call: those are
// the looks its faceless channels are made in). Ten were already here under other names; two are new.
// Comic book and Dark fantasy were added on 30 Nov 2026 (also the user's call).
const KEEP = ['collage', 'stickman_cartoon', 'dark_fantasy', 'paper_diorama', 'pencil', 'mannequin', 'flat', '3d', 'watercolor', 'cutout', 'clay', 'kids_book', 'comic', 'grim_fantasy']
const RENAME = { collage: 'Editorial motion graphics', dark_fantasy: 'Fairy tale and myth', pencil: 'Hand drawn', flat: 'Poster vector', '3d': 'Colorful 3D', watercolor: 'Watercolor chronicle', cutout: 'Paper collage', clay: 'Studio 3D', kids_book: 'Pastel flat 2D' }
export const VISUAL_STYLES = KEEP.map((id) => ALL_STYLES.find((s) => s.id === id)).filter(Boolean).map((s) => ({ ...s, name: RENAME[s.id] || s.name }))
/** Where each look that was cut in Nov 2026 goes. */
const CUT = {
  doodle: 'stick', crayon_stick: 'stick', marker_stick: 'stick', stick_seminar: 'stick', inkwash_stick: 'stick',
  painted_stick: 'stickman_cartoon', golden_stick: 'stickman_cartoon', cut_paper_stick: 'stickman_cartoon',
  chalk_stick: 'chalkboard',
  adult_cartoon: 'cartoon', rubber_hose: 'cartoon', pixel: 'cartoon',
  ghibli: 'cartoon', anime: 'cartoon', manga: 'cartoon', retro_anime: 'cartoon', chibi: 'cartoon', anime_storybook: 'cartoon', shonen: 'cartoon',
  neon_cyber_anime: 'cartoon', slice_of_life: 'cartoon', mecha: 'cartoon', anime_poster: 'cartoon', sketchbook_anime: 'cartoon',
  motion_graphic: 'flat', infographic: 'flat', isometric: 'flat', propaganda: 'flat', flat_anime: 'flat',
  biblical: 'oil', mythic: 'oil', renaissance: 'oil', ukiyoe: 'oil',
  vhs: 'archive', noir: 'archive', documentary: 'archive',
  epic: 'anamorphic', imax: 'anamorphic', cyberpunk: 'anamorphic', apocalypse: 'anamorphic', horror: 'anamorphic', eerie: 'anamorphic',
  creepy_sketch: 'anamorphic', dark_seinen: 'anamorphic', anime_noir: 'anamorphic', cinematic_anime: 'anamorphic',
  // Offered until Nov 2026.
  cartoon: 'kids_book', anamorphic: 'mannequin', map: 'flat', unreal: '3d', archive: 'collage', stick: 'stickman_cartoon',
  chalkboard: 'pencil', flat_whiteboard: 'pencil', cosmic: 'flat', oil: 'watercolor',
}
const BY_ID = Object.fromEntries(VISUAL_STYLES.map((s) => [s.id, s]))
export const DEFAULT_STYLE = 'stickman_cartoon'

/** Styles that were merged into a near-identical one, or that are no longer offered: old profiles get the closest. */
const OLDER_RETIRED = {
  acrylic: 'oil', airbrush_scifi: 'anamorphic', amigurumi: 'clay',   architect: 'oil', art_deco: 'flat', art_nouveau: 'flat',
  ballpoint: 'oil', baroque: 'renaissance', blue_marker: 'flat_whiteboard', blueprint: 'map', botanical: 'map',
  brick: '3d', bronze: 'oil', bw_photo: 'noir', caricature: 'cartoon', cave: 'oil',   charcoal: 'pencil', chiaroscuro: 'oil', chinese_ink: 'ukiyoe', chunky_marker: 'doodle',
  cinematic: 'anamorphic', circuit_board: 'flat', colored_pencil: 'pencil', colorful_3d: '3d',
  concept_art: 'dark_fantasy', crayon: 'kids_book', creepy: 'creepy_sketch',
  crosshatch_marker: 'stick', cyanotype: 'map', daguerreotype: 'archive',
  dark_etching: 'dark_fantasy', delft: 'cartoon', diorama: '3d', disney_classic: 'cartoon',
  double_exposure: 'anamorphic', drone: 'imax', duotone: 'flat', editorial_gouache: 'cartoon',
  editorial_motion: 'motion_graphic', eerie_liminal: 'eerie', egyptian: 'oil', embroidery: 'cartoon', etching: 'oil',
  fairy_tale: 'cartoon', felt: 'clay', film_35mm: 'archive', folk: 'cartoon', food: 'anamorphic',
  fresco: 'renaissance', frost_crystal: 'cartoon', gemstone_mosaic: 'cartoon', gilded_nouveau: 'flat', glass: '3d',
  glitch: 'vhs', golden_hour: 'documentary', gothic: 'horror', gouache: 'cartoon',
  gouache_storybook: 'cartoon', graffiti: 'flat', greek_vase: 'oil', halftone: 'comic', hand_drawn: 'oil',
  hand_tinted: 'oil', highlighter_pop: 'doodle', hologram: 'anamorphic', ice_sculpture: '3d', icon: 'oil',
  illuminated: 'oil', impasto: 'oil', impressionist: 'oil', ink: 'cartoon', ink_dotwork: 'oil',
  ink_in_water: 'cartoon', japanese_ink: 'ukiyoe', knitted: '3d',
  kodachrome: 'archive', ligne_claire: 'comic', line_art: 'pencil', linocut: 'cartoon', liquid_chrome: '3d',
  lowkey_photo: 'noir', lowpoly: 'isometric', macro: 'imax', mannequin: '3d', marble: 'oil',
  marker_metaphor: 'flat_whiteboard', mid_century: 'flat',
  miniature: '3d', misty_ink: 'watercolor', mosaic: 'flat', mystery: 'eerie', mythology: 'mythic',
  national_geo: 'imax', neon: 'cyberpunk', news: 'archive', newspaper: 'archive',
  noir_comic: 'comic', norse_runestone: 'mythic', notebook: 'doodle', origami: 'cartoon', painted: 'oil',
  paper_collage: 'collage', paper_diorama: 'cartoon', papercut: 'cutout', papercut_lightbox: 'cartoon',
  particle_flow: 'anamorphic', pastel: 'oil', pastel_flat: 'flat', persian: 'oil', polaroid: 'archive',
  pop_art: 'comic', popup_book: 'cartoon', poster_vector: 'propaganda', product: 'anamorphic', risograph: 'flat',
  romantic: 'oil', sacred_geometry: 'anamorphic', sand: 'cartoon', sand_mandala: 'cartoon', scifi: 'cyberpunk',
  screenprint: 'cartoon', scribble: 'doodle', shadow_puppet: 'cartoon', silhouette: 'flat',
  sketch: 'pencil', soft_shadow_board: 'flat_whiteboard',
  stained_glass: 'cartoon', steampunk: 'flat', storyboard: 'oil',
  storybook: 'kids_book', studio: 'anamorphic', studio_3d: '3d', sunny_marker: 'doodle', super8: 'vhs',
  surveillance: 'vhs', synthwave: 'cyberpunk', tapestry: 'anamorphic', tarot: 'oil', technicolor: 'anamorphic',
  terrarium: '3d', thermal: 'flat', tonalist: 'dark_fantasy', topographic: 'map', toy: 'clay',
  travel_poster: 'propaganda', urban_sketchbook: 'oil', van_gogh: 'oil', vaporwave: 'cyberpunk', vintage: 'archive',
  vintage_sketch: 'oil', war_film: 'epic', watercolor_chronicle: 'watercolor', wes: 'anamorphic', western: 'epic',
  wet_plate: 'archive', whiteboard: 'flat_whiteboard', wood_marquetry: 'cartoon', wood_toy: '3d', woodcut: 'oil',
  xray: 'flat',
}
/** Every retired id points straight at a look that is still offered (older entries may name one that was cut since). */
const liveStyle = (v, hops = 4) => (BY_ID[v] ? v : hops && CUT[v] ? liveStyle(CUT[v], hops - 1) : DEFAULT_STYLE)
const RETIRED_STYLES = Object.fromEntries(Object.entries({ ...OLDER_RETIRED, ...CUT }).map(([k, v]) => [k, liveStyle(v)]))
/** A saved style id as one in the list: itself, its closest replacement, or the default. */
export const resolveStyleId = (id) => BY_ID[id] ? id : (RETIRED_STYLES[id] || DEFAULT_STYLE)
export const visualStyleById = (id) => BY_ID[id] || BY_ID[RETIRED_STYLES[id]] || null
export const STYLE_GROUPS = [...new Set(VISUAL_STYLES.map((s) => s.group))]
/** One sample per style, each with its own subject that suits the style (like channel.farm's grid). */
// Nov 2026: every look has a new sample picture, shipped with the site.
const LOCAL_SAMPLES = new Set(KEEP)
export const styleSample = (id) => { const x = resolveStyleId(id); return LOCAL_SAMPLES.has(x) ? `https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/site/styles/${x}.jpg?v=3` : `https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/styles/${x}.jpg` }

/** Visual modes: how many scenes get animated. */
export const VISUAL_MODES = [
  { id: 'cheapest', name: 'Standard', note: 'Still images', animateEvery: 0 },
  { id: 'balanced', name: 'Balanced', note: 'Images, every third scene animated', animateEvery: 3 },
  { id: 'cinematic', name: 'Cinematic', note: 'Every scene animated', animateEvery: 1 },
]
export const visualModeById = (id) => VISUAL_MODES.find((m) => m.id === id) || VISUAL_MODES[0]

/** Scene pace: seconds on screen per scene. */
export const SCENE_PACES = [
  { id: 'normal', name: 'Normal', seconds: 4 },
  { id: 'rapid', name: 'Rapid', seconds: 2.5 },
]
/** 'hyper' was retired; saved channels that picked it get Rapid, the same 2.5s. */
export const scenePaceById = (id) => SCENE_PACES.find((p) => p.id === (id === 'hyper' ? 'rapid' : id)) || SCENE_PACES[0]

export const MAX_SCENES = 160

/**
 * Split the narration into timed scenes. Without word timings, words are
 * spread evenly over the narration, which matches TTS pacing closely.
 * Animated scenes are snapped to 5 seconds (what the video models make).
 */
export function planScenes({ text, duration, pace = 'normal', mode = 'cheapest' } = {}) {
  const total = Number(duration) || 0
  const words = String(text || '').split(/\s+/).filter(Boolean)
  if (!total || !words.length) return []
  const per = scenePaceById(pace).seconds
  const animateEvery = visualModeById(mode).animateEvery
  let count = Math.max(1, Math.round(total / per))
  if (count > MAX_SCENES) count = MAX_SCENES
  const len = total / count
  const scenes = []
  for (let i = 0; i < count; i++) {
    const start = i * len
    const end = i === count - 1 ? total : (i + 1) * len
    const a = Math.floor((start / total) * words.length)
    const b = Math.max(a + 1, Math.floor((end / total) * words.length))
    scenes.push({
      i,
      start: +start.toFixed(2),
      end: +end.toFixed(2),
      text: words.slice(a, b).join(' '),
      animate: animateEvery > 0 && i % animateEvery === 0,
    })
  }
  return scenes
}

// Only as a lowercase describing word ("red coat"; not "an orange", "Red Square" or "the Green family").
const COLOURS = 'red|crimson|scarlet|maroon|orange|amber|yellow|golden|green|olive|teal|turquoise|cyan|blue|navy|indigo|purple|violet|magenta|pink|peach|beige|tan|khaki|brown|colou?rful'
const COLOUR_WORDS = new RegExp(`\\b(?:(?:bright|dark|deep|pale|light|rich|warm|soft|dusty|faded)[ -])?(?:${COLOURS})(?:[ -]and[ -](?:${COLOURS}))?(?:[ -]coloured|[ -]colored)?(?:, | )(?=[A-Za-z])(?!(?:and|or|in|on|at|with|of|from|is|are|to|by|beside|under|over)\\b)`, 'g')
/** A scene without its colours, for the looks that are black and white. */
export const withoutColours = (text) => String(text || '').replace(COLOUR_WORDS, '').replace(/\s+/g, ' ').replace(/\b([Aa])n (?=[b-df-hj-np-tv-z])/g, '$1 ').trim()

const NOBODY_ALL = /\b(?:with )?(?:nobody|no one|no people|no person) (?:is )?(?:in it|in the (?:scene|picture|frame|shot)|visible|present)\b/gi
const NOBODY = new RegExp(NOBODY_ALL.source, 'i')

/** Final image prompt for one scene. */
export function sceneImagePrompt({ scene, style, character, aspect = '16:9', look = '' } = {}) {
  const s = visualStyleById(style)
  // A look copied from a YouTube video leads; the picked style backs it up.
  const copied = String(look || '').replace(/\s+/g, ' ').trim().slice(0, 420)
  // The planner marks scenes without a person. Naming people there, even to rule them out, draws one.
  const raw = String(scene || '').trim()
  const empty = NOBODY.test(raw)
  let what = empty ? raw.replace(NOBODY_ALL, '').replace(/\s+([,.:])/g, '$1').replace(/[,.](?:\s*[,.:])+/g, (m) => m.trim().slice(-1)).replace(/^[\s,.]+|[\s,]+$/g, '').trim() : raw
  if (s?.mono && !copied) what = withoutColours(what)
  const lead = s ? s.prompt + (s.who && !empty ? ', ' + s.who : '') : ''
  // The style goes first (image models weigh the start of a prompt most) and its key point is said again after
  // the scene, so a scene like "a close-up of leg muscles" stays in the picked style instead of drifting.
  return [
    copied ? copied.replace(/([^.!?])$/, '$1.') : '',
    lead ? (copied ? 'In the spirit of: ' + lead : lead.charAt(0).toUpperCase() + lead.slice(1)) + '.' : '',
    'One single scene: ' + what.replace(/([^.!?])$/, '$1.'),
    // "Everyone" and "only the figures described" both made the model add people; this wording does not.
    empty ? 'Only scenery and objects.' : 'Show only what this scene describes, with no extra figures.',
    character && !empty ? 'The main character is the person in the reference image; keep their face, hair and clothes the same: ' + String(character).slice(0, 200) + '.' : '',
    empty ? '' : 'Modest clothing.',
    s?.finish && !copied ? s.finish : '',
    s?.whoFinish && !copied && !empty ? s.whoFinish : '',
    // Image models draw the surface a style names (a whiteboard with its frame, a sketchbook page, a comic panel):
    // the styles above describe only the look, and this says the art itself is the whole picture. Objects aren't
    // named here, because naming them (even after "no") makes fast models draw them.
    `The picture fills the entire image edge to edge, with no border, margin or outline of any kind around it. No text, no captions, no watermarks, no logos. ${aspect === '9:16' ? 'Vertical 9:16' : 'Wide 16:9'} composition.`,
  ].filter(Boolean).join(' ')
}

/**
 * Prompt to animate a scene's finished picture. The picture already shows the scene, so this says only what
 * moves. Repeating the scene made the video model draw it again in its own look part-way through the clip,
 * and "keep the art style" doesn't say which style. `motion` is the planner's line for this scene; `camera`
 * is a camera move, and `still` means only the camera moves.
 */
export function sceneMotionPrompt({ scene = '', motion = '', camera = '', still = false, style, look = '' } = {}) {
  const s = visualStyleById(style)
  const copied = String(look || '').replace(/\s+/g, ' ').trim().slice(0, 420)
  const empty = NOBODY.test(String(scene || ''))
  const end = (t) => String(t || '').replace(/\s+/g, ' ').trim().replace(/([^.!?])$/, '$1.')
  // With nobody in it the planner can only name objects, and one the drawing left out (ropes, posts) gets added.
  const moves = empty ? '' : s?.mono && !copied ? withoutColours(motion) : motion
  const drawn = copied || (s ? s.prompt + (s.who && !empty ? ', ' + s.who : '') : '')
  return [
    end(camera),
    still ? 'Only the camera moves; everything in the picture stays still.' : end(moves) || 'Small, gentle, natural movement of what is already in the picture.',
    'One continuous shot that starts from this exact picture. From the first frame to the last, everything keeps the same shapes, outlines, colours, textures and lighting as in the picture.',
    drawn ? 'Every frame stays in this art style: ' + end(drawn) : 'Every frame stays in the art style of the picture.',
    s?.finish && !copied ? s.finish : '',
    s?.whoFinish && !copied && !empty ? s.whoFinish : '',
  ].filter(Boolean).join(' ')
}

/**
 * Fill scenes whose image failed from nearby scenes that really drew, rotating
 * through the closest few so a run of failures never shows one frame repeated.
 * Filled scenes are never copied from other fills. Returns { images, filled }.
 */
export function fillSceneGaps(images) {
  const list = Array.from(images || [], (x) => x || '')
  const drawn = list.map((url, i) => (url ? i : -1)).filter((i) => i >= 0)
  const filled = new Set()
  if (!drawn.length) return { images: list, filled }
  let runIndex = 0
  for (let k = 0; k < list.length; k++) {
    if (list[k] && !filled.has(k)) { runIndex = 0; continue }
    const near = [...drawn].sort((a, b) => Math.abs(a - k) - Math.abs(b - k) || a - b).slice(0, Math.min(4, drawn.length))
    list[k] = list[near[runIndex % near.length]]
    filled.add(k)
    runIndex++
  }
  return { images: list, filled }
}
