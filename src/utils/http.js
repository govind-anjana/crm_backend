/**
 * Send a JSON error response with a status that matches what went wrong.
 *
 * Controllers used to answer every thrown error with a 500, so a malformed id
 * or a duplicate name looked like a server fault. Mongoose and MongoDB errors
 * that are really caused by the request are mapped to 4xx here.
 *
 * @param {Object} res - Express response object
 * @param {Error} error - the caught error
 */
export const sendError = (res, error) => {
  if (error?.name === "CastError") {
    return res.status(400).json({
      success: false,
      message: `Invalid value for ${error.path}`,
    });
  }

  if (error?.name === "ValidationError") {
    return res.status(400).json({
      success: false,
      message: Object.values(error.errors || {})
        .map((e) => e.message)
        .join(", ") || error.message,
    });
  }

  if (error?.code === 11000) {
    const field = Object.keys(error.keyValue || {})[0] || "value";
    return res.status(409).json({
      success: false,
      message: `A record with this ${field} already exists`,
    });
  }

  const status = error?.status || 500;
  if (status >= 500) console.error(error);

  return res.status(status).json({
    success: false,
    message: error?.message || "Something went wrong",
  });
};

/**
 * Build an error that `sendError` will report with the given status.
 *
 * @param {number} status - HTTP status code
 * @param {string} message - message shown to the user
 * @returns {Error}
 */
export const httpError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};
