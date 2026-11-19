import mongoose from "mongoose";

const remarkHistorySchema = new mongoose.Schema(
  {
    remark:  { type: String, default: "" },
    status:  { type: String },
    date:    { type: Date, default: Date.now },

    // Admins and sales executives live in different collections, so `addedBy`
    // alone cannot be populated for both. The ref is kept so history written
    // before this change still resolves, and the author is also recorded inline
    // — which is what an audit trail wants anyway: the name as it was at the time.
    addedBy:     { type: mongoose.Schema.Types.ObjectId, ref: "SalesExecutive" },
    addedByName: { type: String, default: "" },
    addedByRole: { type: String, enum: ["admin", "salesExecutive", ""], default: "" },
  },
  { _id: true }
);

const leadSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    phone: { type: String, required: true },
    email: String,
    city: String,

    source: { type: String, default: "admin" },

    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
    },

    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    assignedSalesExecutive: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SalesExecutive",
      default: null,
    },

    // No enum — dynamic statuses managed by admin via Statuses collection.
    // Every creation path uses "Fresh"; the old "New" default left leads that
    // no dashboard bucket counted.
    status: { type: String, default: "Fresh" },

    remarks: { type: String, default: "" },

    amount: { type: Number, default: 0 },

    // When the lead became Converted, so conversions are reported in the
    // period they happened rather than the period the lead was created.
    convertedAt: { type: Date, default: null },

    nextFollowUpDate: { type: Date, default: null },

    remarkHistory: [remarkHistorySchema],

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  { timestamps: true }
);

// Indexes for the queries the app actually runs. Without these every list,
// filter and sort was a full collection scan plus an in-memory sort.
leadSchema.index({ createdAt: -1 });                          // default list order
leadSchema.index({ assignedSalesExecutive: 1, createdAt: -1 }); // a sales exec's leads
leadSchema.index({ status: 1 });                              // status filter and counts
leadSchema.index({ category: 1 });                            // category filter
leadSchema.index({ nextFollowUpDate: 1, status: 1 });         // follow-up buckets
leadSchema.index({ phone: 1 });                               // duplicate checks and search
leadSchema.index({ convertedAt: 1 });                         // conversions by period

export default mongoose.model("Lead", leadSchema);