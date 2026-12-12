import { Project, monthEndDay, monthStartDay, stack } from "./model";

export const LEFT = 164, MONTH_H = 46, WEEK_H = 22, DAY_H = 22, MIL = 72, ROW = 28, LANE_PAD = 10, MIN_ROWS = 2;

export type View = { weeks: boolean; days: boolean };
export const MAX_DAYS_VIEW = 1100; // beyond this the day row would be unreadable and slow

export type LaneBox = { id: string; top: number; height: number; rows: Map<string, number> };
export type Layout = {
  headH: number; weekY: number; weekH: number; dayY: number; dayH: number;
  ppd: number; startDay: number; endDay: number; days: number; W: number; H: number;
  milY: number; lanesY: number; lanes: LaneBox[];
  x: (day: number) => number;
};

export function layout(p: Project, ppd: number, view: View = { weeks: false, days: false }): Layout {
  const startDay = monthStartDay(p.rangeStart), endDay = monthEndDay(p.rangeEnd);
  const days = endDay - startDay + 1;
  const weekH = view.weeks ? WEEK_H : 0, dayH = view.days && days <= MAX_DAYS_VIEW ? DAY_H : 0;
  const weekY = MONTH_H, dayY = MONTH_H + weekH, headH = MONTH_H + weekH + dayH;
  const milY = headH, lanesY = milY + MIL;
  let y = lanesY;
  const lanes: LaneBox[] = p.lanes.map((l) => {
    const rows = stack(l.cards);
    const n = Math.max(MIN_ROWS, ...[...rows.values()].map((r) => r + 1));
    const box = { id: l.id, top: y, height: n * ROW + LANE_PAD * 2, rows };
    y += box.height;
    return box;
  });
  return { headH, weekY, weekH, dayY, dayH, ppd, startDay, endDay, days, W: LEFT + days * ppd + 12, H: y + 8, milY, lanesY, lanes, x: (d) => LEFT + (d - startDay) * ppd };
}
