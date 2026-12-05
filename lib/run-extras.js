/**
 * What a finished video needs for YouTube besides the MP4: its thumbnail brief and its description (with chapters
 * and tags). Shared by the MCP connector (lib/tubeops-mcp.js), server runs (lib/video-run.js, the thumb stage) and
 * automatic uploads (lib/youtube-auto.js), so all three describe a video the same way the app does.
 */
import { fallbackConcept, runThumbnailDirector, styleThumb, thumbRecipeKey, thumbnailImagePrompt } from './thumbnail-agent.js'
import { runPublishAgent } from './publish-agent.js'
import { buildChapters, chaptersText } from './channel-kit.js'
import { usesFootage, visualStyleById } from './visual-styles.js'

export const THUMB_MODEL = 'gpt-image-2' // as the app (dashboard THUMB_MODEL)

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status })
}

export function scriptText(script) {
  return String(script?.full_script || (script?.sections || []).map((x) => x.text).join('\n\n'))
}

function openingOf(script) {
  return scriptText(script).split(/(?<=[.!?])\s+/).slice(0, 2).join(' ').slice(0, 400)
}

/** The thumbnail brief and picture request for a run, the way the app builds it (dashboard fvThumbAgent). */
export async function thumbnailRequest(run, { note = '', falKey, director = runThumbnailDirector } = {}) {
  const title = run.script?.title || run.settings?.topic || ''
  const topic = run.settings?.topic || ''
  const look = run.settings?.visual?.style || ''
  const art = visualStyleById(look)
  const artStyle = art ? art.name + ': ' + String(art.prompt || '').slice(0, 180) : ''
  const aspect = run.settings?.aspect === '9:16' ? '9:16' : '16:9'
  const recipeKey = thumbRecipeKey({ topic, title, group: '' })
  let concept = null
  try { concept = (await director({ title, topic, hook: openingOf(run.script), artStyle, recipeKey, note, count: 1, look, aspect, falKey }))?.concept || null } catch (_) {}
  if (!concept) concept = fallbackConcept({ title, recipeKey })
  const scenes = Array.isArray(run.scenes) ? run.scenes : []
  const web = (u) => /^https?:/.test(String(u || ''))
  // A documentary's thumbnail is built from its own real archive pictures; anything else from a drawn scene.
  const real = styleThumb(look)?.photo ? scenes.filter((x) => x.credit && web(x.image)).map((x) => x.image).slice(0, 3) : []
  const scene = scenes.find((x) => web(x.image))?.image || ''
  const image_urls = [run.settings?.visual?.characterUrl, ...(real.length ? real : [scene])].filter(web).slice(0, 4)
  const prompt = thumbnailImagePrompt({ concept, title, artStyle, hasRefs: image_urls.length > 0, look, aspect }) + (note ? ' The creator asked for: ' + note : '')
  return { concept, body: { prompt, model: THUMB_MODEL, aspect_ratio: aspect, quality: '2K', resolution: '2K', num_images: 1, ...(image_urls.length ? { image_urls } : {}) } }
}

export function footageLine(scenes) {
  const names = [...new Set(scenes.map((x) => String(x.credit || '').trim()).filter(Boolean))].slice(0, 12)
  return names.length ? 'Footage: ' + names.join('; ') : ''
}

/** Description, tags and chapters for a run (dashboard fvPublishAgent + chapters from the script). */
/** `chapters: false` leaves them out (Shorts don't show chapters). */
export async function describeRun(run, { falKey, niche = '', agent = runPublishAgent, chapters: withChapters = true } = {}) {
  const out = await agent({ title: run.script?.title || '', topic: run.settings?.topic || '', script: scriptText(run.script).slice(0, 6000), niche, falKey })
  if (!out?.description) fail('No description came back. Try again.', 502)
  const seconds = Number(run.media?.duration) || Number(run.settings?.durationSeconds) || 0
  const chapters = withChapters ? buildChapters(run.script?.sections || [], seconds) : []
  const chapterBlock = chapters.length ? chaptersText(chapters) : ''
  const credits = run.scenes && usesFootage(run.settings?.visual?.style) ? footageLine(run.scenes) : ''
  const description = [out.description.trim(), chapterBlock, credits].filter(Boolean).join('\n\n').slice(0, 4900)
  return { description, tags: Array.isArray(out.tags) ? out.tags.slice(0, 20) : [], chapters }
}
