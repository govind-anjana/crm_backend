import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    username: String,
    email: {
      type: String,
      unique: true,
    },
    password: String,
    phone:{ type: Number,
    required: true,
     },
      role: {
      type: String,
      enum: ["salesExecutive"],
      default: "salesExecutive",
    },

    status: {
      type: Boolean,
      default: true,
    },
    target: {
      amount: { type: Number, default: 0 },
      converted: { type: Number, default: 0 },
      totalLeads: { type: Number, default: 0 }
    }
  },
  {
    timestamps: true,
    // Never send the password hash to a client, whichever endpoint returns the document.
    toJSON: {
      transform: (doc, ret) => {
        delete ret.password;
        return ret;
      },
    },
  }
);

export default mongoose.model("SalesExecutive", userSchema);