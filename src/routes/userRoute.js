import express from 'express'
const router = express.Router();
import { createUser,  login } from '../controllers/userController.js'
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
router.post('/',auth,isAdmin, createUser);


export default router
