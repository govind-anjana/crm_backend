import mongoose from "mongoose";
import Lead from "../models/leadModel.js";
import SalesExecutive from "../models/salesExecutiveModel.js";
import Status from "../models/statusModel.js";
import xlsx from "xlsx";
import Category from "../models/categoryModel.js";
import { sendError, httpError } from "../utils/http.js";
import { normalizePhone, isValidPhone } from "../utils/phone.js";
import { FRESH_STATUSES, CONVERTED_STATUS } from "../utils/leadStatus.js";

// Sources an unauthenticated form is allowed to claim.
const PUBLIC_SOURCES = ["reception", "advertisement"];

// Hidden field on the public forms. People never see it; bots fill it in.
const HONEYPOT_FIELD = "website";

/**
 * Leads a sales executive is allowed to see: only the ones assigned to them.
 * Admins get an empty filter, i.e. everything.
 */
const scopeToUser = (req, filter = {}) =>
  req.user?.role === "salesExecutive"
    ? { ...filter, assignedSalesExecutive: req.user._id }
    : filter;

/**
 * Reject a status that is not configured on the Statuses screen.
 * The analytics bucket leads by status name, so free-text statuses would make
 * leads disappear from every count. The fresh statuses are always allowed —
 * they are what new leads start with.
 *
 * @param {string|undefined} status - requested status
 */
const assertKnownStatus = async (status) => {
  if (status === undefined || FRESH_STATUSES.includes(status)) return;

  if (typeof status !== "string" || !(await Status.exists({ name: status }))) {
    throw httpError(400, `Unknown status "${status}"`);
  }
};

/**
 * Resolve an assignment from a request body value.
 * Only active sales executives can be given leads.
 *
 * @param {string|null|undefined} id - requested sales executive id
 * @returns {Promise<string|null>} the id to store, or null for unassigned
 */
const resolveAssignee = async (id) => {
  if (!id) return null;

  if (!mongoose.isValidObjectId(id)) throw httpError(400, "Invalid salesExecutive");

  const salesExecutive = await SalesExecutive.findById(id).select("status");
  if (!salesExecutive) throw httpError(400, "Invalid salesExecutive");
  if (salesExecutive.status === false) {
    throw httpError(400, "This sales executive is deactivated and cannot be assigned leads");
  }

  return String(salesExecutive._id);
};

/**
 * Keep `convertedAt` in step with the status: stamped when a lead becomes
 * Converted, cleared if it stops being Converted.
 *
 * @param {Object} update - the $set object being built
 * @param {string} previousStatus - status before this change
 * @param {string} nextStatus - status after this change
 */
const applyConversionDate = (update, previousStatus, nextStatus) => {
  if (nextStatus === CONVERTED_STATUS && previousStatus !== CONVERTED_STATUS) {
    update.convertedAt = new Date();
  } else if (nextStatus !== CONVERTED_STATUS && previousStatus === CONVERTED_STATUS) {
    update.convertedAt = null;
  }
};

/**
 * A remark-history entry written by the current user.
 * The author's name and role are stored inline so admin-written entries show
 * up correctly; `addedBy` alone cannot be populated across the two account
 * collections.
 */
const historyEntry = (req, { status, remark = "" }) => ({
  remark,
  status,
  date: new Date(),
  addedBy: req.user._id,
  addedByName: req.user.username || "",
  addedByRole: req.user.role === "admin" ? "admin" : "salesExecutive",
});

const sameId = (a, b) => String(a?._id ?? a ?? "") === String(b?._id ?? b ?? "");

const populateLead = (query) =>
  query
    .populate("category")
    .populate("assignedSalesExecutive", "username email role");

/**
 * Create a new lead
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @returns {Object} JSON response indicating success or failure
 */
export const createLead = async (req, res) => {
  try {
    const { name, phone, email, city, remarks, category } = req.body;

    // A filled honeypot means a bot. Answer as if it worked so it does not
    // learn to skip the field, but store nothing.
    if (!req.user && req.body[HONEYPOT_FIELD]) {
      return res.status(201).json({ success: true });
    }

    if (!name || !String(name).trim() || !phone || !String(phone).trim()) {
      return res.status(400).json({
        success: false,
        message: "Name and phone are required fields",
      });
    }

    const phoneDigits = normalizePhone(phone);
    if (!isValidPhone(phoneDigits)) {
      return res.status(400).json({
        success: false,
        message: "Invalid phone number",
      });
    }

    // Only ever persist fields we explicitly accept — this route is reachable
    // without a token (the reception and advertisement forms), so a request body
    // must not be able to set things like status, amount or the assignment.
    const payload = {
      name: String(name).trim(),
      phone: phoneDigits,
      email: email ? String(email).trim() : "",
      city: city ? String(city).trim() : "",
      remarks: remarks ? String(remarks).trim() : "",
    };

    if (category) {
      if (!mongoose.Types.ObjectId.isValid(category)) {
        return res.status(400).json({
          success: false,
          message: "Invalid category",
        });
      }

      const categoryExists = await Category.findById(category);
      if (!categoryExists) {
        return res.status(400).json({
          success: false,
          message: "Invalid category",
        });
      }

      payload.category = category;
    }

    // The reception and advertisement pages share the browser's axios instance,
    // so they send whatever token happens to be in local storage. A walk-in
    // submitted while an executive is logged in is still a walk-in — otherwise
    // they would silently be assigned every lead taken at the front desk.
    // Admins always keep full control of the payload, whatever the source.
    const isPublicForm =
      !req.user ||
      (req.user.role !== "admin" && PUBLIC_SOURCES.includes(req.body.source));

    if (isPublicForm) {
      // The server decides the source and the starting status.
      payload.source = PUBLIC_SOURCES.includes(req.body.source)
        ? req.body.source
        : "reception";
      payload.status = "Fresh";
    } else if (req.user.role === "salesExecutive") {
      // A sales executive can only ever create a fresh lead for themselves.
      // The source is fixed too: it used to arrive as "Sales Executive - <name>",
      // which split the source chart into one slice per person.
      payload.source = "salesExecutive";
      payload.status = "Fresh";
      payload.assignedSalesExecutive = req.user._id;
    } else {
      const { source, status, assignedSalesExecutive, amount, nextFollowUpDate } =
        req.body;

      await assertKnownStatus(status);

      payload.source = source || "admin";
      payload.status = status || "Fresh";
      payload.createdBy = req.user._id;
      payload.assignedSalesExecutive = await resolveAssignee(assignedSalesExecutive);

      if (payload.status === CONVERTED_STATUS) {
        payload.convertedAt = new Date();
        if (amount !== undefined) payload.amount = Math.max(0, Number(amount) || 0);
      }
      if (nextFollowUpDate) payload.nextFollowUpDate = nextFollowUpDate;
    }

    const lead = await Lead.create(payload);

    const populatedLead = await populateLead(Lead.findById(lead._id));

    res.status(201).json({
      success: true,
      data: populatedLead,
    });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Get all leads
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @returns {Object} JSON response containing array of leads
 */
// The list never needs a lead's full remark history — it was 38% of the payload
// and nothing on the list screen reads it. LeadDetails fetches the lead on its own.
const LIST_FIELDS = "-remarkHistory";

const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 25;

/** Escape user input before it goes into a regex. */
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Turn the list query string into a Mongo filter.
 *
 * Every filter the Leads screen offers is applied here rather than in the
 * browser, so a page of results is a page of *matching* results.
 *
 * @param {Object} req - Express request object
 * @returns {Promise<Object>} a Mongo filter, already scoped to the caller
 */
const buildLeadFilter = async (req) => {
  const { search, status, category, salesExecutive } = req.query;
  const filter = scopeToUser(req);

  if (status && status !== "All") filter.status = status;

  if (category && category !== "All") {
    // The screen filters by category *name*; the lead stores an id.
    const doc = mongoose.isValidObjectId(category)
      ? { _id: category }
      : await Category.findOne({ name: category }).select("_id").lean();
    filter.category = doc?._id ?? null;
  }

  // A sales executive's own scope already pins this; never let it be widened.
  if (salesExecutive && salesExecutive !== "All" && req.user?.role !== "salesExecutive") {
    if (salesExecutive !== "Unassigned" && !mongoose.isValidObjectId(salesExecutive)) {
      throw httpError(400, "Invalid salesExecutive filter");
    }
    filter.assignedSalesExecutive =
      salesExecutive === "Unassigned" ? null : salesExecutive;
  }

  if (search && String(search).trim()) {
    const rx = new RegExp(escapeRegex(String(search).trim()), "i");

    // Category is a ref, so match its name separately and search by the ids.
    const categoryIds = await Category.find({ name: rx }).select("_id").lean();

    filter.$or = [
      { name: rx },
      { phone: rx },
      { email: rx },
      { city: rx },
      ...(categoryIds.length
        ? [{ category: { $in: categoryIds.map((c) => c._id) } }]
        : []),
    ];
  }

  return filter;
};

/**
 * List leads, one page at a time.
 *
 * Query params: page, limit, search, status, category, salesExecutive.
 * Responds with `data` plus `total`/`page`/`pages` so the caller can page
 * without holding the whole collection.
 *
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
export const getAllLeads = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      MAX_LIMIT,
      Math.max(1, parseInt(req.query.limit, 10) || DEFAULT_LIMIT)
    );

    const filter = await buildLeadFilter(req);

    const [leads, total] = await Promise.all([
      Lead.find(filter)
        .select(LIST_FIELDS)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate("category")
        .populate("assignedSalesExecutive", "username email role")
        .lean(),
      Lead.countDocuments(filter),
    ]);

    res.status(200).json({
      success: true,
      count: leads.length,
      total,
      page,
      pages: Math.max(1, Math.ceil(total / limit)),
      limit,
      data: leads,
    });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Counts for the cards above the list.
 *
 * Returns the raw per-status tally rather than pre-grouped buckets: the client
 * already owns the grouping rules, and duplicating them here would let the two
 * drift apart. Honours the same filters as the list, so the cards describe what
 * is being listed.
 *
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
export const getLeadStats = async (req, res) => {
  try {
    const filter = await buildLeadFilter(req);

    const rows = await Lead.aggregate([
      { $match: filter },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]);

    const byStatus = {};
    let total = 0;

    for (const { _id, count } of rows) {
      byStatus[_id ?? ""] = count;
      total += count;
    }

    res.status(200).json({ success: true, total, byStatus });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Get a specific lead by ID
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @returns {Object} JSON response containing the lead data
 */
export const getLeadById = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({
        success: false,
        message: "Lead not found",
      });
    }

    const lead = await populateLead(
      Lead.findOne(scopeToUser(req, { _id: req.params.id }))
    ).populate("remarkHistory.addedBy", "username email role");

    if (!lead) {
      return res.status(404).json({
        success: false,
        message: "Lead not found",
      });
    }

    res.status(200).json({
      success: true,
      data: lead,
    });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Update a lead by ID (admin only).
 *
 * Status and assignment changes are written to the remark history, so the
 * lead's timeline shows every change, not only the ones executives make.
 */
export const updateLead = async (req, res) => {
  try {
    const {
      name,
      email,
      city,
      source,
      category,
      status,
      remarks,
      assignedSalesExecutive,
    } = req.body;

    const existingLead = await Lead.findById(req.params.id);
    if (!existingLead) {
      return res.status(404).json({
        success: false,
        message: "Lead not found",
      });
    }

    await assertKnownStatus(status);

    const updateData = {
      name,
      email,
      city,
      source,
      status,
      remarks,
    };

    if (req.body.phone !== undefined) {
      const phoneDigits = normalizePhone(req.body.phone);
      if (!isValidPhone(phoneDigits)) {
        return res.status(400).json({
          success: false,
          message: "Invalid phone number",
        });
      }
      updateData.phone = phoneDigits;
    }

    if (category !== undefined) {
      if (category && !mongoose.isValidObjectId(category)) {
        return res.status(400).json({ success: false, message: "Invalid category" });
      }
      updateData.category = category || null;
    }

    const nextStatus = status ?? existingLead.status;
    applyConversionDate(updateData, existingLead.status, nextStatus);

    // Only treat the assignment as a change when it actually differs, so
    // re-saving a converted lead with its current assignee is not refused.
    const assignmentChanged =
      assignedSalesExecutive !== undefined &&
      !sameId(assignedSalesExecutive || null, existingLead.assignedSalesExecutive);

    if (assignmentChanged) {
      if (existingLead.status === CONVERTED_STATUS) {
        return res.status(403).json({
          success: false,
          message: "Cannot change salesExecutive assignment for a converted lead",
        });
      }
      updateData.assignedSalesExecutive = await resolveAssignee(assignedSalesExecutive);
    }

    const changes = [];
    if (nextStatus !== existingLead.status) {
      changes.push(`Status changed from "${existingLead.status}" to "${nextStatus}"`);
    }
    if (assignmentChanged) {
      changes.push(
        updateData.assignedSalesExecutive ? "Lead reassigned" : "Lead unassigned"
      );
    }

    const update = { $set: updateData };
    if (changes.length) {
      update.$push = {
        remarkHistory: historyEntry(req, {
          status: nextStatus,
          remark: `${changes.join(". ")} (admin edit)`,
        }),
      };
    }

    const lead = await populateLead(
      Lead.findByIdAndUpdate(req.params.id, update, {
        returnDocument: "after",
        runValidators: true,
      })
    );

    if (!lead) {
      return res.status(404).json({
        success: false,
        message: "Lead not found",
      });
    }

    res.status(200).json({
      success: true,
      data: lead,
    });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Update the status and remarks of a lead
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @returns {Object} JSON response with updated lead data
 */
export const updateLeadStatus = async (req, res) => {
  try {
    const existingLead = await Lead.findById(req.params.id);

    if (!existingLead) {
      return res.status(404).json({
        success: false,
        message: "Lead not found",
      });
    }

    if (req.user.role === "salesExecutive") {
      const assignedSalesExecutiveId = existingLead.assignedSalesExecutive?.toString();
      const salesExecutiveId = req.user._id?.toString();

      if (!assignedSalesExecutiveId || assignedSalesExecutiveId !== salesExecutiveId) {
        return res.status(403).json({
          success: false,
          message: "You can only update leads assigned to you",
        });
      }
    }

    const { status, remarks, nextFollowUpDate, amount } = req.body;
    const remark = req.body.remark ? String(req.body.remark).trim() : "";

    await assertKnownStatus(status);

    const nextStatus = status || existingLead.status;

    const set = { status: nextStatus };
    if (remarks !== undefined) set.remarks = remarks;
    // null clears the follow-up date; undefined leaves it alone.
    if (nextFollowUpDate !== undefined) set.nextFollowUpDate = nextFollowUpDate || null;
    // An amount only means something on a converted lead.
    if (amount !== undefined && nextStatus === CONVERTED_STATUS) {
      set.amount = Math.max(0, Number(amount) || 0);
    }
    applyConversionDate(set, existingLead.status, nextStatus);

    const statusChanged = nextStatus !== existingLead.status;
    const followUpChanged =
      set.nextFollowUpDate !== undefined &&
      String(set.nextFollowUpDate ? new Date(set.nextFollowUpDate).getTime() : "") !==
        String(existingLead.nextFollowUpDate ? existingLead.nextFollowUpDate.getTime() : "");
    const amountChanged = set.amount !== undefined && set.amount !== existingLead.amount;

    if (!statusChanged && !remark && !followUpChanged && !amountChanged && remarks === undefined) {
      return res.status(400).json({
        success: false,
        message: "Nothing to update — add a remark, change the status, or set a follow-up date.",
      });
    }

    const lead = await populateLead(
      Lead.findByIdAndUpdate(
        req.params.id,
        {
          $set: set,
          $push: { remarkHistory: historyEntry(req, { status: nextStatus, remark }) },
        },
        { returnDocument: "after", runValidators: false },
      )
    ).populate("remarkHistory.addedBy", "username");

    res.status(200).json({
      success: true,
      data: lead,
    });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Delete a lead by ID. Converted leads are kept — they are revenue records.
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @returns {Object} JSON response indicating deletion success
 */
export const deleteLead = async (req, res) => {
  try {
    const lead = await Lead.findById(req.params.id).select("status");

    if (!lead) {
      return res.status(404).json({
        success: false,
        message: "Lead not found",
      });
    }

    if (lead.status === CONVERTED_STATUS) {
      return res.status(403).json({
        success: false,
        message: "Converted leads cannot be deleted",
      });
    }

    await lead.deleteOne();

    res.status(200).json({
      success: true,
      message: "Lead deleted successfully",
    });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Assign a salesExecutive to a specific lead
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @returns {Object} JSON response indicating success or failure
 */
export const assignSalesExecutiveToLead = async (req, res) => {
  try {
    const existingLead = await Lead.findById(req.params.id);

    if (!existingLead) {
      return res.status(404).json({
        success: false,
        message: "Lead not found",
      });
    }

    if (existingLead.status === CONVERTED_STATUS) {
      return res.status(403).json({
        success: false,
        message: "Cannot change salesExecutive assignment for a converted lead",
      });
    }

    const assignee = await resolveAssignee(req.body.assignedSalesExecutive);

    const update = { $set: { assignedSalesExecutive: assignee } };
    if (!sameId(assignee, existingLead.assignedSalesExecutive)) {
      update.$push = {
        remarkHistory: historyEntry(req, {
          status: existingLead.status,
          remark: assignee ? "Lead reassigned" : "Lead unassigned",
        }),
      };
    }

    const lead = await populateLead(
      Lead.findByIdAndUpdate(req.params.id, update, { returnDocument: "after" })
    );

    res.status(200).json({
      success: true,
      message: "Sales Executive assigned to lead successfully",
      data: lead,
    });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Retrieve all leads assigned to the logged-in salesExecutive
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @returns {Object} JSON response containing salesExecutive's assigned leads
 */
export const getMyAssignedLeads = async (req, res) => {
  try {
    // Keeps remarkHistory: the sales executive dashboard renders each lead's
    // history inline from this list, unlike the admin list screen.
    const leads = await Lead.find({
      assignedSalesExecutive: req.user._id,
    })
      .sort({ createdAt: -1 })
      .populate("category")
      .populate("assignedSalesExecutive", "username email role")
      .lean();

    res.status(200).json({
      success: true,
      count: leads.length,
      data: leads,
    });
  } catch (error) {
    sendError(res, error);
  }
};

/** Read a cell as trimmed text — Excel hands back numbers for numeric cells. */
const cellText = (value) => (value === undefined || value === null ? "" : String(value).trim());

/** Identity of a lead for duplicate detection. */
const duplicateKey = ({ name, phone, email, city }) =>
  JSON.stringify({
    name: cellText(name).toLowerCase(),
    phone: normalizePhone(phone),
    email: cellText(email).toLowerCase(),
    city: cellText(city).toLowerCase(),
  });

export const uploadLeads = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Excel file is required",
      });
    }

    const { assignmentMode = "none" } = req.body;

    let salesExecutiveIds = [];

    if (req.body.salesExecutiveIds) {
      try {
        salesExecutiveIds =
          typeof req.body.salesExecutiveIds === "string"
            ? JSON.parse(req.body.salesExecutiveIds)
            : req.body.salesExecutiveIds;
      } catch (error) {
        return res.status(400).json({
          success: false,
          message: "Invalid salesExecutiveIds format",
        });
      }

      if (
        !Array.isArray(salesExecutiveIds) ||
        !salesExecutiveIds.every((id) => mongoose.isValidObjectId(id))
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid salesExecutiveIds format",
        });
      }

      salesExecutiveIds = [...new Set(salesExecutiveIds.map(String))];
    }

    const workbook = xlsx.read(req.file.buffer, {
      type: "buffer",
    });

    const worksheet = workbook.Sheets[workbook.SheetNames[0]];

    const rows = xlsx.utils.sheet_to_json(worksheet);

    if (!rows.length) {
      return res.status(400).json({
        success: false,
        message: "Excel file is empty",
      });
    }

    if (rows.length > 5000) {
      return res.status(400).json({
        success: false,
        message: "Maximum 5000 rows allowed per upload",
      });
    }

    // ==========================
    // Category Map
    // ==========================

    const categories = await Category.find().lean();

    const categoryMap = {};

    categories.forEach((cat) => {
      categoryMap[cat.name.trim().toLowerCase()] = cat._id;
    });

    // ==========================
    // Sales Executive Validation
    // ==========================

    let selectedSalesExecutives = [];

    if (assignmentMode === "selected") {
      if (!salesExecutiveIds.length) {
        return res.status(400).json({
          success: false,
          message: "Please select at least one salesExecutive",
        });
      }

      selectedSalesExecutives = await SalesExecutive.find({
        _id: { $in: salesExecutiveIds },
        status: true,
      }).select("_id");

      if (selectedSalesExecutives.length !== salesExecutiveIds.length) {
        return res.status(400).json({
          success: false,
          message: "One or more selected sales executives were not found or are deactivated",
        });
      }
    }

    // ==========================
    // Existing Lead Duplicate Check
    // ==========================

    // Only leads sharing a phone with the file can be duplicates, so fetch
    // those instead of loading the whole collection.
    const filePhones = [
      ...new Set(
        rows.map((row) =>
          normalizePhone(row.Phone ?? row.phone ?? row.Mobile ?? row.mobile)
        ).filter(Boolean)
      ),
    ];

    const existingLeads = await Lead.find(
      { phone: { $in: filePhones } },
      { name: 1, phone: 1, email: 1, city: 1 },
    ).lean();

    const existingRowsSet = new Set(existingLeads.map(duplicateKey));

    const uploadedRowsSet = new Set();

    const leadsToInsert = [];
    const errors = [];

    let roundRobinIndex = 0;

    // ==========================
    // Process Rows
    // ==========================

    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];

      const rowNumber = index + 2;

      const name = cellText(row.Name ?? row.name ?? row["Client Name"]);

      const phone = normalizePhone(row.Phone ?? row.phone ?? row.Mobile ?? row.mobile);

      const email = cellText(row.Email ?? row.email);

      const city = cellText(row.City ?? row.city);

      const categoryName = cellText(row.Category ?? row.category);

      const source = "excel";

      const remarks = cellText(row.Remarks ?? row.remarks);

      const rowData = {
        name,
        phone,
        email,
        city,
        category: categoryName,
        remarks,
      };

      // ==========================
      // Required Validation
      // ==========================

      if (!name) {
        errors.push({
          row: rowNumber,
          field: "Name",
          message: "Name is required",
          data: rowData,
        });
        continue;
      }

      if (!phone) {
        errors.push({
          row: rowNumber,
          field: "Phone",
          message: "Phone is required",
          data: rowData,
        });
        continue;
      }

      // ==========================
      // Phone Validation
      // ==========================

      if (!isValidPhone(phone)) {
        errors.push({
          row: rowNumber,
          field: "Phone",
          message: "Invalid phone number",
          data: rowData,
        });
        continue;
      }

      // ==========================
      // Duplicate In Excel
      // ==========================

      const rowKey = duplicateKey(rowData);

      if (uploadedRowsSet.has(rowKey)) {
        errors.push({
          row: rowNumber,
          field: "Row",
          message: "Duplicate row found in excel",
          data: rowData,
        });
        continue;
      }

      uploadedRowsSet.add(rowKey);

      // ==========================
      // Duplicate In DB
      // ==========================

      if (existingRowsSet.has(rowKey)) {
        errors.push({
          row: rowNumber,
          field: "Row",
          message: "Same lead already exists",
          data: rowData,
        });
        continue;
      }

      // ==========================
      // Category Validation
      // ==========================

      let category = null;

      if (categoryName) {
        category = categoryMap[categoryName.toLowerCase()];

        if (!category) {
          errors.push({
            row: rowNumber,
            field: "Category",
            message: `Category '${categoryName}' not found`,
            data: rowData,
          });

          continue;
        }
      }

      // ==========================
      // Sales Executive Assignment
      // ==========================

      let assignedSalesExecutive = null;

      if (assignmentMode === "selected" && selectedSalesExecutives.length) {
        assignedSalesExecutive =
          selectedSalesExecutives[roundRobinIndex % selectedSalesExecutives.length]._id;

        roundRobinIndex++;
      }

      leadsToInsert.push({
        name,
        phone,
        email,
        city,
        source,
        category,
        remarks,
        assignedSalesExecutive,
        status: "Fresh",
        createdBy: req.user._id,
      });
    }

    // ==========================
    // Insert Leads
    // ==========================

    let insertedLeads = [];

    if (leadsToInsert.length) {
      insertedLeads = await Lead.insertMany(leadsToInsert);
    }

    return res.status(201).json({
      success: true,
      totalRows: rows.length,
      uploaded: insertedLeads.length,
      failed: errors.length,
      errors,
    });
  } catch (error) {
    sendError(res, error);
  }
};
