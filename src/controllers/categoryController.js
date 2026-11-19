import Category from '../models/categoryModel.js';
import Lead from '../models/leadModel.js';
import { sendError } from '../utils/http.js';

const cleanName = (name) => (typeof name === "string" ? name.trim() : "");
/**
 * Create Category
 */
export const createCategory = async (req, res) => {
  try {
    const name = cleanName(req.body.name);

    if (!name) {
      return res.status(400).json({
        success: false,
        message: "Category name is required",
      });
    }

    const existingCategory = await Category.findOne({ name });

    if (existingCategory) {
      return res.status(400).json({
        success: false,
        message: "Category already exists",
      });
    }

    const category = await Category.create({ name });

    res.status(201).json({
      success: true,
      message: "Category created successfully",
      data: category,
    });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Get All Categories
 */
export const getAllCategories = async (req, res) => {
  try {
    const categories = await Category.find().sort({
      createdAt: -1,
    });

    // This endpoint is public (the lead forms need the list before login).
    // Lead volumes are business data, so only admins get the counts.
    if (req.user?.role !== "admin") {
      return res.status(200).json({
        success: true,
        count: categories.length,
        data: categories.map((cat) => ({ _id: cat._id, name: cat.name })),
      });
    }

    const leadCounts = await Lead.aggregate([
      { $match: { category: { $ne: null } } },
      { $group: { _id: "$category", count: { $sum: 1 } } },
    ]);

    const countMap = Object.fromEntries(
      leadCounts.map((item) => [item._id.toString(), item.count])
    );

    const data = categories.map((cat) => ({
      ...cat.toObject(),
      leadCount: countMap[cat._id.toString()] || 0,
    }));

    const totalLeads = leadCounts.reduce((sum, item) => sum + item.count, 0);

    res.status(200).json({
      success: true,
      count: categories.length,
      totalLeads,
      data,
    });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Get Category By Id
 */
export const getCategoryById = async (req, res) => {
  try {
    const category = await Category.findById(req.params.id);

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found",
      });
    }

    res.status(200).json({
      success: true,
      data: category,
    });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Update Category
 */
export const updateCategory = async (req, res) => {
  try {
    const name = cleanName(req.body.name);

    if (!name) {
      return res.status(400).json({
        success: false,
        message: "Category name is required",
      });
    }

    const category = await Category.findByIdAndUpdate(
      req.params.id,
      { name },
       { returnDocument: "after" }
    );

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Category updated successfully",
      data: category,
    });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Delete Category
 */
export const deleteCategory = async (req, res) => {
  try {
    // Leads keep a reference to their category; deleting one in use would
    // leave those leads showing "Unknown" everywhere.
    const leadCount = await Lead.countDocuments({ category: req.params.id });
    if (leadCount > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot delete category. It is used by ${leadCount} leads.`,
      });
    }

    const category = await Category.findByIdAndDelete(
      req.params.id
    );

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Category deleted successfully",
    });
  } catch (error) {
    sendError(res, error);
  }
};