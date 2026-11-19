import express from 'express';
import {auth , isAdmin, optionalAuth} from '../middleware/authMiddleware.js'
import { createLead, getAllLeads, getLeadById, updateLead, updateLeadStatus, uploadLeads, deleteLead, assignSalesExecutiveToLead, getMyAssignedLeads, getLeadStats } from '../controllers/leadController.js';
import upload from '../middleware/upload.js';
import { publicLeadLimiter } from '../middleware/rateLimit.js';

const router=express.Router();

// Create a new lead. Open to the public reception/advertisement forms, but a
// logged-in admin or sales executive gets the extra fields their UI sends.
router.post("/", optionalAuth, publicLeadLimiter, createLead);

// Bulk upload from Excel (Admin only — it can assign leads across the team)
router.post(
  "/upload",
  auth,
  isAdmin,
  upload.single("file"),
  uploadLeads
);
// Retrieve all leads (requires authentication)
router.get("/", auth, getAllLeads);

// Status counts for the list screen's cards. Same filters as GET /, no paging.
// Must stay above /:id, or "stats" is read as a lead id.
router.get("/stats", auth, getLeadStats);

// Retrieve leads assigned to the currently logged-in salesExecutive (must be placed before dynamic /:id route)
router.get("/salesExecutive/my-leads", auth, getMyAssignedLeads);

// Retrieve a specific lead by ID (requires authentication)
router.get("/:id", auth, getLeadById);

// Assign a salesExecutive to a lead (requires authentication and admin privileges)
router.patch("/:id/assign-salesExecutive", auth, isAdmin, assignSalesExecutiveToLead);

// Update a lead by ID (requires authentication and admin privileges)
router.put("/:id", auth, isAdmin, updateLead);

// Update the status of a specific lead (requires authentication)
router.patch("/:id/status", auth, updateLeadStatus);

// Delete a specific lead by ID (requires authentication and admin privileges)
router.delete("/:id", auth, isAdmin, deleteLead);


export default router