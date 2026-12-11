import test from "node:test";
import assert from "node:assert/strict";
import { bookingTotal, canCancel } from "../server/rules.ts";
const future = new Date(2000),
  now = new Date(1000);
test("total snapshots the price in paise", () =>
  assert.equal(bookingTotal(2, 2, 1999, future, now), 3998));
for (const count of [0, -1, 1.5, 3, NaN, "2"]) {
  test("reject ticket quantity " + typeof count + " " + count, () =>
    assert.throws(() => bookingTotal(count, 2, 1999, future, now)),
  );
}
test("reject at start time", () =>
  assert.throws(() => bookingTotal(1, 2, 100, now, now)));
test("owner can cancel once before start", () => {
  const b = { userId: "u", status: "confirmed" };
  assert.ok(canCancel(b, "u", future, now));
  assert.ok(!canCancel(b, "v", future, now));
  assert.ok(!canCancel(b, "u", now, now));
  assert.ok(!canCancel({ ...b, status: "cancelled" }, "u", future, now));
});

test("reject a total above the safe integer range", () => {
  assert.throws(() =>
    bookingTotal(100000000, 100000000, 100000000, future, now),
  );
});
