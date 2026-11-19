import express from 'express'
import {
  createStatus,
  getAllStatuses,
  getStatusById,
  updateStatus,
  deleteStatus,
} from "../controllers/statusController.js";
import { auth, isAdmin } from "../middleware/authMiddleware.js";

const router = express.Router();

// Route to create a new status (Admin only)
router.post("/", auth, isAdmin, createStatus);

// Route to get all statuses (Accessible to any authenticated user)
router.get("/", auth, getAllStatuses);

// Route to get a specific status by ID (Accessible to any authenticated user)
router.get("/:id", auth, getStatusById);

// Route to update a status by ID (Admin only)
router.put("/:id", auth, isAdmin, updateStatus);

// Route to delete a status by ID (Admin only)
router.delete("/:id", auth, isAdmin, deleteStatus);

export default router;
