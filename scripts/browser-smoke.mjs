import { MongoMemoryReplSet } from "mongodb-memory-server";
import { MongoClient } from "mongodb";
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { chromium } from "@playwright/test";
mkdirSync(".testdb", { recursive: true });
const dbPath = mkdtempSync(process.cwd() + "/.testdb/run");
const rs = await MongoMemoryReplSet.create({
  instanceOpts: [
    {
      dbPath,
      args: [
        "--nounixsocket",
        "--setParameter",
        "diagnosticDataCollectionEnabled=false",
      ],
    },
  ],
});
process.env.MONGODB_URI = rs.getUri("entrydesk");
process.env.JWT_SECRET = "temporary-local-only-smoke-test-value";
const api = spawn("node", ["server/index.ts"], { stdio: "inherit" }),
  ui = spawn("node", ["node_modules/vite/bin/vite.js", "--port", "5199"], {
    stdio: "inherit",
  });
try {
  for (let i = 0; i < 100; i++) {
    try {
      await fetch("http://localhost:3001/api/events");
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  execFileSync("node", ["scripts/verify.mjs"], { stdio: "inherit" });
  const credentials = {
    email: "review@example.test",
    password: "local-demo-password",
  };
  const post = (path, body, token) =>
    fetch("http://localhost:3001/api" + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify(body),
    });
  await post("/auth/register", credentials);
  const db = await MongoClient.connect(process.env.MONGODB_URI);
  await db
    .db()
    .collection("users")
    .updateOne({ email: credentials.email }, { $set: { role: "admin" } });
  await db.close();
  const { token } = await (await post("/auth/login", credentials)).json();
  for (const [i, name] of [
    "Winter Jazz Quartet",
    "City Makers Meetup",
    "An Evening of Theatre",
  ].entries())
    await post(
      "/events",
      {
        name,
        venue: ["Town Hall", "Studio Four", "Black Box Theatre"][i],
        category: ["Concert", "Conference", "Theatre"][i],
        code: "DEMO" + i,
        startsAt: new Date(Date.now() + (i + 1) * 86400000).toISOString(),
        seats: 30,
        pricePaise: 45000,
      },
      token,
    );
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 820 },
    });
    await page.goto("http://localhost:5199");
    await page.getByLabel("Email").fill(credentials.email);
    await page.getByLabel("Password").fill(credentials.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByText("Winter Jazz Quartet").waitFor();
    await page.screenshot({ path: "screenshots/events.png" });
    await page
      .getByRole("button", { name: "Book", exact: true })
      .first()
      .click();
    await page.getByText("Booking confirmed").waitFor();
    await page.getByRole("button", { name: "My bookings" }).click();
    await page.getByText("Winter Jazz Quartet").waitFor();
    await page.screenshot({ path: "screenshots/bookings.png" });
    await page.getByText("Cancel booking").click();
    await page.getByText("Booking cancelled").waitFor();
    console.log("PASS: browser login, dashboard, booking and cancellation");
  } finally {
    await browser.close();
  }
} finally {
  api.kill();
  ui.kill();
  await rs.stop();
  rmSync(dbPath, { recursive: true, force: true });
}
