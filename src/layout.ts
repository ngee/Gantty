import { Project, monthEndDay, monthStartDay } from "./model";

export const LEFT_FULL = 232, LEFT_HIDDEN = 18, MONTH_H = 46, WEEK_H = 22, DAY_H = 22, MIL = 72;
export const HEAD_ROW = 38, ROW_H = 30, ADD_H = 26; // section header row, one row per subtask, "+ Add task" row

export type View = { weeks: boolean; days: boolean; names: boolean; follow: boolean };
export const leftOf = (v: View) => (v.names ? LEFT_FULL : LEFT_HIDDEN);
export const MAX_DAYS_VIEW = 1100; // beyond this the day row would be unreadable and slow

/** `rows` maps a card id to its row index inside the section (array order). */
export type LaneBox = { id: string; top: number; height: number; collapsed: boolean; rows: Map<string, number> };
export type Layout = {
  left: number;
  headH: number; weekY: number; weekH: number; dayY: number; dayH: number;
  ppd: number; startDay: number; endDay: number; days: number; W: number; H: number;
  milY: number; lanesY: number; lanes: LaneBox[];
  x: (day: number) => number;
};

export function layout(p: Project, ppd: number, view: View = { weeks: false, days: false, names: true, follow: true }, compact = false): Layout {
  const LEFT = leftOf(view);
  const startDay = monthStartDay(p.rangeStart), endDay = monthEndDay(p.rangeEnd);
  const days = endDay - startDay + 1;
  const weekH = view.weeks ? WEEK_H : 0, dayH = view.days && days <= MAX_DAYS_VIEW ? DAY_H : 0;
  const weekY = MONTH_H, dayY = MONTH_H + weekH, headH = MONTH_H + weekH + dayH;
  const milY = headH, lanesY = milY + MIL;
  let y = lanesY;
  const lanes: LaneBox[] = p.lanes.map((l) => {
    const collapsed = l.collapsed === true;
    const rows = new Map<string, number>();
    l.cards.forEach((c, i) => rows.set(c.id, i));
    const height = HEAD_ROW + (collapsed ? 0 : l.cards.length * ROW_H + (compact ? 0 : ADD_H));
    const box = { id: l.id, top: y, height, collapsed, rows };
    y += height + 6; // small gap between sections
    return box;
  });
  return { left: LEFT, headH, weekY, weekH, dayY, dayH, ppd, startDay, endDay, days, W: LEFT + days * ppd + 12, H: y + 4, milY, lanesY, lanes, x: (d) => LEFT + (d - startDay) * ppd };
}
