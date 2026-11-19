import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    username: String,
    email: {
      type: String,
      unique: true,
    },
    password: String,
  
      role: {
      type: String,
      enum: ["admin", "salesExecutive"],
      default: "admin",
    },

    status: {
      type: Boolean,
      default: true,
    },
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

export default mongoose.model("User", userSchema);