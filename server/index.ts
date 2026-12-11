import express from "express";
import { MongoClient, ObjectId, MongoServerError } from "mongodb";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { z, ZodError } from "zod";
import { bookingTotal, canCancel } from "./rules.ts";

const secret = process.env.JWT_SECRET;
if (!secret || secret.length < 32)
  throw Error("Set JWT_SECRET to at least 32 characters");
const client = await MongoClient.connect(process.env.MONGODB_URI!);
const db = client.db(),
  users = db.collection("users"),
  events = db.collection("events"),
  bookings = db.collection("bookings");
await users.createIndex({ email: 1 }, { unique: true });
await events.createIndex({ code: 1 }, { unique: true });
await bookings.createIndex({ userId: 1, bookedAt: -1 });
const app = express();
app.use(express.json({ limit: "32kb" }));
const fail = (status: number, message: string) =>
  Object.assign(new Error(message), { status });
const id = (value: string) => {
  if (!/^[a-f0-9]{24}$/i.test(value)) throw fail(400, "Invalid ID");
  return new ObjectId(value);
};
const credentials = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(8).max(72),
});
const word = z.string().trim().min(1).max(160);
const event = z.object({
  code: word.toUpperCase(),
  name: word,
  venue: word,
  category: word,
  startsAt: z
    .string()
    .datetime()
    .transform((s) => new Date(s)),
  pricePaise: z.number().int().min(0).max(100000000),
  seats: z.number().int().min(0).max(1000000),
});
app.post("/api/auth/register", async (req, res) => {
  const { email, password } = credentials.parse(req.body);
  await users.insertOne({
    email,
    hash: await bcrypt.hash(password, 12),
    role: "user",
  });
  res.status(201).json({ message: "Account created" });
});
app.post("/api/auth/login", async (req, res) => {
  const { email, password } = credentials.parse(req.body),
    user = await users.findOne({ email });
  if (!user || !(await bcrypt.compare(password, user.hash)))
    throw fail(401, "Invalid credentials");
  res.json({
    token: jwt.sign({ sub: String(user._id) }, secret, {
      expiresIn: "2h",
      algorithm: "HS256",
    }),
    role: user.role,
  });
});
app.use("/api", async (req, res, next) => {
  let subject;
  try {
    subject = jwt.verify(
      (req.headers.authorization || "").replace(/^Bearer /, ""),
      secret,
      { algorithms: ["HS256"] },
    ).sub;
  } catch {
    throw fail(401, "Please sign in");
  }
  const user = await users.findOne(
    { _id: id(String(subject)) },
    { projection: { role: 1 } },
  );
  if (!user) throw fail(401, "Account unavailable");
  res.locals.userId = String(user._id);
  res.locals.role = user.role;
  next();
});
const admin = (req, res, next) =>
  res.locals.role === "admin"
    ? next()
    : next(fail(403, "Admin access required"));
app.get(["/api/events", "/api/events/search"], async (req, res) => {
  const q = z
    .object({
      name: word.optional(),
      venue: word.optional(),
      category: word.optional(),
      from: z.string().datetime().optional(),
      to: z.string().datetime().optional(),
      minPrice: z.coerce.number().nonnegative().optional(),
      maxPrice: z.coerce.number().nonnegative().optional(),
    })
    .parse(req.query);
  const filter: any = { startsAt: { $gt: new Date() } };
  for (const key of ["name", "venue", "category"])
    if (q[key])
      filter[key] = {
        $regex: Array.from(q[key])
          .map((c) =>
            /[a-z0-9 ]/i.test(c)
              ? c
              : "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
          )
          .join(""),
        $options: "i",
      };
  if (q.from) filter.startsAt.$gte = new Date(q.from);
  if (q.to) filter.startsAt.$lte = new Date(q.to);
  if (q.minPrice !== undefined || q.maxPrice !== undefined)
    filter.pricePaise = {
      ...(q.minPrice !== undefined
        ? { $gte: Math.round(q.minPrice * 100) }
        : {}),
      ...(q.maxPrice !== undefined
        ? { $lte: Math.round(q.maxPrice * 100) }
        : {}),
    };
  res.json(
    await events
      .find({ ...filter, deleted: { $ne: true } })
      .sort({ startsAt: 1 })
      .toArray(),
  );
});
app.post("/api/events", admin, async (req, res) =>
  res.status(201).json(await events.insertOne(event.parse(req.body))),
);
async function changeEvent(req, update) {
  const result = await events.updateOne(
    { _id: id(req.params.id), deleted: { $ne: true } },
    update,
  );
  if (!result.matchedCount) throw fail(404, "Event unavailable");
}
app.put("/api/events/:id", admin, async (req, res) => {
  const patch = event.omit({ seats: true }).partial().strict().parse(req.body);
  if (!Object.keys(patch).length) throw fail(400, "Supply event details");
  await changeEvent(req, { $set: patch });
  res.sendStatus(204);
});
app.delete("/api/events/:id", admin, async (req, res) => {
  await changeEvent(req, { $set: { deleted: true } });
  res.sendStatus(204);
});
app.post("/api/events/:id/add-seats", admin, async (req, res) => {
  const seats = z.number().int().positive().max(1000000).parse(req.body.seats);
  await changeEvent(req, { $inc: { seats } });
  res.sendStatus(204);
});
app.post("/api/events/:id/book", async (req, res) => {
  const eventId = id(req.params.id),
    userId = res.locals.userId,
    tickets = req.body.tickets;
  const booking = await client.withSession((session) =>
    session.withTransaction(async () => {
      const e = await events.findOne(
        { _id: eventId, deleted: { $ne: true } },
        { session },
      );
      if (!e) throw fail(404, "Event unavailable");
      const bookedAt = new Date();
      let totalPaise;
      try {
        totalPaise = bookingTotal(
          tickets,
          e.seats,
          e.pricePaise,
          e.startsAt,
          bookedAt,
        );
      } catch (err) {
        throw fail(409, err.message);
      }
      const booking = {
        eventId,
        userId,
        eventName: e.name,
        tickets,
        totalPaise,
        bookedAt,
        status: "confirmed",
      };
      await events.updateOne(
        { _id: eventId },
        { $inc: { seats: -tickets } },
        { session },
      );
      await bookings.insertOne(booking, { session });
      return booking;
    }),
  );
  res.status(201).json(booking);
});
app.get("/api/bookings/me", async (req, res) =>
  res.json(
    await bookings
      .aggregate([
        { $match: { userId: res.locals.userId } },
        { $sort: { bookedAt: -1 } },
        {
          $lookup: {
            from: "events",
            localField: "eventId",
            foreignField: "_id",
            as: "event",
          },
        },
        { $set: { startsAt: { $first: "$event.startsAt" } } },
        { $unset: "event" },
      ])
      .toArray(),
  ),
);
app.post("/api/bookings/:id/cancel", async (req, res) => {
  await client.withSession((session) =>
    session.withTransaction(async () => {
      const b = await bookings.findOne(
        { _id: id(req.params.id), userId: res.locals.userId },
        { session },
      );
      if (!b) throw fail(404, "Booking unavailable");
      const e = await events.findOne({ _id: b.eventId }, { session });
      if (
        !e ||
        !canCancel(
          { userId: b.userId, status: b.status },
          res.locals.userId,
          e.startsAt,
          new Date(),
        )
      )
        throw fail(409, "Booking cannot be cancelled");
      await bookings.updateOne(
        { _id: b._id },
        { $set: { status: "cancelled" } },
        { session },
      );
      await events.updateOne(
        { _id: e._id },
        { $inc: { seats: b.tickets } },
        { session },
      );
    }),
  );
  res.sendStatus(204);
});
app.use((err, req, res, next) => {
  if (err instanceof ZodError)
    return res
      .status(400)
      .json({
        error: err.issues
          .map((i) => i.path.join(".") + " " + i.message)
          .join(", "),
      });
  if (err instanceof MongoServerError && err.code === 11000)
    return res
      .status(409)
      .json({ error: "Email or event code already exists" });
  res
    .status(err.status || 500)
    .json({ error: err.status ? err.message : "Server error" });
});
app.listen(3001, () => console.log("API on port 3001"));
