# TubeOps UI revamp: design direction

28 November 2026. To be read alongside the clickable mockup: `docs/ui-revamp/mockup.html` (locally at http://localhost:5173/docs/ui-revamp/mockup.html).

## What the best do

| Surface | Reference | What makes it feel premium |
|---|---|---|
| Chat | ChatGPT, Claude | The conversation is a calm column. The assistant's replies are plain text with no bubble; the user's are small grey bubbles. Tool work appears as compact, collapsible step lists ("Searched 12 sites ›"). **Canvas / Artifacts:** the thing being made opens in a panel beside the chat and updates live, while the chat stays a conversation. |
| AI video agent | Higgsfield Agentic, VidRush Rush Agent | The chat drives a visible workspace: a preview on the right, versions, "apply to timeline". The agent's progress is shown as a timeline of steps with thumbnails, not as status text. |
| Editor | CapCut, Premiere, Descript, VidRush | A fixed four-zone layout: a tool rail and its drawer on the left, the canvas in the centre, a context inspector on the right, and a multi-track timeline at the bottom (ruler, playhead, per-track eye, lock and mute, waveforms, zoom, snapping). Descript adds editing the script to edit the video. Dense, small 11-12px UI type; the media is the only colour. |
| Create flow | Higgsfield Faceless Studio | Full-bleed cinematic art, a big condensed display title, one frosted-glass composer with picture tiles for the genre, one bold primary button, and a "made with" gallery underneath. |
| Research | vidIQ | Data presented as UI: score pills, stat tiles, tables with row actions, an agent step timeline while it works. |

## What is wrong with ours today

1. **No workspace.** In the Agents chat, the video, script and scenes are cards inside the message stream. They scroll away, and the chat doubles as both conversation and app.
2. **No real editor.** The "Editor" is a list of scenes inside the chat panel, or an empty "My videos" page. There is no canvas-centred layout, inspector, multi-track timeline, waveform or playhead zoom.
3. **Inconsistent system.** About eight corner radii (7-26px), three card styles, glows and gradients everywhere. Shouty uppercase page titles ("NEW VIDEO", "WRITE THE SCRIPT") sit next to small grey body text. Red is used for everything, so nothing stands out.
4. **Agent work is text.** "Writing the script…" status lines, where the references show step timelines with thumbnails.

## The system

- **Surfaces:** `#0b0b0c` page; `#111113` panel; `#17171a` raised; `#1e1e22` hover / selected; one hairline `rgba(255,255,255,.07)`.
- **Text:** 95% / 62% / 40% white. Sizes 11 / 12 / 13 / 14 / 16 / 20 / 28. Weights 400 and 500 only. SF Pro / Inter, tabular numbers for times and counts.
- **Radius:** 6 (chips, tiny controls), 10 (controls, cards), 14 (panels, composer). Nothing else.
- **Accent:** `#ff2d48` only for the one primary action on screen, the playhead, live / recording state and selection. Not for headings, icons or decoration.
- **Display type:** only on Studio's hero (condensed, uppercase, like Higgsfield). Everywhere else page titles are 16-20px, sentence case.
- **Motion:** 150-200ms ease-out, no glows. Skeletons while loading. Agent work shown as a step timeline.

## Screens

### 1. Agents (Chat + Canvas)

- **Left:** the app rail (unchanged nav), then the chat column (440px when the canvas is open, centred 720px when it isn't).
- **Messages:**
  - The Manager writes plain text with a small avatar and no bubble; the user writes in grey right-aligned bubbles.
  - Each agent's work is one collapsible **run block**, e.g. "Script · 1,420 words · 38s ›", which opens into steps.
- **Right, Canvas:** opens as soon as a video exists.
  - Header: the video title, the channel, and a status dot.
  - Tabs: **Preview · Script · Scenes · Thumbnail · Publish**.
  - Preview shows the player, the parts of the video, and Export / Download.
  - Script is editable in place, with the retention check in the margin.
  - Scenes is a grid of scene images to redraw.
  - The chat edits what is in the canvas, and changes flash in it.
- **Composer:** a ChatGPT-style pill. "+" for attachments, the channel chip, length, and send. Suggestion chips appear only when the chat is empty.

### 2. Editor (CapCut / Premiere layout)

- **Top bar:** back, the project title (editable), save status, undo/redo, aspect, and **Export** (primary).
- **Left rail:** Media · Scenes · Text · Captions · Audio · Brand. Each opens a 300px drawer (library, scene list, caption styles, music).
- **Centre:** the canvas on a dark stage, with transport (play, the time, fit / zoom).
- **Right inspector:** shows whatever is selected, e.g. a scene's prompt, Redraw, Animate, duration, motion and transition.
- **Bottom timeline:**
  - a ruler with timecodes and a red playhead;
  - tracks: Scenes (image tiles), Captions (word blocks), Voice (waveform), Music (waveform);
  - eye, lock and mute per track;
  - zoom slider and snapping;
  - keyboard shortcuts: space to play, S to split, Delete, ⌘Z.

### 3. Studio (Higgsfield layout)

- A full-bleed channel-art hero under the top bar.
- A condensed display title: "MAKE YOUR NEXT VIDEO".
- One glass composer with the steps as a slim segmented bar: Channel → Script → Settings → Make.
- Genre and style tiles as pictures.
- Below the hero: recent videos and a "Made with TubeOps" gallery.

### 4. Research and Channels

Keep the new Research layout (stat tiles, cards, ideas table). Rebase it on the system above: radius 10/14, no glows.

## Order of work

1. **System:** tokens and shared components (button, chip, segmented control, panel, inspector row, step timeline). These are CSS variables in `styles.css` that everything reads.
2. **Agents:** Chat + Canvas. It's the page people live in, and the biggest jump.
3. **Editor:** the four-zone layout on top of the existing scene project, render and caption code.
4. **Studio:** hero composer and step bar.
5. **Research / Channels:** a pass on the shared components.

Each step ships on its own and keeps today's features. Only the layout and components change, not the pipeline.
