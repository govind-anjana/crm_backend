import express from 'express'
const router = express.Router();
import {  createSalesExecutive, deleteSalesExecutive, getAllSalesExecutives, getSalesExecutiveById, login, updateSalesExecutive, saveSalesExecutiveTarget, getSalesExecutiveTarget } from '../controllers/salesExecutiveController.js'
import { auth, isAdmin } from '../middleware/authMiddleware.js';
import { loginLimiter } from '../middleware/rateLimit.js';

// ========================================
// Public routes
// ========================================
// Route to handle user login and generate JWT
router.post("/login", loginLimiter, login);

// ========================================
// Protected routes (auth required)
// ========================================
// Route to create a new user (Admin only)
router.post('/',auth,isAdmin, createSalesExecutive);

// Route to get all users (Admin only)
router.get("/", auth, isAdmin, getAllSalesExecutives);

// Route to get a specific user by ID (Admin, or the sales executive themselves)
router.get("/:id", auth, getSalesExecutiveById);

// Route to update a user by ID (Admin only)
router.put("/:id", auth, isAdmin, updateSalesExecutive);

// Route to delete a user by ID (Admin only)
router.delete("/:id", auth, isAdmin, deleteSalesExecutive);

// Route to get salesExecutive targets
router.get("/:id/target", auth, getSalesExecutiveTarget);

// Route to update salesExecutive targets (Admin only — executives used to be
// able to set their own targets, which made target tracking meaningless)
router.put("/:id/target", auth, isAdmin, saveSalesExecutiveTarget);

export default router
