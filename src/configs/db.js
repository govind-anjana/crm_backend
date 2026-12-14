import mongoose from "mongoose";
import dotenv from "dotenv";
dotenv.config();

// Atlas can be briefly unreachable during a failover or a deploy, so the first
// connection backs off and retries instead of killing the process.
const RETRY_STEP_MS = 2000;
const RETRY_MAX_MS = 30000;

let listenersBound = false;

/**
 * Attach the connection-level listeners.
 *
 * This is what stops the repeated crashes. A Mongoose connection is an
 * EventEmitter, and Node terminates the process when an `error` event is emitted
 * with no listener attached. Every post-connect hiccup — an Atlas failover, a
 * dropped socket, a DNS blip — emits one, so without a listener the server died
 * on routine network events and Mongoose never got the chance to use its own
 * built-in reconnect.
 */
const bindConnectionListeners = () => {
  if (listenersBound) return;
  listenersBound = true;

  mongoose.connection.on("error", (err) => {
    console.error("MongoDB connection error:", err.message);
  });

  mongoose.connection.on("disconnected", () => {
    console.warn("MongoDB disconnected");
  });

  mongoose.connection.on("reconnected", () => {
    console.log("MongoDB reconnected");
  });
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Connect to MongoDB, retrying with backoff until it succeeds.
 *
 * Only runs at boot — once connected, Mongoose keeps the connection alive and
 * re-establishes it on its own.
 */
const connectDB = async () => {
  const mongoUrl = process.env.MONGO_URL?.trim();
  if (!mongoUrl) {
    throw new Error("MONGO_URL is not configured");
  }

  bindConnectionListeners();

  for (let attempt = 1; ; attempt++) {
    if (mongoose.connection.readyState === 1) return;

    try {
      await mongoose.connect(mongoUrl, {
        family: 4, // Force IPv4
        serverSelectionTimeoutMS: 10000,
      });
      console.log("MongoDB connected successfully");
      return;
    } catch (err) {
      const delay = Math.min(RETRY_STEP_MS * attempt, RETRY_MAX_MS);
      console.error(
        `MongoDB connect failed (attempt ${attempt}): ${err.message} — retrying in ${delay / 1000}s`
      );
      await wait(delay);
    }
  }
};

export default connectDB;
