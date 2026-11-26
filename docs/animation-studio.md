# Animation studio

Teachers make animated educational videos inside the LMS — by hand (**Create manually**) or from a topic or script
(**Generate automatically**) — and publish them to a lesson as an ordinary I Do video. Students watch them in the usual
resource viewer, with the usual visibility (course, batch, section) and progress tracking.

## Where it is

- **Course → Resources (I Do)**: a **Create animation** button beside **Add resource**, and an **Animation** tile in the
  Add resource window. Learning tabs courses: an **Animation** tile in a tab's add menu (where the tab takes videos).
- It opens the studio for that course (`/studio/<courseId>`, a full-window workspace with **Back to course**): create
  manually, generate automatically, or reopen / copy / delete the course's animation projects.
- A published video's **⋯ → Edit animation** reopens its project.

Who: anyone who may add or edit I Do resources in the course (course roles from LMS → Settings, or LMS role permissions
in reach); deleting needs *delete resources*. Students never reach the studio — every studio API checks the course
server-side (`courseAccess`), so another department's staff get 404 and students 403.

## How it works

```
 browser editor ──(same engine)──┐                    ┌── render worker (child process)
   preview, timeline, editing    │  server/src/animation/engine  │  @napi-rs/canvas frames → FFmpeg stdin
                                 └────────────────────┘     → H.264 + AAC MP4 (narration mixed by the same schedule)
```

- **One engine** (`server/src/animation/engine`, pure TypeScript, no DOM/Node): the project schema, timing rules
  (`timeline.ts`), the renderer (`render.ts`), objects, themes, icons, templates and the generator. The editor imports it
  through the `@motion/*` alias (`client/tsconfig.json`, `next.config.ts → externalDir`); the exporter runs the same
  code. Preview and video can't drift. The same font files (Instrument Sans, JetBrains Mono — `@fontsource`, OFL) are
  loaded on both sides.
- **Projects are data**, not videos: `lms_animations.doc` is versioned JSON (scenes → objects → presets / keyframes,
  asset and narration references). `schema.ts` validates every save (closed lists of types and presets, bounded numbers,
  sizes and counts) and migrates older versions. Saves carry the revision they edited — a stale save gets 409.
- **Exports** are rows in `lms_animation_renders` — a persistent queue worked by `render/queue.ts` in the API process,
  `ANIMATION_RENDER_CONCURRENCY` at a time (default 1), each in a forked worker (heap-capped, time-limited, cancellable).
  The soundtrack is mixed first, then raw frames stream into FFmpeg — no frame files on disk. The MP4 is checked with
  ffprobe (streams, length, size) before it's stored. A failed render never touches the project.
- **Publishing** creates (or updates) an `lms_resources` row of kind FILE that plays the export itself — no copy. The
  course's Resource types decide (Video on, size, Learning tabs tab rules). Removing the lesson video leaves the project
  and its export; deleting the project removes its files (shared files are kept while anything uses them).

### The generator (no AI service)

`engine/generator`: the text is split into sentences / steps, code, assignments, number lists, "label: value" pairs,
dated lines, comparisons and causes (`analyze.ts`). A template is picked by keyword fit (programming templates also need
signs the text is about programming), and builds ordinary editable scenes. Programming templates carry their own
reviewed explanations and *run* their examples (sorting passes, searches, recursion, loop traces, operator precedence
per language) so every frame shows a true state; they use the teacher's code / numbers when present and say when they
fall back to their example. General templates use only the teacher's points. No fit → a basic storyboard of the
teacher's own sentences (labelled so), or a request for an outline when there's too little text.

Templates (27): Variables and data types · Operators · If / else · For loops · While loops · Functions · Arrays ·
Strings · OOP · Recursion · Stack · Queue · Linked list · Sorting · Searching · Memory allocation · Pointers · Process flow
· Step-by-step · Timeline · Comparison · Cause and effect · Hierarchy · Concept diagram · Infographic · Mathematical
explanation · Chart animation.

**Adding a template**: write an `EduTemplate` (`engine/generator/registry.ts`: id, name, category, keywords, fields,
optional `ready` / `match`, `build(ctx) → Scene[]` using `compose.ts` helpers) and call `registerTemplate` in a module
imported by `generate.ts`. The editor's template library and the generator pick it up; nothing else changes.

### Optional adapters (off by default)

- **Local LLM** (`ANIMATION_LLM_PROVIDER=ollama`): drafts an outline for the teacher to review; the animation is still
  built by the rules from it. It only answers when an Ollama server is already running with the model pulled, at least
  `ANIMATION_LLM_MIN_FREE_MB` RAM is free and no export is rendering. The LMS never starts or loads a model itself.
- **Text-to-speech** (`PIPER_PATH`, `PIPER_VOICES_DIR`): Piper voices appear in the editor's Audio panel. Narration
  providers implement `NarrationProvider` (`adapters.ts`) — add others beside Piper.

## Setup

1. Install FFmpeg with libx264 and AAC: `apt install ffmpeg` (Ubuntu/Debian), `apk add ffmpeg` (Alpine — already in
   `server/Dockerfile`), or a Windows build (gyan.dev / BtbN) on the PATH. Check: `ffmpeg -encoders | grep -E "libx264|aac"`.
   Or set `FFMPEG_PATH` / `FFPROBE_PATH`.
2. `npm install` (adds `@napi-rs/canvas` and the font packages to the server), then `npm run db:deploy` — migration
   `20261113120000_lms_animations` adds three tables and touches no existing one.
3. Settings: see the *Animation studio* block in `server/.env.example`. Defaults: 1280×720, 24 fps, 5 minutes max, one
   export at a time, 20-minute limit, 1 GB renderer heap, 3 queued per college, 20 exports per person per hour.
4. On the production server, before opening exports to everyone: `npm run animation:bench -w server`
   (and `-- --parallel 2`) — it renders a real 3-minute project with narration and prints wall time, CPU and peak
   memory. Pick `ANIMATION_RENDER_CONCURRENCY` / `ANIMATION_FFMPEG_THREADS` / `ANIMATION_X264_PRESET` from it.

Measured on the development machine (8-core Ryzen 5 7235HS, 12 GB, Windows): a 3-minute 720p export with narration in
29 s (6.3× real time), renderer peak ≈ 240 MB + FFmpeg peak ≈ 165 MB, 2.6 MB file; two at once: 48 s each. These are
not server numbers — run the benchmark there.

## Tests

- `npm run test:animation -w server` — engine timing, every object type drawing, transitions, the generator (template
  choice, true algorithm steps, nothing invented), schema validation, a real FFmpeg render with narration timing.
- `npm run smoke:animation -w server` with `SMOKE_*` variables (see the file) — end to end against a running app:
  generate, edit, save / conflicts, invalid input, narration upload, queued exports, MP4 checks, publish, duplicate,
  student playback and progress, permissions, failure and cancel, existing uploads, cleanup.
