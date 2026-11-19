import mongoose from "mongoose";
import Lead from "../models/leadModel.js";
import { sendError, httpError } from "../utils/http.js";
import { CLOSED_STATUSES } from "../utils/leadStatus.js";

// How many days ahead the "upcoming" bucket looks.
const UPCOMING_DAYS = 7;

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Follow-up dates are picked with <input type="date">, so they arrive as
 * "YYYY-MM-DD" and Mongoose stores them at UTC midnight of that calendar day.
 * We therefore bucket on the UTC calendar day, taking "today" from the client's
 * local date when it sends one (so an IST user rolls over at IST midnight, not UTC).
 */
const startOfDayUTC = (dateString) => {
  if (dateString && DATE_ONLY.test(dateString)) {
    const parsed = new Date(`${dateString}T00:00:00.000Z`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }

  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
};

const addDays = (date, days) => {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
};

const toISODate = (date) => date.toISOString().slice(0, 10);

const withPopulate = (query) =>
  query
    .sort({ nextFollowUpDate: 1, name: 1 })
    .populate("category", "name")
    .populate("assignedSalesExecutive", "username email phone")
    .lean();

/**
 * Today's / overdue / upcoming follow-ups for the logged-in user.
 *
 * Admins see every lead (optionally narrowed with ?salesExecutive=<id>);
 * a sales executive only ever sees the leads assigned to them.
 *
 * Query params:
 *   date            - client's local date as YYYY-MM-DD (defaults to server UTC date)
 *   salesExecutive  - admin only; filter to one sales executive
 */
export const getFollowUps = async (req, res) => {
  try {
    const todayStart = startOfDayUTC(req.query.date);
    const tomorrowStart = addDays(todayStart, 1);
    const upcomingEnd = addDays(todayStart, UPCOMING_DAYS + 1);

    const baseFilter = {
      nextFollowUpDate: { $ne: null },
      status: { $nin: CLOSED_STATUSES },
    };

    if (req.user.role === "salesExecutive") {
      baseFilter.assignedSalesExecutive = req.user._id;
    } else if (req.query.salesExecutive) {
      if (!mongoose.isValidObjectId(req.query.salesExecutive)) {
        throw httpError(400, "Invalid salesExecutive filter");
      }
      baseFilter.assignedSalesExecutive = req.query.salesExecutive;
    }

    const [overdue, today, upcoming] = await Promise.all([
      withPopulate(
        Lead.find({
          ...baseFilter,
          nextFollowUpDate: { $ne: null, $lt: todayStart },
        })
      ),
      withPopulate(
        Lead.find({
          ...baseFilter,
          nextFollowUpDate: { $gte: todayStart, $lt: tomorrowStart },
        })
      ),
      withPopulate(
        Lead.find({
          ...baseFilter,
          nextFollowUpDate: { $gte: tomorrowStart, $lt: upcomingEnd },
        })
      ),
    ]);

    res.status(200).json({
      success: true,
      date: toISODate(todayStart),
      counts: {
        overdue: overdue.length,
        today: today.length,
        upcoming: upcoming.length,
        // What the reminder badge should show — things that need attention now.
        due: overdue.length + today.length,
      },
      data: { overdue, today, upcoming },
    });
  } catch (error) {
    sendError(res, error);
  }
};
