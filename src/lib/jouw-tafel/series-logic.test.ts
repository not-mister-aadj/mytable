import assert from "node:assert/strict";
import test from "node:test";
import { addDays, datesToCreate, isIsoDate, isPaused, seriesDates, seriesWindow, weekday } from "./series-logic";

const BREAK = [{ startsOn: "2026-12-20", endsOn: "2027-01-10" }];
const ROTTERDAM = { firstDate: "2026-11-01", intervalWeeks: 4, active: true };

test("addDays and weekday cross months and years", () => {
  assert.equal(addDays("2026-11-29", 28), "2026-12-27");
  assert.equal(addDays("2026-12-27", 28), "2027-01-24");
  assert.equal(weekday("2026-11-01"), 0);
  assert.equal(weekday("2027-01-24"), 0);
});

test("isIsoDate rejects impossible dates", () => {
  assert.ok(isIsoDate("2026-11-01"));
  assert.ok(!isIsoDate("2026-02-30"));
  assert.ok(!isIsoDate("1-11-2026"));
});

test("a pause does not count: the series moves on from after it", () => {
  const dates = seriesDates(ROTTERDAM, { from: "2026-10-04", to: "2027-03-31" }, BREAK);
  // After 29 Nov: 6 and 13 Dec count, 20 Dec to 10 Jan do not, so 24 Jan.
  assert.deepEqual(dates, ["2026-11-01", "2026-11-29", "2027-01-24", "2027-02-21", "2027-03-21"]);
});

test("the agreed rotation: one city a Sunday, every 5 weeks, holidays move the row", () => {
  const window = { from: "2027-02-01", to: "2027-06-30" };
  const plan = (firstDate: string) => seriesDates({ firstDate, intervalWeeks: 5, active: true }, window, BREAK);
  const amsterdam = plan("2027-02-07");
  const utrecht = plan("2027-02-14");
  const rotterdam = plan("2027-02-21");
  const denHaag = plan("2027-02-28");
  const eindhoven = plan("2027-03-07");
  assert.deepEqual(amsterdam, ["2027-02-07", "2027-03-14", "2027-04-25", "2027-06-06"]);
  assert.deepEqual(utrecht, ["2027-02-14", "2027-03-21", "2027-05-02", "2027-06-13"]);
  assert.deepEqual(rotterdam, ["2027-02-21", "2027-04-04", "2027-05-09", "2027-06-20"]); // Easter 28 Mar skipped
  assert.deepEqual(denHaag, ["2027-02-28", "2027-04-11", "2027-05-23", "2027-06-27"]); // Pentecost 16 May skipped
  assert.deepEqual(eindhoven, ["2027-03-07", "2027-04-18", "2027-05-30"]);
  const all = [...amsterdam, ...utrecht, ...rotterdam, ...denHaag, ...eindhoven];
  assert.equal(new Set(all).size, all.length, "never two cities on one Sunday");
  assert.ok(!all.includes("2027-03-28") && !all.includes("2027-05-16"));
});

test("a first date far back still lands on the right Sundays", () => {
  const dates = seriesDates({ firstDate: "2020-01-05", intervalWeeks: 4, active: true }, { from: "2026-10-04", to: "2026-11-30" });
  assert.ok(dates.length >= 2);
  for (const d of dates) assert.equal(weekday(d), 0);
});

test("skipped dates and inactive series give no tables", () => {
  const window = { from: "2026-10-04", to: "2026-12-31" };
  assert.deepEqual(seriesDates(ROTTERDAM, window, [], new Set(["2026-11-29"])), ["2026-11-01", "2026-12-27"]);
  assert.deepEqual(seriesDates({ ...ROTTERDAM, active: false }, window), []);
});

test("the cron window is today plus 10 weeks", () => {
  assert.deepEqual(seriesWindow("2026-10-04"), { from: "2026-10-04", to: "2026-12-13" });
  assert.ok(isPaused("2026-12-27", BREAK));
  assert.ok(!isPaused("2027-01-17", BREAK));
});

test("datesToCreate: always the next two dates, also past a break", () => {
  const window = seriesWindow("2026-10-04");
  const utrecht = { firstDate: "2026-11-22", intervalWeeks: 4, active: true };
  assert.deepEqual(datesToCreate(utrecht, window, BREAK), ["2026-11-22", "2027-01-17"]);
  const denHaag = { firstDate: "2026-11-08", intervalWeeks: 4, active: true };
  assert.deepEqual(datesToCreate(denHaag, window, BREAK), ["2026-11-08", "2026-12-06"]);
  assert.deepEqual(datesToCreate({ ...denHaag, active: false }, window, BREAK), []);
});
