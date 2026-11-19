import Lead from "../models/leadModel.js";
import SalesExecutive from "../models/salesExecutiveModel.js";
import Category from "../models/categoryModel.js";
import {
  LOST_STATUSES,
  FRESH_STATUSES,
  CONVERTED_STATUS,
  IN_PROGRESS_FILTER,
  FRESH_EXPR,
  LOST_EXPR,
  CONVERTED_EXPR,
  IN_PROGRESS_EXPR,
  isFreshStatus,
  isLostStatus,
  isConvertedStatus,
  isInProgressStatus,
} from "../utils/leadStatus.js";
import { sendError } from "../utils/http.js";

const SOURCE_LABELS = {
  admin: "Admin",
  salesExecutive:"Sales Executive",
  advertisement: "Advertisement",
  reception: "Reception",
  excel:"Excel"
};

const SOURCE_COLORS = {
  salesExecutive: "#f59e0b",     // Orange
  advertisement: "#3b82f6",      // Blue
  reception: "#64748b", // Slate
  admin: "#10b981",       // Green
  excel:"#8b5cf6"
};

// Older leads were saved with source "Sales Executive - <name>" (or, before
// the rename, "Caller - <name>"). Count them as one source rather than one
// chart slice per person.
const normalizeSource = (source) =>
  /^(sales\s*executive|caller\s*-)/i.test(source || "") ? "salesExecutive" : source;

/**
 * Admin dashboard overview stats
 */
export const getDashboardOverview = async (req, res) => {
  try {
    const [totalLeads, fresh, converted, inProgress, lost, unassigned] = await Promise.all([
      Lead.countDocuments(),
      Lead.countDocuments({ status: { $in: FRESH_STATUSES } }),
      Lead.countDocuments({ status: CONVERTED_STATUS }),
      Lead.countDocuments(IN_PROGRESS_FILTER),
      Lead.countDocuments({ status: { $in: LOST_STATUSES } }),
      Lead.countDocuments({ assignedSalesExecutive: null }),
    ]);
    const assigned = totalLeads - unassigned;

    const sourceAgg = await Lead.aggregate([
      { $group: { _id: "$source", count: { $sum: 1 } } },
    ]);

    const sourceCounts = {};
    for (const item of sourceAgg) {
      const key = normalizeSource(item._id) || "offline";
      sourceCounts[key] = (sourceCounts[key] || 0) + item.count;
    }

    const categoryAgg = await Lead.aggregate([
      { $match: { category: { $ne: null } } },
      { $group: { _id: "$category", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 8 },
    ]);

    const categoryIds = categoryAgg.map((c) => c._id);
    const categories = await Category.find({ _id: { $in: categoryIds } });
    const categoryMap = Object.fromEntries(
      categories.map((c) => [c._id.toString(), c.name])
    );

    const sources = Object.entries(sourceCounts)
      .sort((a, b) => b[1] - a[1])
      .map(([key, count]) => ({
        key,
        label: SOURCE_LABELS[key] || key || "Other",
        value: count,
        color: SOURCE_COLORS[key] || "#64748b",
        pct: totalLeads > 0 ? Math.round((count / totalLeads) * 100) : 0,
      }));

    const statuses = [
      {
        label: "Fresh Lead",
        count: fresh,
        color: "#2563eb",
      },
      {
        label: "In Progress",
        count: inProgress,
        color: "#f59e0b",
      },
      {
        label: "Converted",
        count: converted,
        color: "#10b981",
      },
      {
        label: "Lost",
        count: lost,
        color: "#ef4444",
      },
    ].map((item) => ({
      ...item,
      total: totalLeads,
      pct: totalLeads > 0 ? Math.round((item.count / totalLeads) * 100) : 0,
    }));

    const categoryColors = ["#2563eb", "#10b981", "#8b5cf6", "#f59e0b", "#ef4444", "#06b6d4", "#ec4899", "#84cc16"];
    const categoryStats = categoryAgg.map((item, index) => ({
      id: item._id,
      label: categoryMap[item._id.toString()] || "Unknown",
      count: item.count,
      color: categoryColors[index % categoryColors.length],
      pct: totalLeads > 0 ? Math.round((item.count / totalLeads) * 100) : 0,
    }));

    res.status(200).json({
      success: true,
      data: {
        summary: {
          totalLeads,
          fresh,
          converted,
          inProgress,
          lost,
          assigned,
          unassigned,
        },
        sources,
        statuses,
        categories: categoryStats,
      },
    });
  } catch (error) {
    sendError(res, error);
  }
};

const countWhen = (expr) => ({ $sum: { $cond: [expr, 1, 0] } });

/**
 * Per-salesExecutive assigned & completed lead stats for admin
 */
export const getSalesExecutivePerformance = async (req, res) => {
  try {
    const salesExecutives = await SalesExecutive.find().select("-password").sort({ username: 1 });

    const leadStats = await Lead.aggregate([
      { $match: { assignedSalesExecutive: { $ne: null } } },
      {
        $group: {
          _id: "$assignedSalesExecutive",
          totalAssigned: { $sum: 1 },
          // Revenue is what converted leads brought in; an amount left on a
          // lead that is not converted is not a sale.
          totalAmount: { $sum: { $cond: [CONVERTED_EXPR, "$amount", 0] } },
          fresh: countWhen(FRESH_EXPR),
          converted: countWhen(CONVERTED_EXPR),
          inProgress: countWhen(IN_PROGRESS_EXPR),
          lost: countWhen(LOST_EXPR),
        },
      },
    ]);

    const statsMap = Object.fromEntries(
      leadStats.map((item) => [item._id.toString(), item])
    );

    const performance = salesExecutives.map((salesExecutive) => {
      const stats = statsMap[salesExecutive._id.toString()] || {
        totalAssigned: 0,
        fresh: 0,
        converted: 0,
        inProgress: 0,
        lost: 0,
        totalAmount: 0,
      };

      const successRate =
        stats.totalAssigned > 0
          ? Math.round((stats.converted / stats.totalAssigned) * 100)
          : 0;

      return {
        salesExecutiveId: salesExecutive._id,
        username: salesExecutive.username,
        email: salesExecutive.email,
        phone: salesExecutive.phone,
        isActive: salesExecutive.status,
        totalAssigned: stats.totalAssigned,
        fresh: stats.fresh,
        converted: stats.converted,
        inProgress: stats.inProgress,
        // Leads not yet worked. This used to repeat inProgress.
        pending: stats.fresh,
        lost: stats.lost,
        totalAmount: stats.totalAmount || 0,
        successRate,
      };
    });

    performance.sort((a, b) => b.totalAssigned - a.totalAssigned);

    res.status(200).json({
      success: true,
      count: performance.length,
      data: performance,
    });
  } catch (error) {
    sendError(res, error);
  }
};

// ─── Report periods ──────────────────────────────────────────────────────
//
// Periods are calendar days/weeks/months in the business's time zone, not the
// server's (the VPS runs on UTC, which put IST mornings in the previous day).
// India has no daylight saving, so a fixed offset is exact.
const TZ_OFFSET_MS =
  (Number(process.env.REPORT_TZ_OFFSET_MINUTES) || 330) * 60 * 1000;

/** The wall-clock parts of an instant in the business time zone. */
const localParts = (date) => {
  const shifted = new Date(date.getTime() + TZ_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(),
  };
};

/** The instant a local calendar day starts. Out-of-range months/days roll over. */
const localStart = (year, month, day = 1) =>
  new Date(Date.UTC(year, month, day) - TZ_OFFSET_MS);

const monthLabel = (year, month) =>
  new Date(Date.UTC(year, month, 1)).toLocaleString("en-US", {
    month: "short",
    timeZone: "UTC",
  });

/**
 * Start and end of the selected period, or of the period before it.
 * `start: null` means no lower bound (All Time).
 */
const getRangeBounds = (range, getPrevious = false) => {
  const { year, month, day, weekday } = localParts(new Date());

  if (range === "This Week") {
    // Weeks start on Monday.
    const monday = day - ((weekday + 6) % 7);
    const start = localStart(year, month, monday);
    return getPrevious
      ? { start: localStart(year, month, monday - 7), end: start }
      : { start, end: null };
  }

  if (range === "This Month") {
    const start = localStart(year, month);
    return getPrevious
      ? { start: localStart(year, month - 1), end: start }
      : { start, end: null };
  }

  if (range === "Last 3 Months") {
    // This month and the two before it — the same three months the chart shows.
    const start = localStart(year, month - 2);
    return getPrevious
      ? { start: localStart(year, month - 5), end: start }
      : { start, end: null };
  }

  if (range === "This Year") {
    const start = localStart(year, 0);
    return getPrevious
      ? { start: localStart(year - 1, 0), end: start }
      : { start, end: null };
  }

  return { start: null, end: null };
};

const inBounds = (value, { start, end }) => {
  if (!start) return true;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  return date >= start && (!end || date < end);
};

/**
 * When a converted lead counts as a sale. Leads converted before `convertedAt`
 * existed fall back to their creation date until the backfill script runs.
 */
const conversionDate = (lead) => lead.convertedAt || lead.createdAt;

/** The chart's buckets for a range, each with its own start and end. */
const buildBuckets = (range) => {
  const { year, month, day, weekday } = localParts(new Date());

  const months = (firstOffset, count) =>
    Array.from({ length: count }, (_, i) => {
      const m = month - firstOffset + i;
      const start = localStart(year, m);
      const { year: y, month: mm } = localParts(start);
      return { label: monthLabel(y, mm), start, end: localStart(year, m + 1) };
    });

  if (range === "This Week") {
    const monday = day - ((weekday + 6) % 7);
    return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((label, i) => ({
      label,
      start: localStart(year, month, monday + i),
      end: localStart(year, month, monday + i + 1),
    }));
  }

  if (range === "This Month") {
    return [
      { label: "W1", start: localStart(year, month, 1), end: localStart(year, month, 8) },
      { label: "W2", start: localStart(year, month, 8), end: localStart(year, month, 15) },
      { label: "W3", start: localStart(year, month, 15), end: localStart(year, month, 22) },
      { label: "W4", start: localStart(year, month, 22), end: localStart(year, month + 1) },
    ];
  }

  if (range === "Last 3 Months") return months(2, 3);

  if (range === "This Year") {
    return Array.from({ length: 12 }, (_, m) => ({
      label: monthLabel(year, m),
      start: localStart(year, m),
      end: localStart(year, m + 1),
    }));
  }

  // All Time: the last 12 months.
  return months(11, 12);
};

/**
 * Bar chart data. New and lost leads are placed by creation date; conversions
 * by the date they converted, so a sale shows up in the period it happened.
 */
const buildBarData = (leads, range) => {
  const buckets = buildBuckets(range).map((b) => ({
    ...b,
    newLeads: 0,
    converted: 0,
    lost: 0,
  }));

  const bucketFor = (value) => {
    const date = new Date(value);
    return buckets.find((b) => date >= b.start && date < b.end);
  };

  for (const lead of leads) {
    const created = bucketFor(lead.createdAt);
    if (created) {
      created.newLeads++;
      if (isLostStatus(lead.status)) created.lost++;
    }

    if (isConvertedStatus(lead.status)) {
      const convertedIn = bucketFor(conversionDate(lead));
      if (convertedIn) convertedIn.converted++;
    }
  }

  return buckets.map(({ label, newLeads, converted, lost }) => ({
    label,
    newLeads,
    converted,
    lost,
  }));
};

/**
 * Reports & analytics data for admin
 */
const serializeLead = (lead) => ({
  _id: lead._id,
  name: lead.name || "",
  phone: lead.phone || "",
  email: lead.email || "",
  city: lead.city || "",
  source: lead.source || "",
  status: lead.status || "",
  remarks: lead.remarks || "",
  amount: lead.amount || 0,
  createdAt: lead.createdAt,
  convertedAt: lead.convertedAt || null,
  category: lead.category ? { name: lead.category.name } : null,
  assignedSalesExecutive: lead.assignedSalesExecutive
    ? {
        _id: lead.assignedSalesExecutive._id,
        username: lead.assignedSalesExecutive.username,
        email: lead.assignedSalesExecutive.email,
      }
    : null,
});

/**
 * Reports for a period. Two kinds of number, each internally consistent:
 *
 * - Lead funnel: leads *created* in the period, grouped by their current
 *   status. Pending + In Progress + Lost + Converted = Total, and the
 *   conversion rate is the share of those leads that converted.
 * - Sales: leads that *converted* in the period (by `convertedAt`). Total
 *   amount, the converted-leads table and the leaderboard amounts use these.
 */
export const getReports = async (req, res) => {
  try {
    const {
      range = "All Time",
      status = "All",
      category = "All",
      salesExecutive = "All",
    } = req.query;

    const allLeads = await Lead.find()
      .select("name phone email city source status remarks amount createdAt convertedAt category assignedSalesExecutive")
      .populate("category", "name")
      .populate("assignedSalesExecutive", "username email")
      .sort({ createdAt: -1 })
      .lean();

    const salesExecutives = await SalesExecutive.find().select("username email").sort({ username: 1 }).lean();
    const categories = await Category.find().select("name").lean();

    const salesExecutiveIdOf = (lead) =>
      lead.assignedSalesExecutive?._id?.toString() || lead.assignedSalesExecutive?.toString();

    const filteredLeads = allLeads.filter((lead) => {
      if (status !== "All" && lead.status !== status) return false;
      if (category !== "All" && lead.category?.name !== category) return false;
      if (salesExecutive !== "All") {
        if (salesExecutive === "Unassigned") {
          if (lead.assignedSalesExecutive) return false;
        } else if (salesExecutiveIdOf(lead) !== salesExecutive) {
          return false;
        }
      }
      return true;
    });

    const currentBounds = getRangeBounds(range, false);
    const previousBounds = getRangeBounds(range, true);

    // Funnel: leads created in the period.
    const currentLeads = filteredLeads.filter((l) => inBounds(l.createdAt, currentBounds));
    const previousLeads = filteredLeads.filter((l) => inBounds(l.createdAt, previousBounds));

    // Sales: leads converted in the period.
    const convertedInPeriod = filteredLeads.filter(
      (l) => isConvertedStatus(l.status) && inBounds(conversionDate(l), currentBounds)
    );

    const total = currentLeads.length;
    const converted = currentLeads.filter((l) => isConvertedStatus(l.status)).length;
    const lost = currentLeads.filter((l) => isLostStatus(l.status)).length;
    const inProgress = currentLeads.filter((l) => isInProgressStatus(l.status)).length;
    const pending = currentLeads.filter((l) => isFreshStatus(l.status)).length;
    const totalAmount = convertedInPeriod.reduce((sum, l) => sum + (l.amount || 0), 0);

    const convRate = total > 0 ? Math.round((converted / total) * 100) : 0;
    const prevTotal = previousLeads.length;
    const prevConverted = previousLeads.filter((l) => isConvertedStatus(l.status)).length;
    const prevRate = prevTotal > 0 ? Math.round((prevConverted / prevTotal) * 100) : 0;

    const categoryCounts = {};
    currentLeads.forEach((lead) => {
      const name = lead.category?.name || "Uncategorized";
      categoryCounts[name] = (categoryCounts[name] || 0) + 1;
    });
    const categoryTotal = Object.values(categoryCounts).reduce((a, b) => a + b, 0);
    const colors = ["#3b82f6", "#8b5cf6", "#f59e0b", "#10b981", "#ef4444", "#06b6d4", "#ec4899"];
    const categoryBreakdown = Object.entries(categoryCounts)
      .map(([name, count], idx) => ({
        name,
        count,
        color: colors[idx % colors.length],
        pct: categoryTotal > 0 ? Math.round((count / categoryTotal) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);

    const avatarColors = ["bg-rose-500", "bg-blue-500", "bg-emerald-500", "bg-amber-500", "bg-purple-500"];
    const salesExecutiveStats = {};
    salesExecutives.forEach((c, idx) => {
      salesExecutiveStats[c._id.toString()] = {
        name: c.username,
        avatar: c.username?.substring(0, 2).toUpperCase() || "??",
        color: avatarColors[idx % avatarColors.length],
        calls: 0,
        converted: 0,
        amount: 0,
        rate: 0,
      };
    });

    // Calls and conversion rate describe the period's leads: a lead counts as
    // a call once it has moved past Fresh.
    currentLeads.forEach((lead) => {
      const stats = salesExecutiveStats[salesExecutiveIdOf(lead)];
      if (!stats) return;
      if (!isFreshStatus(lead.status)) stats.calls++;
      if (isConvertedStatus(lead.status)) stats.converted++;
    });

    // Amount is the revenue each executive closed in the period.
    convertedInPeriod.forEach((lead) => {
      const stats = salesExecutiveStats[salesExecutiveIdOf(lead)];
      if (stats) stats.amount += lead.amount || 0;
    });

    const salesExecutiveLeaderboard = Object.values(salesExecutiveStats)
      .map((c) => ({
        ...c,
        rate: c.calls > 0 ? Math.round((c.converted / c.calls) * 100) : 0,
      }))
      .sort((a, b) => b.rate - a.rate || b.converted - a.converted)
      .map((c, idx) => ({ ...c, rank: idx + 1 }));

    res.status(200).json({
      success: true,
      data: {
        summary: { total, converted, lost, inProgress, pending, totalAmount },
        conversion: { rate: convRate, prevRate, diff: convRate - prevRate },
        bars: buildBarData(filteredLeads, range),
        categoryBreakdown,
        salesExecutiveLeaderboard,
        // Only the converted leads — that is all the Reports table and export
        // use, and returning every lead made this the largest response in the app.
        leads: convertedInPeriod.map(serializeLead),
        filterOptions: {
          categories: categories.map((c) => c.name),
          salesExecutives: salesExecutives.map((c) => ({ id: String(c._id), name: c.username })),
        },
      },
    });
  } catch (error) {
    sendError(res, error);
  }
};
