# SatuBox Codebase Context for AI Model

## Architecture Overview

### Infrastructure

- **Web App**: Next.js on Vercel (serverless)
- **Background Worker**: Node.js on Ubuntu VPS (systemd service)
- **Database**: Supabase PostgreSQL
- **Queue/Cache**: Redis (Upstash recommended)
- **File Storage**: Google Drive API (OAuth2 or Service Account)
- **Payments**: Midtrans (Sandbox/Production)

### Key Services

- **Google Drive**: File upload/download/management
- **BullMQ**: Job queue for URL uploads (runs on VPS worker)
- **Supabase**: User data, settings, upload progress tracking
- **NextAuth**: Session-based authentication (JWT tokens via cookies)

---

## File Structure

### Core Paths

```
app/api/v2/                    # API routes
  ├── drive/[[...id]]/         # Main file upload/download
  ├── api-keys/                # NEW: API key management
  ├── upload/                  # NEW: API upload endpoints
  │   ├── file/               # Direct file upload
  │   ├── url/                # URL queue upload
  │   └── progress/           # Progress polling
  └── auth/[...nextauth]/      # NextAuth handler

lib/
  ├── gdrive/                  # Google Drive utilities
  │   ├── index.ts            # Main Drive class
  │   └── *Helpers.ts         # Helper functions
  ├── next-auth/              # Authentication
  │   ├── user-session.ts     # Session retrieval
  │   └── auth.ts             # Auth config
  ├── api/                     # API utilities
  │   ├── middleware.ts       # withAuth, withAdminRole
  │   ├── response-helpers.ts # API response formatting
  │   ├── validation.ts       # Input validation
  │   └── types.ts            # API types
  ├── queue/                   # Job queue
  │   ├── redis.ts            # Redis connection
  │   └── url-upload.ts       # BullMQ queue setup
  ├── supabase/               # Database
  │   ├── client.ts           # Supabase client
  │   └── db/                 # Database queries
  ├── rate-limit.ts           # In-memory rate limiting
  └── utils.ts                # General utilities

services/
  ├── driveServices.ts        # Drive operations (list, upload, delete)
  ├── userServices.ts         # User management
  └── restrictServices.ts     # File restrictions

scripts/
  └── url-upload-worker.ts    # BullMQ worker process

types/
  └── api/                    # API type definitions
      ├── auth.ts
      ├── file.ts
      └── ...

supabase_schema.sql          # Database schema
```

---

## Authentication Patterns

### Current: Session-Based Auth (NextAuth)

```typescript
// Get user session
import { getUserSession } from "@/lib/next-auth/user-session";
const user = await getUserSession();
// Returns: { username, email, role, plan_id, ... }

// Session structure
type UserSession = {
  username: string;
  role: "user" | "admin";
  email: string;
  plan_id: string;
  // ... other fields
};
```

### Middleware Patterns

```typescript
import { withAuth, withAdminRole } from "@/lib/api/middleware";

// Require authentication
export const GET = withAuth(async (request, context) => {
  const user = context.session;
  // user is guaranteed to exist
});

// Require admin role
export const DELETE = withAdminRole(async (request, context) => {
  // Only admins can access
});
```

### NEW: API Key Authentication (To Implement)

```typescript
// API key validation via Bearer token or X-API-Key header
// withApiKey() middleware will:
// 1. Extract token from Authorization: Bearer <token> or X-API-Key: <token>
// 2. Hash and look up in api_keys table
// 3. Resolve to user context (username, role)
// 4. Add to context.session like normal auth
```

---

## File Upload System

### Frontend Flow (Existing)

```
User selects file → Busboy multipart upload → POST /api/v2/drive/[[...id]]
→ streamUploadFiles() → driveServices.addFile() → Google Drive
→ Storage quota updated → Response with file ID
```

### Resumable Upload Flow (Existing)

```
1. Frontend: POST /api/v2/drive/[[...id]] with resumable=true
2. Backend: createResumableSession() → Returns Google Drive resumable URL
3. Frontend: PUT chunks to Google Drive resumable URL
4. Backend: Tracks completion → Updates storage quota
```

### URL Upload Flow (Existing - Worker)

```
User provides URL → API queues job → BullMQ worker processes:
  1. Fetch file from URL
  2. Extract filename from headers
  3. Validate storage limits
  4. Stream to Google Drive
  5. Update upload_progress table with status
  6. Increment user storage_used_bytes
```

### Upload Response Format

```typescript
interface ApiResponse {
  status: number;
  message: string;
  data?: {
    id?: string; // File ID
    size: number; // File size
    resumableUrl?: string; // For resumable uploads
  };
  error?: string;
}
```

---

## Google Drive Integration

### Main Drive Class

```typescript
class GoogleDrive {
  // Authentication (auto-switches between OAuth2 and Service Account)
  private getAuthClient(): OAuth2Client | JWT;

  // File operations
  async uploadFile(fileMetadata, mediaContent): Promise<FileResponse>;
  async createResumableSession(name, mimeType, size, folderId): Promise<string>;
  async listFiles(folderId): Promise<File[]>;
  async deleteFileOrFolder(fileId): Promise<boolean>;
  async getFile(fileId): Promise<File>;
}
```

### Storage Structure

```
Google Drive Root (SHARED_FOLDER_ID_DRIVE)
├── user-{username}/           # User's private folder
│   ├── files...
│   └── subfolders/
└── shared-folders/            # Shared with other users
    └── {folder_id}/
```

### Upload Function (Core Logic)

```typescript
// From app/api/v2/drive/[[...id]]/route.ts
async function streamUploadFiles(request, targetFolderId, uploadedIds) {
  // Parse multipart with Busboy
  const busboy = Busboy({ headers: { "content-type": contentType } });

  busboy.on("file", (fieldname, file, info) => {
    const { counter, getBytes } = createByteCounter();
    file.pipe(counter);

    // Upload to Drive with stream
    const result = await driveServices.addFile(
      {
        name: filename,
        mimeType: info.mimeType,
        content: counter, // Stream piped through byte counter
      },
      targetFolderId,
    );

    return { id: result.id, size: getBytes() };
  });
}
```

### Resumable Upload Function (Core Logic)

```typescript
// From app/api/v2/drive/[[...id]]/route.ts
async function handleResumableSession(request, targetFolderId) {
  const uploadId = randomUUID();

  // Create Google Drive resumable session
  const uploadUrl = await createResumableSession(
    fileName,
    mimeType,
    totalBytes,
    folderId,
  );

  // Store session metadata locally (TTL: 6 hours)
  resumableUploads.set(uploadId, {
    uploadUrl,
    targetFolderId,
    mimeType,
    fileName,
    totalBytes,
    createdAt: Date.now(),
  });

  return { uploadId, uploadUrl };
}
```

---

## Queue System (BullMQ + Redis)

### Setup

```typescript
// lib/queue/url-upload.ts
export const getUrlUploadQueue = () => {
  return new Queue("url-upload", {
    connection: getRedisConnectionOptions(),
  });
};

export type UrlUploadJobData = {
  url: string;
  fileName?: string;
  targetFolderId: string;
  uploaderUsername: string; // Who initiated
  storageOwnerUsername: string; // Whose quota to use
};
```

### Worker Process (VPS)

```typescript
// scripts/url-upload-worker.ts
const worker = new Worker(
  "url-upload",
  async (job: Job) => {
    // 1. Fetch file from URL
    const response = await fetch(job.data.url);
    const fileName = extractFilename(response.headers);
    const totalBytes = parseContentLength(response.headers);

    // 2. Validate storage limits
    const user = await userServices.getUser(job.data.storageOwnerUsername);
    if (user.storage_used + totalBytes > user.storage_limit) {
      throw new Error("Storage limit exceeded");
    }

    // 3. Stream to Google Drive
    const uploaded = await driveServices.addFile(
      {
        name: fileName,
        mimeType: getMimeType(fileName),
        content: response.body,
      },
      job.data.targetFolderId,
    );

    // 4. Update progress
    await updateUploadProgress(job.id, {
      state: "completed",
      file_id: uploaded.id,
      uploaded_bytes: totalBytes,
    });

    // 5. Increment storage
    await userServices.incrementStorageUsed(
      job.data.storageOwnerUsername,
      totalBytes,
    );

    return { fileId: uploaded.id };
  },
  { connection },
);
```

### Progress Tracking

```typescript
// Stored in Supabase upload_progress table
interface UploadProgress {
  upload_id: string; // Job ID
  state: "queued" | "uploading" | "completed" | "error";
  uploaded_bytes: number;
  total_bytes: number;
  file_name: string;
  file_id?: string; // Set on completion
  error?: string; // Set on failure
  created_at: timestamp;
  updated_at: timestamp;
}
```

---

## Database Schema (Relevant Tables)

### users

```sql
id, username (unique), email, role, plan_id,
storage_limit_bytes, storage_used_bytes,
root_folder_id, shared_root_folder_ids (array),
shared_with_usernames (array),
created_at, updated_at
```

### upload_progress

```sql
upload_id (PK), state, uploaded_bytes, total_bytes,
file_name, file_id, error, created_at, updated_at
-- Cleanup: Records older than 24 hours removed
```

### restrictions

```sql
file_id, user_id, is_restricted (bool),
restriction_type, ...
```

### system_settings

```sql
key, value -- Can store Google OAuth config
```

---

## API Conventions

### Response Format

```typescript
// Success
{
  "status": 200,
  "message": "success",
  "data": { /* response payload */ }
}

// Error
{
  "status": 400,
  "message": "error",
  "error": "Human-readable error message"
}
```

### Response Helpers

```typescript
import {
  successResponse, // 200 OK
  errorResponse, // 500 error
  badRequestResponse, // 400 bad request
  unauthorizedResponse, // 401 unauthorized
  notFoundResponse, // 404 not found
} from "@/lib/api/response-helpers";

// Usage
return successResponse(data, "File uploaded", 201);
return badRequestResponse("Invalid file size");
```

### Validation Pattern

```typescript
import {
  validateRequired,
  validateEmail,
  validateNumberRange,
} from "@/lib/api/validation";

// Validate before processing
if (!validateRequired(fileName)) {
  return badRequestResponse("File name required");
}

if (!validateNumberRange(fileSize, 0, MAX_FILE_SIZE)) {
  return badRequestResponse("File too large");
}
```

### Error Handling Pattern

```typescript
import { errorResponse } from "@/lib/api/response-helpers";

try {
  // Process request
} catch (error) {
  return errorResponse(error, 500, "Failed to upload");
}
```

---

## Rate Limiting

### Current Implementation

```typescript
import { rateLimit } from "@/lib/rate-limit";

// In-memory rate limiter
const result = rateLimit("user-123", {
  windowMs: 60000, // 60 seconds
  max: 100, // 100 requests max
});

if (!result.allowed) {
  return NextResponse.json(
    { error: "Too many requests" },
    {
      status: 429,
      headers: {
        "Retry-After": Math.ceil((result.resetAt - Date.now()) / 1000),
      },
    },
  );
}
```

### Applied To

- All `/api/*` routes (60s window, 300 max)
- Upload routes are exempt (not rate limited)

### For API Keys (To Implement)

- Use `withApiKey()` to resolve user
- Apply per-key limits based on plan
- Key format: `api-key-${key_hash}-${username}`

---

## Storage Validation

### Key Functions (services/driveServices.ts)

```typescript
// Check if user can upload
async function validateStorageBeforeUpload(username: string, fileSize: number) {
  const user = await userServices.getUser(username);
  const available = user.storage_limit_bytes - user.storage_used_bytes;

  if (fileSize > available) {
    throw new Error("Storage limit exceeded");
  }

  if (user.plan_id !== "pro") {
    // Check plan limits
  }
}

// Increment storage after upload
async function incrementStorageUsed(username: string, bytes: number) {
  const user = await userServices.getUser(username);
  await db.users.update(user.id, {
    storage_used_bytes: user.storage_used_bytes + bytes,
  });
}
```

---

## Key Dependencies

### Production Dependencies

```json
{
  "next": "15.x",
  "next-auth": "^5.x",
  "supabase": "^1.x",
  "bullmq": "^5.x",
  "redis": "^4.x",
  "google-auth-library": "^9.x",
  "googleapis": "^140.x",
  "busboy": "^1.x"
}
```

### Important Notes

- `busboy`: Parse multipart form data for file uploads
- `bullmq`: Queue for background jobs
- `googleapis`: Google Drive API client

---

## Code Examples: Critical Paths

### Example 1: Direct File Upload (Existing)

```typescript
// POST /api/v2/drive/[[...id]]
export async function POST(request, context) {
  const session = await getUserSession();
  if (!session) return unauthorizedResponse();

  const targetFolderId = context.params.id?.[0];

  // Multipart upload
  const uploadedIds = [];
  const results = await streamUploadFiles(request, targetFolderId, uploadedIds);

  // Update storage
  for (const result of results) {
    await userServices.incrementStorageUsed(session.username, result.size);
  }

  return successResponse(results, "Files uploaded");
}
```

### Example 2: URL Upload Queue (Existing - To Extend)

```typescript
// POST /api/v2/drive/[[...id]]?type=url
export async function POST(request, context) {
  const session = await getUserSession();
  const { url, fileName } = await request.json();

  // Queue job
  const uploadId = randomUUID();
  const queue = getUrlUploadQueue();
  await queue.add(
    "url-upload",
    {
      url,
      fileName,
      targetFolderId: context.params.id?.[0],
      uploaderUsername: session.username,
      storageOwnerUsername: session.username,
    },
    { jobId: uploadId },
  );

  // Create progress record
  await createUploadProgress(uploadId, "queued");

  return successResponse({ uploadId }, "Upload queued");
}
```

### Example 3: API Key Middleware (To Create)

```typescript
// withApiKey middleware
export async function withApiKey(handler) {
  return async (request, context = {}) => {
    // Extract token
    const authHeader = request.headers.get("authorization") || "";
    const token =
      authHeader.replace("Bearer ", "") || request.headers.get("x-api-key");

    if (!token) return unauthorizedResponse();

    // Hash token
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");

    // Look up in database
    const apiKey = await db.api_keys.findUnique({
      where: { key_hash: tokenHash },
    });

    if (!apiKey || apiKey.revoked_at) {
      return unauthorizedResponse();
    }

    // Get user session from username
    const user = await userServices.getUser(apiKey.user_id);
    context.session = {
      username: user.username,
      role: user.role,
      email: user.email,
      ...user,
    };

    return handler(request, context);
  };
}
```

---

## Environment Variables

### Required for Web App

```bash
# Supabase
NEXT_PUBLIC_SUPABASE_URL=https://xyz.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...

# Google Drive
GOOGLE_OAUTH_CLIENT_ID=...
GOOGLE_OAUTH_CLIENT_SECRET=...
GOOGLE_OAUTH_REFRESH_TOKEN=...
SHARED_FOLDER_ID_DRIVE=...

# Redis
REDIS_URL=rediss://...

# Payments
MIDTRANS_SERVER_KEY=...
MIDTRANS_CLIENT_KEY=...
MIDTRANS_ENV=production|sandbox

# Base URL
BASE_URL=https://yourdomain.com
```

### For VPS Worker

```bash
# Same as above, plus:
NODE_ENV=production
```

---

## Environment Detection (To Implement)

```typescript
// lib/config/environment.ts
export const getEnvironment = (): "development" | "staging" | "production" => {
  if (process.env.VERCEL_ENV) return process.env.VERCEL_ENV as any;
  if (process.env.APP_ENV) return process.env.APP_ENV as any;
  return "development";
};

// Use in services
const env = getEnvironment();
const redisUrl =
  process.env[`REDIS_URL_${env.toUpperCase()}`] || process.env.REDIS_URL;
```

---

## Next Steps for API Uploader

1. **API Key Infrastructure**: Create `api_keys` table, `withApiKey()` middleware
2. **Upload Endpoints**: Implement `/api/v2/upload/file`, `/api/v2/upload/url`, `/api/v2/upload/progress/[id]`
3. **Queue Integration**: Extend URL upload queue for API uploads
4. **UI Dashboard**: Add API key management page
5. **Tests**: Write integration tests for API flows
6. **Documentation**: Create API reference and code examples
