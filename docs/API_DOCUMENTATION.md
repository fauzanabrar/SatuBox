# SatuBox API Uploader Documentation

## Overview

Upload files to SatuBox programmatically using the API. Two methods available:

1. **Direct Upload** - Upload files immediately (synchronous)
2. **URL Upload** - Queue a file from URL (asynchronous with progress polling)

### Special Features

- **M3U8 Auto-Conversion**: When uploading M3U8 playlist files (.m3u8) via URL upload, the system automatically detects the playlist, downloads all video segments, merges them into a single MP4 video file, and uploads the complete video to your storage. No manual conversion needed!

---

## Authentication

All API endpoints require an API key. Generate one from your account dashboard.

### Methods

#### 1. Bearer Token

```bash
curl -H "Authorization: Bearer your-api-key" https://api.satubox.com/api/v2/upload/file
```

#### 2. X-API-Key Header

```bash
curl -H "X-API-Key: your-api-key" https://api.satubox.com/api/v2/upload/file
```

---

## API Key Management

### Generate API Key

```bash
POST /api/v2/api-keys
Content-Type: application/json

{
  "name": "My App",
  "description": "Optional description"
}

Response (201):
{
  "status": 201,
  "message": "API key created successfully",
  "data": {
    "id": "uuid",
    "key": "your-secret-key-save-this",
    "name": "My App"
  }
}
```

### List API Keys

```bash
GET /api/v2/api-keys

Response (200):
{
  "status": 200,
  "message": "API keys retrieved successfully",
  "data": [
    {
      "id": "uuid",
      "name": "My App",
      "scope": "upload:all",
      "created_at": "2026-01-27T...",
      "last_used_at": "2026-01-27T...",
      "revoked_at": null
    }
  ]
}
```

### Revoke API Key

```bash
DELETE /api/v2/api-keys?id=key-id

Response (200):
{
  "status": 200,
  "message": "API key deleted successfully"
}
```

---

## Direct File Upload

Upload a file immediately and get file ID.

### Endpoint

```
POST /api/v2/upload/file?folderId=FOLDER_ID
Content-Type: multipart/form-data
```

### Parameters

| Parameter   | Type    | Required | Description                                         |
| ----------- | ------- | -------- | --------------------------------------------------- |
| `folderId`  | string  | Yes      | Target Google Drive folder ID                       |
| `resumable` | boolean | No       | If true, returns resumable session (default: false) |

### Request (Multipart)

```bash
curl -X POST https://api.satubox.com/api/v2/upload/file?folderId=123abc \
  -H "X-API-Key: your-api-key" \
  -F "file=@/path/to/file.pdf"
```

### Response (201)

```json
{
  "status": 201,
  "message": "Upload successful",
  "data": {
    "files": [
      {
        "id": "google-drive-file-id",
        "size": 1024000,
        "name": "file.pdf"
      }
    ],
    "count": 1
  }
}
```

### Multiple Files

```bash
curl -X POST https://api.satubox.com/api/v2/upload/file?folderId=123abc \
  -H "X-API-Key: your-api-key" \
  -F "file=@file1.pdf" \
  -F "file=@file2.pdf" \
  -F "file=@file3.pdf"
```

---

## Resumable Upload (Large Files)

For large files (>100MB), use resumable upload to handle network interruptions.

### Step 1: Start Resumable Session

```bash
POST /api/v2/upload/file?folderId=123abc&resumable=true
Content-Type: application/json

{
  "fileName": "large-file.zip",
  "mimeType": "application/zip",
  "totalBytes": 5368709120
}

Response (201):
{
  "status": 201,
  "message": "Upload successful",
  "data": {
    "uploadUrl": "https://www.googleapis.com/upload/...",
    "uploadId": "session-uuid"
  }
}
```

### Step 2: Upload Chunks

```bash
# Upload first chunk (100MB)
curl -X PUT https://www.googleapis.com/upload/... \
  -H "Content-Type: application/zip" \
  -H "Content-Length: 104857600" \
  -H "Content-Range: bytes 0-104857599/5368709120" \
  --data-binary @large-file.zip[0:104857600]

# Response: 308 Resume Incomplete
# Location: <updated uploadUrl>

# Upload next chunk
curl -X PUT <updated-uploadUrl> \
  -H "Content-Type: application/zip" \
  -H "Content-Length: 104857600" \
  -H "Content-Range: bytes 104857600-209715199/5368709120" \
  --data-binary @large-file.zip[104857600:209715199]

# Continue until final chunk
# Response: 200 OK (upload complete)
```

---

## URL Upload (Asynchronous)

Queue a file from URL for background processing.

### Endpoint

```
POST /api/v2/upload/url
Content-Type: application/json
```

### Request

```bash
curl -X POST https://api.satubox.com/api/v2/upload/url \
  -H "X-API-Key: your-api-key" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://example.com/file.pdf",
    "fileName": "optional-name.pdf",
    "folderId": "123abc"
  }'
```

### Parameters

| Parameter  | Type   | Required | Description                                     |
| ---------- | ------ | -------- | ----------------------------------------------- |
| `url`      | string | Yes      | Direct download URL of file                     |
| `fileName` | string | No       | Custom filename (extracted from URL if omitted) |
| `folderId` | string | Yes      | Target folder ID                                |

### Response (202 Accepted)

```json
{
  "status": 202,
  "message": "Upload queued successfully",
  "data": {
    "uploadId": "job-uuid",
    "url": "https://example.com/file.pdf",
    "status": "queued"
  }
}
```

---

## M3U8 Video Conversion

When you upload an M3U8 playlist file via URL upload, SatuBox automatically converts it to a complete MP4 video.

### How It Works

1. **Detection**: System detects `.m3u8` file extension or `application/vnd.apple.mpegurl` MIME type
2. **Parsing**: Parses the M3U8 playlist to extract all video segment URLs
3. **Download**: Downloads all video segments from the source
4. **Merging**: Uses FFmpeg to merge segments into a single MP4 file (no re-encoding for speed)
5. **Upload**: Uploads the complete MP4 video to your Google Drive storage
6. **Naming**: Automatically renames file from `.m3u8` to `.mp4`

### Example

```bash
# Upload M3U8 playlist - it will be converted to MP4 automatically
curl -X POST https://api.satubox.com/api/v2/upload/url \
  -H "X-API-Key: your-api-key" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://example.com/stream/playlist.m3u8",
    "fileName": "my-video.m3u8",
    "folderId": "123abc"
  }'

# Response: Upload queued
{
  "status": 202,
  "message": "Upload queued successfully",
  "data": {
    "uploadId": "job-uuid",
    "url": "https://example.com/stream/playlist.m3u8",
    "status": "queued"
  }
}

# Poll progress - you'll see "Converting..." status
{
  "status": 200,
  "data": {
    "uploadId": "job-uuid",
    "state": "uploading",
    "fileName": "my-video.mp4 (Converting...)",
    "percentage": 45
  }
}

# Final result - complete MP4 video uploaded
{
  "status": 200,
  "data": {
    "uploadId": "job-uuid",
    "state": "completed",
    "fileName": "my-video.mp4",
    "fileId": "google-drive-file-id",
    "percentage": 100
  }
}
```

### Notes

- M3U8 conversion only works with **URL uploads**, not direct file uploads
- The system handles both VOD (Video on Demand) and live stream playlists
- If parsing fails, the original M3U8 file is uploaded as-is (fallback)
- Large videos are supported thanks to Google Drive's resumable upload
- Storage quota is checked before and after upload to prevent overages

---

## Progress Polling

Check upload progress for URL uploads.

### Endpoint

```
GET /api/v2/upload/progress/UPLOAD_ID
```

### Request

```bash
curl https://api.satubox.com/api/v2/upload/progress/job-uuid \
  -H "X-API-Key: your-api-key"
```

### Response (200)

```json
{
  "status": 200,
  "message": "Progress retrieved successfully",
  "data": {
    "uploadId": "job-uuid",
    "state": "uploading",
    "fileName": "file.pdf",
    "fileId": "drive-file-id",
    "uploadedBytes": 5242880,
    "totalBytes": 10485760,
    "percentage": 50,
    "error": null,
    "createdAt": "2026-01-27T10:30:00Z",
    "updatedAt": "2026-01-27T10:35:00Z"
  }
}
```

### States

| State       | Meaning             |
| ----------- | ------------------- |
| `queued`    | Waiting to process  |
| `uploading` | Currently uploading |
| `completed` | Upload finished     |
| `error`     | Upload failed       |

---

## Code Examples

### Python

```python
import requests
import time

API_KEY = "your-api-key"
BASE_URL = "https://api.satubox.com/api/v2"

# Generate API key (one time)
response = requests.post(
    f"{BASE_URL}/api-keys",
    headers={"X-API-Key": API_KEY},
    json={"name": "My App"}
)
api_key = response.json()["data"]["key"]

# Upload file
with open("file.pdf", "rb") as f:
    files = {"file": f}
    response = requests.post(
        f"{BASE_URL}/upload/file?folderId=123abc",
        headers={"X-API-Key": api_key},
        files=files
    )
    file_id = response.json()["data"]["files"][0]["id"]

# URL upload
response = requests.post(
    f"{BASE_URL}/upload/url",
    headers={"X-API-Key": api_key},
    json={
        "url": "https://example.com/file.pdf",
        "folderId": "123abc"
    }
)
upload_id = response.json()["data"]["uploadId"]

# Poll progress
while True:
    response = requests.get(
        f"{BASE_URL}/upload/progress/{upload_id}",
        headers={"X-API-Key": api_key}
    )
    progress = response.json()["data"]
    print(f"Progress: {progress['percentage']}%")

    if progress["state"] in ["completed", "error"]:
        break

    time.sleep(2)
```

### Node.js

```javascript
const fetch = require("node-fetch");

const API_KEY = "your-api-key";
const BASE_URL = "https://api.satubox.com/api/v2";

// Generate API key (one time)
const keyResponse = await fetch(`${BASE_URL}/api-keys`, {
  method: "POST",
  headers: {
    "X-API-Key": API_KEY,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ name: "My App" }),
});
const apiKey = (await keyResponse.json()).data.key;

// Upload file
const FormData = require("form-data");
const fs = require("fs");

const form = new FormData();
form.append("file", fs.createReadStream("file.pdf"));

const uploadResponse = await fetch(`${BASE_URL}/upload/file?folderId=123abc`, {
  method: "POST",
  headers: { "X-API-Key": apiKey },
  body: form,
});
const fileId = (await uploadResponse.json()).data.files[0].id;

// URL upload
const urlResponse = await fetch(`${BASE_URL}/upload/url`, {
  method: "POST",
  headers: {
    "X-API-Key": apiKey,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    url: "https://example.com/file.pdf",
    folderId: "123abc",
  }),
});
const uploadId = (await urlResponse.json()).data.uploadId;

// Poll progress
let completed = false;
while (!completed) {
  const progressResponse = await fetch(
    `${BASE_URL}/upload/progress/${uploadId}`,
    { headers: { "X-API-Key": apiKey } },
  );
  const progress = (await progressResponse.json()).data;
  console.log(`Progress: ${progress.percentage}%`);

  if (["completed", "error"].includes(progress.state)) {
    completed = true;
  }

  await new Promise((resolve) => setTimeout(resolve, 2000));
}
```

### cURL

```bash
# Setup
API_KEY="your-api-key"
BASE_URL="https://api.satubox.com/api/v2"
FOLDER_ID="123abc"

# Generate key (one time)
API_KEY=$(curl -s -X POST $BASE_URL/api-keys \
  -H "X-API-Key: $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"name": "CLI"}' | jq -r '.data.key')

echo "API Key: $API_KEY"

# Upload file
curl -X POST "$BASE_URL/upload/file?folderId=$FOLDER_ID" \
  -H "X-API-Key: $API_KEY" \
  -F "file=@file.pdf"

# Queue URL upload
UPLOAD_ID=$(curl -s -X POST $BASE_URL/upload/url \
  -H "X-API-Key: $API_KEY" \
  -H "Content-Type: application/json" \
  -d "{
    \"url\": \"https://example.com/file.pdf\",
    \"folderId\": \"$FOLDER_ID\"
  }" | jq -r '.data.uploadId')

echo "Upload ID: $UPLOAD_ID"

# Poll progress
for i in {1..60}; do
  curl -s "$BASE_URL/upload/progress/$UPLOAD_ID" \
    -H "X-API-Key: $API_KEY" | jq '.data | {state, percentage}'

  sleep 2
done
```

---

## Error Handling

### Common Errors

#### 401 Unauthorized

```json
{
  "status": 401,
  "message": "Unauthorized",
  "error": "Invalid API key"
}
```

**Solution**: Check API key is correct and not revoked

#### 400 Bad Request

```json
{
  "status": 400,
  "message": "Upload failed",
  "error": "Storage limit exceeded"
}
```

**Solution**: Check storage quota, increase plan if needed

#### 404 Not Found

```json
{
  "status": 404,
  "message": "Not Found",
  "error": "Upload not found"
}
```

**Solution**: Check upload ID is correct, wait if recently queued

---

## Rate Limits

- **Direct Upload**: No limit (streaming)
- **URL Upload**: 10 concurrent jobs per account
- **API Requests**: 300 per minute

---

## Best Practices

1. **Store API keys securely** - Use environment variables, not in code
2. **Generate separate keys** - One per application/environment
3. **Revoke unused keys** - Regularly audit and revoke old keys
4. **Poll progress slowly** - Don't poll faster than every 2 seconds
5. **Validate URLs** - Check file exists before uploading
6. **Handle errors gracefully** - Implement retry logic with backoff
7. **Use appropriate folder** - Organize files in folders by type/project
