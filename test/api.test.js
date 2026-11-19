// API behaviour tests for the Phase 0 fixes (docs/ISSUES.md), run against a
// throwaway in-memory MongoDB. Each check names the issue it covers.
//
//   npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";

process.env.JWT_SECRET = "test-secret";
process.env.EXPIRE = "1h";

const { default: app } = await import("../src/app.js");
const { default: User } = await import("../src/models/userModel.js");
const { default: Status } = await import("../src/models/statusModel.js");
const { default: Category } = await import("../src/models/categoryModel.js");
const { default: Lead } = await import("../src/models/leadModel.js");

let mongod;
let server;
let base;

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  server?.close();
  await mongoose.disconnect();
  await mongod?.stop();
});

const call = async (method, path, { token, body, headers = {}, form } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(form ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: form || (body ? JSON.stringify(body) : undefined),
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, body: json, headers: res.headers };
};

// The checks build on each other's data, so they run in order inside one test.
test("Phase 0 API behaviour", async (t) => {
  const check = (name, cond, extra = "") =>
    t.test(name, () => assert.ok(cond, typeof extra === "string" ? extra : JSON.stringify(extra)));

  // ── Seed ──────────────────────────────────────────────────────────────
  await User.create({ username: "Admin", email: "Admin@Test.com", password: await bcrypt.hash("adminpass", 10), role: "admin" });
  for (const name of ["Fresh", "Called", "Interested", "Converted", "Not Interested", "No Response", "Invalid Number"]) {
    await Status.create({ name });
  }
  const cat = await Category.create({ name: "Home Loan" });
  const unusedCat = await Category.create({ name: "Unused" });

  // ── Auth ──────────────────────────────────────────────────────────────
  let r = await call("POST", "/admin/login", { body: { email: "admin@test.com", password: "adminpass" } });
  await check("admin login with different email case", r.status === 200, JSON.stringify(r.body));
  const admin = r.body.token;

  r = await call("POST", "/salesExecutives", { token: admin, body: { username: "Ravi", email: "Ravi@Test.com", password: "secret1", phone: 9876543210 } });
  await check("M-07 create SE response has no password hash", r.status === 201 && r.body.data && !("password" in r.body.data), JSON.stringify(r.body));
  const se1 = r.body.data._id;

  r = await call("POST", "/salesExecutives", { token: admin, body: { username: "Inactive", email: "off@test.com", password: "secret1", phone: 9876543211, status: false } });
  const seInactive = r.body.data._id;

  r = await call("POST", "/salesExecutives", { token: admin, body: { username: "Nopass", email: "np@test.com", phone: 9876543212 } });
  await check("L-03 create SE without password -> 400", r.status === 400, `${r.status}`);

  r = await call("PUT", `/salesExecutives/${se1}`, { token: admin, body: { username: "Ravi", email: "ravi@test.com", phone: 9876543210, status: true, password: "newpass1" } });
  await check("H-01 update SE with password -> 200", r.status === 200, JSON.stringify(r.body));
  r = await call("POST", "/salesExecutives/login", { body: { email: "ravi@test.com", password: "newpass1" } });
  await check("H-01 SE logs in with the reset password", r.status === 200, JSON.stringify(r.body));
  const seToken = r.body.token;

  r = await call("POST", "/salesExecutives/login", { body: { email: "off@test.com", password: "secret1" } });
  await check("M-15 inactive login returns ACCOUNT_INACTIVE", r.status === 403 && r.body.error_code === "ACCOUNT_INACTIVE");

  r = await call("PUT", `/salesExecutives/${se1}/target`, { token: seToken, body: { amount: 1, converted: 1, totalLeads: 1 } });
  await check("H-05 SE cannot set own target", r.status === 403, `${r.status}`);
  r = await call("PUT", `/salesExecutives/${se1}/target`, { token: admin, body: { amount: 50000, converted: 5, totalLeads: 20 } });
  await check("H-05 admin sets target", r.status === 200);

  // ── Lead creation ─────────────────────────────────────────────────────
  r = await call("POST", "/leads", { body: { name: "Bot", phone: "9876500000", website: "http://spam" } });
  await check("M-05 honeypot submission answers 201", r.status === 201);
  await check("M-05 honeypot submission stores nothing", (await Lead.countDocuments({ name: "Bot" })) === 0);

  r = await call("POST", "/leads", { body: { name: "Walk In", phone: "+91 98765 43210", category: String(cat._id), source: "reception", status: "Converted", amount: 999 } });
  await check("public lead created as Fresh with normalised phone", r.status === 201 && r.body.data.status === "Fresh" && r.body.data.phone === "9876543210" && r.body.data.amount === 0, JSON.stringify(r.body));
  const walkIn = r.body.data._id;

  r = await call("POST", "/leads", { token: seToken, body: { name: "SE Lead", phone: "9876511111", source: "Sales Executive - Ravi", status: "Converted" } });
  await check("M-14 SE lead gets source salesExecutive, Fresh, self-assigned", r.status === 201 && r.body.data.source === "salesExecutive" && r.body.data.status === "Fresh" && String(r.body.data.assignedSalesExecutive._id) === se1, JSON.stringify(r.body));
  const seLead = r.body.data._id;

  r = await call("POST", "/leads", { token: admin, body: { name: "To inactive", phone: "9876522222", assignedSalesExecutive: seInactive } });
  await check("M-03 admin cannot create lead for inactive SE", r.status === 400, `${r.status}`);

  r = await call("POST", "/leads", { token: admin, body: { name: "Bad status", phone: "9876522223", status: "Made Up" } });
  await check("H-06 unknown status rejected on create", r.status === 400, `${r.status}`);

  // ── Status updates ────────────────────────────────────────────────────
  r = await call("PATCH", `/leads/${seLead}/status`, { token: seToken, body: { status: "Whatever" } });
  await check("H-06 unknown status rejected on status update", r.status === 400, `${r.status}`);

  r = await call("PATCH", `/leads/${seLead}/status`, { token: seToken, body: { status: "Called", amount: 5000, remark: "rang" } });
  await check("H-06 amount ignored on non-converted lead", r.status === 200 && r.body.data.amount === 0, JSON.stringify(r.body?.data?.amount));

  r = await call("PATCH", `/leads/${seLead}/status`, { token: seToken, body: {} });
  await check("L-10 empty status update rejected", r.status === 400, `${r.status}`);

  r = await call("PATCH", `/leads/${seLead}/status`, { token: seToken, body: { status: "Called", nextFollowUpDate: "2026-11-01" } });
  await check("follow-up date set", r.status === 200 && r.body.data.nextFollowUpDate);
  r = await call("PATCH", `/leads/${seLead}/status`, { token: seToken, body: { status: "Called", nextFollowUpDate: null } });
  await check("L-10 follow-up date can be cleared", r.status === 200 && r.body.data.nextFollowUpDate === null, JSON.stringify(r.body?.data?.nextFollowUpDate));

  r = await call("PATCH", `/leads/${seLead}/status`, { token: seToken, body: { status: "Converted", amount: 25000, remark: "closed" } });
  await check("H-07 conversion sets convertedAt and amount", r.status === 200 && r.body.data.convertedAt && r.body.data.amount === 25000, JSON.stringify(r.body?.data));

  // ── Admin edits ───────────────────────────────────────────────────────
  r = await call("PUT", `/leads/${seLead}`, { token: admin, body: { name: "SE Lead", phone: "9876511111", status: "Converted", assignedSalesExecutive: se1 } });
  await check("M-16 re-saving converted lead with same assignee succeeds", r.status === 200, JSON.stringify(r.body));

  r = await call("PUT", `/leads/${seLead}`, { token: admin, body: { status: "Interested", assignedSalesExecutive: se1 } });
  await check("M-16 un-converting via admin edit succeeds and clears convertedAt", r.status === 200 && r.body.data.status === "Interested" && r.body.data.convertedAt === null, JSON.stringify(r.body));
  const hist = (await Lead.findById(seLead)).remarkHistory;
  await check("M-01 admin status edit written to history", hist.some((h) => h.addedByRole === "admin" && /Status changed/.test(h.remark)), JSON.stringify(hist.map((h) => h.remark)));

  r = await call("PUT", `/leads/${seLead}`, { token: admin, body: { status: "Converted" } });
  await check("admin converts lead again", r.status === 200 && r.body.data.convertedAt);

  r = await call("DELETE", `/leads/${seLead}`, { token: admin });
  await check("M-01 converted lead cannot be deleted", r.status === 403, `${r.status}`);

  r = await call("PATCH", `/leads/${walkIn}/assign-salesExecutive`, { token: admin, body: { assignedSalesExecutive: seInactive } });
  await check("M-03 assign to inactive SE rejected", r.status === 400, `${r.status}`);
  r = await call("PATCH", `/leads/${walkIn}/assign-salesExecutive`, { token: admin, body: { assignedSalesExecutive: se1 } });
  await check("assign to active SE ok, history written", r.status === 200 && (await Lead.findById(walkIn)).remarkHistory.length === 1);

  r = await call("DELETE", `/salesExecutives/${se1}`, { token: admin });
  await check("M-02 cannot delete SE with assigned leads", r.status === 409, `${r.status}`);

  // ── Categories / statuses ─────────────────────────────────────────────
  r = await call("DELETE", `/categories/${cat._id}`, { token: admin });
  await check("M-04 cannot delete category in use", r.status === 400, `${r.status}`);
  r = await call("DELETE", `/categories/${unusedCat._id}`, { token: admin });
  await check("unused category deletes", r.status === 200);
  r = await call("POST", "/categories", { token: admin, body: {} });
  await check("L-03 create category without name -> 400", r.status === 400, `${r.status}`);
  r = await call("GET", "/categories");
  await check("M-05 public categories hide lead counts", r.status === 200 && r.body.data.every((c) => !("leadCount" in c)), JSON.stringify(r.body));
  r = await call("GET", "/categories", { token: admin });
  await check("admin categories include lead counts", r.body.data.every((c) => "leadCount" in c));

  const convertedStatus = await Status.findOne({ name: "Converted" });
  r = await call("PUT", `/statuses/${convertedStatus._id}`, { token: admin, body: { name: "Won" } });
  await check("M-04 system status cannot be renamed", r.status === 400, `${r.status}`);
  r = await call("DELETE", `/statuses/${convertedStatus._id}`, { token: admin });
  await check("M-04 system status cannot be deleted", r.status === 400, `${r.status}`);
  const called = await Status.findOne({ name: "Called" });
  r = await call("PUT", `/statuses/${called._id}`, { token: admin, body: { name: "Interested" } });
  await check("L-03 duplicate status rename -> 409", r.status === 409, `${r.status}`);

  // ── Filters / errors ──────────────────────────────────────────────────
  r = await call("GET", "/leads?salesExecutive=notanid", { token: admin });
  await check("L-03 invalid salesExecutive filter -> 400", r.status === 400, `${r.status}`);
  r = await call("GET", "/follow-ups?salesExecutive=notanid", { token: admin });
  await check("L-03 invalid follow-up filter -> 400", r.status === 400, `${r.status}`);

  // ── Dashboard buckets ─────────────────────────────────────────────────
  await Lead.collection.insertOne({ name: "Legacy", phone: "9000000001", status: "New", source: "Sales Executive - Old", createdAt: new Date(), updatedAt: new Date() });
  await Lead.collection.insertOne({ name: "Lost one", phone: "9000000002", status: "No Response", assignedSalesExecutive: new mongoose.Types.ObjectId(se1), createdAt: new Date(), updatedAt: new Date() });
  r = await call("GET", "/dashboard/overview", { token: admin });
  const s = r.body.data.summary;
  await check("H-04 overview buckets sum to total", s.fresh + s.inProgress + s.converted + s.lost === s.totalLeads, JSON.stringify(s));
  await check("M-14 legacy per-person source merged", !r.body.data.sources.some((x) => /Sales Executive -/.test(x.key)), JSON.stringify(r.body.data.sources));

  // Give se1 a fresh lead to check performance buckets.
  await call("POST", "/leads", { token: seToken, body: { name: "Untouched", phone: "9876533333" } });
  r = await call("GET", "/dashboard/salesExecutive-performance", { token: admin });
  const p = r.body.data.find((x) => String(x.salesExecutiveId) === se1);
  await check("H-02 performance: fresh leads not counted as in progress", p.fresh === 2 && p.inProgress === 0 && p.pending === 2, JSON.stringify(p));
  await check("H-02 performance buckets sum to assigned", p.fresh + p.inProgress + p.converted + p.lost === p.totalAssigned, JSON.stringify(p));
  await check("H-06 performance amount counts converted only", p.totalAmount === 0 + (await Lead.findById(seLead)).amount, JSON.stringify(p));

  for (const range of ["All Time", "This Week", "This Month", "Last 3 Months", "This Year"]) {
    r = await call("GET", `/dashboard/reports?range=${encodeURIComponent(range)}`, { token: admin });
    const d = r.body.data;
    const sum = d.summary;
    await check(`reports ${range}: funnel cards sum to total`, r.status === 200 && sum.pending + sum.inProgress + sum.lost + sum.converted === sum.total, JSON.stringify(sum));
    const ravi = d.salesExecutiveLeaderboard.find((x) => x.name === "Ravi");
    await check(`H-03 reports ${range}: fresh leads are not calls`, ravi.calls === 2, JSON.stringify(ravi));
    await check(`reports ${range}: leads list is converted only`, d.leads.every((l) => l.status === "Converted"));
    const barConverted = d.bars.reduce((a, b) => a + b.converted, 0);
    await check(`reports ${range}: bars show the conversion`, barConverted === 1, JSON.stringify(d.bars));
  }

  // ── Upload ────────────────────────────────────────────────────────────
  const csv = "Name,Phone,Email,City,Category,Remarks\n12345,+91 98111 22233,a@b.com,Delhi,Home Loan,hi\nGood Name,9811122234,,Pune,,\nDup,9876543210,,,,\n";
  const fd = new FormData();
  fd.append("file", new Blob([csv], { type: "text/csv" }), "sample_leads.csv");
  fd.append("assignmentMode", "none");
  r = await call("POST", "/leads/upload", { token: admin, form: fd });
  await check("M-10/L-03 CSV upload with numeric name works", r.status === 201 && r.body.uploaded === 3, JSON.stringify(r.body));

  const fd2 = new FormData();
  fd2.append("file", new Blob([csv], { type: "text/csv" }), "x.csv");
  fd2.append("assignmentMode", "selected");
  fd2.append("salesExecutiveIds", JSON.stringify([se1, se1]));
  r = await call("POST", "/leads/upload", { token: admin, form: fd2 });
  await check("L-03 duplicate selected ids accepted; re-upload rows flagged as existing", r.status === 201 && r.body.uploaded === 0 && r.body.errors.every((e) => e.message === "Same lead already exists"), JSON.stringify(r.body));

  // ── Rate limiting (last: it locks the IP out of login) ───────────────
  let last;
  for (let i = 0; i < 11; i++) {
    last = await call("POST", "/admin/login", { body: { email: "admin@test.com", password: "wrong" } });
  }
  await check("M-05 login rate limited after 10 failures", last.status === 429, `${last.status}`);

  r = await fetch(base + "/health", { headers: { Origin: "https://evil.example" } });
  await check("L-09 CORS does not allow unknown origin", !r.headers.get("access-control-allow-origin"));
  r = await fetch(base + "/health", { headers: { Origin: "https://crm.rsfinsol.com" } });
  await check("L-09 CORS allows the CRM origin", r.headers.get("access-control-allow-origin") === "https://crm.rsfinsol.com");
  await check("L-09 helmet headers present", Boolean(r.headers.get("x-content-type-options")));

});
