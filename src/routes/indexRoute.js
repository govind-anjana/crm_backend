import express from 'express'
const router = express.Router();
import userRouter from './userRoute.js';
import categoryRouter from './categoryRoute.js';
import leadRouter from './leadRoute.js';
import salesExecutiveRouter from './salesExecutiveRoute.js';
import dashboardRouter from './dashboardRoute.js';
import statusRouter from './statusRoute.js';
import followUpRouter from './followUpRoute.js';

// ========================================
// Main API Router Configuration
// ========================================
// Health check route to verify the API is up
router.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: "API is healthy",
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

// Mount category routes under /categories prefix
router.use('/categories', categoryRouter);

// Mount user routes under /users prefix
router.use('/admin', userRouter);  

router.use("/salesExecutives", salesExecutiveRouter);

// Mount lead routes under /leads prefix
router.use('/leads', leadRouter);

router.use('/dashboard', dashboardRouter);

router.use('/statuses', statusRouter);

// Mount follow-up reminder routes under /follow-ups prefix
router.use('/follow-ups', followUpRouter);

export default router