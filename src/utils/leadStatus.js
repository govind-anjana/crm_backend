// Shared lead status buckets, used by the dashboard, reports, follow-up
// reminders and lead updates. Every screen must group statuses through these,
// so that Fresh + In Progress + Converted + Lost always adds up to the total.

export const LOST_STATUSES = ["Not Interested", "No Response", "Invalid Number"];

// Statuses treated as "not yet worked" (uncontacted). Include case variants
// since older leads were created as "New" (the old model default).
export const FRESH_STATUSES = ["Fresh", "fresh", "New", "new"];

export const CONVERTED_STATUS = "Converted";

// A lead nobody needs to follow up on any more.
export const CLOSED_STATUSES = [CONVERTED_STATUS, ...LOST_STATUSES];

// The analytics above match on these names, so they cannot be renamed or
// deleted from the Statuses screen.
export const SYSTEM_STATUSES = ["Fresh", CONVERTED_STATUS, ...LOST_STATUSES];

export const isFreshStatus = (status) => FRESH_STATUSES.includes(status);
export const isLostStatus = (status) => LOST_STATUSES.includes(status);
export const isConvertedStatus = (status) => status === CONVERTED_STATUS;

// In Progress = any status that is not Fresh, not Lost and not Converted.
export const isInProgressStatus = (status) =>
  Boolean(status) &&
  !isFreshStatus(status) &&
  !isLostStatus(status) &&
  !isConvertedStatus(status);

// The same bucket rules as Mongo aggregation expressions, for $group stages.
export const FRESH_EXPR = { $in: ["$status", FRESH_STATUSES] };
export const LOST_EXPR = { $in: ["$status", LOST_STATUSES] };
export const CONVERTED_EXPR = { $eq: ["$status", CONVERTED_STATUS] };
export const IN_PROGRESS_EXPR = {
  $and: [
    { $gt: ["$status", ""] }, // excludes null, missing and empty, like isInProgressStatus
    { $not: [{ $or: [FRESH_EXPR, LOST_EXPR, CONVERTED_EXPR] }] },
  ],
};

// Query filters for countDocuments / find.
export const IN_PROGRESS_FILTER = {
  status: { $nin: [...FRESH_STATUSES, ...CLOSED_STATUSES, null, ""] },
};
