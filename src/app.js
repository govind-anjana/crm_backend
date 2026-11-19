// app.js
import express from "express";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";
import multer from "multer";
import indexRouter from './routes/indexRoute.js';
import { sendError } from "./utils/http.js";
dotenv.config();

// Browsers may only call the API from these origins. Override with a
// comma-separated CORS_ORIGINS in .env.
const DEFAULT_CORS_ORIGINS = [
  "https://crm.rsfinsol.com",
  "http://localhost:5173",
];

const corsOrigins = (process.env.CORS_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const allowedOrigins = corsOrigins.length ? corsOrigins : DEFAULT_CORS_ORIGINS;

const app = express();

// nginx sits in front of the app. Trusting exactly one hop lets the rate
// limiter see the real client IP rather than nginx's.
app.set("trust proxy", 1);

app.use(helmet());
app.use(
  cors({
    // Requests without an Origin (curl, server-to-server, same-origin) are not
    // subject to CORS and are allowed through.
    origin: (origin, callback) =>
      callback(null, !origin || allowedOrigins.includes(origin)),
  })
);
app.use(express.json({ limit: "1mb" }));
app.use('/api', indexRouter);
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Resource not found",
    developer_message: 'Route not found',
    error_code: "Access forbidden",
  });
});

/**
 * Central error handler.
 *
 * Express routes errors here instead of to its default HTML error page, which is
 * what upload rejections and any unexpected throw used to fall through to. Keeps
 * every failure on the JSON shape the frontend expects.
 */
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    return res.status(400).json({
      success: false,
      message:
        err.code === "LIMIT_FILE_SIZE"
          ? "File is too large. Maximum size is 10MB."
          : err.message,
      developer_message: err.code,
    });
  }

  // Malformed JSON bodies arrive here with type "entity.parse.failed".
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ success: false, message: "Invalid JSON body" });
  }

  sendError(res, err);
});

export default app;
