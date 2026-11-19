// One-off data repair for the Phase 0 fixes (docs/ISSUES.md).
//
// Fixes data written before those code changes:
//   1. status "New" / "new" / "fresh"         -> "Fresh"            (H-04)
//   2. source "Sales Executive - <name>" or the older
//      "Caller - <name>"                      -> "salesExecutive"   (M-14)
//   3. assignedSalesExecutive pointing at a deleted account -> null (M-02)
//   4. Converted leads without convertedAt   -> backfilled          (H-07)
//      from the remark history (the latest move into Converted), else the
//      last update time.
//   5. phone numbers                          -> digits only, with a leading
//      +91 / 0 removed, so duplicate checks match                  (M-11)
//
//   node fixLeadData.js            (dry run: report only)
//   node fixLeadData.js --commit   (apply changes)
//
// Safe to run more than once: every step only touches documents that still
// need fixing.
import mongoose from "mongoose";
import dotenv from "dotenv";
import { normalizePhone } from "./src/utils/phone.js";
dotenv.config();

const COMMIT = process.argv.includes("--commit");

/** When a converted lead became Converted, read from its remark history. */
const findConversionDate = (lead) => {
  const history = Array.isArray(lead.remarkHistory) ? lead.remarkHistory : [];
  let convertedAt = null;
  let previous = null;

  for (const entry of history) {
    if (entry.status === "Converted" && previous !== "Converted" && entry.date) {
      convertedAt = entry.date;
    }
    previous = entry.status;
  }

  return convertedAt || lead.updatedAt || lead.createdAt;
};

const run = async () => {
  if (!process.env.MONGO_URL) {
    console.error("MONGO_URL missing in .env");
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URL, { family: 4 });
  const db = mongoose.connection.db;
  const leads = db.collection("leads");
  console.log(`Connected to DB: ${db.databaseName}  (mode: ${COMMIT ? "COMMIT" : "DRY RUN"})\n`);

  // 1) Fresh status
  const freshFilter = { status: { $in: ["New", "new", "fresh"] } };
  const freshCount = await leads.countDocuments(freshFilter);
  console.log(`1. Leads with status New/new/fresh: ${freshCount}`);
  if (COMMIT && freshCount) {
    const r = await leads.updateMany(freshFilter, { $set: { status: "Fresh" } });
    console.log(`   -> updated ${r.modifiedCount}`);
  }

  // 2) Sales executive source
  const sourceFilter = { source: { $regex: /^(sales\s*executive|caller)\s*-/i } };
  const sourceCount = await leads.countDocuments(sourceFilter);
  console.log(`2. Leads with source "Sales Executive - <name>" / "Caller - <name>": ${sourceCount}`);
  if (COMMIT && sourceCount) {
    const r = await leads.updateMany(sourceFilter, { $set: { source: "salesExecutive" } });
    console.log(`   -> updated ${r.modifiedCount}`);
  }

  // 3) Orphaned assignments
  const executiveIds = await db.collection("salesexecutives").distinct("_id");
  const orphanFilter = {
    assignedSalesExecutive: { $ne: null, $nin: executiveIds },
  };
  const orphanCount = await leads.countDocuments(orphanFilter);
  console.log(`3. Leads assigned to a deleted sales executive: ${orphanCount}`);
  if (COMMIT && orphanCount) {
    const r = await leads.updateMany(orphanFilter, { $set: { assignedSalesExecutive: null } });
    console.log(`   -> unassigned ${r.modifiedCount}`);
  }

  // 4) convertedAt backfill
  const toBackfill = await leads
    .find(
      { status: "Converted", $or: [{ convertedAt: null }, { convertedAt: { $exists: false } }] },
      { projection: { remarkHistory: 1, createdAt: 1, updatedAt: 1 } }
    )
    .toArray();
  console.log(`4. Converted leads without convertedAt: ${toBackfill.length}`);
  if (COMMIT && toBackfill.length) {
    const ops = toBackfill.map((lead) => ({
      updateOne: {
        filter: { _id: lead._id },
        update: { $set: { convertedAt: findConversionDate(lead) } },
      },
    }));
    const r = await leads.bulkWrite(ops);
    console.log(`   -> backfilled ${r.modifiedCount}`);
  }

  // 5) Phone normalisation
  const phoneOps = [];
  const cursor = leads.find({}, { projection: { phone: 1 } });
  for await (const lead of cursor) {
    const normalized = normalizePhone(lead.phone);
    if (normalized && normalized !== lead.phone) {
      phoneOps.push({
        updateOne: { filter: { _id: lead._id }, update: { $set: { phone: normalized } } },
      });
    }
  }
  console.log(`5. Leads whose phone is not in normalised form: ${phoneOps.length}`);
  if (COMMIT && phoneOps.length) {
    const r = await leads.bulkWrite(phoneOps);
    console.log(`   -> updated ${r.modifiedCount}`);
  }

  if (!COMMIT) console.log("\nDry run — no changes written. Re-run with --commit to apply.");

  await mongoose.disconnect();
};

run().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});
