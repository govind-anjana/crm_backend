# Leads API Documentation

> **Out of date.** This file still describes the older API (the `caller` role,
> `assignedTo`, a fixed status enum). For who can call what — and for the field
> rules on `POST /leads` — see [access_control.md](./access_control.md), which
> matches the current code.

Base URL: `/leads`

## Endpoints

### 1. Create Lead
- **URL:** `POST /leads/`
- **Access:** Authenticated Users (Except 'caller' role)
- **Description:** Creates a new lead. 'createdBy' is automatically set to the logged-in user.
- **Request Body:**
  ```json
  {
    "name": "Lead Name",           // (Required)
    "phone": "1234567890",         // (Required)
    "email": "lead@example.com",   // (Optional)
    "city": "Mumbai",              // (Optional)
    "source": "google",            // (Optional) Enum: "offline", "google", "meta", "excel", "facebook". Default: "offline"
    "category": "categoryId",      // (Optional) ObjectId
    "assignedTo": "userId",        // (Optional) ObjectId
    "status": "New",               // (Optional) Enum: "New", "Called", "Interested", "Converted", "No Response", "Callback Requested", "Not Interested", "Invalid Number". Default: "New"
    "remarks": "Some notes"        // (Optional)
  }
  ```
- **Success Response:**
  - **Code:** `201 Created`
  - **Content:**
    ```json
    {
      "success": true,
      "data": { /* lead object */ }
    }
    ```
- **Error Responses:** 
  - `403 Forbidden` (If user is a caller)
  - `400 Bad Request` (Missing name or phone)

### 2. Upload Leads (Excel)
- **URL:** `POST /leads/upload`
- **Access:** Authenticated Users (Except 'caller' role)
- **Description:** Bulk creates leads by uploading an Excel file.
- **Request Format:** `multipart/form-data`
- **Form Fields:**
  - `file`: The Excel file (e.g., `.xlsx`, `.xls`).
- **Expected Excel Columns:**
  - `Name` or `Client Name` (Required)
  - `Phone` or `Mobile` (Required)
  - `Email` (Optional)
  - `City` (Optional)
  - `Source` (Optional)
  - `Remarks` (Optional)
- **Success Response:**
  - **Code:** `201 Created`
  - **Content:**
    ```json
    {
      "success": true,
      "message": "Successfully uploaded 5 leads",
      "errors": [] // Optional array of row-level errors
    }
    ```
- **Error Responses:** 
  - `403 Forbidden` (If user is a caller)
  - `400 Bad Request` (No file uploaded or empty file)
  - `500 Internal Server Error`

### 3. Get All Leads
- **URL:** `GET /leads/`
- **Access:** Authenticated Users
- **Description:** Retrieves a list of all leads, with populated category and assignedTo details.
- **Success Response:**
  - **Code:** `200 OK`
  - **Content:**
    ```json
    {
      "success": true,
      "data": [ /* array of lead objects */ ]
    }
    ```

### 4. Get Lead by ID
- **URL:** `GET /leads/:id`
- **Access:** Authenticated Users
- **Description:** Retrieves details of a specific lead by ID, with populated category and assignedTo.
- **Success Response:**
  - **Code:** `200 OK`
  - **Content:**
    ```json
    {
      "success": true,
      "data": { /* lead object */ }
    }
    ```
- **Error Response:** `404 Not Found`

### 5. Assign Lead to User
- **URL:** `PATCH /leads/:id/assign`
- **Access:** Admin only (Requires Auth)
- **Description:** Assigns a lead to a specific user.
- **Request Body:**
  ```json
  {
    "assignedTo": "userId"
  }
  ```
- **Success Response:**
  - **Code:** `200 OK`
  - **Content:**
    ```json
    {
      "success": true,
      "message": "Lead assigned successfully",
      "data": { /* updated lead object */ }
    }
    ```

### 6. Assign Caller to Lead
- **URL:** `PATCH /leads/:id/assign-caller`
- **Access:** Admin only (Requires Auth)
- **Description:** Assigns a caller to a specific lead.
- **Request Body:**
  ```json
  {
    "assignedCaller": "callerUserId"
  }
  ```
- **Success Response:**
  - **Code:** `200 OK`
  - **Content:**
    ```json
    {
      "success": true,
      "message": "Caller assigned to lead successfully",
      "data": {
        "_id": "leadId",
        "name": "Lead Name",
        "assignedCaller": {
          "_id": "callerUserId",
          "username": "caller1",
          "email": "caller1@example.com",
          "role": "caller"
        }
      }
    }
    ```

### 7. Get Caller's Assigned Leads
- **URL:** `GET /leads/caller/my-leads`
- **Access:** Authenticated Caller (Requires Auth)
- **Description:** Retrieves all leads directly assigned to the logged-in caller.
- **Success Response:**
  - **Code:** `200 OK`
  - **Content:**
    ```json
    {
      "success": true,
      "count": 3,
      "data": [ /* array of lead objects assigned to this caller */ ]
    }
    ```

### 8. Update Lead Status
- **URL:** `PATCH /leads/:id/status`
- **Access:** Authenticated Users
- **Description:** Updates the status and/or remarks of a specific lead.
- **Request Body:**
  ```json
  {
    "status": "contacted",
    "remarks": "Called and left a voicemail"
  }
  ```
- **Success Response:**
  - **Code:** `200 OK`
  - **Content:**
    ```json
    {
      "success": true,
      "data": { /* updated lead object */ }
    }
    ```

### 9. Delete Lead
- **URL:** `DELETE /leads/:id`
- **Access:** Admin only (Requires Auth)
- **Description:** Deletes a specific lead by ID.
- **Success Response:**
  - **Code:** `200 OK`
  - **Content:**
    ```json
    {
      "success": true,
      "message": "Lead deleted successfully"
    }
    ```
- **Error Response:** `404 Not Found`
