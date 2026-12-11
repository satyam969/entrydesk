import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";
const client = await MongoClient.connect(process.env.MONGODB_URI);
const tag = randomUUID(),
  password = randomUUID(),
  email = (key) => key + tag + "@example.test";
const api = async (path, method, body, token, status) => {
  const r = await fetch("http://localhost:3001/api" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body && JSON.stringify(body),
  });
  const text = await r.text();
  assert.equal(r.status, status, method + " " + path + " " + text);
  return text && JSON.parse(text);
};
try {
  for (const u of ["admin", "user"])
    await api(
      "/auth/register",
      "POST",
      { email: email(u), password },
      null,
      201,
    );
  await client
    .db()
    .collection("users")
    .updateOne({ email: email("admin") }, { $set: { role: "admin" } });
  const login = async (u) =>
    (await api("/auth/login", "POST", { email: email(u), password }, null, 200))
      .token;
  const a = await login("admin"),
    u = await login("user");
  const e = {
    code: tag,
    name: "Midnight Jazz",
    venue: "Town Hall",
    category: "Concert",
    startsAt: new Date(Date.now() + 86400000).toISOString(),
    seats: 2,
    pricePaise: 45000,
  };
  await api("/events", "GET", null, null, 401);
  await api("/events", "POST", e, u, 403);
  const id = (await api("/events", "POST", e, a, 201)).insertedId;
  await api("/events", "POST", e, a, 409);
  const path = "/events/" + id;
  const found = await api(
    "/events/search?name=Jazz&venue=Town&category=Concert&minPrice=450&maxPrice=450",
    "GET",
    null,
    u,
    200,
  );
  assert.ok(found.some((v) => v._id === id));
  const results = await Promise.all(
    [1, 2].map(() =>
      fetch("http://localhost:3001/api" + path + "/book", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + u,
          "Content-Type": "application/json",
        },
        body: '{"tickets":2}',
      }),
    ),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  const booking = (await api("/bookings/me", "GET", null, u, 200))[0];
  await api(path, "PUT", { pricePaise: 50000 }, a, 204);
  assert.equal(booking.totalPaise, 90000);
  const cancel = "/bookings/" + booking._id + "/cancel";
  await api(cancel, "POST", null, a, 404);
  await api(cancel, "POST", null, u, 204);
  await api(cancel, "POST", null, u, 409);
  await api(path + "/add-seats", "POST", { seats: 3 }, a, 204);
  assert.equal(
    (await api("/events", "GET", null, u, 200)).find((v) => v._id === id).seats,
    5,
  );
  await api(path, "DELETE", null, a, 204);
  console.log(
    "PASS: auth, roles, unique code, combined search, concurrent booking, ownership, cancellation, inventory, update and delete",
  );
} finally {
  await client.close();
}
