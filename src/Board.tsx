import { useState } from "react";
import type { ReactElement, RefObject } from "react";
import { Project, monthsOf, toDay, todayIso, mix, textOn, weekday, isoWeek } from "./model";
import { Layout, View, MONTH_H, MIL, HEAD_ROW, ROW_H, ADD_H, MAX_DAYS_VIEW } from "./layout";

export type Kind = "card" | "milestone" | "lane";
export type Mode = "move" | "start" | "end" | "reorder" | "progress" | "link";
export type LinkLine = { x1: number; y1: number; x2: number; y2: number; targetId: string | null };
export type Selection = { kind: Kind; id: string } | null;

type Props = {
  p: Project; L: Layout; selected: Selection; svgRef: RefObject<SVGSVGElement | null>;
  onDown: (kind: Kind, id: string, mode: Mode, e: React.PointerEvent) => void;
  onDouble: (kind: Kind, id: string) => void;
  onAdd: (kind: "card" | "milestone", laneId: string | null, e: React.MouseEvent) => void;
  onBlank: () => void;
  view: View; onView: (v: Partial<View>) => void;
  onToggle: (laneId: string) => void; onAddTask: (laneId: string) => void;
  linkLine?: LinkLine | null;
  compact?: boolean; pageLabel?: string;   // slides: no interface buttons, optional "2 / 3" marker
};

const FONT = '"SF Pro Display", -apple-system, "Helvetica Neue", Roboto, Arial, sans-serif';
/** The bar fades from this share of its colour at the left end to 100% at the right end. */
const FADE_START = 0.3;
/** Parallelogram: both ends lean to the right by k (never more than a third of the width). */
const slant = (w: number, h: number) => Math.min(h * 0.45, w / 3);
const CORNER = 9; // corner rounding of the parallelograms, in pixels
const para = (x: number, y: number, w: number, h: number, k: number, r = CORNER) => {
  const pts: [number, number][] = [[x + k, y], [x + w, y], [x + w - k, y + h], [x, y + h]];
  let d = "";
  pts.forEach((c, i) => {
    const a = pts[(i + 3) % 4], b = pts[(i + 1) % 4];
    const la = Math.hypot(a[0] - c[0], a[1] - c[1]), lb = Math.hypot(b[0] - c[0], b[1] - c[1]);
    const ra = Math.min(r, la / 2), rb = Math.min(r, lb / 2);             // never round more than half an edge
    const p1 = [c[0] + ((a[0] - c[0]) / la) * ra, c[1] + ((a[1] - c[1]) / la) * ra];
    const p2 = [c[0] + ((b[0] - c[0]) / lb) * rb, c[1] + ((b[1] - c[1]) / lb) * rb];
    d += `${i === 0 ? "M" : "L"}${p1[0].toFixed(2)} ${p1[1].toFixed(2)}Q${c[0]} ${c[1]} ${p2[0].toFixed(2)} ${p2[1].toFixed(2)}`;
  });
  return d + "Z";
};
const MOVE = "transform .24s cubic-bezier(.2,.8,.2,1)"; // rows and sections glide when the order changes
const gradId = (hex: string) => `bar-${hex.replace("#", "")}`;
const INK = "#26262b", LINE = "#dcdce2";

/** Keeps the font size and cuts a too-long label with "..". Width is estimated per character. */
function fit(label: string, avail: number, size = 13): string {
  const per = size * 0.56;
  if (label.length * per <= avail) return label;
  const n = Math.floor(avail / per) - 2;
  return n < 1 ? "" : label.slice(0, n).trimEnd() + "..";
}

export default function Board({ p, L, selected, svgRef, onDown, onDouble, onAdd, onBlank, view, onView, onToggle, onAddTask, compact = false, pageLabel = "", linkLine = null }: Props) {
  const LEFT = L.left, names = view.names;
  const [tip, setTip] = useState<{ x: number; y: number; w: number; h: number; label: string; color: string; ink: string } | null>(null);
  const months = monthsOf(p);
  const today = toDay(todayIso());
  const showToday = today >= L.startDay && today <= L.endDay;
  const sel = (k: Kind, id: string) => selected?.kind === k && selected.id === id;
  const right = L.x(L.endDay + 1);
  const lanesBottom = L.H - 8;
  const text = (x: number, y: number, s: string, size = 12, extra: Record<string, string | number> = {}) => (
    <text x={x} y={y} fontSize={size} fontFamily={FONT} fill={INK} {...extra}>{s}</text>
  );

  return (
    <svg ref={svgRef} width={L.W} height={L.H} viewBox={`0 0 ${L.W} ${L.H}`} xmlns="http://www.w3.org/2000/svg" style={{ display: "block", userSelect: "none", background: "transparent" }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onBlank(); }}>
      <rect width={L.W} height={L.H} fill="transparent" onPointerDown={onBlank} />
      <defs>
        {[...new Set(p.lanes.flatMap((l) => l.cards.map((c) => c.color ?? l.color)))].map((hex) => (
          <linearGradient key={hex} id={gradId(hex)} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor={mix(hex, "#ffffff", 1 - FADE_START)} />
            <stop offset="1" stopColor={hex} />
          </linearGradient>
        ))}
      </defs>

      {/* header: months, optional weeks and days */}
      {names && <>
      <clipPath id="nm"><rect x={12} y={0} width={LEFT - 24} height={26} /></clipPath>
      <g clipPath="url(#nm)">{(() => {
        // conservative width estimate (the export may use a wider fallback font): shrink to fit, then cut with ..
        const avail = LEFT - 28, per = 0.64;
        let size = 16; while (size > 11 && p.name.length * size * per > avail) size--;
        const maxChars = Math.floor(avail / (size * per));
        const name = p.name.length > maxChars ? p.name.slice(0, Math.max(1, maxChars - 2)).trimEnd() + ".." : p.name;
        return text(16, 20, name, size, { fontWeight: 800, fill: "#146dd1" });
      })()}</g>
      {(() => {
        const canDays = L.days <= MAX_DAYS_VIEW;
        const pill = (x: number, label: string, on: boolean, off: boolean, click: () => void) => (
          <g data-noexport="1" style={{ cursor: off ? "not-allowed" : "pointer", opacity: off ? 0.4 : 1 }}
            onPointerDown={(e) => e.stopPropagation()} onClick={() => !off && click()}>
            <title>{off ? "Too many days in this range" : on ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}</title>
            <rect x={x} y={28} width={68} height={16} rx={8} fill={on ? "#146dd1" : "rgba(255,255,255,0.7)"} stroke={on ? "#146dd1" : "rgba(40,40,90,0.25)"} />
            {text(x + 34, 40, `${on ? "－" : "＋"} ${label}`, 10, { textAnchor: "middle", fontWeight: 600, fill: on ? "#ffffff" : "#4a4a58" })}
          </g>
        );
        if (compact) return null;
        return <>{pill(12, "Weeks", view.weeks, false, () => onView({ weeks: !view.weeks }))}{pill(86, "Days", view.days && canDays, !canDays, () => onView({ days: !view.days }))}</>;
      })()}
      </>}
      {months.map((m, i) => (
        <g key={m.ym}>
          <rect x={L.x(m.start)} y={0} width={(m.end - m.start + 1) * L.ppd} height={MONTH_H} fill={i % 2 ? "rgba(255,255,255,0.28)" : "rgba(255,255,255,0.52)"} />
          <rect x={L.x(m.start)} y={MONTH_H - 3} width={(m.end - m.start + 1) * L.ppd} height={3} fill={i % 2 ? "#6a4cf5" : "#146dd1"} fillOpacity={0.85} />
          {text(L.x(m.start) + ((m.end - m.start + 1) * L.ppd) / 2, MONTH_H / 2 + 3, m.label.toUpperCase(), 12, { textAnchor: "middle", fontWeight: 700, letterSpacing: 1.6, fill: "#2b2f55" })}
          {i % 2 === 1 && <rect x={L.x(m.start)} y={MONTH_H} width={(m.end - m.start + 1) * L.ppd} height={lanesBottom - MONTH_H} fill="rgba(60,80,160,0.045)" />}
        </g>
      ))}
      {/* toggle for the name column, always reachable on the board itself */}
      {!compact && <g data-noexport="1" style={{ cursor: "pointer" }} onPointerDown={(e) => e.stopPropagation()} onClick={() => onView({ names: !names })}>
        <title>{names ? "Hide the name column" : "Show the name column"}</title>
        <rect x={names ? LEFT - 30 : LEFT + 5} y={6} width={24} height={24} rx={8} fill={names ? "rgba(255,255,255,0.8)" : "#146dd1"} stroke={names ? "rgba(40,40,90,0.25)" : "#146dd1"} />
        <path d={`M${(names ? LEFT - 30 : LEFT + 5) + 6} 12h12v12h-12zM${(names ? LEFT - 30 : LEFT + 5) + 11} 12v12`} fill="none" stroke={names ? "#3a3a48" : "#ffffff"} strokeWidth={1.6} strokeLinejoin="round" />
      </g>}
      {L.weekH > 0 && (() => {
        const cells = []; let idx = 0;
        for (let d = L.startDay - weekday(L.startDay); d <= L.endDay; d += 7, idx++) {
          const a = Math.max(d, L.startDay), z = Math.min(d + 6, L.endDay), w = (z - a + 1) * L.ppd;
          const stride = Math.max(1, Math.ceil(13 / Math.max(L.ppd * 7, 1)));
          const label = w >= 30 ? `W${isoWeek(d)}` : String(isoWeek(d));
          cells.push(
            <g key={d}>
              <rect x={L.x(a)} y={L.weekY} width={w} height={L.weekH} fill={idx % 2 ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.42)"} />
              {idx % stride === 0 && w >= 9 && text(L.x(a) + w / 2, L.weekY + 15, label, 10, { textAnchor: "middle", fill: "#4a4a58" })}
              <line x1={L.x(a)} x2={L.x(a)} y1={L.weekY} y2={lanesBottom} stroke="rgba(40,40,90,0.035)" />
            </g>);
        }
        return <>{names && text(16, L.weekY + 15, "Weeks", 11, { fill: "#6a6a76" })}{cells}</>;
      })()}
      {L.dayH > 0 && (() => {
        const cells = [];
        const need = Math.ceil(15 / Math.max(L.ppd, 0.1));
        const stride = need <= 1 ? 1 : need <= 2 ? 2 : need <= 3 ? 3 : need <= 5 ? 5 : 7;
        for (let d = L.startDay; d <= L.endDay; d++) {
          const wk = weekday(d), weekend = wk >= 5, isToday = d === today;
          const x = L.x(d);
          const show = stride >= 7 ? wk === 0 : (d - L.startDay) % stride === 0;
          cells.push(
            <g key={d}>
              {(weekend || isToday) && <rect x={x} y={L.dayY} width={L.ppd} height={L.dayH} fill={isToday ? "rgba(229,56,59,0.28)" : "rgba(90,90,140,0.14)"} />}
              {weekend && <rect x={x} y={L.headH} width={L.ppd} height={lanesBottom - L.headH} fill="rgba(90,90,140,0.03)" />}
              {show && L.ppd >= 1.5 && text(x + L.ppd / 2, L.dayY + 15, String(new Date(d * 86400000).getUTCDate()), 10, { textAnchor: "middle", fill: isToday ? "#c1121f" : "#4a4a58", fontWeight: isToday ? 700 : 400 })}
            </g>);
        }
        return <>{names && text(16, L.dayY + 15, "Days", 11, { fill: "#6a6a76" })}{cells}</>;
      })()}

      {/* milestones */}
      <rect x={LEFT} y={L.milY} width={right - LEFT} height={MIL} fill="rgba(255,255,255,0.46)" onDoubleClick={(e) => onAdd("milestone", null, e)} />
      {names && text(16, L.milY + 40, "Milestones", 13, { fill: "#5a5a66" })}
      {p.milestones.map((m) => {
        const x = L.x(toDay(m.date) + 0.5), w = Math.max(40, m.label.length * 7.2 + 14);
        return (
          <g key={m.id}>
            <line x1={x} x2={x} y1={L.milY + 30} y2={lanesBottom} stroke="#38a86f" strokeWidth={1.5} strokeDasharray="4 4" />
            <g style={{ cursor: "grab" }} onPointerDown={(e) => onDown("milestone", m.id, "move", e)} onDoubleClick={() => onDouble("milestone", m.id)}>
              <rect x={x - w / 2} y={L.milY + 6} width={w} height={MIL - 12} rx={6} fill="transparent" stroke={sel("milestone", m.id) ? "#146dd1" : "none"} strokeWidth={2} />
              {text(x, L.milY + 30, m.icon, 22, { textAnchor: "middle" })}
              <rect x={x - w / 2 + 2} y={L.milY + 38} width={w - 4} height={17} rx={8} fill="#38a86f" />
              {text(x, L.milY + 51, m.label, 12, { textAnchor: "middle", fontWeight: 700, fill: "#ffffff" })}
            </g>
          </g>
        );
      })}

      {/* sections (lanes) with their subtasks */}
      {p.lanes.map((lane, i) => {
        const box = L.lanes[i];
        const tc = textOn(lane.color);
        const starts = lane.cards.map((c) => toDay(c.start)), ends = lane.cards.map((c) => toDay(c.end));
        const open = !box.collapsed, T = 0;
        return (
          <g key={lane.id} data-anim="1" style={{ transform: `translateY(${box.top}px)`, transition: MOVE }}>
            {/* backgrounds: tinted label column, soft timeline */}
            <rect x={0} y={T} width={LEFT} height={box.height} rx={14} fill={mix(lane.color, "#ffffff", 0.82)} fillOpacity={0.7} />
            <rect x={LEFT} y={T} width={right - LEFT} height={box.height} fill="rgba(255,255,255,0.22)" />
            <rect x={0} y={T + 8} width={4} height={box.height - 16} rx={2} fill={lane.color} />
            {sel("lane", lane.id) && <rect x={1} y={T} width={right - 2} height={box.height} rx={14} fill="none" stroke="#146dd1" strokeWidth={2} />}

            {/* section header */}
            <g style={{ cursor: "pointer" }} onPointerDown={(e) => onDown("lane", lane.id, "move", e)} onDoubleClick={() => onDouble("lane", lane.id)}>
              <rect x={0} y={T} width={right} height={HEAD_ROW} fill="transparent" />
              {!compact && (() => { // collapse arrow
                const sz = names ? 20 : 14, x = names ? 10 : 2, y = T + (names ? 9 : 12);
                const d = open ? `M${x + sz * 0.27} ${y + sz * 0.4}l${sz * 0.23} ${sz * 0.23} ${sz * 0.23} ${-sz * 0.23}` : `M${x + sz * 0.4} ${y + sz * 0.25}l${sz * 0.23} ${sz * 0.23} ${-sz * 0.23} ${sz * 0.23}`;
                return (
                  <g data-noexport="1" onPointerDown={(e) => e.stopPropagation()} onClick={() => onToggle(lane.id)} style={{ cursor: "pointer" }}>
                    <title>{open ? "Collapse" : "Expand"}</title>
                    <rect x={x} y={y} width={sz} height={sz} rx={sz * 0.3} fill="rgba(255,255,255,0.75)" />
                    <path d={d} fill="none" stroke="#3a3a48" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
                  </g>
                );
              })()}
              {names && <>
                <rect x={36} y={T + 6} width={LEFT - 78} height={26} rx={13} fill={lane.color} />
                {text(48, T + 24, fit(`${lane.icon} ${lane.name}`.trim(), LEFT - 130), 13, { fill: tc, fontWeight: 700 })}
                <title>{`${lane.cards.length} task${lane.cards.length === 1 ? "" : "s"}`}</title>
                <circle cx={LEFT - 56} cy={T + 19} r={10} fill={tc === "#ffffff" ? "rgba(255,255,255,0.28)" : "rgba(0,0,0,0.12)"} />
                {text(LEFT - 56, T + 23, String(lane.cards.length), 11, { textAnchor: "middle", fontWeight: 700, fill: tc })}
                {!compact && <g data-noexport="1" onPointerDown={(e) => e.stopPropagation()} onClick={() => onAddTask(lane.id)} style={{ cursor: "pointer" }}>
                  <title>Add a task to this section</title>
                  <circle cx={LEFT - 15} cy={T + 19} r={9} fill="rgba(255,255,255,0.8)" stroke={lane.color} />
                  <path d={`M${LEFT - 19} ${T + 19}h8M${LEFT - 15} ${T + 15}v8`} stroke="#3a3a48" strokeWidth={1.6} strokeLinecap="round" />
                </g>}
              </>}
              {lane.cards.length > 0 && (() => {
                const x1 = L.x(Math.min(...starts)), x2 = L.x(Math.max(...ends) + 1), bw = Math.max(x2 - x1, 6);
                const label = `${lane.icon} ${lane.name} · ${lane.cards.length}`.trim();
                const totalDays = lane.cards.reduce((a, c) => a + (toDay(c.end) - toDay(c.start) + 1), 0);
                const done = lane.cards.reduce((a, c) => a + (toDay(c.end) - toDay(c.start) + 1) * Math.min(100, c.progress ?? 0) / 100, 0);
                const pct = totalDays ? done / totalDays : 0;
                const k = slant(bw, 18), shown = fit(label, bw - 22 - k, 12);
                return (<g
                  onPointerEnter={() => shown !== label && setTip({ x: x1, y: box.top + 10, w: bw, h: 18, label, color: lane.color, ink: tc })}
                  onPointerLeave={() => setTip(null)}>
                  <path d={para(x1, T + 10, bw, 18, k)} fill={lane.color} fillOpacity={names ? 0.3 : 0.9} />
                  {pct > 0 && names && <><clipPath id={`s${lane.id}`}><path d={para(x1, T + 10, bw, 18, k)} /></clipPath><rect x={x1} y={T + 10} width={bw * pct} height={18} fill={lane.color} clipPath={`url(#s${lane.id})`} /></>}
                  {shown && text(Math.max(x1, LEFT) + 8 + k, T + 23.5, shown, 12, { fill: tc, fontWeight: 700, pointerEvents: "none", ...(names && tc === "#ffffff" ? { stroke: lane.color, strokeWidth: 3, strokeOpacity: 0.45, paintOrder: "stroke", strokeLinejoin: "round" } : {}) })}
                </g>);
              })()}
              {!names && lane.cards.length === 0 && text(LEFT + 10, T + 23, `${lane.icon} ${lane.name} · 0`.trim(), 12, { fill: "#4a4a58", fontWeight: 700 })}
            </g>

            {open && lane.cards.map((c) => {
              const row = box.rows.get(c.id) ?? 0;
              const rel = HEAD_ROW + row * ROW_H, rowTop = 0;
              const x1 = L.x(toDay(c.start)), x2 = L.x(toDay(c.end) + 1);
              const w = Math.max(x2 - x1 - 2, 8), y = rowTop + 6, h = ROW_H - 12;
              const base = c.color ?? lane.color, label = `${c.icon ? c.icon + " " : ""}${c.title}`;
              return (
                <g key={c.id} className="rowin" data-anim="1" style={{ transform: `translateY(${rel}px)`, transition: MOVE }}>
                  <rect x={LEFT} y={rowTop} width={right - LEFT} height={ROW_H} fill="transparent" onDoubleClick={(e) => onAdd("card", lane.id, e)} />
                  <line x1={14} x2={right} y1={rowTop + ROW_H} y2={rowTop + ROW_H} stroke="rgba(40,40,90,0.05)" />
                  {/* subtask name in the label column */}
                  {names && <g style={{ cursor: "pointer" }} onPointerDown={(e) => { setTip(null); onDown("card", c.id, "reorder", e); }} onDoubleClick={(e) => { e.stopPropagation(); onDouble("card", c.id); }}
                    onPointerEnter={() => fit(label, LEFT - 70, 12) !== label && setTip({ x: 30, y: box.top + rel + 3, w: LEFT - 42, h: ROW_H - 6, label, color: base, ink: textOn(base) })} onPointerLeave={() => setTip(null)}>
                    <title>{`${label} (drag to reorder)`}</title>
                    <rect x={30} y={rowTop + 3} width={LEFT - 42} height={ROW_H - 6} rx={(ROW_H - 6) / 2} fill={base} stroke={sel("card", c.id) ? "#1b1b2f" : "none"} strokeWidth={2} />
                    {text(42, rowTop + ROW_H / 2 + 4.5, fit(label, LEFT - 66, 12), 12, { fill: textOn(base), fontWeight: 600 })}
                  </g>}
                  {/* the bar */}
                  <g style={{ cursor: "grab" }} onPointerDown={(e) => { setTip(null); onDown("card", c.id, "move", e); }} onDoubleClick={(e) => { e.stopPropagation(); onDouble("card", c.id); }}
                    onPointerEnter={() => fit(label, w - 20 - slant(w, h), 12) !== label && setTip({ x: x1 + 1, y: box.top + rel + y, w, h, label, color: base, ink: textOn(base) })} onPointerLeave={() => setTip(null)}>
                    <title>{`${label}\n${c.start} → ${c.end}${c.progress ? `\n${c.progress}% done` : ""}`}</title>
                    {(() => {
                      const prog = Math.min(100, Math.max(0, c.progress ?? 0)), k = slant(w, h), d = para(x1 + 1, y, w, h, k);
                      const outline = sel("card", c.id) ? "#1b1b2f" : "none", ow = sel("card", c.id) ? 2.5 : 0; // no frame, so the fade shows
                      if (prog <= 0) return <path d={d} fill={`url(#${gradId(base)})`} stroke={outline} strokeWidth={ow} strokeLinejoin="round" />;
                      return (<>
                        <clipPath id={`p${c.id}`}><path d={d} /></clipPath>
                        <path d={d} fill={mix(base, "#ffffff", 1 - FADE_START)} />
                        <rect x={x1 + 1} y={y} width={(w * prog) / 100} height={h} fill={base} clipPath={`url(#p${c.id})`} />
                        <path d={d} fill="none" stroke={outline} strokeWidth={ow} strokeLinejoin="round" />
                      </>);
                    })()}
                    {(() => { const t = fit(label, w - 20 - slant(w, h), 12); return t ? text(x1 + 9 + slant(w, h), y + h / 2 + 4, t, 12, { fill: textOn(base), fontWeight: 600, pointerEvents: "none", ...(textOn(base) === "#ffffff" ? { stroke: base, strokeWidth: 3, strokeOpacity: 0.45, paintOrder: "stroke", strokeLinejoin: "round" } : {}) }) : null; })()}
                    {sel("card", c.id) && w > 24 && (() => {
                      const px = x1 + 1 + (w * Math.min(100, c.progress ?? 0)) / 100;
                      return (
                        <g data-noexport="1" style={{ cursor: "ew-resize" }} onPointerDown={(e) => { e.stopPropagation(); onDown("card", c.id, "progress", e); }}>
                          <title>Drag to set the progress</title>
                          <path d={`M${px} ${y + h + 0.5}l6 8h-12z`} fill="#1b1b2f" />
                          <rect x={px - 9} y={y + h} width={18} height={11} fill="transparent" />
                          {text(px + 9, y + h + 8, `${c.progress ?? 0}%`, 10, { fill: "#1b1b2f", fontWeight: 700 })}
                        </g>
                      );
                    })()}
                    <rect x={x1 + 1} y={y} width={6} height={h} fill="transparent" style={{ cursor: "ew-resize" }} onPointerDown={(e) => { e.stopPropagation(); onDown("card", c.id, "start", e); }} />
                    <rect x={x1 + 1 + w - 6} y={y} width={6} height={h} fill="transparent" style={{ cursor: "ew-resize" }} onPointerDown={(e) => { e.stopPropagation(); onDown("card", c.id, "end", e); }} />
                    {sel("card", c.id) && !compact && (() => {
                      const k = slant(w, h), hx = x1 + 1 + w - k / 2 + 1, hy = y + h / 2;
                      return (
                        <g data-noexport="1" style={{ cursor: "crosshair" }} onPointerDown={(e) => { e.stopPropagation(); setTip(null); onDown("card", c.id, "link", e); }}>
                          <title>Drag onto another task to link it (this task comes first)</title>
                          <circle cx={hx} cy={hy} r={7} fill="#ffffff" stroke="#1b1b2f" strokeWidth={1.6} />
                          <circle cx={hx} cy={hy} r={2.5} fill="#1b1b2f" />
                        </g>
                      );
                    })()}
                  </g>
                </g>
              );
            })}
            {open && !compact && (
              <g data-noexport="1" style={{ cursor: "pointer" }} onPointerDown={(e) => e.stopPropagation()} onClick={() => onAddTask(lane.id)}>
                <rect x={names ? 14 : LEFT} y={T + HEAD_ROW + lane.cards.length * ROW_H} width={names ? LEFT - 22 : 120} height={ADD_H} rx={8} fill="transparent" />
                {text(names ? 42 : LEFT + 10, T + HEAD_ROW + lane.cards.length * ROW_H + 17, "+ Add task", 12, { fill: "#6a6a76" })}
              </g>
            )}
          </g>
        );
      })}
      {p.lanes.length === 0 && text(LEFT + 20, L.lanesY + 30, "No lanes yet. Use “+ Lane” in the toolbar.", 14, { fill: "#8a8a96" })}

      {/* hover pill with the full text of a cut-off label */}
      {tip && (() => {
        const tw = tip.label.length * 7 + 24, th = 26;
        const x = Math.min(Math.max(tip.x + tip.w / 2 - tw / 2, 4), Math.max(L.W - tw - 4, 4));
        const above = tip.y - th - 6 >= 0, y = above ? tip.y - th - 6 : tip.y + tip.h + 6;
        return (
          <g data-noexport="1" pointerEvents="none">
            <rect x={x + 1} y={y + 2} width={tw} height={th} rx={th / 2} fill="rgba(0,0,0,0.18)" />
            <rect x={x} y={y} width={tw} height={th} rx={th / 2} fill={tip.color} stroke="rgba(255,255,255,0.95)" strokeWidth={1.5} />
            {text(x + tw / 2, y + 17, tip.label, 12, { textAnchor: "middle", fontWeight: 600, fill: tip.ink })}
          </g>
        );
      })()}

      {/* while dragging a link: a dashed line from the handle and a frame around the task under the cursor */}
      {linkLine && (() => {
        let target: { x: number; y: number; w: number; h: number } | null = null;
        p.lanes.forEach((lane, i) => {
          const box = L.lanes[i]; if (box.collapsed) return;
          const c = lane.cards.find((cc) => cc.id === linkLine.targetId); if (!c) return;
          const x1 = L.x(toDay(c.start)), x2 = L.x(toDay(c.end) + 1);
          target = { x: x1 + 1, y: box.top + HEAD_ROW + (box.rows.get(c.id) ?? 0) * ROW_H + 6, w: Math.max(x2 - x1 - 2, 8), h: ROW_H - 12 };
        });
        const t = target as { x: number; y: number; w: number; h: number } | null;
        return (
          <g data-noexport="1" pointerEvents="none">
            {t && <path d={para(t.x - 3, t.y - 3, t.w + 6, t.h + 6, slant(t.w + 6, t.h + 6))} fill="rgba(20,109,209,0.12)" stroke="#146dd1" strokeWidth={2} strokeLinejoin="round" />}
            <path d={`M${linkLine.x1} ${linkLine.y1}L${linkLine.x2} ${linkLine.y2}`} stroke="#146dd1" strokeWidth={2} strokeDasharray="5 4" strokeLinecap="round" />
            <circle cx={linkLine.x2} cy={linkLine.y2} r={4} fill="#146dd1" />
          </g>
        );
      })()}

      {/* arrows between linked tasks ("starts after") */}
      {(() => {
        const pos = new Map<string, { x1: number; x2: number; cy: number }>();
        p.lanes.forEach((lane, i) => {
          const box = L.lanes[i]; if (box.collapsed) return;
          lane.cards.forEach((c) => {
            const x1 = L.x(toDay(c.start)), x2 = L.x(toDay(c.end) + 1), w = Math.max(x2 - x1 - 2, 8);
            const k = slant(w, ROW_H - 12);
            pos.set(c.id, { x1: x1 + 1 + k / 2, x2: x1 + 1 + w - k / 2, cy: box.top + HEAD_ROW + (box.rows.get(c.id) ?? 0) * ROW_H + ROW_H / 2 });
          });
        });
        const out: ReactElement[] = [];
        for (const lane of p.lanes) for (const c of lane.cards) {
          const a = c.after ? pos.get(c.after) : undefined, b = pos.get(c.id);
          if (!a || !b) continue;
          const sx = a.x2, sy = a.cy, tx = b.x1, ty = b.cy;
          const gap = 8, dir = ty >= sy ? 1 : -1;
          const d = tx >= sx + 2 * gap
            ? `M${sx} ${sy}H${sx + gap}V${ty}H${tx - 1}`
            : `M${sx} ${sy}H${sx + gap}V${sy + dir * (ROW_H / 2)}H${tx - gap}V${ty}H${tx - 1}`;
          out.push(
            <g key={`ar-${c.id}`} pointerEvents="none">
              <path d={d} fill="none" stroke="#4a4a68" strokeOpacity={0.75} strokeWidth={1.4} strokeLinejoin="round" />
              <path d={`M${tx} ${ty}l-6 -3.5v7z`} fill="#4a4a68" fillOpacity={0.85} />
            </g>);
        }
        return out;
      })()}

      {/* today: a thin line, a faint band over the day and a small label */}
      {showToday && (() => {
        const x = L.x(today + 0.5), tw = 44;
        const px = Math.min(Math.max(x - tw / 2, LEFT), Math.max(L.W - tw - 2, LEFT));
        return (<g pointerEvents="none">
          <rect x={L.x(today)} y={MONTH_H} width={Math.max(L.ppd, 2)} height={lanesBottom - MONTH_H} fill="#e5383b" fillOpacity={0.07} />
          <line x1={x} x2={x} y1={14} y2={lanesBottom} stroke="#e5383b" strokeWidth={1.5} />
          <rect x={px} y={1} width={tw} height={16} rx={8} fill="#e5383b" />
          {text(px + tw / 2, 12.5, "Today", 10, { textAnchor: "middle", fontWeight: 700, fill: "#ffffff" })}
        </g>);
      })()}
      {pageLabel && text(L.W - 10, L.H - 8, pageLabel, 11, { textAnchor: "end", fill: "#8a8a96", fontWeight: 600 })}
    </svg>
  );
}
