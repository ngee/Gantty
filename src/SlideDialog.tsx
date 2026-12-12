import { useMemo, useState } from "react";
import Board from "./Board";
import { Modal } from "./Dialogs";
import { layout, type View } from "./layout";
import type { Project } from "./model";
import { planSlides, SLIDE_FORMATS, type SlideFormat, type SlideMode } from "./slides";
import { renderPng, setPngDpi, toBase64 } from "./exporter";
import { api } from "./api";

const DPI = 288;                 // picture resolution: sharp on a projector, and PowerPoint reads the real size from it
const noop = () => {};

export default function SlideDialog(p: { project: Project; view: View; onClose: () => void; note: (s: string) => void }) {
  const [format, setFormat] = useState<SlideFormat>("16:9");
  const [share, setShare] = useState(80);
  // start with one slide when it stays readable, otherwise with several
  const [mode, setMode] = useState<SlideMode>(() => (planSlides(p.project, p.view, { format: "16:9", share: 0.8, mode: "fit", textPt: 10 }).tooSmall ? "split" : "fit"));
  const [textPt, setTextPt] = useState(10);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);

  const plan = useMemo(() => planSlides(p.project, p.view, { format, share: share / 100, mode, textPt }), [p.project, p.view, format, share, mode, textPt]);
  const refs = useMemo(() => plan.pages.map(() => ({ current: null as SVGSVGElement | null })), [plan.pages.length]);
  const idx = Math.min(page, plan.pages.length - 1);
  const fmt = SLIDE_FORMATS[format];
  const pxWidth = Math.round(plan.boxW * DPI);

  const pngBytes = async (i: number) => {
    const svg = refs[i].current; if (!svg) throw new Error("The picture is not ready yet.");
    return setPngDpi(await renderPng(svg, pxWidth), DPI);
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (e) { p.note(`Failed: ${e instanceof Error ? e.message : e}`); } finally { setBusy(false); }
  };
  const copy = () => run(async () => {
    const bytes = await pngBytes(idx);
    await navigator.clipboard.write([new ClipboardItem({ "image/png": new Blob([new Uint8Array(bytes)], { type: "image/png" }) })]);
    p.note(plan.pages.length > 1 ? `Copied slide ${idx + 1} of ${plan.pages.length}. Paste it with ⌘V.` : "Copied. Paste it into PowerPoint with ⌘V.");
  });
  const save = () => run(async () => {
    const name = await api.exportFile("png", toBase64(await pngBytes(idx)), plan.pages.length > 1 ? `${p.project.name} ${idx + 1}` : p.project.name);
    if (name) p.note(`Saved ${name}`);
  });
  const saveAll = () => run(async () => {
    const datas: string[] = [];
    for (let i = 0; i < plan.pages.length; i++) datas.push(toBase64(await pngBytes(i)));
    const folder = await api.exportFolder(p.project.name, datas);
    if (folder) p.note(`Saved ${datas.length} pictures in ${folder}`);
  });

  return (
    <Modal title="Copy for PowerPoint" onClose={p.onClose}>
      <div className="two">
        <label>Slide format
          <select value={format} onChange={(e) => setFormat(e.target.value as SlideFormat)}>
            {Object.entries(SLIDE_FORMATS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </label>
        <label>Share of the slide: {share}%
          <input type="range" min={50} max={100} step={5} value={share} onChange={(e) => setShare(Number(e.target.value))} />
        </label>
      </div>
      <div className="row">
        <label className="check"><input type="radio" name="slmode" checked={mode === "fit"} onChange={() => { setMode("fit"); setPage(0); }} /> One slide (fit)</label>
        <label className="check"><input type="radio" name="slmode" checked={mode === "split"} onChange={() => { setMode("split"); setPage(0); }} /> Several slides</label>
        {mode === "split" && <label className="check">text <select style={{ width: "auto" }} value={textPt} onChange={(e) => { setTextPt(Number(e.target.value)); setPage(0); }}>{[8, 9, 10, 11, 12, 14].map((n) => <option key={n} value={n}>{n} pt</option>)}</select></label>}
      </div>

      <div className="pptslide" style={{ aspectRatio: `${fmt.w} / ${fmt.h}` }}>
        <div className="pptbox" style={{ width: `${share}%` }}>
          {plan.pages.map((pg, i) => (
            <div key={i} style={{ display: i === idx ? "block" : "none" }}>
              <Board p={pg.project} L={planLayout(pg, p.view)} selected={null} svgRef={refs[i]} onDown={noop} onDouble={noop} onAdd={noop} onBlank={noop}
                view={p.view} onView={noop} onToggle={noop} onAddTask={noop} compact pageLabel={pg.label} />
            </div>
          ))}
        </div>
      </div>

      <div className="row">
        {plan.pages.length > 1 && <>
          <button disabled={idx === 0} onClick={() => setPage(idx - 1)}>‹</button>
          <b>Slide {idx + 1} of {plan.pages.length}</b>
          <button disabled={idx >= plan.pages.length - 1} onClick={() => setPage(idx + 1)}>›</button>
        </>}
        <span className="muted">Text about {plan.textPt.toFixed(1)} pt · picture {plan.boxW.toFixed(1)} × {plan.picH[idx].toFixed(1)} in</span>
      </div>
      {plan.tooSmall && <p className="err">The text would be only {plan.textPt.toFixed(1)} pt on the slide. <button onClick={() => { setMode("split"); setPage(0); }}>Use several slides</button></p>}
      <p className="muted">The picture carries its size ({DPI} dpi), so PowerPoint pastes it at {share}% of the slide width. If it comes in larger, shrink it with Shift held on a corner.</p>

      <div className="row end">
        <button onClick={p.onClose}>Close</button>
        <span className="grow" />
        {plan.pages.length > 1 && <button disabled={busy} onClick={saveAll}>Save all…</button>}
        <button disabled={busy} onClick={save}>Save PNG…</button>
        <button className="primary" disabled={busy} onClick={copy}>{busy ? "Working…" : "Copy to clipboard"}</button>
      </div>
    </Modal>
  );
}

function planLayout(pg: { project: Project; ppd: number }, view: View) { return layout(pg.project, pg.ppd, view, true); }
