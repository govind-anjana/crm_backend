import express from "express";
import { auth, isAdmin } from "../middleware/authMiddleware.js";
import {
  getDashboardOverview,
  getSalesExecutivePerformance,
  getReports,
} from "../controllers/dashboardController.js";

const router = express.Router();

router.get("/overview", auth, isAdmin, getDashboardOverview);
router.get("/salesExecutive-performance", auth, isAdmin, getSalesExecutivePerformance);
router.get("/reports", auth, isAdmin, getReports);

export default router;
