# Access Control

Who can call what, as enforced in the code today. All paths are under `/api`.

## Roles

| Role | Collection | Login | Notes |
|---|---|---|---|
| `admin` | `users` | `POST /admin/login` | Full access. `POST /admin` always creates admins — the role is never read from the request body. |
| `salesExecutive` | `salesexecutives` | `POST /salesExecutives/login` | Can only ever see and act on leads assigned to them. |

## Middleware

- **`auth`** — verifies the JWT, then loads the account from the collection matching the token's role. Rejects with `401` if the account no longer exists and `403` if `status` is `false`, so deleting or deactivating someone takes effect immediately rather than at token expiry. The role on `req.user` comes from the database, not the token.
- **`optionalAuth`** — authenticates when a usable token is present but never blocks. An expired or malformed token is treated as an anonymous request, so a stale token in a browser cannot break the public forms.
- **`isAdmin` / `isSalesExecutive`** — role gates, applied after `auth`.

Both logins also reject deactivated accounts with `403`. Deactivated accounts get
`error_code: "ACCOUNT_INACTIVE"`, which the frontend uses to sign the user out.

## Rate limits

| Endpoint | Limit |
|---|---|
| `POST /admin/login`, `POST /salesExecutives/login` | 10 failed attempts per IP per 15 minutes (successful logins do not count). |
| `POST /leads` without a token | 60 per IP per hour. Logged-in staff are not limited. |

The public lead forms also send a hidden `website` honeypot field; a submission
with it filled in is answered with `201` but not stored.

## Leads

| Endpoint | Access |
|---|---|
| `POST /leads` | Public (`optionalAuth`). See the field rules below. |
| `POST /leads/upload` | Admin only. |
| `GET /leads` | Admin sees all; a sales executive sees only leads assigned to them. |
| `GET /leads/:id` | Same scoping — a sales executive gets `404` for a lead that is not theirs. |
| `GET /leads/salesExecutive/my-leads` | The caller's own assigned leads. |
| `PATCH /leads/:id/status` | Admin, or the sales executive the lead is assigned to. |
| `PUT /leads/:id` | Admin only. |
| `PATCH /leads/:id/assign-salesExecutive` | Admin only. |
| `DELETE /leads/:id` | Admin only. |

### `POST /leads` field rules

Only whitelisted fields are persisted; anything else in the body is ignored.

- **Anyone (reception / advertisement forms):** `name`, `phone`, `email`, `city`, `remarks`, `category`. The server sets `status` to `Fresh` and accepts `source` only from `reception` or `advertisement`, defaulting to `reception`.
- **Sales executive:** the same fields. The server sets `source` to `salesExecutive`, `status` to `Fresh`, and `assignedSalesExecutive` to themselves.
- **Admin:** the above, plus `source`, `status`, `assignedSalesExecutive`, `amount` and `nextFollowUpDate`. `createdBy` is taken from the token.

`name` and `phone` are required. The phone is normalised (digits only, a leading +91 / 0 removed) and must then be 10–15 digits. A supplied `category` must be a real category, a `status` must exist on the Statuses screen, and an assignee must be an active sales executive. `amount` is only stored on a Converted lead.

### Lead updates

- `PATCH /leads/:id/status` rejects unknown statuses, ignores `amount` unless the resulting status is Converted, and accepts `nextFollowUpDate: null` to clear a follow-up. Every call writes a remark-history entry; a call that changes nothing is refused with `400`.
- `PUT /leads/:id` and `PATCH /leads/:id/assign-salesExecutive` write status and assignment changes to the remark history.
- `convertedAt` is set when a lead becomes Converted and cleared if it stops being Converted.
- `DELETE /leads/:id` refuses Converted leads (`403`).

## Follow-ups

| Endpoint | Access |
|---|---|
| `GET /follow-ups` | Any authenticated user. Admin sees all and may filter with `?salesExecutive=<id>`; a sales executive only ever sees their own. |

## Sales executives

| Endpoint | Access |
|---|---|
| `POST /salesExecutives/login` | Public. |
| `GET /salesExecutives` | Admin only. |
| `GET /salesExecutives/:id` | Admin, or that sales executive. |
| `POST /salesExecutives`, `PUT /salesExecutives/:id`, `DELETE /salesExecutives/:id` | Admin only. The role is never read from the request body. A non-empty `password` on `PUT` resets the password. `DELETE` is refused (`409`) while leads are assigned to them. |
| `GET /salesExecutives/:id/target` | Admin, or that sales executive. |
| `PUT /salesExecutives/:id/target` | Admin only. |

## Categories, statuses, dashboard

| Endpoint | Access |
|---|---|
| `GET /categories` | Public — the offline forms need it before login. Lead counts are only included for admins. |
| `GET /categories/:id` | Any authenticated user. |
| `POST|PUT|DELETE /categories` | Admin only. A category used by leads cannot be deleted. |
| `GET /statuses`, `GET /statuses/:id` | Any authenticated user. |
| `POST|PUT|DELETE /statuses` | Admin only. The system statuses (Fresh, Converted, Not Interested, No Response, Invalid Number) cannot be renamed or deleted. |
| `GET /dashboard/*` | Admin only. |

## Remark history

Admins and sales executives live in different collections, so `remarkHistory.addedBy` cannot be populated for both. Each entry also stores `addedByName` and `addedByRole` at write time. The `addedBy` ref is kept so history written before this change still resolves; the UI prefers `addedByName`.
