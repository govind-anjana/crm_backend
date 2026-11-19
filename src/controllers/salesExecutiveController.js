import SalesExecutive from '../models/salesExecutiveModel.js'
import Lead from '../models/leadModel.js'
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import { sendError } from '../utils/http.js';
dotenv.config();

const MIN_PASSWORD_LENGTH = 6;

const normalizeEmail = (email) => String(email || "").trim().toLowerCase();

// Accounts created before emails were lowercased may be stored in mixed case,
// so lookups compare case-insensitively.
const CASE_INSENSITIVE = { locale: "en", strength: 2 };

/**
 * Create Sales Executive
 */
export const createSalesExecutive = async (req, res) => {
  try {
    const { username, password, phone, status } = req.body;
    const email = normalizeEmail(req.body.email);

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    if (String(password).length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({
        success: false,
        message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
      });
    }

    const existingSalesExecutive = await SalesExecutive.findOne({ email }).collation(CASE_INSENSITIVE);

    if (existingSalesExecutive) {
      return res.status(400).json({
        success: false,
        message: "Email already exists",
      });
    }

    const hashedPassword = await bcrypt.hash(String(password), 10);

    const user = await SalesExecutive.create({
      username,
      email,
      password: hashedPassword,
      phone,
      // Everyone in this collection is a sales executive — never take it from the body.
      role: "salesExecutive",
      status: status !== undefined ? status : true,
    });

    res.status(201).json({
      success: true,
      message: "Sales Executive created successfully",
      data: user, // the model's toJSON drops the password hash
    });
  } catch (error) {
    sendError(res, error);
  }
};
export const login = async (req, res) => {
  try {
    const { password } = req.body;
    const email = normalizeEmail(req.body.email);

    const user = await SalesExecutive.findOne({ email }).collation(CASE_INSENSITIVE);

    if (!user || !password) {
      return res.status(400).json({
        success: false,
        message: "Invalid Credentials",
      });
    }

    const isMatch = await bcrypt.compare(
      String(password),
      user.password
    );

    if (!isMatch) {
      return res.status(400).json({
        success: false,
        message: "Invalid Credentials",
      });
    }

    if (user.status === false) {
      return res.status(403).json({
        success: false,
        message: "Your account has been deactivated. Please contact the administrator.",
        error_code: "ACCOUNT_INACTIVE",
      });
    }

    const token = jwt.sign(
      {
        id: user._id,
        role: user.role,
      },
      process.env.JWT_SECRET,
      {
        expiresIn: process.env.EXPIRE,
      }
    );

    res.status(200).json({
      success: true,
      token,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        phone: user.phone,
        role: user.role,
      },
    });
  } catch (error) {
    sendError(res, error);
  }
};
/**
 * Get All Sales Executives
 */
export const getAllSalesExecutives = async (req, res) => {
  try {
    const salesExecutives = await SalesExecutive.find().select("-password");

    res.status(200).json({
      success: true,
      count: salesExecutives.length,
      data: salesExecutives,
    });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Get Sales Executive By ID
 */
export const getSalesExecutiveById = async (req, res) => {
  try {
    // A sales executive may read their own profile; anything else is admin-only.
    if (req.user.role !== "admin" && req.user._id.toString() !== req.params.id) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to view this sales executive",
      });
    }

    const salesExecutive = await SalesExecutive.findById(req.params.id).select("-password");

    if (!salesExecutive) {
      return res.status(404).json({
        success: false,
        message: "Sales Executive not found",
      });
    }

    res.status(200).json({
      success: true,
      data: salesExecutive,
    });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Update Sales Executive.
 *
 * A non-empty `password` resets the password — the edit form offers this as
 * "leave blank to keep the current password", and it used to be dropped.
 */
export const updateSalesExecutive = async (req, res) => {
  try {
    const { username, phone, status, password } = req.body;

    const update = {
      username,
      email: req.body.email !== undefined ? normalizeEmail(req.body.email) : undefined,
      phone,
      status,
    };

    if (password !== undefined && password !== null && String(password) !== "") {
      if (String(password).length < MIN_PASSWORD_LENGTH) {
        return res.status(400).json({
          success: false,
          message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
        });
      }
      update.password = await bcrypt.hash(String(password), 10);
    }

    const salesExecutive = await SalesExecutive.findByIdAndUpdate(
      req.params.id,
      update,
      {
        returnDocument: "after",
        runValidators: true,
      }
    ).select("-password");

    if (!salesExecutive) {
      return res.status(404).json({
        success: false,
        message: "Sales Executive not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Sales Executive updated successfully",
      data: salesExecutive,
    });
  } catch (error) {
    sendError(res, error);
  }
};



/**
 * Delete Sales Executive.
 *
 * Refused while leads are still assigned to them: deleting would leave those
 * leads pointing at an account that no longer exists, where neither the
 * "Unassigned" filter nor anyone's list would ever show them. Reassign the
 * leads or deactivate the account instead.
 */
export const deleteSalesExecutive = async (req, res) => {
  try {
    const assignedCount = await Lead.countDocuments({
      assignedSalesExecutive: req.params.id,
    });

    if (assignedCount > 0) {
      return res.status(409).json({
        success: false,
        message: `Cannot delete this sales executive while ${assignedCount} lead(s) are assigned to them. Reassign the leads or deactivate the account instead.`,
      });
    }

    const salesExecutive = await SalesExecutive.findByIdAndDelete(req.params.id);

    if (!salesExecutive) {
      return res.status(404).json({
        success: false,
        message: "Sales Executive not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Sales Executive deleted successfully",
    });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Save Sales Executive Target (admin only — see the route).
 */
export const saveSalesExecutiveTarget = async (req, res) => {
  try {
    const { amount, converted, totalLeads } = req.body;

    const salesExecutive = await SalesExecutive.findByIdAndUpdate(
      req.params.id,
      {
        target: {
          amount: Math.max(0, Number(amount) || 0),
          converted: Math.max(0, Number(converted) || 0),
          totalLeads: Math.max(0, Number(totalLeads) || 0),
        }
      },
      { returnDocument: "after" }
    ).select("-password");

    if (!salesExecutive) {
      return res.status(404).json({
        success: false,
        message: "Sales Executive not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Target updated successfully",
      data: salesExecutive,
    });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Get Sales Executive Target
 */
export const getSalesExecutiveTarget = async (req, res) => {
  try {
    // Sales Executive can view their own target or Admin can view anyone's
    if (req.user.role !== "admin" && req.user._id.toString() !== req.params.id) {
       return res.status(403).json({ success: false, message: "Not authorized to view this salesExecutive's targets" });
    }

    const salesExecutive = await SalesExecutive.findById(req.params.id).select("target");

    if (!salesExecutive) {
      return res.status(404).json({
        success: false,
        message: "Sales Executive not found",
      });
    }

    res.status(200).json({
      success: true,
      data: salesExecutive.target || { amount: 0, converted: 0, totalLeads: 0 },
    });
  } catch (error) {
    sendError(res, error);
  }
};
