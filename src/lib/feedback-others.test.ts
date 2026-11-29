import { test } from "node:test";
import assert from "node:assert/strict";
import { orderOthers, tipsFor } from "@/lib/feedback-others";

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
