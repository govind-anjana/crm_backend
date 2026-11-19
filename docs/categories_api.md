# Categories API Documentation

Base URL: `/categories`

## Endpoints

### 1. Create a Category
- **URL:** `POST /categories`
- **Access:** Admin only (Requires Auth)
- **Description:** Creates a new category.
- **Request Body:**
  ```json
  {
    "name": "Category Name"
  }
  ```
- **Success Response:**
  - **Code:** `201 Created`
  - **Content:**
    ```json
    {
      "success": true,
      "message": "Category created successfully",
      "data": { /* category object */ }
    }
    ```
- **Error Responses:** 
  - `400 Bad Request` (Category already exists)
  - `500 Internal Server Error`

### 2. Get All Categories
- **URL:** `GET /categories`
- **Access:** Authenticated Users
- **Description:** Retrieves a list of all categories sorted by newest first.
- **Success Response:**
  - **Code:** `200 OK`
  - **Content:**
    ```json
    {
      "success": true,
      "count": 10,
      "data": [ /* array of category objects */ ]
    }
    ```

### 3. Get Category by ID
- **URL:** `GET /categories/:id`
- **Access:** Authenticated Users
- **Description:** Retrieves details of a specific category by its ID.
- **Success Response:**
  - **Code:** `200 OK`
  - **Content:**
    ```json
    {
      "success": true,
      "data": { /* category object */ }
    }
    ```
- **Error Response:** `404 Not Found` (Category not found)

### 4. Update Category
- **URL:** `PUT /categories/:id`
- **Access:** Admin only (Requires Auth)
- **Description:** Updates an existing category's details.
- **Request Body:**
  ```json
  {
    "name": "Updated Category Name"
  }
  ```
- **Success Response:**
  - **Code:** `200 OK`
  - **Content:**
    ```json
    {
      "success": true,
      "message": "Category updated successfully",
      "data": { /* updated category object */ }
    }
    ```
- **Error Response:** `404 Not Found`

### 5. Delete Category
- **URL:** `DELETE /categories/:id`
- **Access:** Admin only (Requires Auth)
- **Description:** Deletes a specific category.
- **Success Response:**
  - **Code:** `200 OK`
  - **Content:**
    ```json
    {
      "success": true,
      "message": "Category deleted successfully"
    }
    ```
- **Error Response:** `404 Not Found`
