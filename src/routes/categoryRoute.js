import express from 'express'

import  {
  createCategory,
  getAllCategories,
  getCategoryById,
  updateCategory,
  deleteCategory,
} from "../controllers/categoryController.js";

import  { auth, isAdmin, optionalAuth } from  "../middleware/authMiddleware.js";
const router = express.Router();

// ========================================
// Category Routes
// ========================================

// Route to create a new category (Admin only)
router.post("/", auth, isAdmin, createCategory);

// Route to get all categories (Accessible to everyone, needed for offline form).
// Lead counts are only included for a logged-in admin.
router.get("/", optionalAuth, getAllCategories);

// Route to get a specific category by ID (Accessible to any authenticated user)
router.get("/:id", auth, getCategoryById);

// Route to update a category by ID (Admin only)
router.put("/:id", auth, isAdmin, updateCategory);

// Route to delete a category by ID (Admin only)
router.delete("/:id", auth, isAdmin, deleteCategory);

export default router