/**
 * Integration tests for API Uploader Feature
 *
 * These tests validate the complete API uploader workflow:
 * - API key management (create, list, delete)
 * - Direct file uploads via multipart
 * - URL upload queueing
 * - Progress polling
 * - Storage limit enforcement
 * - Authentication failures
 *
 * Environment: Staging (APP_ENV=staging)
 * Prerequisites:
 * - Staging Supabase with api_keys table
 * - Staging Redis for queue
 * - Valid test user credentials
 */

import { describe, it, expect, beforeAll, afterAll } from "@jest/globals";

const STAGING_BASE_URL =
  process.env.STAGING_BASE_URL || "http://localhost:3000";
const TEST_USERNAME = process.env.TEST_USERNAME || "testuser";
const TEST_PASSWORD = process.env.TEST_PASSWORD || "testpass";
const TEST_FOLDER_ID = process.env.TEST_FOLDER_ID || "root";

let sessionCookie: string;
let apiKey: string;
let apiKeyId: string;
let pendingRequests: AbortController[] = [];

describe("API Uploader Integration Tests", () => {
  beforeAll(async () => {
    // Authenticate and get session cookie
    const loginResponse = await fetch(
      `${STAGING_BASE_URL}/api/auth/callback/credentials`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: TEST_USERNAME,
          password: TEST_PASSWORD,
        }),
      },
    );

    if (!loginResponse.ok) {
      throw new Error("Failed to authenticate for tests");
    }

    // Extract session cookie
    const setCookie = loginResponse.headers.get("set-cookie");
    if (setCookie) {
      sessionCookie = setCookie.split(";")[0];
    }
  });

  afterAll(async () => {
    // Cleanup: Delete test API key if it exists
    if (apiKeyId && sessionCookie) {
      try {
        await fetch(`${STAGING_BASE_URL}/api/v2/api-keys?id=${apiKeyId}`, {
          method: "DELETE",
          headers: { Cookie: sessionCookie },
        });
      } catch (e) {
        // Ignore cleanup errors
      }
    }

    // Cancel all pending requests
    pendingRequests.forEach((controller) => controller.abort());
    pendingRequests = [];

    // Force exit after a short delay to ensure cleanup
    await new Promise((resolve) => setTimeout(resolve, 500));
  });

  describe("API Key Management", () => {
    it("should create a new API key", async () => {
      const response = await fetch(`${STAGING_BASE_URL}/api/v2/api-keys`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: sessionCookie,
        },
        body: JSON.stringify({
          name: "Test Integration Key",
          description: "Created by integration tests",
        }),
      });

      expect(response.status).toBe(201);
      const result = await response.json();
      expect(result.status).toBe(200);
      expect(result.data).toHaveProperty("key");
      expect(result.data).toHaveProperty("id");
      expect(result.data.name).toBe("Test Integration Key");

      // Store for later tests
      apiKey = result.data.key;
      apiKeyId = result.data.id;
    });

    it("should list API keys", async () => {
      const response = await fetch(`${STAGING_BASE_URL}/api/v2/api-keys`, {
        headers: { Cookie: sessionCookie },
      });

      expect(response.status).toBe(200);
      const result = await response.json();
      expect(result.status).toBe(200);
      expect(Array.isArray(result.data)).toBe(true);
      expect(result.data.length).toBeGreaterThan(0);

      const testKey = result.data.find((k: any) => k.id === apiKeyId);
      expect(testKey).toBeDefined();
      expect(testKey.name).toBe("Test Integration Key");
      expect(testKey.scope).toBe("upload:all");
    });

    it("should delete an API key", async () => {
      // Create a temporary key
      const createResponse = await fetch(
        `${STAGING_BASE_URL}/api/v2/api-keys`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Cookie: sessionCookie,
          },
          body: JSON.stringify({ name: "Temp Key" }),
        },
      );
      const createResult = await createResponse.json();
      const tempKeyId = createResult.data.id;

      // Delete it
      const deleteResponse = await fetch(
        `${STAGING_BASE_URL}/api/v2/api-keys?id=${tempKeyId}`,
        {
          method: "DELETE",
          headers: { Cookie: sessionCookie },
        },
      );

      expect(deleteResponse.status).toBe(200);
      const deleteResult = await deleteResponse.json();
      expect(deleteResult.status).toBe(200);

      // Verify it's gone
      const listResponse = await fetch(`${STAGING_BASE_URL}/api/v2/api-keys`, {
        headers: { Cookie: sessionCookie },
      });
      const listResult = await listResponse.json();
      const deletedKey = listResult.data.find((k: any) => k.id === tempKeyId);
      expect(deletedKey).toBeUndefined();
    });
  });

  describe("Direct File Upload", () => {
    it("should upload a file via multipart", async () => {
      const testFile = new Blob(["test content"], { type: "text/plain" });
      const formData = new FormData();
      formData.append("file", testFile, "test.txt");

      const response = await fetch(
        `${STAGING_BASE_URL}/api/v2/upload/file?folderId=${TEST_FOLDER_ID}`,
        {
          method: "POST",
          headers: { "X-API-Key": apiKey },
          body: formData,
        },
      );

      expect(response.status).toBe(201);
      const result = await response.json();
      expect(result.status).toBe(200);
      expect(result.data).toHaveProperty("files");
      expect(result.data.files.length).toBeGreaterThan(0);
      expect(result.data.files[0]).toHaveProperty("id");
      expect(result.data.files[0].name).toBe("test.txt");
    });

    it("should reject upload without API key", async () => {
      const testFile = new Blob(["test"], { type: "text/plain" });
      const formData = new FormData();
      formData.append("file", testFile, "unauthorized.txt");

      const response = await fetch(
        `${STAGING_BASE_URL}/api/v2/upload/file?folderId=${TEST_FOLDER_ID}`,
        {
          method: "POST",
          body: formData,
        },
      );

      expect(response.status).toBe(401);
      const result = await response.json();
      expect(result.status).toBe(401);
    });

    it("should reject upload with invalid API key", async () => {
      const testFile = new Blob(["test"], { type: "text/plain" });
      const formData = new FormData();
      formData.append("file", testFile, "invalid.txt");

      const response = await fetch(
        `${STAGING_BASE_URL}/api/v2/upload/file?folderId=${TEST_FOLDER_ID}`,
        {
          method: "POST",
          headers: { "X-API-Key": "invalid_key_12345" },
          body: formData,
        },
      );

      expect(response.status).toBe(401);
    });

    it("should reject upload without folderId", async () => {
      const testFile = new Blob(["test"], { type: "text/plain" });
      const formData = new FormData();
      formData.append("file", testFile, "nofolder.txt");

      const response = await fetch(`${STAGING_BASE_URL}/api/v2/upload/file`, {
        method: "POST",
        headers: { "X-API-Key": apiKey },
        body: formData,
      });

      expect(response.status).toBe(400);
      const result = await response.json();
      expect(result.status).toBe(400);
    });
  });

  describe("URL Upload Queue", () => {
    let uploadId: string;

    it("should queue a URL for upload", async () => {
      const response = await fetch(`${STAGING_BASE_URL}/api/v2/upload/url`, {
        method: "POST",
        headers: {
          "X-API-Key": apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          url: "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf",
          fileName: "dummy.pdf",
          folderId: TEST_FOLDER_ID,
        }),
      });

      expect(response.status).toBe(202);
      const result = await response.json();
      expect(result.status).toBe(200);
      expect(result.data).toHaveProperty("uploadId");
      expect(result.data.status).toBe("queued");

      uploadId = result.data.uploadId;
    });

    it("should poll upload progress", async () => {
      const response = await fetch(
        `${STAGING_BASE_URL}/api/v2/upload/progress/${uploadId}`,
        {
          headers: { "X-API-Key": apiKey },
        },
      );

      expect(response.status).toBe(200);
      const result = await response.json();
      expect(result.status).toBe(200);
      expect(result.data).toHaveProperty("state");
      expect(result.data).toHaveProperty("percentage");
      expect(["queued", "uploading", "completed", "error"]).toContain(
        result.data.state,
      );
    });

    it("should reject URL upload without folderId", async () => {
      const response = await fetch(`${STAGING_BASE_URL}/api/v2/upload/url`, {
        method: "POST",
        headers: {
          "X-API-Key": apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          url: "https://example.com/file.pdf",
        }),
      });

      expect(response.status).toBe(400);
    });

    it("should reject invalid URL format", async () => {
      const response = await fetch(`${STAGING_BASE_URL}/api/v2/upload/url`, {
        method: "POST",
        headers: {
          "X-API-Key": apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          url: "not-a-valid-url",
          folderId: TEST_FOLDER_ID,
        }),
      });

      expect(response.status).toBe(400);
    });
  });

  describe("Progress Polling", () => {
    it("should return 404 for non-existent upload ID", async () => {
      const response = await fetch(
        `${STAGING_BASE_URL}/api/v2/upload/progress/nonexistent-id`,
        {
          headers: { "X-API-Key": apiKey },
        },
      );

      expect(response.status).toBe(404);
      const result = await response.json();
      expect(result.status).toBe(404);
    });

    it("should require API key for progress polling", async () => {
      const response = await fetch(
        `${STAGING_BASE_URL}/api/v2/upload/progress/some-id`,
        {
          headers: {},
        },
      );

      expect(response.status).toBe(401);
    });
  });

  describe("Storage Limits", () => {
    it("should enforce storage limits on upload", async () => {
      // This test requires a test user with very low storage limit
      // Skip if not configured
      if (!process.env.TEST_LOW_STORAGE_USER) {
        console.log(
          "Skipping storage limit test (TEST_LOW_STORAGE_USER not set)",
        );
        return;
      }

      // Create oversized file (mock)
      const largeContent = new Array(1024 * 1024 * 100).fill("x").join(""); // 100MB
      const testFile = new Blob([largeContent], {
        type: "application/octet-stream",
      });
      const formData = new FormData();
      formData.append("file", testFile, "large.bin");

      const response = await fetch(
        `${STAGING_BASE_URL}/api/v2/upload/file?folderId=${TEST_FOLDER_ID}`,
        {
          method: "POST",
          headers: { "X-API-Key": apiKey },
          body: formData,
        },
      );

      // Should fail with 400 or 413
      expect([400, 413]).toContain(response.status);
      const result = await response.json();
      expect(result.message?.toLowerCase()).toContain("storage");
    });
  });
});
