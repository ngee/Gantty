import test from "node:test";
import assert from "node:assert/strict";
import { setPngDpi, crc32 } from "../src/exporter.ts";
import { platformOf } from "../src/platform.ts";
import { planSlides } from "../src/slides.ts";
import { layout } from "../src/layout.ts";
import { toDay, fromDay, monthEndDay, monthsOf, stack, parseProject, sampleProject, rangeDays, mix, textOn, blankProject, createProject, followersOf, moveCard, moveLane, sortCards, duplicateCard, isoWeek, weekday, formatEu, parseEu, formatMonthEu, parseMonthEu } from "../src/model.ts";
import { buildPdf } from "../src/exporter.ts";

test("date round trip and month ends", () => {
  assert.equal(fromDay(toDay("2026-03-05")), "2026-03-05");
  assert.equal(fromDay(monthEndDay("2026-02")), "2026-02-28");
  assert.equal(fromDay(monthEndDay("2028-02")), "2028-02-29");
  assert.equal(fromDay(monthEndDay("2026-12")), "2026-12-31");
  assert.equal(toDay("2026-01-02") - toDay("2026-01-01"), 1);
});
test("months and range", () => {
  const m = monthsOf({ rangeStart: "2026-11", rangeEnd: "2027-02" });
  assert.deepEqual(m.map((x) => x.label), ["Nov 26", "Dec", "Jan 27", "Feb"]);
  assert.equal(rangeDays({ rangeStart: "2026-01", rangeEnd: "2026-12" }), 365);
});
test("stacking never overlaps", () => {
  const cards = [
    { id: "a", start: "2026-01-01", end: "2026-01-10" }, { id: "b", start: "2026-01-05", end: "2026-01-15" },
    { id: "c", start: "2026-01-12", end: "2026-01-20" }, { id: "d", start: "2026-01-02", end: "2026-01-03" },
  ];
  const rows = stack(cards);
  for (const x of cards) for (const y of cards) {
    if (x.id < y.id && rows.get(x.id) === rows.get(y.id)) assert.ok(toDay(x.end) < toDay(y.start) || toDay(y.end) < toDay(x.start), `${x.id}/${y.id}`);
  }
  assert.equal(rows.get("c"), 0); // fits in the first row after a ends
});
test("sample project survives a save/load round trip", () => {
  const p = sampleProject(2026);
  assert.deepEqual(parseProject(JSON.stringify(p)), p);
});
test("invalid files are rejected or sanitised", () => {
  assert.throws(() => parseProject("nope"));
  assert.throws(() => parseProject(JSON.stringify({ version: 2 })));
  assert.throws(() => parseProject(JSON.stringify({ version: 1, rangeStart: "2026-12", rangeEnd: "2026-01" })));
  assert.throws(() => parseProject(JSON.stringify({ version: 1, rangeStart: "2000-01", rangeEnd: "2099-12" })));
  const p = parseProject(JSON.stringify({ version: 1, rangeStart: "2026-01", rangeEnd: "2026-12",
    lanes: [{ name: "x".repeat(500), color: "red;evil", cards: [{ title: "t", start: "2026-02-30", end: "2026-03-01" }, { title: "ok", start: "2026-03-05", end: "2026-03-01" }] }] }));
  assert.equal(p.lanes[0].name.length, 40);
  assert.equal(p.lanes[0].color, "#146dd1");
  assert.equal(p.lanes[0].cards.length, 1);        // impossible date dropped
  assert.equal(p.lanes[0].cards[0].end, "2026-03-05"); // end before start fixed
});
test("colour helpers", () => {
  assert.equal(mix("#000000", "#ffffff", 0.5), "#808080");
  assert.equal(textOn("#f2c94c"), "#202024");
  assert.equal(textOn("#202020"), "#ffffff");
});
test("pdf has a valid structure", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const pdf = buildPdf(jpeg, 200, 100);
  const text = new TextDecoder("latin1").decode(pdf);
  assert.ok(text.startsWith("%PDF-1.4") && text.trimEnd().endsWith("%%EOF"));
  const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
  assert.equal(text.slice(xref, xref + 4), "xref");
  const offs = [...text.slice(xref).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]));
  offs.forEach((o, i) => assert.ok(text.slice(o).startsWith(`${i + 1} 0 obj`), `object ${i + 1}`));
});

test("a new project is empty but ready to use", () => {
  const b = blankProject(2026);
  assert.equal(b.lanes.length, 3);
  assert.ok(b.lanes.every((l) => l.cards.length === 0));
  assert.equal(b.milestones.length, 0);
  assert.deepEqual(parseProject(JSON.stringify(b)), b);
});

test("the new-project wizard result", () => {
  const p = createProject({ name: "  Relaunch ", rangeStart: "2026-03", rangeEnd: "2026-09",
    milestones: [{ label: "Launch", date: "2026-06-01" }, { label: "no date", date: "" }], lanes: [" A ", "", "B"] });
  assert.equal(p.name, "Relaunch");
  assert.equal(p.milestones.length, 1);
  assert.deepEqual(p.lanes.map((l) => l.name), ["A", "B"]);
  assert.deepEqual(parseProject(JSON.stringify(p)), p);
});
test("old files that still contain sprints load without them", () => {
  const old = { version: 1, rangeStart: "2026-01", rangeEnd: "2026-12", sprintsVisible: true, sprints: [{ id: "s", label: "1", start: "2026-01-05", end: "2026-01-18" }], lanes: [] };
  const p: any = parseProject(JSON.stringify(old));
  assert.equal(p.sprints, undefined);
  assert.equal(p.lanes.length, 0);
});

test("weekdays and ISO weeks", () => {
  assert.equal(weekday(toDay("2026-01-05")), 0);   // Monday
  assert.equal(weekday(toDay("2026-01-04")), 6);   // Sunday
  assert.equal(isoWeek(toDay("2026-01-01")), 1);
  assert.equal(isoWeek(toDay("2026-01-05")), 2);
  assert.equal(isoWeek(toDay("2025-12-29")), 1);   // belongs to week 1 of 2026
  assert.equal(isoWeek(toDay("2021-01-03")), 53);  // belongs to the last week of 2020
  assert.equal(isoWeek(toDay("2026-12-31")), 53);
});

test("european date format", () => {
  assert.equal(formatEu("2026-03-05"), "05/03/2026");
  assert.equal(parseEu("05/03/2026"), "2026-03-05");
  assert.equal(parseEu("5.3.2026"), "2026-03-05");
  assert.equal(parseEu("31/02/2026"), null);      // no such day
  assert.equal(parseEu("03/05/26"), null);        // year must have 4 digits
  assert.equal(parseEu("2026-03-05"), null);      // ISO is not accepted as typed input
  assert.equal(formatMonthEu("2026-03"), "03/2026");
  assert.equal(parseMonthEu("3/2026"), "2026-03");
  assert.equal(parseMonthEu("13/2026"), null);
  assert.equal(formatEu(""), "");
});

test("collapsed sections survive a save and load", () => {
  const p = sampleProject(2026);
  p.lanes[0].collapsed = true;
  const q = parseProject(JSON.stringify(p));
  assert.equal(q.lanes[0].collapsed, true);
  assert.equal(q.lanes[1].collapsed, undefined);
});

test("task progress is kept, clamped and optional", () => {
  const p = sampleProject(2026);
  p.lanes[0].cards[0].progress = 60;
  p.lanes[0].cards[1].progress = 250;
  delete p.lanes[0].cards[2].progress;
  const q = parseProject(JSON.stringify(p));
  assert.equal(q.lanes[0].cards[0].progress, 60);
  assert.equal(q.lanes[0].cards[1].progress, 100);
  assert.equal(q.lanes[0].cards[2].progress, undefined);
});

const names = (p: any, i: number) => p.lanes[i].cards.map((c: any) => c.title).join(",");
const mini = () => {
  const c = (id: string, title: string, start: string) => ({ id, title, start, end: start });
  return { version: 1 as const, name: "t", rangeStart: "2026-01", rangeEnd: "2026-12", milestones: [], lanes: [
    { id: "L1", name: "A", icon: "", color: "#146dd1", cards: [c("a", "a", "2026-03-01"), c("b", "b", "2026-01-01"), c("c", "c", "2026-02-01")] },
    { id: "L2", name: "B", icon: "", color: "#38a86f", cards: [c("d", "d", "2026-05-01")] },
  ] };
};
test("moving cards inside and between lanes", () => {
  assert.equal(names(moveCard(mini(), "a", "L1", 3), 0), "b,c,a");       // to the end
  assert.equal(names(moveCard(mini(), "c", "L1", 0), 0), "c,a,b");       // to the top
  assert.equal(names(moveCard(mini(), "a", "L1", 1), 0), "a,b,c");       // dropped in place: unchanged
  const q = moveCard(mini(), "b", "L2", 0);
  assert.equal(names(q, 0), "a,c"); assert.equal(names(q, 1), "b,d");
  assert.equal(names(moveCard(mini(), "zzz", "L1", 0), 0), "a,b,c");     // unknown card: unchanged
});
test("moving, sorting and duplicating", () => {
  assert.deepEqual(moveLane(mini(), "L1", 2).lanes.map((l) => l.id), ["L2", "L1"]);
  assert.deepEqual(moveLane(mini(), "L2", 0).lanes.map((l) => l.id), ["L2", "L1"]);
  assert.deepEqual(moveLane(mini(), "L1", 1).lanes.map((l) => l.id), ["L1", "L2"]);
  assert.equal(names(sortCards(mini()), 0), "b,c,a");
  assert.equal(names(sortCards(mini(), "L2"), 0), "a,b,c");              // other lanes untouched
  const d = duplicateCard(mini(), "b");
  assert.equal(names(d.project, 0), "a,b,b (copy),c");
  assert.ok(d.id && d.project.lanes[0].cards[2].id === d.id);
});
test("task links to a predecessor; dangling links are dropped", () => {
  const p: any = mini(); p.lanes[0].cards[1].after = "a"; p.lanes[0].cards[2].after = "ghost"; p.lanes[0].cards[0].after = "a";
  const q = parseProject(JSON.stringify(p));
  assert.equal(q.lanes[0].cards[1].after, "a");
  assert.equal(q.lanes[0].cards[2].after, undefined);   // points to a missing task
  assert.equal(q.lanes[0].cards[0].after, undefined);   // points to itself
});

test("followers are found through chains and cycles do not hang", () => {
  const p: any = mini();
  p.lanes[0].cards[1].after = "a"; p.lanes[0].cards[2].after = "b"; p.lanes[1].cards[0].after = "c";
  assert.deepEqual(followersOf(p, "a").sort(), ["b", "c", "d"]);
  assert.deepEqual(followersOf(p, "d"), []);
  p.lanes[0].cards[0].after = "d";                     // a deliberate loop a -> b -> c -> d -> a
  assert.equal(followersOf(p, "a").length, 3);
});

const VIEW = { weeks: false, days: false, names: true, follow: true };
test("one-fit plan keeps everything on one slide and never exceeds the box", () => {
  const p = sampleProject(2026);
  const plan = planSlides(p, VIEW, { format: "16:9", share: 0.8, mode: "fit", textPt: 10 });
  assert.equal(plan.pages.length, 1);
  assert.ok(plan.picH[0] <= plan.boxH + 1e-6);
  assert.ok(plan.textPt <= 10 + 1e-6);
  assert.ok(Math.abs(plan.pages[0].units.w * plan.ipu - plan.boxW) < 0.01);   // picture is exactly the box width
  assert.equal(plan.pages[0].project.lanes.reduce((a, l) => a + l.cards.length, 0), p.lanes.reduce((a, l) => a + l.cards.length, 0));
});
test("split plan keeps the text size, uses every task once and every slide fits", () => {
  const p = sampleProject(2026);
  const total = p.lanes.reduce((a, l) => a + l.cards.length, 0);
  for (const format of ["16:9", "A4"] as const) {
    const plan = planSlides(p, VIEW, { format, share: 0.8, mode: "split", textPt: 10 });
    assert.ok(plan.pages.length > 1);
    assert.ok(Math.abs(plan.textPt - 10) < 1e-6);
    const ids = plan.pages.flatMap((pg) => pg.project.lanes.flatMap((l) => l.cards.map((c) => c.id)));
    assert.equal(ids.length, total); assert.equal(new Set(ids).size, total);
    plan.picH.forEach((h) => assert.ok(h <= plan.boxH + 1e-6, `slide too tall: ${h} > ${plan.boxH}`));
    plan.pages.forEach((pg) => assert.equal(pg.units.h, layout(pg.project, pg.ppd, VIEW, true).H));
    assert.deepEqual(plan.pages.map((pg) => pg.label), plan.pages.map((_, i) => `${i + 1} / ${plan.pages.length}`));
  }
});
test("a section that is too long for one slide is continued on the next", () => {
  const p: any = sampleProject(2026);
  p.lanes = [{ ...p.lanes[0], cards: Array.from({ length: 40 }, (_, i) => ({ id: `x${i}`, title: `t${i}`, start: "2026-01-05", end: "2026-01-20" })) }];
  const plan = planSlides(p, VIEW, { format: "16:9", share: 0.8, mode: "split", textPt: 10 });
  assert.ok(plan.pages.length >= 3);
  assert.equal(plan.pages.flatMap((pg) => pg.project.lanes.flatMap((l) => l.cards)).length, 40);
  assert.ok(plan.pages[1].project.lanes[0].name.endsWith("(cont.)"));
  assert.equal(planSlides({ ...p, lanes: [] }, VIEW, { format: "A4", share: 0.8, mode: "split", textPt: 10 }).pages.length, 1);
});

test("PNG resolution chunk is valid and sits right after the header", () => {
  const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
  const out = setPngDpi(png, 288);
  assert.equal(out.length, png.length + 21);
  const dv = new DataView(out.buffer);
  assert.equal(String.fromCharCode(...out.subarray(37, 41)), "pHYs");
  assert.equal(dv.getUint32(41), Math.round(288 / 0.0254));          // ~11339 pixels per metre
  assert.equal(dv.getUint32(50), crc32(out.subarray(37, 50)));        // checksum matches
  assert.deepEqual([...out.subarray(0, 33)], [...png.subarray(0, 33)]);
  assert.deepEqual([...out.subarray(54)], [...png.subarray(33)]);
  assert.equal(setPngDpi(new Uint8Array([1, 2, 3]), 96).length, 3);   // not a PNG: untouched
});

test("platform detection from the user agent", () => {
  assert.equal(platformOf("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15"), "mac");
  assert.equal(platformOf("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Edg/120.0"), "win");
  assert.equal(platformOf("Mozilla/5.0 (X11; Linux x86_64)"), "other");
});
