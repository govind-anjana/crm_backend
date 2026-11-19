/**
 * Normalise a phone number to bare digits.
 *
 * Strips spaces, dashes, brackets and a leading "+". An Indian number written
 * with its country code ("+91 98765 43210", "919876543210") or a trunk zero
 * ("09876543210") is reduced to its 10 digits, so the same number always
 * compares equal no matter how it was typed or pasted from Excel.
 *
 * @param {string|number} value - phone as entered
 * @returns {string} digits only, possibly empty
 */
export const normalizePhone = (value) => {
  let digits = String(value ?? "").replace(/\D/g, "");

  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);

  return digits;
};

/** A normalised phone is valid when it has 10 to 15 digits. */
export const isValidPhone = (digits) => digits.length >= 10 && digits.length <= 15;
