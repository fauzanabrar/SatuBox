# M3U8 to MP4 Conversion - Quick Start Guide

## What This Feature Does

Automatically converts M3U8 playlists (HLS video streams) into complete MP4 video files when uploaded via URL.

---

## How to Use

### 1. Upload M3U8 URL via API

```bash
curl -X POST https://api.satubox.com/api/v2/upload/url \
  -H "X-API-Key: your-api-key" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://example.com/video.m3u8",
    "folderId": "your-folder-id"
  }'
```

**Response:**

```json
{
  "status": 202,
  "message": "Upload queued successfully",
  "data": {
    "uploadId": "abc123",
    "status": "queued"
  }
}
```

### 2. Poll Progress

```bash
curl https://api.satubox.com/api/v2/upload/progress/abc123 \
  -H "X-API-Key: your-api-key"
```

**During Conversion:**

```json
{
  "status": 200,
  "data": {
    "uploadId": "abc123",
    "state": "uploading",
    "fileName": "video.mp4 (Converting...)",
    "percentage": 45
  }
}
```

**When Complete:**

```json
{
  "status": 200,
  "data": {
    "uploadId": "abc123",
    "state": "completed",
    "fileName": "video.mp4",
    "fileId": "google-drive-file-id",
    "percentage": 100
  }
}
```

---

## Python Example

```python
import requests
import time

API_KEY = "your-api-key"
BASE_URL = "https://api.satubox.com/api/v2"

# 1. Queue M3U8 upload
response = requests.post(
    f"{BASE_URL}/upload/url",
    headers={"X-API-Key": API_KEY},
    json={
        "url": "https://example.com/stream.m3u8",
        "folderId": "folder-id"
    }
)
upload_id = response.json()["data"]["uploadId"]
print(f"Upload ID: {upload_id}")

# 2. Poll until complete
while True:
    response = requests.get(
        f"{BASE_URL}/upload/progress/{upload_id}",
        headers={"X-API-Key": API_KEY}
    )
    data = response.json()["data"]

    print(f"Status: {data['state']} - {data.get('fileName', '')}")
    print(f"Progress: {data.get('percentage', 0)}%")

    if data["state"] in ["completed", "error"]:
        if data["state"] == "completed":
            print(f"✅ Video uploaded! File ID: {data['fileId']}")
        else:
            print(f"❌ Error: {data.get('error')}")
        break

    time.sleep(5)  # Poll every 5 seconds
```

---

## Node.js Example

```javascript
const fetch = require("node-fetch");

const API_KEY = "your-api-key";
const BASE_URL = "https://api.satubox.com/api/v2";

async function uploadM3U8(url, folderId) {
  // 1. Queue upload
  const response = await fetch(`${BASE_URL}/upload/url`, {
    method: "POST",
    headers: {
      "X-API-Key": API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ url, folderId }),
  });

  const { uploadId } = (await response.json()).data;
  console.log(`Upload ID: ${uploadId}`);

  // 2. Poll progress
  while (true) {
    const progressResponse = await fetch(
      `${BASE_URL}/upload/progress/${uploadId}`,
      { headers: { "X-API-Key": API_KEY } },
    );

    const { data } = await progressResponse.json();
    console.log(
      `${data.state} - ${data.fileName || ""} (${data.percentage || 0}%)`,
    );

    if (data.state === "completed") {
      console.log(`✅ Video uploaded! File ID: ${data.fileId}`);
      return data.fileId;
    }

    if (data.state === "error") {
      throw new Error(data.error);
    }

    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
}

// Usage
uploadM3U8("https://example.com/video.m3u8", "folder-id")
  .then((fileId) => console.log("Success:", fileId))
  .catch((err) => console.error("Error:", err));
```

---

## What Happens Behind the Scenes

1. **Detection**: System checks if URL ends with `.m3u8`
2. **Parsing**: Downloads M3U8 file and extracts segment URLs
3. **Download**: Fetches all video segments (`.ts` files)
4. **Merge**: Uses FFmpeg to concatenate segments into MP4
5. **Upload**: Streams complete video to Google Drive
6. **Cleanup**: Deletes temporary files

---

## Important Notes

✅ **Supported**: VOD (Video on Demand) playlists  
✅ **Supported**: Live stream snapshots (captures current segments)  
✅ **Supported**: Large videos (resumable uploads)  
✅ **Supported**: Relative and absolute segment URLs

❌ **Not Supported**: DRM/encrypted segments  
❌ **Not Supported**: Multi-quality variant selection (uses first variant)  
❌ **Not Supported**: Direct file upload (URL upload only)

---

## Troubleshooting

### Conversion Failed

- **Check M3U8 URL**: Ensure it's publicly accessible
- **Check Segments**: Verify segment URLs are reachable
- **Storage Quota**: Ensure you have enough storage space

### Takes Too Long

- Large playlists with many segments take longer
- Network speed affects download time
- Typical: 5-15 seconds for small videos, 5+ minutes for large ones

### Progress Stuck

- Poll every 2-5 seconds (not faster)
- Check error status in progress response
- Check worker logs on VPS: `journalctl -u satubox-worker -f`

---

## Server Requirements

FFmpeg must be installed on the server running the URL upload worker:

```bash
# Ubuntu/Debian
sudo apt update
sudo apt install ffmpeg

# Verify installation
ffmpeg -version
```

---

## Testing the Feature

### Test with Sample M3U8

Use Apple's sample HLS streams for testing:

```bash
# Sample 1: Apple's test stream
curl -X POST https://api.satubox.com/api/v2/upload/url \
  -H "X-API-Key: $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://devstreaming-cdn.apple.com/videos/streaming/examples/bipbop_4x3/bipbop_4x3_variant.m3u8",
    "folderId": "test-folder"
  }'
```

---

## Performance Tips

1. **Small Videos**: Complete in seconds
2. **Large Videos**: May take several minutes
3. **Network**: Faster source server = faster conversion
4. **Concurrency**: Worker processes one job at a time by default

---

**Ready to Use!** 🚀

For full API documentation, see [API_DOCUMENTATION.md](API_DOCUMENTATION.md)
