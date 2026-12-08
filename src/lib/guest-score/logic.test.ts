import assert from "node:assert/strict";
import test from "node:test";
import { computeGuestScores, isAnchor, pickWeight, rateScore, START, type ScoreBooking } from "./logic";

const at = (person: string, over: Partial<ScoreBooking> = {}): ScoreBooking => ({
  bookingId: `${person}-1`,
  person,
  eventId: "e1",
  startsAt: "2026-11-01T13:00:00Z",
  groupId: "g1",
  came: true,
  gave: false,
  wantToSee: [],
  ...over,
});

/** One guest on Sunday n: their booking id carries the Sunday. */
const on = (person: string, n: number, over: Partial<ScoreBooking> = {}): ScoreBooking =>
  at(person, { bookingId: `${person}-${n}`, eventId: `e${n}`, startsAt: `2026-11-${String(n).padStart(2, "0")}T13:00:00Z`, groupId: `g${n}`, ...over });

test("a pick weighs less when the picker chose many, more from a high scorer", () => {
  assert.equal(pickWeight({ picked: 1, pickerScore: 1000 }), 1);
  assert.equal(pickWeight({ picked: 2, pickerScore: 1000 }), 1);
  assert.equal(pickWeight({ picked: 4, pickerScore: 1000 }), 0.5);
  assert.equal(pickWeight({ picked: 1, pickerScore: 1100 }).toFixed(2), "1.10");
});

test("the agreed numbers: 1000 at the average, 5 imagined raters", () => {
  // No raters yet: exactly 1000.
  assert.equal(rateScore({ weightedPicks: 0, raters: 0, baseRate: 0.38 }), START);
  // Picked by the average share: still 1000.
  assert.equal(rateScore({ weightedPicks: 1.9, raters: 5, baseRate: 0.38 }).toFixed(0), "1000");
  // Picked by 3 of 3: about 1115.
  assert.equal(Math.round(rateScore({ weightedPicks: 3, raters: 3, baseRate: 0.38 })), 1116);
  // Picked by 2 of 6: just under 1000.
  assert.ok(rateScore({ weightedPicks: 2, raters: 6, baseRate: 0.38 }) < START);
});

test("picked rises, not picked sinks a little, nobody rated stays at 1000", () => {
  const scores = computeGuestScores([at("anna", { gave: true, wantToSee: ["bas-1"] }), at("bas"), at("carla"), at("dirk", { groupId: "g2" })]);
  assert.ok(scores.get("bas")!.score > START);
  assert.ok(scores.get("carla")!.score < START);
  assert.ok(scores.get("carla")!.score > 900);
  assert.equal(scores.get("dirk")!.score, START);
  assert.equal(scores.get("anna")!.score, START);
  assert.equal(scores.get("bas")!.raters, 1);
  assert.equal(scores.get("carla")!.raters, 1);
});

test("coming often does not lift you by itself", () => {
  // Bas comes four times and is picked by one of three each time; Eva comes once and is picked by all three.
  const bookings: ScoreBooking[] = [];
  for (const n of [1, 2, 3, 4]) {
    bookings.push(on("bas", n));
    bookings.push(on(`a${n}`, n, { gave: true, wantToSee: [`bas-${n}`] }));
    bookings.push(on(`b${n}`, n, { gave: true, wantToSee: [`a${n}-${n}`] }));
    bookings.push(on(`c${n}`, n, { gave: true, wantToSee: [`b${n}-${n}`] }));
  }
  bookings.push(on("eva", 5));
  for (const m of ["x", "y", "z"]) bookings.push(on(m, 5, { gave: true, wantToSee: ["eva-5"] }));
  const scores = computeGuestScores(bookings);
  assert.ok(scores.get("eva")!.score > scores.get("bas")!.score);
  assert.equal(scores.get("bas")!.history.length, 4);
});

test("raters are the own table, plus anyone who picked you from another table", () => {
  const scores = computeGuestScores([
    at("anna", { gave: true, wantToSee: ["dirk-1"] }),
    at("bas"),
    at("dirk", { groupId: "g2" }),
    at("eva", { groupId: "g2" }),
  ]);
  assert.equal(scores.get("bas")!.raters, 1);
  assert.equal(scores.get("dirk")!.raters, 1);
  assert.equal(scores.get("eva")!.raters, 0);
});

test("no-shows and picks of no-shows do not count", () => {
  const scores = computeGuestScores([at("anna", { gave: true, wantToSee: ["bas-1"] }), at("bas", { came: false }), at("carla")]);
  assert.equal(scores.get("bas")?.score ?? START, START);
  assert.equal(scores.get("bas")?.raters ?? 0, 0);
});

test("one Sunday's picks are scored on the standings from before it", () => {
  const scores = computeGuestScores([
    at("anna", { gave: true, wantToSee: ["bas-1"] }),
    at("bas", { gave: true, wantToSee: ["anna-1"] }),
  ]);
  assert.equal(scores.get("anna")!.score, scores.get("bas")!.score);
});

test("a melding: the first is a flag, the second reporter costs points", () => {
  const bookings = [at("anna"), at("bas"), at("carla"), at("dirk")];
  const one = computeGuestScores(bookings, [{ reporterBookingId: "anna-1", about: ["dirk-1"] }]);
  assert.equal(one.get("dirk")!.reports, 1);
  assert.equal(one.get("dirk")!.score, START);
  const two = computeGuestScores(bookings, [
    { reporterBookingId: "anna-1", about: ["dirk-1"] },
    { reporterBookingId: "anna-1", about: ["dirk-1"] },
    { reporterBookingId: "bas-1", about: ["dirk-1"] },
  ]);
  assert.equal(two.get("dirk")!.reports, 2);
  assert.equal(two.get("dirk")!.score, 968);
});

test("a melding about a no-show does not count", () => {
  const scores = computeGuestScores([at("anna"), at("dirk", { came: false })], [{ reporterBookingId: "anna-1", about: ["dirk-1"] }]);
  assert.equal(scores.get("dirk")?.reports ?? 0, 0);
});

test("an anchor needs a high score and enough raters", () => {
  assert.ok(isAnchor({ score: 1120, raters: 6 }));
  assert.ok(!isAnchor({ score: 1120, raters: 3 }));
  assert.ok(!isAnchor({ score: 1050, raters: 12 }));
});
