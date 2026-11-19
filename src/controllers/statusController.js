import Status from '../models/statusModel.js';
import Lead from '../models/leadModel.js';
import { sendError } from '../utils/http.js';
import { SYSTEM_STATUSES } from '../utils/leadStatus.js';

const cleanName = (name) => (typeof name === "string" ? name.trim() : "");

const isSystemStatus = (name) => SYSTEM_STATUSES.includes(name);

/**
 * Create Status
 */
export const createStatus = async (req, res) => {
  try {
    const name = cleanName(req.body.name);

    if (!name) {
      return res.status(400).json({
        success: false,
        message: "Status name is required",
      });
    }

    const existingStatus = await Status.findOne({ name });

    if (existingStatus) {
      return res.status(400).json({
        success: false,
        message: "Status already exists",
      });
    }

    const status = await Status.create({ name });

    res.status(201).json({
      success: true,
      message: "Status created successfully",
      data: status,
    });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Get All Statuses
 */
export const getAllStatuses = async (req, res) => {
  try {
    const statuses = await Status.find().sort({
      createdAt: -1,
    });

    const leadCounts = await Lead.aggregate([
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]);

    const countMap = Object.fromEntries(
      leadCounts.map((item) => [item._id ? item._id.toString() : "Unknown", item.count])
    );

    const data = statuses.map((status) => ({
      ...status.toObject(),
      leadCount: countMap[status.name] || 0,
      isSystem: isSystemStatus(status.name),
    }));

    const totalLeads = leadCounts.reduce((sum, item) => sum + item.count, 0);

    res.status(200).json({
      success: true,
      count: statuses.length,
      totalLeads,
      data,
    });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Get Status By Id
 */
export const getStatusById = async (req, res) => {
  try {
    const status = await Status.findById(req.params.id);

    if (!status) {
      return res.status(404).json({
        success: false,
        message: "Status not found",
      });
    }

    res.status(200).json({
      success: true,
      data: status,
    });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Update Status
 */
export const updateStatus = async (req, res) => {
  try {
    const name = cleanName(req.body.name);

    if (!name) {
      return res.status(400).json({
        success: false,
        message: "Status name is required",
      });
    }

    const currentStatus = await Status.findById(req.params.id);
    if (!currentStatus) {
      return res.status(404).json({
        success: false,
        message: "Status not found",
      });
    }

    const oldName = currentStatus.name;
    const newName = name;

    // Dashboards and reports recognise these statuses by name.
    if (oldName !== newName && isSystemStatus(oldName)) {
      return res.status(400).json({
        success: false,
        message: `"${oldName}" is a system status used by the dashboards and cannot be renamed.`,
      });
    }

    const duplicate = await Status.findOne({ name: newName, _id: { $ne: currentStatus._id } });
    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "Status already exists",
      });
    }

    // Update status name in status table
    currentStatus.name = newName;
    await currentStatus.save();

    // Sync old status name to new status name in Lead table to preserve references!
    if (oldName !== newName) {
      await Lead.updateMany({ status: oldName }, { status: newName });
    }

    res.status(200).json({
      success: true,
      message: "Status updated successfully",
      data: currentStatus,
    });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Delete Status
 */
export const deleteStatus = async (req, res) => {
  try {
    const status = await Status.findById(req.params.id);

    if (!status) {
      return res.status(404).json({
        success: false,
        message: "Status not found",
      });
    }

    if (isSystemStatus(status.name)) {
      return res.status(400).json({
        success: false,
        message: `"${status.name}" is a system status used by the dashboards and cannot be deleted.`,
      });
    }

    // Check if there are any leads using this status
    const leadCount = await Lead.countDocuments({ status: status.name });
    if (leadCount > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot delete status. It is currently assigned to ${leadCount} leads.`,
      });
    }

    await Status.findByIdAndDelete(req.params.id);

    res.status(200).json({
      success: true,
      message: "Status deleted successfully",
    });
  } catch (error) {
    sendError(res, error);
  }
};
