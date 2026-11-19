// One-off migration: rename "caller" -> "sales executive" across the database.
//
// IMPORTANT: run this together with deploying the renamed code. The new backend
// reads the `salesexecutives` collection, `role/source: "salesExecutive"`, and the
// `assignedSalesExecutive` lead field. Running it while the OLD code is still live
// will make the app read an empty collection until the new build is deployed.
//
//   node migrateCallerToSalesExecutive.js          (dry run: report only)
//   node migrateCallerToSalesExecutive.js --commit  (apply changes)
import mongoose from "mongoose";
import dotenv from "dotenv";
dotenv.config();

const COMMIT = process.argv.includes("--commit");

const run = async () => {
  if (!process.env.MONGO_URL) {
    console.error("MONGO_URL missing in .env");
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGO_URL, { family: 4 });
  const db = mongoose.connection.db;
  console.log(`Connected to DB: ${db.databaseName}  (mode: ${COMMIT ? "COMMIT" : "DRY RUN"})`);

  const names = (await db.listCollections().toArray()).map((c) => c.name);
  const hasCallers = names.includes("callers");
  const hasSalesExec = names.includes("salesexecutives");

  // --- Report BEFORE ---
  const before = {
    callers: hasCallers ? await db.collection("callers").countDocuments() : "(absent)",
    callers_roleCaller: hasCallers ? await db.collection("callers").countDocuments({ role: "caller" }) : 0,
    leads_sourceCaller: await db.collection("leads").countDocuments({ source: "caller" }),
    leads_assignedCallerField: await db.collection("leads").countDocuments({ assignedCaller: { $exists: true } }),
    users_roleCaller: await db.collection("users").countDocuments({ role: "caller" }),
  };
  console.log("BEFORE:", before);

  if (!COMMIT) {
    console.log("\nDry run — no changes written. Re-run with --commit to apply.");
    await mongoose.disconnect();
    return;
  }

  // 1) Move the callers collection to salesexecutives (Mongoose model "SalesExecutive").
  if (hasCallers && !hasSalesExec) {
    await db.collection("callers").rename("salesexecutives");
    console.log("Renamed collection: callers -> salesexecutives");
  } else if (hasCallers && hasSalesExec) {
    const docs = await db.collection("callers").find({}).toArray();
    if (docs.length) await db.collection("salesexecutives").insertMany(docs);
    await db.collection("callers").drop();
    console.log(`Merged ${docs.length} docs from callers into existing salesexecutives, dropped callers`);
  } else {
    console.log("No 'callers' collection to move (already migrated?)");
  }

  // 2) role: "caller" -> "salesExecutive" (sales-exec collection + users)
  const r1 = await db.collection("salesexecutives").updateMany({ role: "caller" }, { $set: { role: "salesExecutive" } });
  const r2 = await db.collection("users").updateMany({ role: "caller" }, { $set: { role: "salesExecutive" } });
  console.log(`role updated -> salesExecutive: salesexecutives=${r1.modifiedCount}, users=${r2.modifiedCount}`);

  // 3) leads: rename field assignedCaller -> assignedSalesExecutive
  const r3 = await db.collection("leads").updateMany(
    { assignedCaller: { $exists: true } },
    { $rename: { assignedCaller: "assignedSalesExecutive" } }
  );
  console.log(`leads field assignedCaller -> assignedSalesExecutive: ${r3.modifiedCount}`);

  // 4) leads: source "caller" -> "salesExecutive"
  const r4 = await db.collection("leads").updateMany({ source: "caller" }, { $set: { source: "salesExecutive" } });
  console.log(`leads source caller -> salesExecutive: ${r4.modifiedCount}`);

  // --- Report AFTER ---
  const after = {
    salesexecutives: await db.collection("salesexecutives").countDocuments(),
    salesexecutives_roleCaller_left: await db.collection("salesexecutives").countDocuments({ role: "caller" }),
    leads_sourceCaller_left: await db.collection("leads").countDocuments({ source: "caller" }),
    leads_assignedCallerField_left: await db.collection("leads").countDocuments({ assignedCaller: { $exists: true } }),
    users_roleCaller_left: await db.collection("users").countDocuments({ role: "caller" }),
  };
  console.log("AFTER:", after);

  await mongoose.disconnect();
  console.log("Migration complete.");
};

run().catch((err) => {
  console.error("Migration error:", err);
  process.exit(1);
});
