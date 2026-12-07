import assert from "node:assert/strict";
import test from "node:test";
import { computeGuestScores, isAnchor, pickGain, type ScoreBooking } from "./logic";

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

test("one pick: the agreed numbers", () => {
  // A 1400 picking two people at 1000 (both sure of their score): +11.2 each.
  assert.equal(pickGain({ pickerScore: 1400, picked: 2, receiverScore: 1000, receiverRaters: 9 }).toFixed(1), "11.2");
  // A 1000 picking one person at 1000: +16.
  assert.equal(pickGain({ pickerScore: 1000, picked: 1, receiverScore: 1000, receiverRaters: 9 }).toFixed(1), "16.0");
  // Picked by the same 1000 while already at 1400: under +3.
  assert.ok(pickGain({ pickerScore: 1000, picked: 1, receiverScore: 1400, receiverRaters: 9 }) < 3);
  // A thin score (under 5 raters) counts double.
  assert.equal(pickGain({ pickerScore: 1000, picked: 1, receiverScore: 1000, receiverRaters: 0 }).toFixed(1), "32.0");
});

test("only picks add; not being picked costs nothing", () => {
  const scores = computeGuestScores([
    at("anna", { gave: true, wantToSee: ["bas-1"] }),
    at("bas"),
    at("carla"),
  ]);
  assert.equal(Math.round(scores.get("bas")!.score), 1032);
  assert.equal(scores.get("carla")!.score, 1000);
  assert.equal(scores.get("anna")!.score, 1000);
  // Anna's feedback rated both of her tablemates.
  assert.equal(scores.get("bas")!.raters, 1);
  assert.equal(scores.get("carla")!.raters, 1);
  assert.equal(scores.get("anna")!.raters, 0);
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
  const scores = computeGuestScores([at("anna", { gave: true, wantToSee: ["bas-1"] }), at("bas", { came: false })]);
  assert.equal(scores.get("bas")?.score ?? 1000, 1000);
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
  assert.equal(one.get("dirk")!.score, 1000);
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
