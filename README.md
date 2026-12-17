# Gantty

A small, fully **offline** desktop app for building **Gantt-style roadmaps**: lanes, cards, milestones and a flexible timeline. Everything is drawn and edited with the mouse, saved to a plain `.json` file, and exported as **PNG** or **PDF**.

<p align="center"><img src="icon-src/icon.svg" width="96" alt="Gantty icon"></p>

## The idea

I could not find a quick, simple Gantt application that also looked decent and not like something from 1980. The ones that are simple look dated; the ones that look good are heavy, online, or built for something much bigger. So Gantty is a small app that does one thing well: you build a roadmap in a couple of minutes, it looks good, and it works fully offline.

**What it is for:** a fast overview inside presentations. You draw the plan, copy it into a PowerPoint slide (one slide, or split over several) or export it as PNG or PDF, and the audience understands the timeline at a glance.

**What it is not:** a day-to-day project management tool. There are no teams, resources, time tracking, baselines or critical-path calculations, and no sync. If you need to run a project day by day, use a proper project management tool and use Gantty to show the plan.

## Features

- **Sections with tasks**: a classic task list. Each section (lane) has a header with a task count and a summary bar, and one row per task with the task name in white inside its bar. Collapse a section with its arrow; add tasks with the `+` button, the *+ Add task* row, or a double-click on a row.
- **Progress**: give a task a percentage in its edit dialog. The bar is solid up to that point and pale after it; a section's summary bar shows the average. Bars without progress fade from a light tint to the full color.
- **Mouse editing**: drag a bar to move it, drag its ends to resize it, double-click to edit. Colors and optional emoji icons.
- **Reordering**: drag a task up or down (by its bar or its name pill) to change its row or move it into another section; drag a section header to reorder sections. *Board → Sort Tasks by Start Date* sorts everything, and a section's dialog can sort just that section. Rows and sections glide into place.
- **Progress handle**: select a task and drag the small triangle under its bar to set the percentage (steps of 5%).
- **Dependencies**: select a task and drag the small round handle at the end of its bar onto another task: that task now starts after it, and an arrow is drawn (also across sections). Dropping on an already linked task removes the link. The task's dialog has the same setting as *Starts after*. When you move a task, or change its end date, the tasks that start after it follow by the same number of days (switch off with *Board → Move Linked Tasks Together*).
- **Undo toast**: after a drag, a small message says what changed and offers **Undo** for a few seconds.
- **Duplicate** a task with `⌘D` (or the *Duplicate* button in its dialog). A small red **Today** label marks the current day.
- **Name column**: the left column lists the sections and tasks. Hide or show it with the panel icon on the board, the *Board* menu, or `⇧⌘B`; the chart then uses the full width.
- **Milestones** with an icon and a dashed line down through all lanes.
- **Flexible range**: pick any period (up to 10 years). Optional **Weeks** (ISO week numbers) and **Days** rows with weekend shading and a red *today* line, toggled with the `+` pills in the top-left corner.
- **New project wizard**: name, period, milestones and lanes in one dialog. **Example** loads a full sample chart.
- **European dates**: dd/mm/yyyy and mm/yyyy everywhere, whatever your system region is.
- **Undo / redo**, autosave of unsaved work, and restore of your last session.
- **Export** to PNG or one-page PDF, made locally.
- **Slides for PowerPoint**: *Slides* in the toolbar (or `⇧⌘C`) copies the chart as a sharp picture sized for a slide (16:9 or A4, 80% of the slide by default). Choose one slide or several: sections are split across slides, the header and name column repeat, and each picture carries its real size so PowerPoint pastes it at the right scale. A preview, *Save PNG* and *Save all* (into a folder) are included.
- Native menus (File, Edit, Board) with the usual shortcuts, a zoom slider, and a translucent "glass" window on macOS.

## Privacy

Gantty has no server, no account, no analytics and **no network access at all**: the web view is not allowed to connect to the internet. Your projects are plain `.json` files that you choose where to save. The web view never gets file paths; Rust shows the open and save dialogs itself, and files are written atomically so a crash cannot leave a half-written file.

One thing to know: while you work, an **unsaved draft** is kept as plain text in the app's config folder, so it can be restored after a restart. It is removed when you save or start a new project.

## Requirements

- macOS 15 (Sequoia) or newer. Older versions of macOS are not supported.
- The ready-made Mac download needs an Apple chip (M1 or newer).

## Build from source

Requirements: Node.js 22+, Rust (via rustup), and on macOS the Xcode command line tools.

```bash
npm install
npm run tauri -- dev                      # run in development
sh osx/build.sh                           # build the Mac app (see osx/README.md; Windows: win/README.md)
npm test                                  # unit tests
```

The built app is in `src-tauri/target/release/bundle/`. Builds are **not code-signed** by default; on macOS right-click the app, choose **Open**, and confirm. If you have an Apple Development or Developer ID certificate, build with `APPLE_SIGNING_IDENTITY="<certificate name or hash>"` set in your environment (never commit it).

## Shortcuts

| Action | macOS | Windows |
|---|---|---|
| New / Open / Save | ⌘N / ⌘O / ⌘S | Ctrl+N / O / S |
| Save as | ⇧⌘S | Ctrl+Shift+S |
| Export PNG / PDF | ⌘E / ⇧⌘E | Ctrl+E / Ctrl+Shift+E |
| Undo / Redo | ⌘Z / ⇧⌘Z | Ctrl+Z / Ctrl+Shift+Z |
| Add lane | ⇧⌘L | Ctrl+Shift+L |
| Weeks / Days | ⇧⌘W / ⇧⌘D | Ctrl+Shift+W / D |
| Show / hide the name column | ⇧⌘B | Ctrl+Shift+B |
| Duplicate task | ⌘D | Ctrl+D |
| Sort tasks by start date | ⇧⌘O | Ctrl+Shift+O |
| Delete selection | ⌫ | Delete |

## Project layout

- `src/model.ts`: project data, dates, validation of loaded files
- `src/layout.ts`, `src/Board.tsx`: the sections and timeline, drawn as inline SVG (so exports look like the screen)
- `src/App.tsx`, `src/Dialogs.tsx`: toolbar, dragging, undo, dialogs
- `src/exporter.ts`: PNG (with resolution) and a small hand-written PDF writer
- `src/slides.ts`, `src/SlideDialog.tsx`: planning and dialog for PowerPoint pictures
- `src-tauri/src/lib.rs`: dialogs, file access, session, native menus
- `tests/`: unit tests (`npm test`)

## Known limitations

- Windows build is untested, and the translucent window effect is macOS only.
- Not notarized: other Macs will warn until you build it yourself or allow it.
- Month names are English.
- PowerPoint pictures are images, not editable shapes. Splitting by time (one quarter per slide) is not built yet.
- Tasks keep the order you give them; sorting by start date is a menu command, not automatic.
- Linked tasks only follow a move or a new end date by the same number of days; they are not re-scheduled around a fixed gap or deadline.
- With the name column hidden, the project title is not drawn, so it is missing from exports made in that mode.

## Licence

MIT, see `LICENSE`.

---

Enjoy, and may your roadmaps always be on time!

```
  ┌──────────────────────┐
  │ ▇▇▇▇▇       ▇▇▇      │  Gantty
  │    ▇▇▇▇▇▇     ▇▇▇▇▇  │
  └──────────▲───────────┘
          today
```
