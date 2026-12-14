// src/server.js
import mongoose from "mongoose";
import app from "./app.js";
import connectDB from "./configs/db.js";

const PORT = process.env.PORT || 5000;
let server;
let shuttingDown = false;

/**
 * Close the HTTP server and the database connection before exiting, so a deploy
 * or a restart does not drop in-flight requests.
 *
 * @param {string} reason - what triggered the shutdown, for the log line
 * @param {number} code - process exit code
 */
const shutdown = (reason, code = 0) => {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log(`${reason} received — shutting down`);

  const closeDatabase = () => {
    mongoose.connection.close(false).finally(() => process.exit(code));
  };

  if (server) {
    server.close(closeDatabase);
  } else {
    closeDatabase();
  }

  // Never hang forever waiting on a socket that will not close.
  setTimeout(() => process.exit(code), 10000).unref();
};

/**
 * Last-resort safety nets.
 *
 * A promise rejected with no `.catch()` terminates the process on Node 15+, and
 * an uncaught exception always has. Handling both here means a stray bug is
 * logged with its stack instead of the process vanishing silently.
 */
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection:", reason);
});

process.on("uncaughtException", (err) => {
  console.error("Uncaught exception:", err);
  // Process state is no longer trustworthy — exit cleanly and let the process
  // manager start a fresh one.
  shutdown("uncaughtException", 1);
});

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

const startServer = async () => {
  try {
    await connectDB();
  } catch (err) {
    console.error("Server startup failed:", err.message);
    process.exitCode = 1;
    return;
  }

  if (shuttingDown) return;

  server = app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
  });
};

startServer();
