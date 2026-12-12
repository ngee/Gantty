import { useEffect, useRef, useState, type ReactNode } from "react";
import { Project, PALETTE, MILESTONE_ICONS, toDay, monthEndDay, createProject, formatEu, parseEu, formatMonthEu, parseMonthEu } from "./model";
import type { Kind } from "./Board";

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="overlay" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

function Swatches({ value, onChange, allowNone }: { value: string | undefined; onChange: (c: string | undefined) => void; allowNone?: boolean }) {
  return (
    <div className="swatches">
      {allowNone && <button className={"sw none" + (!value ? " on" : "")} title="Lane colour" onClick={() => onChange(undefined)}>lane</button>}
      {PALETTE.map((c) => <button key={c} className={"sw" + (value === c ? " on" : "")} style={{ background: c }} aria-label={c} onClick={() => onChange(c)} />)}
    </div>
  );
}

/** Text field for dd/mm/yyyy (or mm/yyyy when `month`), with a calendar button. Value is ISO (YYYY-MM-DD / YYYY-MM) or "" when invalid. */
function DateField(p: { label: string; value: string; onChange: (iso: string) => void; month?: boolean }) {
  const show = (iso: string) => (p.month ? formatMonthEu(iso) : formatEu(iso));
  const parse = (t: string) => (p.month ? parseMonthEu(t) : parseEu(t));
  const [text, setText] = useState(show(p.value));
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => { if (parse(text) !== p.value) setText(show(p.value)); }, [p.value]); // eslint-disable-line react-hooks/exhaustive-deps
  const bad = text.trim() !== "" && parse(text) === null;
  const typed = (raw: string) => {
    let t = raw;
    if (t.length > text.length && (/^\d{2}$/.test(t) || (!p.month && /^\d{2}\/\d{2}$/.test(t)))) t += "/"; // auto-insert the slash while typing
    setText(t); p.onChange(parse(t) ?? "");
  };
  return (
    <label>{p.label}
      <span className="datef">
        <input value={text} placeholder={p.month ? "mm/yyyy" : "dd/mm/yyyy"} maxLength={10} inputMode="numeric" className={bad ? "bad" : ""} onChange={(e) => typed(e.target.value)} />
        <button type="button" className="cal" title="Pick from calendar" onClick={() => { try { picker.current?.showPicker(); } catch { picker.current?.focus(); } }}>📅</button>
        <input ref={picker} type={p.month ? "month" : "date"} className="hidden-picker" tabIndex={-1} aria-hidden value={p.value} onChange={(e) => { if (e.target.value) { setText(show(e.target.value)); p.onChange(e.target.value); } }} />
      </span>
    </label>
  );
}

export type Patch = Record<string, string | undefined>;

export function EditDialog(p: {
  project: Project; kind: Kind; id: string; onSave: (patch: Patch) => void; onDelete: () => void; onMoveLane: (d: -1 | 1) => void; onClose: () => void;
  onSortLane?: () => void; onDuplicate?: () => void;
}) {
  const { project, kind, id } = p;
  const lane = kind === "lane" ? project.lanes.find((l) => l.id === id) : undefined;
  const card = kind === "card" ? project.lanes.flatMap((l) => l.cards).find((c) => c.id === id) : undefined;
  const ms = kind === "milestone" ? project.milestones.find((m) => m.id === id) : undefined;
  const item: any = lane ?? card ?? ms;
  const [v, setV] = useState<Patch>(() => ({ ...item, progress: item?.progress !== undefined ? String(item.progress) : undefined }));
  if (!item) return null;
  const set = (k: string, val: string | undefined) => setV((o) => ({ ...o, [k]: val }));
  const bad = kind === "card" && (!v.start || !v.end || toDay(v.end) < toDay(v.start));
  const bad2 = kind === "milestone" && !v.date;
  const field = (label: string, k: string, type = "text", max = 60) => type === "date"
    ? <DateField label={label} value={v[k] ?? ""} onChange={(iso) => set(k, iso)} />
    : <label>{label}<input type={type} value={v[k] ?? ""} maxLength={max} onChange={(e) => set(k, e.target.value)} /></label>;
  const titles: Record<Kind, string> = { card: "Card", milestone: "Milestone", lane: "Lane" };

  return (
    <Modal title={titles[kind]} onClose={p.onClose}>
      {kind === "card" && (<>
        {field("Title", "title", "text", 120)}
        <div className="two">{field("Start", "start", "date")}{field("End", "end", "date")}</div>
        <div className="two">{field("Icon (optional emoji)", "icon", "text", 4)}<label>Progress (%)<input type="number" min={0} max={100} step={5} value={v.progress ?? ""} placeholder="0" onChange={(e) => set("progress", e.target.value)} /></label></div>
        <label>Starts after (draws an arrow)
          <select value={v.after ?? ""} onChange={(e) => set("after", e.target.value || undefined)}>
            <option value="">No link</option>
            {project.lanes.flatMap((l) => l.cards.filter((c) => c.id !== id).map((c) => <option key={c.id} value={c.id}>{`${l.name}: ${c.title}`}</option>))}
          </select>
        </label>
        <div className="lbl">Colour</div><Swatches value={v.color} allowNone onChange={(c) => set("color", c)} />
      </>)}
      {kind === "milestone" && (<>
        {field("Label", "label", "text", 40)}
        {field("Date", "date", "date")}
        <div className="lbl">Icon</div>
        <div className="icons">{MILESTONE_ICONS.map((i) => <button key={i} className={v.icon === i ? "on" : ""} onClick={() => set("icon", i)}>{i}</button>)}</div>
      </>)}
      {kind === "lane" && (<>
        {field("Name", "name", "text", 40)}
        {field("Icon (emoji)", "icon", "text", 4)}
        <div className="lbl">Colour</div><Swatches value={v.color} onChange={(c) => set("color", c ?? PALETTE[0])} />
        <div className="row"><button onClick={() => p.onMoveLane(-1)}>Move up</button><button onClick={() => p.onMoveLane(1)}>Move down</button>{p.onSortLane && <button onClick={p.onSortLane}>Sort tasks by date</button>}</div>
        {lane && lane.cards.length > 0 && <p className="muted">Deleting this lane also deletes its {lane.cards.length} card(s).</p>}
      </>)}
      {(bad || bad2) && <p className="err">Please enter valid dates (the end can't be before the start).</p>}
      <div className="row end">
        <button className="danger" onClick={p.onDelete}>Delete</button>
        {kind === "card" && p.onDuplicate && <button onClick={p.onDuplicate}>Duplicate</button>}
        <span className="grow" />
        <button onClick={p.onClose}>Cancel</button>
        <button className="primary" disabled={bad || bad2} onClick={() => p.onSave(v)}>Save</button>
      </div>
    </Modal>
  );
}

export function ProjectDialog(p: { project: Project; onSave: (next: Project) => void; onClose: () => void }) {
  const [name, setName] = useState(p.project.name);
  const [rs, setRs] = useState(p.project.rangeStart);
  const [re, setRe] = useState(p.project.rangeEnd);
  const okRange = /^\d{4}-\d{2}$/.test(rs) && /^\d{4}-\d{2}$/.test(re) && monthEndDay(re) >= toDay(rs + "-01") && monthEndDay(re) - toDay(rs + "-01") < 366 * 10;
  const save = () => {
    p.onSave({ ...p.project, name: name.trim().slice(0, 80) || "Project", rangeStart: rs, rangeEnd: re });
  };
  return (
    <Modal title="Project settings" onClose={p.onClose}>
      <label>Project name<input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
      <div className="two">
        <DateField month label="From month" value={rs} onChange={setRs} />
        <DateField month label="To month" value={re} onChange={setRe} />
      </div>
      {!okRange && <p className="err">The end month must not be before the start month, and the range is limited to 10 years.</p>}
      <div className="row end"><span className="grow" /><button onClick={p.onClose}>Cancel</button><button className="primary" disabled={!okRange} onClick={save}>Save</button></div>
    </Modal>
  );
}

export function ConfirmDialog(p: { title: string; text: string; actions: { label: string; kind?: "primary" | "danger"; run: () => void }[]; onClose: () => void }) {
  return (
    <Modal title={p.title} onClose={p.onClose}>
      <p>{p.text}</p>
      <div className="row end"><span className="grow" /><button onClick={p.onClose}>Cancel</button>
        {p.actions.map((a) => <button key={a.label} className={a.kind ?? ""} onClick={a.run}>{a.label}</button>)}
      </div>
    </Modal>
  );
}

export function NewProjectDialog(p: { onCreate: (proj: Project) => void; onClose: () => void }) {
  const year = new Date().getFullYear();
  const [name, setName] = useState("");
  const [rs, setRs] = useState(`${year}-01`);
  const [re, setRe] = useState(`${year}-12`);
  const [ms, setMs] = useState<{ label: string; date: string }[]>([]);
  const [lanes, setLanes] = useState("Design, Dev, Communication");

  const okRange = /^\d{4}-\d{2}$/.test(rs) && /^\d{4}-\d{2}$/.test(re) && monthEndDay(re) >= toDay(rs + "-01") && monthEndDay(re) - toDay(rs + "-01") < 366 * 10;
  const inRange = (d: string) => okRange && d >= rs + "-01" && toDay(d) <= monthEndDay(re);
  const badMs = ms.filter((m) => !m.date || !inRange(m.date)).length;
  const upd = (i: number, k: "label" | "date", v: string) => setMs((a) => a.map((m, j) => (j === i ? { ...m, [k]: v } : m)));
  const create = () => p.onCreate(createProject({
    name, rangeStart: rs, rangeEnd: re, milestones: ms, lanes: lanes.split(","),
  }));

  return (
    <Modal title="New project" onClose={p.onClose}>
      <label>Project name<input autoFocus value={name} maxLength={80} placeholder="e.g. Website relaunch" onChange={(e) => setName(e.target.value)} /></label>
      <div className="two">
        <DateField month label="Period from" value={rs} onChange={setRs} />
        <DateField month label="Period to" value={re} onChange={setRe} />
      </div>
      {!okRange && <p className="err">The end month must not be before the start month (10 years at most).</p>}

      <div className="lbl">Milestones</div>
      {ms.length === 0 && <p className="muted">None yet. Add the key dates, such as a launch or a release.</p>}
      {ms.map((m, i) => (
        <div className="ms" key={i}>
          <input value={m.label} maxLength={40} placeholder="Name, e.g. Launch" onChange={(e) => upd(i, "label", e.target.value)} />
          <DateField label="" value={m.date} onChange={(iso) => upd(i, "date", iso)} />
          <button aria-label="Remove milestone" onClick={() => setMs((a) => a.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      <div className="row"><button disabled={ms.length >= 20} onClick={() => setMs((a) => [...a, { label: "", date: okRange ? rs + "-01" : "" }])}>+ Add milestone</button></div>
      {badMs > 0 && <p className="err">{badMs === 1 ? "A milestone has" : `${badMs} milestones have`} a date outside the period.</p>}

      <label>Lanes (separated by commas)<input value={lanes} onChange={(e) => setLanes(e.target.value)} /></label>
      <div className="row end"><span className="grow" /><button onClick={p.onClose}>Cancel</button>
        <button className="primary" disabled={!okRange || badMs > 0} onClick={create}>Create project</button></div>
    </Modal>
  );
}
