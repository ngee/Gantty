import { useState } from "react";
import type { RefObject } from "react";
import { Project, monthsOf, toDay, todayIso, mix, textOn, weekday, isoWeek } from "./model";
import { Layout, View, LEFT, MONTH_H, MIL, ROW, LANE_PAD, MAX_DAYS_VIEW } from "./layout";

export type Kind = "card" | "milestone" | "lane";
export type Mode = "move" | "start" | "end";
export type Selection = { kind: Kind; id: string } | null;

type Props = {
  p: Project; L: Layout; selected: Selection; svgRef: RefObject<SVGSVGElement | null>;
  onDown: (kind: Kind, id: string, mode: Mode, e: React.PointerEvent) => void;
  onDouble: (kind: Kind, id: string) => void;
  onAdd: (kind: "card" | "milestone", laneId: string | null, e: React.MouseEvent) => void;
  onBlank: () => void;
  view: View; onView: (v: Partial<View>) => void;
};

const FONT = '"SF Pro Display", -apple-system, "Helvetica Neue", Roboto, Arial, sans-serif';
const INK = "#26262b", LINE = "#dcdce2";

/** Keeps the font size and cuts a too-long label with "..". Width is estimated per character. */
function fit(label: string, avail: number): string {
  const per = 12 * 0.56;
  if (label.length * per <= avail) return label;
  const n = Math.floor(avail / per) - 2;
  return n < 1 ? "" : label.slice(0, n).trimEnd() + "..";
}

export default function Board({ p, L, selected, svgRef, onDown, onDouble, onAdd, onBlank, view, onView }: Props) {
  const [tip, setTip] = useState<{ x: number; y: number; h: number; w: number; label: string; color: string; ink: string } | null>(null);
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
    <svg ref={svgRef} width={L.W} height={L.H} xmlns="http://www.w3.org/2000/svg" style={{ display: "block", userSelect: "none", background: "transparent" }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onBlank(); }}>
      <rect width={L.W} height={L.H} fill="transparent" onPointerDown={onBlank} />

      {/* header: months, optional weeks and days */}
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
        return <>{pill(12, "Weeks", view.weeks, false, () => onView({ weeks: !view.weeks }))}{pill(86, "Days", view.days && canDays, !canDays, () => onView({ days: !view.days }))}</>;
      })()}
      {months.map((m, i) => (
        <g key={m.ym}>
          <rect x={L.x(m.start)} y={0} width={(m.end - m.start + 1) * L.ppd} height={MONTH_H} fill={i % 2 ? "rgba(255,255,255,0.28)" : "rgba(255,255,255,0.52)"} />
          <rect x={L.x(m.start)} y={MONTH_H - 3} width={(m.end - m.start + 1) * L.ppd} height={3} fill={i % 2 ? "#6a4cf5" : "#146dd1"} fillOpacity={0.85} />
          {text(L.x(m.start) + ((m.end - m.start + 1) * L.ppd) / 2, MONTH_H / 2 + 3, m.label.toUpperCase(), 12, { textAnchor: "middle", fontWeight: 700, letterSpacing: 1.6, fill: "#2b2f55" })}
          {i % 2 === 1 && <rect x={L.x(m.start)} y={MONTH_H} width={(m.end - m.start + 1) * L.ppd} height={lanesBottom - MONTH_H} fill="rgba(60,80,160,0.045)" />}
        </g>
      ))}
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
        return <>{text(16, L.weekY + 15, "Weeks", 11, { fill: "#6a6a76" })}{cells}</>;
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
        return <>{text(16, L.dayY + 15, "Days", 11, { fill: "#6a6a76" })}{cells}</>;
      })()}

      {/* milestones */}
      <rect x={LEFT} y={L.milY} width={right - LEFT} height={MIL} fill="rgba(255,255,255,0.46)" onDoubleClick={(e) => onAdd("milestone", null, e)} />
      {text(16, L.milY + 40, "Milestones", 13, { fill: "#5a5a66" })}
      {p.milestones.map((m) => {
        const x = L.x(toDay(m.date) + 0.5), w = Math.max(40, m.label.length * 6.6 + 12);
        return (
          <g key={m.id}>
            <line x1={x} x2={x} y1={L.milY + 30} y2={lanesBottom} stroke="#38a86f" strokeWidth={1.5} strokeDasharray="4 4" />
            <g style={{ cursor: "grab" }} onPointerDown={(e) => onDown("milestone", m.id, "move", e)} onDoubleClick={() => onDouble("milestone", m.id)}>
              <rect x={x - w / 2} y={L.milY + 6} width={w} height={MIL - 12} rx={6} fill="transparent" stroke={sel("milestone", m.id) ? "#146dd1" : "none"} strokeWidth={2} />
              {text(x, L.milY + 30, m.icon, 22, { textAnchor: "middle" })}
              <rect x={x - w / 2 + 2} y={L.milY + 38} width={w - 4} height={17} rx={8} fill="#38a86f" />
              {text(x, L.milY + 51, m.label, 11, { textAnchor: "middle", fontWeight: 700, fill: "#ffffff" })}
            </g>
          </g>
        );
      })}

      {/* lanes */}
      {p.lanes.map((lane, i) => {
        const box = L.lanes[i];
        const tc = textOn(lane.color);
        return (
          <g key={lane.id}>
            <rect x={LEFT} y={box.top} width={right - LEFT} height={box.height} fill="rgba(255,255,255,0.18)" onDoubleClick={(e) => onAdd("card", lane.id, e)} />
            <line x1={0} x2={right} y1={box.top + box.height} y2={box.top + box.height} stroke="rgba(40,40,90,0.06)" />
            <g style={{ cursor: "pointer" }} onDoubleClick={() => onDouble("lane", lane.id)} onPointerDown={(e) => onDown("lane", lane.id, "move", e)}>
              <rect x={0} y={box.top} width={LEFT} height={box.height} fill={mix(lane.color, "#ffffff", 0.55)} fillOpacity={0.55} stroke={sel("lane", lane.id) ? "#146dd1" : "rgba(255,255,255,0.9)"} strokeWidth={sel("lane", lane.id) ? 3 : 1} />
              <rect x={0} y={box.top} width={5} height={box.height} fill={lane.color} />
              <rect x={14} y={box.top + 12} width={LEFT - 26} height={28} rx={14} fill={lane.color} />
              {text(22, box.top + 31, `${lane.icon} ${lane.name}`.trim().slice(0, 18), 14, { fill: tc, fontWeight: 600 })}
            </g>
            {lane.cards.map((c) => {
              const row = box.rows.get(c.id) ?? 0;
              const x1 = L.x(toDay(c.start)), x2 = L.x(toDay(c.end) + 1);
              const w = Math.max(x2 - x1 - 2, 8), y = box.top + LANE_PAD + row * ROW + 1, h = ROW - 4;
              const base = c.color ?? lane.color, fill = base, ink = textOn(base);
              const label = `${c.icon ? c.icon + " " : ""}${c.title}`;
              return (
                <g key={c.id} style={{ cursor: "grab" }} onPointerEnter={() => label.length * 12 * 0.56 > w - 22 && setTip({ x: x1 + 1, y, h, w, label, color: base, ink })} onPointerLeave={() => setTip(null)} onPointerDown={(e) => { setTip(null); onDown("card", c.id, "move", e); }} onDoubleClick={(e) => { e.stopPropagation(); onDouble("card", c.id); }}>
                  <clipPath id={`k${c.id}`}><rect x={x1 + 1} y={y} width={w} height={h} rx={h / 2} /></clipPath>
                  <rect x={x1 + 1} y={y} width={w} height={h} rx={h / 2} fill={fill} stroke={sel("card", c.id) ? "#1b1b2f" : "rgba(255,255,255,0.9)"} strokeWidth={sel("card", c.id) ? 2.5 : 1} />
                  <g clipPath={`url(#k${c.id})`}>{(() => { const t = fit(label, w - 22); return t ? text(x1 + 11, y + h / 2 + 5, t, 12, { fill: ink, fontWeight: 600 }) : null; })()}</g>
                  <rect x={x1 + 1} y={y} width={6} height={h} fill="transparent" style={{ cursor: "ew-resize" }} onPointerDown={(e) => { e.stopPropagation(); onDown("card", c.id, "start", e); }} />
                  <rect x={x1 + 1 + w - 6} y={y} width={6} height={h} fill="transparent" style={{ cursor: "ew-resize" }} onPointerDown={(e) => { e.stopPropagation(); onDown("card", c.id, "end", e); }} />
                </g>
              );
            })}
          </g>
        );
      })}
      {p.lanes.length === 0 && text(LEFT + 20, L.lanesY + 30, "No lanes yet. Use “+ Lane” in the toolbar.", 14, { fill: "#8a8a96" })}

      {/* hover tooltip for cut-off card titles */}
      {tip && (() => {
        const tw = tip.label.length * 7 + 22, th = 26;
        const x = Math.min(Math.max(tip.x + tip.w / 2 - tw / 2, 4), Math.max(L.W - tw - 4, 4));
        const above = tip.y - th - 8 >= 0, y = above ? tip.y - th - 8 : tip.y + tip.h + 8;
        return (
          <g data-noexport="1" pointerEvents="none">
            <rect x={x + 1} y={y + 2} width={tw} height={th} rx={th / 2} fill="rgba(0,0,0,0.18)" />
            <rect x={x} y={y} width={tw} height={th} rx={th / 2} fill={tip.color} stroke="rgba(255,255,255,0.95)" strokeWidth={1.5} />
            {text(x + tw / 2, y + 17, tip.label, 12, { textAnchor: "middle", fontWeight: 600, fill: tip.ink })}
          </g>
        );
      })()}

      {/* today */}
      {showToday && <line x1={L.x(today + 0.5)} x2={L.x(today + 0.5)} y1={0} y2={lanesBottom} stroke="#e5383b" strokeWidth={1.5} />}
    </svg>
  );
}
