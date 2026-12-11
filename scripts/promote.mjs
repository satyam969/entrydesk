import { MongoClient } from "mongodb";
const email = process.argv[2]?.trim().toLowerCase();
if (!email) throw Error("Supply the registered email address");
const db = await MongoClient.connect(process.env.MONGODB_URI);
try {
  const result = await db
    .db()
    .collection("users")
    .updateOne({ email }, { $set: { role: "admin" } });
  console.log(
    result.matchedCount
      ? "Admin role assigned. Sign in again."
      : "Account not found.",
  );
} finally {
  await db.close();
}
