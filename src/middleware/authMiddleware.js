import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import User from '../models/userModel.js';
import SalesExecutive from '../models/salesExecutiveModel.js';
dotenv.config();

const ACCOUNT_FIELDS = "username email role status";

/**
 * Look the token's subject up in the collection that matches its role.
 * Sales executives live in their own collection; admins live in `users`.
 * A `users` document carrying the salesExecutive role is still honoured as a
 * fallback so older accounts keep working.
 *
 * @param {Object} decoded - verified JWT payload
 * @returns {Promise<Object|null>} the account document, or null if it is gone
 */
const findAccount = async (decoded) => {
  if (!decoded?.id) return null;

  if (decoded.role === "salesExecutive") {
    return (
      (await SalesExecutive.findById(decoded.id).select(ACCOUNT_FIELDS)) ||
      (await User.findById(decoded.id).select(ACCOUNT_FIELDS))
    );
  }

  return User.findById(decoded.id).select(ACCOUNT_FIELDS);
};

/**
 * Build the `req.user` payload from a live account document.
 * The role comes from the database, not the token, so a role change takes
 * effect immediately.
 */
const toRequestUser = (account, decoded) => ({
  ...decoded,
  _id: account._id,
  id: account._id,
  role: account.role || decoded.role,
  username: account.username,
  email: account.email,
});

/**
 * Middleware to authenticate a user using a JWT token.
 * Verifies the token, confirms the account still exists and is active, and
 * attaches it to `req.user`.
 *
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 */
export const auth = async (req, res, next) => {
  let decoded;

  try {
    let token = req.headers.authorization;

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
        developer_message: "No token provided",
      });
    }

    token = token.replace("Bearer ", "");

    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Invalid Token",
      developer_message: "Token is invalid or has expired",
    });
  }

  try {
    // A valid signature is not enough — the account may have been deleted or
    // deactivated since the token was issued.
    const account = await findAccount(decoded);

    if (!account) {
      return res.status(401).json({
        success: false,
        message: "Invalid Token",
        developer_message: "Account no longer exists",
      });
    }

    if (account.status === false) {
      return res.status(403).json({
        success: false,
        message:
          "Your account has been deactivated. Please contact the administrator.",
        developer_message: "Account is inactive",
        error_code: "ACCOUNT_INACTIVE",
      });
    }

    req.user = toRequestUser(account, decoded);

    next();
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

/**
 * Authenticates when a usable token is present, but never blocks the request.
 * Used by endpoints that serve both the public forms and logged-in staff — a
 * stale token in the browser must not stop a walk-in lead being submitted.
 *
 * Leaves `req.user` undefined for anonymous callers.
 *
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 */
export const optionalAuth = async (req, res, next) => {
  const header = req.headers.authorization;

  if (!header) return next();

  try {
    const decoded = jwt.verify(
      header.replace("Bearer ", ""),
      process.env.JWT_SECRET
    );
    const account = await findAccount(decoded);

    if (account && account.status !== false) {
      req.user = toRequestUser(account, decoded);
    }
  } catch (error) {
    // Expired or malformed token — carry on as an anonymous submission.
  }

  next();
};

/**
 * Middleware to check if the authenticated user has the 'admin' role.
 * Assumes `req.user` has been populated by the `auth` middleware.
 *
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 */
export const isAdmin = (req, res, next) => {
  if (req.user.role !== "admin") {
    return res.status(403).json({
      success: false,
      message: "Admin Access Required",
      developer_message: "User is not an admin",
    });
  }

  next();
};

/**
 * Middleware to check if the authenticated user has the 'salesExecutive' role.
 * Assumes `req.user` has been populated by the `auth` middleware.
 *
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 */
export const isSalesExecutive = (req, res, next) => {
  if (req.user.role !== "salesExecutive") {
    return res.status(403).json({
      success: false,
      message: "Sales Executive Access Required",
      developer_message: "User is not a salesExecutive",
    });
  }

  next();
};
