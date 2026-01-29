# Hidden Files Feature (Soft Delete)

## Overview

This feature implements a "soft delete" mechanism for files that cannot be deleted from Google Drive due to permission restrictions.

## Problem

Some files in Google Drive cannot be deleted because:

- They were created with different Google account credentials
- The service account/OAuth token doesn't have write permissions
- Permission settings were changed after file creation
- Files are in shared drives with restricted permissions

## Solution

When a file cannot be deleted from Google Drive due to permissions:

1. The system marks the file as "hidden" for that specific user
2. The file is removed from the user's file list view
3. The file remains in Google Drive but is invisible to that user
4. A success message is shown to the user
5. The file list automatically refreshes to show updated state

## Database Schema

```sql
CREATE TABLE hidden_files (
  file_id VARCHAR(255) NOT NULL,
  username VARCHAR(255) NOT NULL,
  hidden_at TIMESTAMPTZ DEFAULT NOW(),
  reason TEXT,
  PRIMARY KEY (file_id, username)
);
```

## How It Works

### Delete Flow

1. User clicks delete on a file
2. System attempts to delete from Google Drive (3 strategies):
   - Direct delete
   - Move to trash
   - Remove from parent folder
3. If all strategies fail due to permissions:
   - File is marked as hidden in database
   - User sees success message
   - File disappears from their view
4. On next list request, hidden files are filtered out

### Key Functions

**lib/supabase/db/hidden-files.ts**

- `hideFile(fileId, username, reason)` - Marks file as hidden
- `unhideFile(fileId, username)` - Un-hides a file
- `getHiddenFilesByUsername(username)` - Gets all hidden file IDs
- `isFileHidden(fileId, username)` - Checks if file is hidden

**services/driveServices.ts**

- `list()` - Now filters out hidden files for each user
- `deleteFile()` - Implements soft-delete fallback on permission errors

## Benefits

1. **Better UX**: Users can "delete" files even when Drive permissions prevent it
2. **No errors**: Permission errors are handled gracefully
3. **Per-user**: Different users can hide different files
4. **Reversible**: Admin can unhide files if needed
5. **Clean interface**: Users see only files they can actually access

## Future Enhancements

- Admin panel to view/manage hidden files
- Bulk unhide functionality
- Cleanup job to permanently delete old hidden files
- Show hidden files count in admin dashboard
