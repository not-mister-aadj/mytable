import { test } from "node:test";
import assert from "node:assert/strict";
import { orderOthers, orderTablemates, tipsFor } from "@/lib/feedback-others";

test("only the tips sent to this guest count", () => {
  const extras = { tips: [{ to: "a", about: "x" }, { to: "b", about: "y" }, { to: "a", about: "z" }, { to: 1 }, null] };
  assert.deepEqual([...tipsFor(extras, "a")].sort(), ["x", "z"]);
  assert.equal(tipsFor(extras, "c").size, 0);
  assert.equal(tipsFor(null, "a").size, 0);
  assert.equal(tipsFor({ tips: "nope" }, "a").size, 0);
});

test("tips first, then table, then name", () => {
  const ordered = orderOthers([
    { bookingId: "1", firstName: "Rob", photoUrl: null, table: 2, tip: false },
    { bookingId: "2", firstName: "Lisa", photoUrl: null, table: 4, tip: true },
    { bookingId: "3", firstName: "Anna", photoUrl: null, table: 2, tip: false },
    { bookingId: "4", firstName: "Bo", photoUrl: null, table: 1, tip: false },
  ]);
  assert.deepEqual(ordered.map((o) => o.firstName), ["Lisa", "Bo", "Anna", "Rob"]);
});

test("tablemates: an order of their own per guest, the same on every visit", () => {
  const mates = ["a", "b", "c", "d", "e", "f"].map((bookingId) => ({ bookingId }));
  const one = orderTablemates("viewer-1", mates).map((m) => m.bookingId);
  assert.deepEqual(orderTablemates("viewer-1", mates).map((m) => m.bookingId), one);
  assert.deepEqual([...one].sort(), ["a", "b", "c", "d", "e", "f"]);
  const firsts = new Set(["v1", "v2", "v3", "v4", "v5", "v6", "v7", "v8"].map((v) => orderTablemates(v, mates)[0]!.bookingId));
  assert.ok(firsts.size > 1);
});
