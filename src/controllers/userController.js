// import UserModel from "../models/userModel.js";
import User from '../models/userModel.js';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import { sendError } from '../utils/http.js';
dotenv.config();

// Accounts created before emails were lowercased may be stored in mixed case,
// so lookups compare case-insensitively.
const CASE_INSENSITIVE = { locale: "en", strength: 2 };

/**
 * Create User
 */
export const createUser = async (req, res) => {
  try {
    const { username, password } = req.body;
    const email = String(req.body.email || "").trim().toLowerCase();

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    const existingUser = await User.findOne({ email }).collation(CASE_INSENSITIVE);

    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: "Email already exists",
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    // This collection holds admins only — sales executives are created through
    // /api/salesExecutives so they get a matching record to be assigned leads.
    // The role is never taken from the request body.
    const user = await User.create({
      username,
      email,
      password: hashedPassword,
      role: "admin",
    });

    res.status(201).json({
      success: true,
      message: "User created successfully",
      data: {
        _id: user._id,
        username: user.username,
        email: user.email,
        role: user.role,
        status: user.status,
      },
    });
  } catch (error) {
    sendError(res, error);
  }
};
export const login = async (req, res) => {
  try {
    const { password } = req.body;
    const email = String(req.body.email || "").trim().toLowerCase();

    const user = await User.findOne({ email }).collation(CASE_INSENSITIVE);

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
        role: user.role,
      },
    });
  } catch (error) {
    sendError(res, error);
  }
};
