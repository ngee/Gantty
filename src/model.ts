// Data model and date helpers. Dates are ISO strings (YYYY-MM-DD); all maths uses whole UTC days.
export type Card = { id: string; title: string; start: string; end: string; icon?: string; color?: string; progress?: number; after?: string };
export type Lane = { id: string; name: string; icon: string; color: string; cards: Card[]; collapsed?: boolean };
export type Milestone = { id: string; label: string; date: string; icon: string };
export type Project = {
  version: 1;
  name: string;
  rangeStart: string; // YYYY-MM
  rangeEnd: string;   // YYYY-MM
  milestones: Milestone[];
  lanes: Lane[];
};

export const PALETTE = ["#146dd1", "#38a86f", "#f5a623", "#8a5cf6", "#ec4899", "#45989c", "#ef5b3f", "#64748b"];
export const MILESTONE_ICONS = ["🚀", "🏁", "⭐", "🎯", "📣", "✅", "🎉", "⚠️"];

const DAY = 86400000;
const pad = (n: number) => String(n).padStart(2, "0");
export const uid = () => Math.random().toString(36).slice(2, 10);

export const toDay = (iso: string): number => {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY);
};
export const fromDay = (n: number): string => new Date(n * DAY).toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => fromDay(toDay(iso) + n);
export const monthStartDay = (ym: string) => toDay(ym + "-01");
export const monthEndDay = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return Math.round(Date.UTC(y, m, 1) / DAY) - 1; // day before the 1st of the next month
};
export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export type MonthCell = { ym: string; start: number; end: number; label: string };
export function monthsOf(p: { rangeStart: string; rangeEnd: string }): MonthCell[] {
  const out: MonthCell[] = [];
  let [y, m] = p.rangeStart.split("-").map(Number);
  const [ey, em] = p.rangeEnd.split("-").map(Number);
  const multiYear = ey !== y;
  while ((y < ey || (y === ey && m <= em)) && out.length < 120) {
    const ym = `${y}-${pad(m)}`;
    const name = new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en", { month: "short", timeZone: "UTC" });
    out.push({ ym, start: monthStartDay(ym), end: monthEndDay(ym), label: multiYear && (m === 1 || out.length === 0) ? `${name} ${String(y).slice(2)}` : name });
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

/** Greedy interval packing: returns the row index of every card so overlapping cards never cover each other. */
export function stack(cards: { id: string; start: string; end: string }[]): Map<string, number> {
  const sorted = [...cards].sort((a, b) => toDay(a.start) - toDay(b.start) || toDay(a.end) - toDay(b.end));
  const rowEnds: number[] = [];
  const out = new Map<string, number>();
  for (const c of sorted) {
    const s = toDay(c.start), e = toDay(c.end);
    let r = rowEnds.findIndex((x) => x < s);
    if (r < 0) { r = rowEnds.length; rowEnds.push(e); } else rowEnds[r] = e;
    out.set(c.id, r);
  }
  return out;
}

export const rangeDays = (p: Pick<Project, "rangeStart" | "rangeEnd">) => monthEndDay(p.rangeEnd) - monthStartDay(p.rangeStart) + 1;

/** Luminance based text colour for a hex background. */
export function textOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const l = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return l > 185 ? "#202024" : "#ffffff";
}
export function mix(hex: string, withHex: string, t: number): string {
  const a = parseInt(hex.slice(1), 16), b = parseInt(withHex.slice(1), 16);
  const c = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return "#" + [16, 8, 0].map((s) => c(s).toString(16).padStart(2, "0")).join("");
}

// ---------- validation of files we read (never trust file content) ----------
const ISO = /^\d{4}-\d{2}-\d{2}$/, YM = /^\d{4}-\d{2}$/, HEX = /^#[0-9a-fA-F]{6}$/;
const str = (v: unknown, max: number, fallback = "") => (typeof v === "string" ? v.slice(0, max) : fallback);
const validDate = (v: unknown): v is string => typeof v === "string" && ISO.test(v) && fromDay(toDay(v)) === v;
const colour = (v: unknown, fallback: string) => (typeof v === "string" && HEX.test(v) ? v : fallback);

export function parseProject(text: string): Project {
  let raw: any;
  try { raw = JSON.parse(text); } catch { throw new Error("This file is not valid JSON."); }
  if (!raw || typeof raw !== "object" || raw.version !== 1) throw new Error("This is not a Gantty project file.");
  if (!YM.test(raw.rangeStart ?? "") || !YM.test(raw.rangeEnd ?? "")) throw new Error("The project has no valid date range.");
  const p: Project = {
    version: 1,
    name: str(raw.name, 80, "Project"),
    rangeStart: raw.rangeStart,
    rangeEnd: raw.rangeEnd,
    milestones: [], lanes: [],
  };
  if (monthEndDay(p.rangeEnd) < monthStartDay(p.rangeStart)) throw new Error("The end month is before the start month.");
  if (rangeDays(p) > 366 * 10) throw new Error("The date range is too long (10 years maximum).");
  const span = (s: unknown, e: unknown) => (validDate(s) && validDate(e) ? [s, toDay(e) < toDay(s) ? s : e] as const : null);
  for (const m of (Array.isArray(raw.milestones) ? raw.milestones : []).slice(0, 500)) {
    if (validDate(m?.date)) p.milestones.push({ id: str(m.id, 24, uid()), label: str(m.label, 40), date: m.date, icon: str(m.icon, 8, "🚀") });
  }
  for (const l of (Array.isArray(raw.lanes) ? raw.lanes : []).slice(0, 50)) {
    const lane: Lane = { id: str(l?.id, 24, uid()), name: str(l?.name, 40, "Lane"), icon: str(l?.icon, 8), color: colour(l?.color, PALETTE[0]), cards: [], ...(l?.collapsed === true ? { collapsed: true } : {}) };
    for (const c of (Array.isArray(l?.cards) ? l.cards : []).slice(0, 2000)) {
      const d = span(c?.start, c?.end);
      if (d) lane.cards.push({ id: str(c.id, 24, uid()), title: str(c.title, 120), start: d[0], end: d[1],
        ...(c.icon ? { icon: str(c.icon, 8) } : {}), ...(HEX.test(c.color ?? "") ? { color: c.color } : {}),
        ...(Number(c.progress) > 0 ? { progress: Math.min(100, Math.round(Number(c.progress))) } : {}),
        ...(typeof c.after === "string" && c.after ? { after: str(c.after, 24) } : {}) });
    }
    p.lanes.push(lane);
  }
  const ids = new Set(p.lanes.flatMap((l) => l.cards.map((c) => c.id)));
  for (const l of p.lanes) for (const c of l.cards) if (c.after && (c.after === c.id || !ids.has(c.after))) delete c.after; // no dangling or self links
  return p;
}

// ---------- a starting project that shows what the board can do ----------
export function sampleProject(year = new Date().getFullYear()): Project {
  const d = (m: number, day: number) => `${year}-${pad(m)}-${pad(day)}`;
  const card = (title: string, s: string, e: string, icon?: string, color?: string): Card =>
    ({ id: uid(), title, start: s, end: e, ...(icon ? { icon } : {}), ...(color ? { color } : {}) });
  const [BLUE, GREEN, ORANGE, VIOLET, PINK, TEAL] = PALETTE;
  const proj: Project = {
    version: 1, name: "Website Relaunch", rangeStart: `${year}-01`, rangeEnd: `${year}-12`,
    milestones: [
      { id: uid(), label: "Kick-off", date: d(1, 12), icon: "🏁" },
      { id: uid(), label: "Design approved", date: d(3, 27), icon: "✅" },
      { id: uid(), label: "Beta", date: d(6, 12), icon: "🎯" },
      { id: uid(), label: "Go-live", date: d(9, 15), icon: "🚀" },
      { id: uid(), label: "Review", date: d(11, 20), icon: "⭐" },
    ],
    lanes: [
      { id: uid(), name: "Strategy", icon: "🧭", color: VIOLET, cards: [
        card("Stakeholder interviews", d(1, 5), d(1, 30)), card("Goals & KPIs", d(1, 19), d(2, 13)),
        card("Content strategy", d(2, 16), d(3, 27)), card("Sitemap", d(3, 2), d(3, 20)),
        card("Launch plan", d(7, 6), d(8, 28)) ] },
      { id: uid(), name: "Design", icon: "🎨", color: PINK, cards: [
        card("Research", d(1, 12), d(2, 6)), card("Wireframes", d(2, 9), d(3, 6)),
        card("Visual design", d(3, 2), d(4, 24)), card("Design system", d(4, 6), d(5, 29)),
        card("Prototype", d(5, 4), d(6, 12)), card("Usability test", d(6, 15), d(7, 3)), card("Design polish", d(7, 6), d(8, 7)) ] },
      { id: uid(), name: "Development", icon: "💻", color: BLUE, cards: [
        card("Set up & CI", d(2, 2), d(2, 20)), card("CMS integration", d(3, 9), d(5, 8)),
        card("Core pages", d(4, 13), d(6, 12)), card("Shop & checkout", d(5, 18), d(7, 17)),
        card("Performance", d(7, 20), d(8, 21)), card("Accessibility", d(7, 27), d(8, 28)),
        card("Release", d(9, 1), d(9, 15), "🚀") ] },
      { id: uid(), name: "Content", icon: "✍️", color: ORANGE, cards: [
        card("Copywriting", d(3, 30), d(6, 5)), card("Photo shoot", d(4, 20), d(5, 1), "📷"),
        card("Translations", d(6, 8), d(7, 24)), card("Final proofreading", d(7, 27), d(8, 21)) ] },
      { id: uid(), name: "Marketing", icon: "📣", color: GREEN, cards: [
        card("Teaser campaign", d(8, 10), d(9, 11)), card("Launch event", d(9, 15), d(9, 19), "🎉"),
        card("Newsletter", d(9, 21), d(9, 30), "✉️"), card("Ad campaign", d(9, 21), d(11, 13)),
        card("Analytics review", d(10, 12), d(11, 20), undefined, TEAL) ] },
    ],
  };
  // demo links (arrows): each task starts after another one
  const find = (t: string) => proj.lanes.flatMap((l) => l.cards).find((c) => c.title === t)!;
  for (const [a, b] of [["Research", "Wireframes"], ["Copywriting", "Translations"], ["Usability test", "Design polish"],
    ["Teaser campaign", "Launch event"], ["Launch event", "Newsletter"], ["Release", "Launch event"]]) find(b).after = find(a).id;
  // demo progress: finished tasks are 100%, running ones partly done, future ones untouched
  const today = toDay(todayIso());
  for (const l of proj.lanes) for (const c of l.cards) {
    const s0 = toDay(c.start), e0 = toDay(c.end);
    if (e0 < today) c.progress = 100;
    else if (s0 <= today) c.progress = Math.max(5, Math.round(((today - s0 + 1) / (e0 - s0 + 1)) * 100 / 5) * 5);
  }
  return proj;
}

/** An empty board: the three starter lanes, no cards or milestones. */
export function blankProject(year = new Date().getFullYear()): Project {
  const lane = (name: string, icon: string, color: string): Lane => ({ id: uid(), name, icon, color, cards: [] });
  const p: Project = {
    version: 1, name: "New project", rangeStart: `${year}-01`, rangeEnd: `${year}-12`,
    milestones: [],
    lanes: [lane("Design", "🎨", PALETTE[0]), lane("Dev", "✅", PALETTE[1]), lane("Communication", "📣", PALETTE[2])],
  };
  return p;
}

export type NewProjectOptions = {
  name: string; rangeStart: string; rangeEnd: string;
  milestones: { label: string; date: string }[]; lanes: string[];
};

export function createProject(o: NewProjectOptions): Project {
  const p: Project = {
    version: 1, name: o.name.trim().slice(0, 80) || "New project", rangeStart: o.rangeStart, rangeEnd: o.rangeEnd,
    milestones: o.milestones.filter((m) => m.date).slice(0, 50).map((m) => ({ id: uid(), label: m.label.trim().slice(0, 40), date: m.date, icon: "🚀" })),
    lanes: o.lanes.map((n) => n.trim()).filter(Boolean).slice(0, 12).map((name, i) => ({ id: uid(), name: name.slice(0, 40), icon: "", color: PALETTE[i % PALETTE.length], cards: [] })),
  };
  return p;
}

/** 0 = Monday … 6 = Sunday, for a day number. */
export const weekday = (day: number) => (((day + 3) % 7) + 7) % 7;

/** ISO 8601 week number of a day number. */
export function isoWeek(day: number): number {
  const thursday = day - weekday(day) + 3;           // the Thursday of this week decides the year
  const jan1 = toDay(`${new Date(thursday * DAY).getUTCFullYear()}-01-01`);
  return Math.floor((thursday - jan1) / 7) + 1;
}

// ---------- European date format: dd/mm/yyyy and mm/yyyy ----------
export const formatEu = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");
export const formatMonthEu = (ym: string) => (/^\d{4}-\d{2}$/.test(ym) ? `${ym.slice(5, 7)}/${ym.slice(0, 4)}` : "");

/** Parses dd/mm/yyyy (also dd.mm.yyyy or dd-mm-yyyy, 1 or 2 digits); returns an ISO date or null. */
export function parseEu(text: string): string | null {
  const m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(text.trim());
  if (!m) return null;
  const iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return validDate(iso) ? iso : null;
}
/** Parses mm/yyyy; returns YYYY-MM or null. */
export function parseMonthEu(text: string): string | null {
  const m = /^(\d{1,2})[/.\-](\d{4})$/.exec(text.trim());
  if (!m) return null;
  const mo = Number(m[1]);
  return mo >= 1 && mo <= 12 ? `${m[2]}-${String(mo).padStart(2, "0")}` : null;
}

// ---------- reordering, sorting, duplicating (pure functions, used by the app and tested) ----------

/** Moves a card into a lane at an insert position ("before row k", counted in the original lane). */
export function moveCard(p: Project, cardId: string, laneId: string, k: number): Project {
  let card: Card | undefined, from = -1, fromLane = "";
  for (const l of p.lanes) { const i = l.cards.findIndex((c) => c.id === cardId); if (i >= 0) { card = l.cards[i]; from = i; fromLane = l.id; } }
  if (!card || !p.lanes.some((l) => l.id === laneId)) return p;
  const lanes = p.lanes.map((l) => ({ ...l, cards: l.cards.filter((c) => c.id !== cardId) }));
  const t = lanes.find((l) => l.id === laneId)!;
  let pos = Math.max(0, Math.min(k, t.cards.length + (fromLane === laneId ? 1 : 0)));
  if (fromLane === laneId && from < pos) pos -= 1;
  t.cards.splice(Math.min(pos, t.cards.length), 0, card);
  return { ...p, lanes };
}

/** Moves a lane to an insert position ("before lane k", counted in the original order). */
export function moveLane(p: Project, laneId: string, k: number): Project {
  const from = p.lanes.findIndex((l) => l.id === laneId);
  if (from < 0) return p;
  const lanes = p.lanes.filter((l) => l.id !== laneId);
  let pos = Math.max(0, Math.min(k, p.lanes.length));
  if (from < pos) pos -= 1;
  lanes.splice(pos, 0, p.lanes[from]);
  return { ...p, lanes };
}

/** Sorts the cards of one lane (or of all lanes) by start date, then end date; the sort is stable. */
export function sortCards(p: Project, laneId?: string): Project {
  const byDate = (a: Card, b: Card) => toDay(a.start) - toDay(b.start) || toDay(a.end) - toDay(b.end);
  return { ...p, lanes: p.lanes.map((l) => (laneId && l.id !== laneId ? l : { ...l, cards: [...l.cards].sort(byDate) })) };
}

/** Copies a card right below the original; returns the new project and the new card's id. */
export function duplicateCard(p: Project, cardId: string): { project: Project; id: string | null } {
  let id: string | null = null;
  const lanes = p.lanes.map((l) => {
    const i = l.cards.findIndex((c) => c.id === cardId);
    if (i < 0) return l;
    id = uid();
    const copy: Card = { ...l.cards[i], id, title: `${l.cards[i].title} (copy)`.slice(0, 120) };
    delete copy.after;
    const cards = [...l.cards]; cards.splice(i + 1, 0, copy);
    return { ...l, cards };
  });
  return { project: id ? { ...p, lanes } : p, id };
}

/** Ids of all tasks that start after the given task, directly or through a chain of links. */
export function followersOf(p: Project, id: string): string[] {
  const all = p.lanes.flatMap((l) => l.cards);
  const out: string[] = [], seen = new Set<string>([id]);
  const queue = [id];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const c of all) if (c.after === cur && !seen.has(c.id)) { seen.add(c.id); out.push(c.id); queue.push(c.id); }
  }
  return out;
}
