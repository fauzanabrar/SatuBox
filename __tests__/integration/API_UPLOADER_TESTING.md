# API Uploader - Integration Testing Guide

## Overview

Integration tests for the API Uploader feature validate the complete workflow from API key generation to file uploads and progress tracking. These tests are designed to run against a staging environment.

## Prerequisites

### 1. Staging Environment Setup

- Staging Next.js app deployed and running
- Staging Supabase with `api_keys` and `upload_progress` tables
- Staging Redis for BullMQ queue
- Staging Google Drive service account or OAuth credentials
- BullMQ worker running on VPS

### 2. Test User Account

Create a test user in staging Supabase:

```sql
INSERT INTO users (username, email, password, name, role, storage_limit_bytes, storage_used_bytes)
VALUES (
  'testuser',
  'test@example.com',
  -- Use bcrypt hash of 'testpass'
  '$2a$10$abcdefghijklmnopqrstuvwxyz',
  'Test User',
  'user',
  10737418240,  -- 10GB limit
  0
);
```

### 3. Environment Variables

Create `.env.test` or export these before running tests:

```bash
# Staging base URL
STAGING_BASE_URL=https://staging.yourdomain.com

# Test credentials
TEST_USERNAME=testuser
TEST_PASSWORD=testpass

# Test Google Drive folder ID
TEST_FOLDER_ID=your-test-folder-id

# Optional: Low storage user for limit tests
TEST_LOW_STORAGE_USER=lowstorageuser
TEST_LOW_STORAGE_PASSWORD=testpass
```

## Running Tests

### Run All Integration Tests

```bash
pnpm test __tests__/integration/api-uploader.test.ts
```

### Run with Coverage

```bash
pnpm test --coverage __tests__/integration/api-uploader.test.ts
```

### Run in Watch Mode (Development)

```bash
pnpm test --watch __tests__/integration/api-uploader.test.ts
```

### Run Specific Test Suite

```bash
# API Key Management only
pnpm test __tests__/integration/api-uploader.test.ts -t "API Key Management"

# Direct File Upload only
pnpm test __tests__/integration/api-uploader.test.ts -t "Direct File Upload"

# URL Upload Queue only
pnpm test __tests__/integration/api-uploader.test.ts -t "URL Upload Queue"
```

## Test Coverage

### 1. API Key Management

- ✅ Create new API key
- ✅ List API keys
- ✅ Delete API key
- ✅ Verify key properties (name, scope, timestamps)

### 2. Direct File Upload

- ✅ Upload file via multipart
- ✅ Reject upload without API key
- ✅ Reject upload with invalid API key
- ✅ Reject upload without folderId
- ✅ Verify file metadata in response

### 3. URL Upload Queue

- ✅ Queue URL for background upload
- ✅ Reject URL upload without folderId
- ✅ Reject invalid URL format
- ✅ Verify uploadId returned

### 4. Progress Polling

- ✅ Poll upload progress by ID
- ✅ Return 404 for non-existent upload
- ✅ Require API key for polling
- ✅ Verify state transitions (queued → uploading → completed)

### 5. Storage Limits

- ✅ Enforce storage limits on upload
- ✅ Verify quota exceeded error
- ✅ Test cleanup on failed upload

## Expected Results

### Success Criteria

All tests should pass in staging environment:

```
PASS  __tests__/integration/api-uploader.test.ts
  API Uploader Integration Tests
    API Key Management
      ✓ should create a new API key (250ms)
      ✓ should list API keys (180ms)
      ✓ should delete an API key (220ms)
    Direct File Upload
      ✓ should upload a file via multipart (450ms)
      ✓ should reject upload without API key (120ms)
      ✓ should reject upload with invalid API key (130ms)
      ✓ should reject upload without folderId (110ms)
    URL Upload Queue
      ✓ should queue a URL for upload (280ms)
      ✓ should poll upload progress (150ms)
      ✓ should reject URL upload without folderId (100ms)
      ✓ should reject invalid URL format (95ms)
    Progress Polling
      ✓ should return 404 for non-existent upload ID (120ms)
      ✓ should require API key for progress polling (100ms)
    Storage Limits
      ✓ should enforce storage limits on upload (350ms)

Test Suites: 1 passed, 1 total
Tests:       14 passed, 14 total
Snapshots:   0 total
Time:        3.245 s
```

### Failure Investigation

If tests fail:

1. Check staging environment is running
2. Verify test user exists in Supabase
3. Confirm `api_keys` table is created
4. Check Redis connection
5. Verify Google Drive credentials
6. Review BullMQ worker logs
7. Check application logs for errors

## Continuous Integration

### GitHub Actions Integration

Add to `.github/workflows/ci.yml`:

```yaml
integration-tests:
  runs-on: ubuntu-latest
  needs: build
  if: github.ref == 'refs/heads/staging' || github.base_ref == 'staging'
  steps:
    - uses: actions/checkout@v4
    - uses: actions/setup-node@v4
      with:
        node-version: 20.x
    - uses: pnpm/action-setup@v2
      with:
        version: 10
    - run: pnpm install --frozen-lockfile
    - run: pnpm test __tests__/integration/api-uploader.test.ts
      env:
        STAGING_BASE_URL: ${{ secrets.STAGING_BASE_URL }}
        TEST_USERNAME: ${{ secrets.TEST_USERNAME }}
        TEST_PASSWORD: ${{ secrets.TEST_PASSWORD }}
        TEST_FOLDER_ID: ${{ secrets.TEST_FOLDER_ID }}
```

### Pre-Merge Checklist

Before merging `feature/api-uploader` → `main`:

- [ ] All unit tests pass locally
- [ ] All integration tests pass in staging
- [ ] Manual smoke test completed
- [ ] API documentation reviewed
- [ ] Database migrations applied to staging
- [ ] BullMQ worker deployed to staging VPS
- [ ] No errors in staging logs
- [ ] Performance acceptable (< 500ms response time)

## Debugging Tips

### Enable Verbose Logging

```bash
DEBUG=* pnpm test __tests__/integration/api-uploader.test.ts
```

### Inspect API Responses

Add console logging in tests:

```typescript
const result = await response.json();
console.log("Response:", JSON.stringify(result, null, 2));
```

### Check Supabase Logs

```sql
-- API key lookups
SELECT * FROM api_keys ORDER BY created_at DESC LIMIT 10;

-- Upload progress
SELECT * FROM upload_progress ORDER BY created_at DESC LIMIT 10;
```

### Monitor BullMQ Queue

```bash
# On VPS
docker exec redis redis-cli
> KEYS bullmq:*
> LLEN bullmq:url-upload:wait
```

## Troubleshooting

### Test Fails: "Failed to authenticate"

- Verify test user exists in staging Supabase
- Check password hash is correct
- Confirm NextAuth callback URL is accessible

### Test Fails: "Could not find table 'api_keys'"

- Run database migration in staging Supabase:
  ```sql
  -- From supabase_schema.sql
  CREATE TABLE IF NOT EXISTS api_keys (...);
  ```

### Test Fails: "Upload not found"

- Verify BullMQ worker is running
- Check Redis connection
- Confirm upload_progress table exists

### Test Fails: "Storage limit exceeded"

- Adjust test user's storage_limit_bytes
- Or reduce test file size

## Next Steps

After integration tests pass:

1. Run manual smoke test in staging UI
2. Review staging logs for any warnings
3. Update production deployment plan
4. Create PR for code review
5. Schedule production deployment
