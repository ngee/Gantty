import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Board, { type Kind, type LinkLine, type Mode, type Selection } from "./Board";
import { EditDialog, ProjectDialog, ConfirmDialog, NewProjectDialog, type Patch } from "./Dialogs";
import SlideDialog from "./SlideDialog";
import { layout, leftOf, HEAD_ROW, ROW_H, type View } from "./layout";
import { Project, Card, Milestone, Lane, PALETTE, addDays, fromDay, parseProject, sampleProject, followersOf, moveCard, moveLane, sortCards, duplicateCard, toDay, todayIso, uid } from "./model";
import { api } from "./api";
import { exportPdf, exportPng } from "./exporter";

type Preview = { kind: Kind; id: string; start?: string; end?: string; date?: string; laneId?: string; index?: number; progress?: number; laneTo?: number; others?: { id: string; start: string; end: string }[] };
type Hist = { past: Project[]; present: Project; future: Project[] };

function applyPreview(p: Project, pv: Preview | null): Project {
  if (!pv) return p;
  if (pv.kind === "milestone") return { ...p, milestones: p.milestones.map((m) => (m.id === pv.id ? { ...m, date: pv.date! } : m)) };
  if (pv.kind === "lane") return pv.laneTo === undefined ? p : moveLane(p, pv.id, pv.laneTo);
  // card: new dates and/or progress first, then (optionally) a new place in the list
  let q: Project = { ...p, lanes: p.lanes.map((l) => ({ ...l, cards: l.cards.map((c) => {
    if (c.id !== pv.id) return c;
    const n: Card = { ...c, start: pv.start ?? c.start, end: pv.end ?? c.end };
    if (pv.progress !== undefined) { if (pv.progress > 0) n.progress = pv.progress; else delete n.progress; }
    return n;
  }) })) };
  if (pv.others?.length) {
    const by = new Map(pv.others.map((o) => [o.id, o]));
    q = { ...q, lanes: q.lanes.map((l) => ({ ...l, cards: l.cards.map((c) => { const o = by.get(c.id); return o ? { ...c, start: o.start, end: o.end } : c; }) })) };
  }
  if (pv.laneId !== undefined) {
    const cur = p.lanes.find((l) => l.cards.some((c) => c.id === pv.id));
    const target = p.lanes.find((l) => l.id === pv.laneId);
    if (cur && target) q = moveCard(q, pv.id, target.id, pv.index ?? (cur.id === target.id ? p.lanes.find((l) => l.id === cur.id)!.cards.length : target.cards.length));
  }
  return q;
}


const svg = (d: string) => (<svg className="ico" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>);
const ic = {
  plus: svg("M8 3v10M3 8h10"), open: svg("M2 5.5V12a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V6.5a1 1 0 0 0-1-1H8L6.5 4H3a1 1 0 0 0-1 1.5z"),
  spark: svg("M8 2l1.4 3.6L13 7l-3.6 1.4L8 12l-1.4-3.6L3 7l3.6-1.4z"), save: svg("M3 3h8l2 2v8H3zM5.5 3v3.5h4V3M5.5 13V9.5h5V13"),
  undo: svg("M6 4L3 7l3 3M3 7h6a4 4 0 0 1 0 6H7"), redo: svg("M10 4l3 3-3 3M13 7H7a4 4 0 0 0 0 6h2"),
  gear: svg("M8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4"),
  slides: svg("M2 3h12v8H2zM5.5 14h5M8 11v3"), panel: svg("M2.5 3h11v10h-11zM6.5 3v10"), zoom: svg("M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM10.5 10.5L14 14"), down: svg("M8 2.5v8M4.5 7.5L8 11l3.5-3.5M3 13.5h10"),
};
const isTauri = "__TAURI_INTERNALS__" in window;
const isMac = /Mac/i.test(navigator.platform);

export default function App() {
  const [hist, setHist] = useState<Hist>(() => ({ past: [], present: sampleProject(), future: [] }));
  const p = hist.present;
  const [dirty, setDirty] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [view, setViewState] = useState<View>(() => {
    try { const v = JSON.parse(localStorage.getItem("gantty.view") ?? ""); return { weeks: v.weeks === true, days: v.days === true, names: v.names !== false, follow: v.follow !== false }; } catch { return { weeks: false, days: false, names: true, follow: true }; }
  });
  const setView = (v: Partial<View>) => setViewState((o) => { const n = { ...o, ...v }; localStorage.setItem("gantty.view", JSON.stringify(n)); return n; });
  const [selected, setSelected] = useState<Selection>(null);
  const selRef = useRef<Selection>(null); selRef.current = selected;
  const [editing, setEditing] = useState<{ kind: Kind; id: string } | null>(null);
  const [showProject, setShowProject] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [status, setStatus] = useState("");
  const [undoable, setUndoable] = useState(false);
  const [confirm, setConfirm] = useState<null | { title: string; text: string; actions: { label: string; kind?: "primary" | "danger"; run: () => void }[] }>(null);
  const [avail, setAvail] = useState(1000);
  const [ready, setReady] = useState(false);
  const [showSlides, setShowSlides] = useState(false);
  const [linkLine, setLinkLine] = useState<LinkLine | null>(null);
  const toolbarRef = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const eff = useMemo(() => applyPreview(p, preview), [p, preview]);
  const days = layout(p, 1).days;
  const ppd = Math.max(0.4, ((avail - leftOf(view) - 20) / days) * zoom);
  const L = useMemo(() => layout(eff, ppd, view), [eff, ppd, view]);
  const pRef = useRef(p); pRef.current = p;
  const LRef = useRef(L); LRef.current = L;
  const note = useCallback((s: string, canUndo = false) => { setStatus(s); setUndoable(canUndo); window.setTimeout(() => setStatus((x) => (x === s ? "" : x)), canUndo ? 6000 : 3500); }, []);

  // ----- history -----
  const commit = useCallback((next: Project) => { setHist((h) => ({ past: [...h.past.slice(-99), h.present], present: next, future: [] })); setDirty(true); }, []);
  const undo = () => { setHist((h) => (h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h)); setDirty(true); };
  const redo = () => { setHist((h) => (h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h)); setDirty(true); };
  const load = (proj: Project, name: string | null, isDirty: boolean) => { setHist({ past: [], present: proj, future: [] }); setFileName(name); setDirty(isDirty); setSelected(null); };

  // ----- session: restore the last file or unsaved draft -----
  useEffect(() => {
    (async () => {
      try {
        const s = isTauri ? await api.loadSession() : null;
        if (s) load(parseProject(s[1]), s[0], s[2]);
      } catch (e) { note(`Could not restore the last project: ${e instanceof Error ? e.message : e}`); }
      setReady(true);
    })();
  }, [note]);

  // unsaved work is kept as a draft so a restart never loses it
  useEffect(() => {
    if (!ready || !dirty || !isTauri) return;
    const t = window.setTimeout(() => api.autosave(JSON.stringify(p)).catch(() => {}), 700);
    return () => window.clearTimeout(t);
  }, [p, dirty, ready]);

  useEffect(() => {
    const el = scroller.current; if (!el) return;
    const ro = new ResizeObserver(() => setAvail(el.clientWidth)); ro.observe(el); setAvail(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // ----- file actions -----
  const guard = (then: () => void) => {
    if (!dirty) return then();
    setConfirm({ title: "Unsaved changes", text: "This project has changes that are not saved to a file.", actions: [
      { label: "Save", kind: "primary", run: async () => { setConfirm(null); if (await save()) then(); } },
      { label: "Don't save", kind: "danger", run: () => { setConfirm(null); then(); } } ] });
  };
  const save = async (as = false): Promise<boolean> => {
    if (!isTauri) { note("Saving works in the desktop app."); return false; }
    try {
      const name = await (as ? api.saveProjectAs : api.saveProject)(JSON.stringify(pRef.current), pRef.current.name);
      if (!name) return false;
      setFileName(name); setDirty(false); note(`Saved ${name}`); return true;
    } catch (e) { note(`Could not save: ${e}`); return false; }
  };
  // the window is exactly as tall as toolbar + board, so there is no empty space under the last lane
  useEffect(() => {
    if (!isTauri || !ready) return;
    const t = setTimeout(async () => {
      const tb = toolbarRef.current; if (!tb) return;
      const want = Math.ceil(tb.getBoundingClientRect().bottom + 10 + L.H + 2 + 12);
      const h = Math.max(420, Math.min(want, window.screen.availHeight - 30));
      try {
        const { getCurrentWindow, LogicalSize } = await import("@tauri-apps/api/window");
        await getCurrentWindow().setSize(new LogicalSize(window.innerWidth, h));
      } catch { /* resizing is optional */ }
    }, 200);
    return () => clearTimeout(t);
  }, [L.H, ready]);
  const doNew = () => guard(() => setShowNew(true));
  const createNew = async (proj: Project) => {
    if (isTauri) await api.newProject();
    load(proj, null, true); setZoom(1); setShowNew(false);
    note("Project created. Double-click a lane to add a card.");
  };
  const doExample = () => guard(async () => {
    if (isTauri) await api.newProject();
    load(sampleProject(), null, true); setZoom(1); note("Example project loaded. Drag, resize or double-click anything to try it.");
  });
  const doOpen = () => guard(async () => {
    try {
      const r = await api.openProject(); if (!r) return;
      load(parseProject(r.content), r.name, false); note(`Opened ${r.name ?? "project"}`);
    } catch (e) { note(`Could not open: ${e instanceof Error ? e.message : e}`); }
  });
  const doExport = async (kind: "png" | "pdf") => {
    if (!isTauri || !svgRef.current) return note("Export works in the desktop app.");
    try {
      setSelected(null);
      await new Promise((r) => setTimeout(r, 50)); // let the selection outline disappear before capturing
      const data = await (kind === "png" ? exportPng : exportPdf)(svgRef.current);
      const name = await api.exportFile(kind, data, pRef.current.name);
      if (name) note(`Exported ${name}`);
    } catch (e) { note(`Export failed: ${e instanceof Error ? e.message : e}`); }
  };

  // ----- editing helpers -----
  const dayAt = (clientX: number) => {
    const r = svgRef.current!.getBoundingClientRect();
    return Math.floor((clientX - r.left - LRef.current.left) / LRef.current.ppd) + LRef.current.startDay;
  };
  const patchProject = (fn: (q: Project) => Project) => commit(fn(pRef.current));
  const saveItem = (kind: Kind, id: string, v: Patch) => patchProject((q) => {
    if (kind === "card") return { ...q, lanes: q.lanes.map((l) => ({ ...l, cards: l.cards.map((c) => c.id === id ? { id, title: v.title ?? "", start: v.start!, end: v.end!, ...(v.icon ? { icon: v.icon } : {}), ...(v.color ? { color: v.color } : {}), ...(v.after ? { after: v.after } : {}), ...(Math.round(Number(v.progress)) > 0 ? { progress: Math.min(100, Math.round(Number(v.progress))) } : {}) } : c) })) };
    if (kind === "milestone") return { ...q, milestones: q.milestones.map((m) => (m.id === id ? { ...m, label: v.label ?? "", date: v.date!, icon: v.icon ?? "🚀" } : m)) };
    return { ...q, lanes: q.lanes.map((l) => (l.id === id ? { ...l, name: v.name || "Lane", icon: v.icon ?? "", color: v.color ?? l.color } : l)) };
  });
  const deleteItem = (kind: Kind, id: string) => {
    patchProject((q) => kind === "card" ? { ...q, lanes: q.lanes.map((l) => ({ ...l, cards: l.cards.filter((c) => c.id !== id) })) }
      : kind === "milestone" ? { ...q, milestones: q.milestones.filter((m) => m.id !== id) }
      : { ...q, lanes: q.lanes.filter((l) => l.id !== id) });
    setSelected(null); setEditing(null);
  };
  const moveLane = (id: string, d: -1 | 1) => patchProject((q) => {
    const i = q.lanes.findIndex((l) => l.id === id), j = i + d;
    if (i < 0 || j < 0 || j >= q.lanes.length) return q;
    const lanes = [...q.lanes]; [lanes[i], lanes[j]] = [lanes[j], lanes[i]]; return { ...q, lanes };
  });
  const addTask = (laneId: string) => {
    const Lr = LRef.current, today = toDay(todayIso());
    const d = Math.min(Math.max(today, Lr.startDay), Math.max(Lr.endDay - 6, Lr.startDay));
    const c: Card = { id: uid(), title: "New task", start: fromDay(d), end: fromDay(d + 6) };
    patchProject((x) => ({ ...x, lanes: x.lanes.map((l) => (l.id === laneId ? { ...l, collapsed: false, cards: [...l.cards, c] } : l)) }));
    setEditing({ kind: "card", id: c.id });
  };
  const toggleLane = (laneId: string) => patchProject((x) => ({ ...x, lanes: x.lanes.map((l) => (l.id === laneId ? { ...l, collapsed: !l.collapsed } : l)) }));
  const addLane = () => {
    const lane: Lane = { id: uid(), name: "New lane", icon: "", color: PALETTE[pRef.current.lanes.length % PALETTE.length], cards: [] };
    patchProject((q) => ({ ...q, lanes: [...q.lanes, lane] })); setEditing({ kind: "lane", id: lane.id });
  };
  const onAdd = (kind: "card" | "milestone", laneId: string | null, e: React.MouseEvent) => {
    const d = dayAt(e.clientX); const q = pRef.current;
    if (kind === "card" && laneId) {
      const c: Card = { id: uid(), title: "New card", start: fromDay(d), end: fromDay(d + 6) };
      patchProject((x) => ({ ...x, lanes: x.lanes.map((l) => (l.id === laneId ? { ...l, cards: [...l.cards, c] } : l)) })); setEditing({ kind: "card", id: c.id });
    } else if (kind === "milestone") {
      const m: Milestone = { id: uid(), label: "Milestone", date: fromDay(d), icon: "🚀" };
      patchProject((x) => ({ ...x, milestones: [...x.milestones, m] })); setEditing({ kind: "milestone", id: m.id });
    }
  };

  // ----- dragging: move, resize, change lane. Everything snaps to whole days. -----
  const onDown = (kind: Kind, id: string, mode: Mode, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    setSelected({ kind, id });
    const base = pRef.current, ppdNow = LRef.current.ppd;
    const bl = layout(base, ppdNow, view);                      // stable layout of the project before the drag
    const svgTop = () => (svgRef.current ? svgRef.current.getBoundingClientRect().top : 0);
    const card = kind === "card" ? base.lanes.flatMap((l) => l.cards).find((c) => c.id === id) : undefined;
    const ms = kind === "milestone" ? base.milestones.find((m) => m.id === id) : undefined;
    if (kind === "card" && !card) return;
    if (kind === "milestone" && !ms) return;
    const startX = e.clientX, startY = e.clientY; let last: Preview | null = null;
    let linkTarget: string | null = null;
    const taskAt = (cx: number, cy: number) => {                // the task whose bar is under this point (in board coordinates)
      for (let i = 0; i < bl.lanes.length; i++) {
        const box = bl.lanes[i]; if (box.collapsed || cy < box.top + HEAD_ROW || cy >= box.top + box.height) continue;
        const c = base.lanes[i].cards[Math.floor((cy - box.top - HEAD_ROW) / ROW_H)];
        if (c && cx >= bl.x(toDay(c.start)) - 4 && cx <= bl.x(toDay(c.end) + 1) + 4) return c;
      }
      return null;
    };
    const move = (ev: PointerEvent) => {
      const y = ev.clientY - svgTop();
      if (card && mode === "link") {                              // drag a link from this task's end onto another task
        const r = svgRef.current!.getBoundingClientRect(), cx = ev.clientX - r.left;
        const hit = taskAt(cx, y);
        const fromIdx = base.lanes.findIndex((l) => l.cards.some((c) => c.id === id));
        const row = bl.lanes[fromIdx].rows.get(id) ?? 0;
        const sx = bl.x(toDay(card.end) + 1) - 2, sy = bl.lanes[fromIdx].top + HEAD_ROW + row * ROW_H + ROW_H / 2;
        linkTarget = hit && hit.id !== id ? hit.id : null;
        setLinkLine({ x1: sx, y1: sy, x2: cx, y2: y, targetId: linkTarget });
        return;
      }
      if (kind === "lane") {                                     // drag a section up or down
        if (Math.abs(ev.clientY - startY) < 4 && !last) return;
        const k = bl.lanes.filter((b) => b.top + b.height / 2 < y).length;
        last = { kind, id, laneTo: k };
      } else if (ms) {
        last = { kind, id, date: addDays(ms.date, Math.round((ev.clientX - startX) / ppdNow)) };
      } else if (card && mode === "progress") {                  // drag the progress handle
        const left = (svgRef.current?.getBoundingClientRect().left ?? 0) + bl.x(toDay(card.start)) + 1;
        const width = Math.max((toDay(card.end) - toDay(card.start) + 1) * ppdNow - 2, 8);
        last = { kind, id, start: card.start, end: card.end, progress: Math.max(0, Math.min(100, Math.round(((ev.clientX - left) / width) * 20) * 5)) };
      } else if (card) {
        const dd = mode === "reorder" ? 0 : Math.round((ev.clientX - startX) / ppdNow);
        let s0 = toDay(card.start), en = toDay(card.end);
        if (mode === "move" || mode === "reorder") { s0 += dd; en += dd; } else if (mode === "start") s0 = Math.min(s0 + dd, en); else en = Math.max(en + dd, s0);
        last = { kind, id, start: fromDay(s0), end: fromDay(en) };
        const delta = mode === "end" ? en - toDay(card.end) : mode === "move" ? dd : 0;   // linked tasks follow a move or a new end date
        if (delta !== 0 && view.follow) {
          const fs = followersOf(base, id);
          if (fs.length) last.others = base.lanes.flatMap((l) => l.cards).filter((c) => fs.includes(c.id)).map((c) => ({ id: c.id, start: addDays(c.start, delta), end: addDays(c.end, delta) }));
        }
        if (mode === "move" || mode === "reorder") {             // vertical position decides section and row
          const idx = bl.lanes.findIndex((b) => y >= b.top && y < b.top + b.height);
          if (idx >= 0) {
            const box = bl.lanes[idx], lane = base.lanes[idx];
            last.laneId = lane.id;
            last.index = box.collapsed ? lane.cards.length : Math.max(0, Math.min(lane.cards.length, Math.floor((y - box.top - HEAD_ROW) / ROW_H + 0.5)));
          }
        }
      }
      setPreview(last);
    };
    const up = () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      setPreview(null);
      if (mode === "link" && card) {
        setLinkLine(null);
        const target = linkTarget ? base.lanes.flatMap((l) => l.cards).find((c) => c.id === linkTarget) : undefined;
        if (!target) return;
        if (followersOf(base, target.id).includes(card.id)) { note("That would make a loop, so the link was not made."); return; }
        const remove = target.after === card.id;                // dropping on an already linked task removes the link
        commit({ ...base, lanes: base.lanes.map((l) => ({ ...l, cards: l.cards.map((c) => {
          if (c.id !== target.id) return c;
          const n = { ...c }; if (remove) delete n.after; else n.after = card.id; return n;
        }) })) });
        note(remove ? `Removed the link to ${target.title}` : `${target.title} now starts after ${card.title}`, true);
        return;
      }
      if (last) {
        const next = applyPreview(base, last);
        if (JSON.stringify(next) !== JSON.stringify(base)) {
          commit(next);
          const name = card ? card.title : ms ? ms.label : base.lanes.find((l) => l.id === id)?.name ?? "";
          const more = last.others?.length ? ` and ${last.others.length} linked task${last.others.length === 1 ? "" : "s"}` : "";
          note(kind === "lane" ? `Moved section ${name}` : mode === "progress" ? `${name}: ${last.progress}% done` : mode === "reorder" ? `Reordered ${name}` : mode === "move" ? `Moved ${name}${more}` : `Resized ${name}${more}`, true);
        }
      }
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };

  const sortAll = () => patchProject((q) => sortCards(q));
  const sortLane = (laneId: string) => patchProject((q) => sortCards(q, laneId));
  const duplicate = () => {
    const sel0 = selRef.current; if (!sel0 || sel0.kind !== "card") { note("Select a task first."); return; }
    const r = duplicateCard(pRef.current, sel0.id);
    if (!r.id) return;
    commit(r.project); setSelected({ kind: "card", id: r.id });
  };

  // ----- native menu (File / Edit / Board) -----
  const menuActions = useRef<Record<string, () => void>>({});
  menuActions.current = {
    new: doNew, open: doOpen, example: doExample, save: () => { void save(); }, save_as: () => { void save(true); },
    export_png: () => { void doExport("png"); }, export_pdf: () => { void doExport("pdf"); },
    undo: () => { const a = document.activeElement as HTMLElement | null; if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA")) document.execCommand("undo"); else undo(); },
    redo: () => { const a = document.activeElement as HTMLElement | null; if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA")) document.execCommand("redo"); else redo(); },
    lane: addLane, project: () => setShowProject(true),
    slides: () => setShowSlides(true),
    names: () => setView({ names: !view.names }), follow: () => { setView({ follow: !view.follow }); note(view.follow ? "Linked tasks stay where they are" : "Linked tasks now move together"); }, sort: sortAll, duplicate,
    weeks: () => setView({ weeks: !view.weeks }), days: () => setView({ days: !view.days }),
  };
  useEffect(() => {
    if (!isTauri) return;
    let off: (() => void) | undefined, gone = false;
    import("@tauri-apps/api/event").then(({ listen }) => listen<string>("menu", (e) => {
      if (editing || showProject || showNew || confirm || showSlides) return;             // no menu actions behind an open dialog
      menuActions.current[e.payload]?.();
    })).then((u) => { if (gone) u(); else off = u; });
    return () => { gone = true; off?.(); };
  }, [editing, showProject, showNew, confirm, showSlides]);

  // ----- keyboard -----
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const mod = isMac ? e.metaKey : e.ctrlKey, tag = (e.target as HTMLElement).tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if (isTauri) { /* shortcuts come from the native menu */ }
      else if (mod && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if (mod && e.key.toLowerCase() === "d") { e.preventDefault(); duplicate(); }
      else if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); save(e.shiftKey); }
      else if (mod && e.key.toLowerCase() === "o") { e.preventDefault(); doOpen(); }
      else if (mod && e.key.toLowerCase() === "n") { e.preventDefault(); doNew(); }
      else if ((e.key === "Delete" || e.key === "Backspace") && !typing && selected && !editing && !showProject && !showNew && !confirm) {
        e.preventDefault();
        if (selected.kind === "lane") setConfirm({ title: "Delete lane", text: "Delete this lane and all its cards?", actions: [{ label: "Delete", kind: "danger", run: () => { setConfirm(null); deleteItem("lane", selected.id); } }] });
        else deleteItem(selected.kind, selected.id);
      }
    };
    window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h);
  });

  const mod = isMac ? "⌘" : "Ctrl+";
  return (
    <div className="app">
      <header className="toolbar" data-tauri-drag-region ref={toolbarRef}>
        <div className="bar">
          <button className="tb" onClick={doNew} title={`New (${mod}N)`}>{ic.plus}New</button>
          <button className="tb" onClick={doOpen} title={`Open (${mod}O)`}>{ic.open}Open</button>
          <button className="tb" onClick={doExample} title="Load a full example Gantt chart">{ic.spark}Example</button>
          <i className="sep" />
          <button className="tb solid" onClick={() => save()} title={`Save (${mod}S)`}>{ic.save}Save</button>
          <button className="tb" onClick={() => save(true)} title="Save as a new file">Save as…</button>
          <i className="sep" />
          <button className="tb icon" onClick={undo} disabled={!hist.past.length} title={`Undo (${mod}Z)`}>{ic.undo}</button>
          <button className="tb icon" onClick={redo} disabled={!hist.future.length} title={`Redo (${mod}⇧Z)`}>{ic.redo}</button>
          <i className="sep" />
          <button className="tb" onClick={addLane}>{ic.plus}Lane</button>
          <button className="tb" onClick={() => setShowProject(true)}>{ic.gear}Project</button>
          <i className="sep" />
          <label className="zoom" title="Zoom">{ic.zoom}<input type="range" min={1} max={6} step={0.25} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} /></label>
        </div>
        <span className="grow" data-tauri-drag-region />
        <span className={`file ${dirty ? "dirty" : ""}`} data-tauri-drag-region title={fileName ? `File: ${fileName}` : "Not saved to a file yet"}><b />{dirty ? "Unsaved" : fileName ? "Saved" : "Not saved"}</span>
        <div className="bar">
          <button className="tb" onClick={() => setShowSlides(true)} title="Copy the chart for PowerPoint, on one slide or several">{ic.slides}Slides</button>
          <button className="tb" onClick={() => doExport("png")}>{ic.down}PNG</button>
          <button className="tb" onClick={() => doExport("pdf")}>{ic.down}PDF</button>
        </div>
      </header>

      <div className="board" ref={scroller} onPointerDown={(e) => e.target === e.currentTarget && setSelected(null)}>
        <Board p={eff} L={L} selected={selected} svgRef={svgRef} onDown={onDown} onBlank={() => setSelected(null)}
          onDouble={(kind, id) => setEditing({ kind, id })} onAdd={onAdd} view={view} onView={setView} onToggle={toggleLane} onAddTask={addTask} linkLine={linkLine} />
      </div>

      {status && <div className="toast">{status}{undoable && <button className="toastbtn" onClick={() => { undo(); setStatus(""); }}>Undo</button>}</div>}

      {editing && <EditDialog key={editing.id} project={p} kind={editing.kind} id={editing.id} onClose={() => setEditing(null)}
        onSortLane={() => { sortLane(editing.id); setEditing(null); }} onDuplicate={() => { setSelected({ kind: "card", id: editing.id }); const r = duplicateCard(pRef.current, editing.id); if (r.id) { commit(r.project); setSelected({ kind: "card", id: r.id }); } setEditing(null); }}
        onSave={(v) => { saveItem(editing.kind, editing.id, v); setEditing(null); }}
        onDelete={() => editing.kind === "lane" && (p.lanes.find((l) => l.id === editing.id)?.cards.length ?? 0) > 0
          ? setConfirm({ title: "Delete lane", text: "Delete this lane and all its cards?", actions: [{ label: "Delete", kind: "danger", run: () => { setConfirm(null); deleteItem("lane", editing.id); } }] })
          : deleteItem(editing.kind, editing.id)}
        onMoveLane={(d) => moveLane(editing.id, d)} />}
      {showNew && <NewProjectDialog onClose={() => setShowNew(false)} onCreate={createNew} />}
      {showProject && <ProjectDialog project={p} onClose={() => setShowProject(false)} onSave={(next) => { commit(next); setShowProject(false); }} />}
      {showSlides && <SlideDialog project={p} view={view} onClose={() => setShowSlides(false)} note={note} />}
      {confirm && <ConfirmDialog {...confirm} onClose={() => setConfirm(null)} />}
    </div>
  );
}
