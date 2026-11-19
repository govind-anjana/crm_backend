import multer from "multer";

const storage = multer.memoryStorage();

const ALLOWED_EXTENSIONS = [".xlsx", ".xls", ".csv"];

const fileFilter = (req, file, cb) => {
  // Browsers report CSV under several MIME types (Windows often says
  // application/vnd.ms-excel), so the extension is the reliable check.
  const name = String(file.originalname || "").toLowerCase();

  if (ALLOWED_EXTENSIONS.some((ext) => name.endsWith(ext))) {
    cb(null, true);
  } else {
    // Tagged 400 so the central error handler reports it as a bad request
    // rather than a server fault.
    const error = new Error("Only Excel or CSV files (.xlsx, .xls, .csv) are allowed");
    error.status = 400;
    cb(error, false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB
  },
});

export default upload;