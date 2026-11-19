# Users API Documentation

> **Out of date.** The admin routes are mounted at `/api/admin`, not `/users`, and
> only `POST /admin/login` and `POST /admin` exist — the get/update/delete
> endpoints below were never implemented. `POST /admin` ignores any `role` in the
> body and always creates an admin. For current access rules see
> [access_control.md](./access_control.md).

Base URL: `/users`

## Endpoints

### 1. User Login
- **URL:** `POST /users/login`
- **Access:** Public
- **Description:** Authenticates a user and generates a JWT token.
- **Request Body:**
  ```json
  {
    "email": "user@example.com",
    "password": "yourpassword"
  }
  ```
- **Success Response:**
  - **Code:** `200 OK`
  - **Content:**
    ```json
    {
      "success": true,
      "token": "eyJhbGci...",
      "user": {
        "id": "123",
        "username": "johndoe",
        "email": "user@example.com",
        "role": "admin"
      }
    }
    ```
- **Error Response:** `400 Bad Request` (Invalid Credentials)

### 2. Create User
- **URL:** `POST /users/`
- **Access:** Admin only (Requires Auth)
- **Description:** Creates a new user account.
- **Request Body:**
  ```json
  {
    "username": "johndoe",
    "email": "user@example.com",
    "password": "yourpassword",
    "role": "user"
  }
  ```
- **Success Response:**
  - **Code:** `201 Created`
  - **Content:**
    ```json
    {
      "success": true,
      "message": "User created successfully",
      "data": { /* user object */ }
    }
    ```
- **Error Response:** `400 Bad Request` (Email already exists)

### 3. Get All Users
- **URL:** `GET /users/`
- **Access:** Admin only (Requires Auth)
- **Description:** Retrieves a list of all users and count of offline users. Password is excluded.
- **Success Response:**
  - **Code:** `200 OK`
  - **Content:**
    ```json
    {
      "success": true,
      "count": 10,
      "offline_users": 2,
      "data": [ /* array of users */ ]
    }
    ```

### 4. Get User by ID
- **URL:** `GET /users/:id`
- **Access:** Public/Authenticated Users
- **Description:** Retrieves details of a specific user by ID. Password is excluded.
- **Success Response:**
  - **Code:** `200 OK`
  - **Content:**
    ```json
    {
      "success": true,
      "data": { /* user object */ }
    }
    ```
- **Error Response:** `404 Not Found`

### 5. Update User
- **URL:** `PUT /users/:id`
- **Access:** Admin only (Requires Auth)
- **Description:** Updates details of an existing user.
- **Request Body:**
  ```json
  {
    "username": "johndoe2",
    "email": "user2@example.com",
    "role": "admin",
    "status": "active"
  }
  ```
- **Success Response:**
  - **Code:** `200 OK`
  - **Content:**
    ```json
    {
      "success": true,
      "message": "User updated successfully",
      "data": { /* updated user object */ }
    }
    ```
- **Error Response:** `404 Not Found`

### 6. Delete User
- **URL:** `DELETE /users/:id`
- **Access:** Admin only (Requires Auth)
- **Description:** Deletes a user by ID.
- **Success Response:**
  - **Code:** `200 OK`
  - **Content:**
    ```json
    {
      "success": true,
      "message": "User deleted successfully"
    }
    ```
- **Error Response:** `404 Not Found`
