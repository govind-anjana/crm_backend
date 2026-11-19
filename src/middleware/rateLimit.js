import rateLimit from "express-rate-limit";

const tooMany = (message) => ({ success: false, message });

/**
 * Login attempts per IP. Generous for a person who mistypes a password, far
 * too slow for anyone guessing one. Successful logins do not count.
 */
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: tooMany("Too many login attempts. Please try again in 15 minutes."),
});

/**
 * Anonymous lead submissions per IP — the reception and advertisement forms.
 * Logged-in staff are not limited: the request carries a token and `req.user`
 * is set by optionalAuth, which runs before this.
 *
 * The reception desk submits from one IP all day, so the limit allows a busy
 * front desk while stopping a script from flooding the leads collection.
 */
export const publicLeadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 60,
  skip: (req) => Boolean(req.user),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: tooMany("Too many submissions from this network. Please try again later."),
});
