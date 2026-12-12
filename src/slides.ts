// Plans how a Gantt chart is split over PowerPoint slides: which sections go on which slide,
// and how big the picture is. Everything is measured in inches of the slide.
import { Project, Lane, rangeDays } from "./model";
import { layout, leftOf, HEAD_ROW, ROW_H, MIL, MONTH_H, WEEK_H, DAY_H, MAX_DAYS_VIEW, type View } from "./layout";

export const SLIDE_FORMATS = {
  "16:9": { w: 13.333, h: 7.5, label: "16:9 (PowerPoint standard)" },
  "A4": { w: 11.693, h: 8.268, label: "A4 landscape" },
} as const;
export type SlideFormat = keyof typeof SLIDE_FORMATS;
export type SlideMode = "fit" | "split";
export type SlideOptions = { format: SlideFormat; share: number; mode: SlideMode; textPt: number };

export type SlidePage = { project: Project; ppd: number; units: { w: number; h: number }; label: string };
export type SlidePlan = {
  pages: SlidePage[];
  ipu: number;                    // inches per board unit
  textPt: number;                 // size of the 12-unit chart text on the slide
  boxW: number; boxH: number;     // the picture box in inches
  picH: number[];                 // picture height per page in inches (width is always boxW)
  tooSmall: boolean;              // text below 8 pt: better split over more slides
};

const GAP = 6;                    // space between sections (same as in layout.ts)

/** Height of the chart's header: months, optional weeks and days, and the milestones row. */
function headerUnits(p: Project, view: View) {
  return MONTH_H + (view.weeks ? WEEK_H : 0) + (view.days && rangeDays(p) <= MAX_DAYS_VIEW ? DAY_H : 0) + MIL;
}
const laneUnits = (l: Lane) => HEAD_ROW + (l.collapsed ? 0 : l.cards.length * ROW_H) + GAP;

export function planSlides(p: Project, view: View, o: SlideOptions): SlidePlan {
  const fmt = SLIDE_FORMATS[o.format];
  const share = Math.min(1, Math.max(0.3, o.share));
  const boxW = fmt.w * share, boxH = fmt.h * share;
  const head = headerUnits(p, view), tail = 4;
  const targetIpu = Math.max(6, Math.min(24, o.textPt)) / 864;     // 12 units of text = textPt points
  let ipu = targetIpu;
  let groups: Lane[][];

  if (o.mode === "fit") {
    const total = head + p.lanes.reduce((a, l) => a + laneUnits(l), 0) + tail;
    ipu = Math.min(targetIpu, boxH / total);                        // shrink only if the chart is too tall
    groups = [p.lanes];
  } else {
    const avail = boxH / ipu - head - tail;                         // units of height for sections on one slide
    groups = [[]];
    let used = 0;
    for (const lane of p.lanes) {
      const cards = lane.collapsed ? [] : lane.cards;
      let idx = 0, first = true;
      while (true) {
        const cur = groups[groups.length - 1];
        const rest = cards.length - idx;
        const need = HEAD_ROW + rest * ROW_H + GAP, room = avail - used;
        const piece = (n: number) => ({ ...lane, name: first ? lane.name : `${lane.name} (cont.)`, cards: lane.collapsed ? lane.cards : cards.slice(idx, idx + n) });
        if (need <= room) { cur.push(piece(rest)); used += need; break; }
        const cap = Math.floor((room - HEAD_ROW - GAP) / ROW_H);
        if (cap < 1 && cur.length > 0) { groups.push([]); used = 0; continue; }    // not even one row fits: next slide
        const take = Math.max(1, Math.min(rest, cap));
        cur.push(piece(take)); idx += take; first = false;
        if (idx >= cards.length) { used += HEAD_ROW + take * ROW_H + GAP; break; }
        groups.push([]); used = 0;
      }
    }
    if (groups.length > 1 && groups[groups.length - 1].length === 0) groups.pop();
  }

  const left = leftOf(view), days = rangeDays(p);
  const unitsW = boxW / ipu;
  const ppd = Math.max(0.2, (unitsW - left - 12) / days);
  const pages: SlidePage[] = groups.map((lanes, i) => {
    const project: Project = { ...p, lanes };
    const L = layout(project, ppd, view, true);
    return { project, ppd, units: { w: L.W, h: L.H }, label: groups.length > 1 ? `${i + 1} / ${groups.length}` : "" };
  });
  const textPt = 864 * ipu;
  return { pages, ipu, textPt, boxW, boxH, picH: pages.map((pg) => pg.units.h * ipu), tooSmall: textPt < 8 };
}
