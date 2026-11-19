import express from "express";
import { auth } from "../middleware/authMiddleware.js";
import { getFollowUps } from "../controllers/followUpController.js";

const router = express.Router();

// Today's / overdue / upcoming follow-ups.
// Scoped inside the controller: admins see all, sales executives see only their own.
router.get("/", auth, getFollowUps);

export default router;
