import { FileDrive, ParentsFolder } from "@/types/api/file";
import gdrive from "@/lib/gdrive";
import restrictServices from "./restrictServices";
import { Readable } from "node:stream";
import { resolveDriveFileType } from "@/lib/constants/drive";
import { hideFile, getHiddenFilesByUsername } from "@/lib/supabase/db/hidden-files";

type UserContext = {
  username: string;
  role: string;
};

const sortDriveItems = (items: FileDrive[]) => {
  return [...items].sort((a, b) => {
    const aIsFolder = a.fileType === "folder";
    const bIsFolder = b.fileType === "folder";

    if (aIsFolder !== bIsFolder) {
      return aIsFolder ? -1 : 1;
    }

    const aName = a.name?.toLowerCase() ?? "";
    const bName = b.name?.toLowerCase() ?? "";
    if (aName === bName) return 0;
    return aName < bName ? -1 : 1;
  });
};

async function list(
  user: UserContext,
  folderId?: string,
): Promise<FileDrive[]> {
  try {
    const [driveFiles, restricts, hiddenFileIds] = await Promise.all([
      gdrive.listFiles(
        folderId ? folderId : (process.env.SHARED_FOLDER_ID_DRIVE as string),
      ),
      restrictServices.list(),
      getHiddenFilesByUsername(user.username),
    ]);

    const mappedFiles = await Promise.all(
      driveFiles.map(async (file: any) => {
        const newfile: FileDrive = {
          id: file.id,
          fileType: file.mimeType,
          name: file.name,
          size: file.size,
        };

        // set the filetype
        newfile.fileType = resolveDriveFileType(file.mimeType as string);

        // set the media (deprecated)
        // if (newfile.fileType === "image") {
        //   newfile.media = (await gdrive.getMedia(newfile.id)) as string;
        // }

        // set the restrict
        newfile.isRestrict = restricts
          .map((restrict) => restrict.fileId)
          .includes(newfile.id)
          ? true
          : false;

        // set the whitelist
        if (newfile.isRestrict) {
          const restrict = restricts.find(
            (restrict) => restrict.fileId === newfile.id,
          );
          if (restrict) {
            newfile.whitelist = restrict.whitelist;
          }
        }

        return newfile;
      }),
    );

    // Filter out hidden files for this user
    const visibleFiles = mappedFiles.filter(
      (file) => !hiddenFileIds.includes(file.id),
    );

    // skip the restrict if the user is user
    const files = visibleFiles.filter(
      (file) => !(file.isRestrict && !file.whitelist?.includes(user.username)),
    );

    if (user.role === "user") return sortDriveItems(files);

    return sortDriveItems(visibleFiles);
  } catch (error: any) {
    throw new Error(error);
  }
}

async function reversedParentsFolder(
  folderId: string,
  stopAtId?: string,
): Promise<ParentsFolder[]> {
  try {
    if (stopAtId && folderId === stopAtId) {
      return [];
    }
    const parent: any = await gdrive.getAllParentsFolder(folderId);
    const newParent = {
      id: folderId,
      name: parent.currentName,
    };
    if (parent.id && (!stopAtId || parent.id !== stopAtId)) {
      const grandparents = await reversedParentsFolder(parent.id, stopAtId);
      return [newParent, ...grandparents];
    }
    return [newParent];
  } catch (error: any) {
    throw new Error(error);
  }
}

async function parentsFolder(
  folderId: string,
  stopAtId?: string,
): Promise<ParentsFolder[]> {
  const parents = await reversedParentsFolder(folderId, stopAtId);
  return parents.reverse();
}

type FileUpload = {
  name: string;
  mimeType: string;
  content: Readable;
};

async function addFile(file: FileUpload, folderId?: string) {
  const { name, mimeType, content } = file;

  try {
    return await gdrive.uploadFile(name, mimeType, content, [
      folderId ? folderId : (process.env.SHARED_FOLDER_ID_DRIVE as string),
    ]);
  } catch (error: any) {
    throw new Error(error);
  }
}

type NewFolder = {
  id: string;
  name: string;
};

async function addFolder(
  folderName: string,
  folderId?: string,
): Promise<NewFolder> {
  try {
    const newFolderId = await gdrive.createFolder(
      folderName,
      folderId ? [folderId] : [process.env.SHARED_FOLDER_ID_DRIVE as string],
    );
    return {
      id: newFolderId,
      name: folderName,
    };
  } catch (error: any) {
    throw new Error(error);
  }
}

async function checkId(id: string) {
  try {
    const file = await gdrive.getFile(id);
    return file.data;
  } catch (error: any) {
    throw new Error(error);
  }
}

async function deleteFile(id: string, username?: string) {
  // check the file first
  let file;
  try {
    file = await checkId(id);
  } catch (error: any) {
    // If file check fails, it might not exist anymore
    throw new Error("File not found or no longer accessible");
  }

  if (!file) {
    throw new Error("File not found");
  }

  let parentsId: string[] = [];
  try {
    const parents = await parentsFolder(id);
    parentsId = parents.map((parent: any) => parent.id);

    if (parentsId.length === 1)
      parentsId.push(process.env.SHARED_FOLDER_ID_DRIVE as string);
  } catch (error: any) {
    console.warn("Could not get parent folders:", error?.message);
    // Continue with empty parents - deletion might still work
  }

  try {
    await gdrive.deleteFileOrFolder(id, parentsId);
    return file;
  } catch (error: any) {
    console.error("Delete file error:", error);
    
    // Check if it's a permission error
    const errorMsg = error?.message || error?.toString() || "";
    const isPermissionError = errorMsg.includes("permission") || 
                              errorMsg.includes("forbidden") || 
                              error?.code === 403;
    
    if (isPermissionError && username) {
      // Use soft-delete: hide the file from this user's view
      console.log(`Permission denied for file ${id}, using soft-delete for user ${username}`);
      try {
        await hideFile(
          id, 
          username, 
          "Google Drive permission denied - file hidden from user view"
        );
        // Return success - file is now hidden from user
        return file;
      } catch (hideError: any) {
        console.error("Failed to hide file:", hideError);
        // Fall through to throw original error
      }
    }
    
    // Provide specific error messages
    if (isPermissionError) {
      throw new Error("Cannot delete this file due to Google Drive permissions. The file may have been created with different account credentials.");
    }
    if (errorMsg.includes("not found") || error?.code === 404) {
      throw new Error("File not found. It may have already been deleted.");
    }
    
    throw new Error(errorMsg || "Failed to delete file");
  }
}

async function renameFile(id: string, newName: string) {
  // check the file first
  const file = await checkId(id);

  if (!file) {
    throw new Error("file not found");
  }

  const parents = await parentsFolder(id);
  const parentsId = parents.map((parent: any) => parent.id);

  if (parentsId.length === 1)
    parentsId.push(process.env.SHARED_FOLDER_ID_DRIVE as string);

  try {
    const file = await gdrive.renameFileOrFolder(id, newName, parentsId);

    return file;
  } catch (error: any) {
    throw new Error(error);
  }
}

async function folderName(id: string) {
  try {
    return await gdrive.getFolderName(id);
  } catch (error: any) {
    throw new Error(error);
  }
}

async function isDescendantOf(
  itemId: string,
  rootId: string,
): Promise<boolean> {
  if (itemId === rootId) return true;

  const parent = await gdrive.getAllParentsFolder(itemId);

  if (!parent?.id) return false;
  if (parent.id === rootId) return true;

  return isDescendantOf(parent.id, rootId);
}

const driveServices = {
  list,
  addFile,
  addFolder,
  folderName,
  parentsFolder,
  renameFile,
  deleteFile,
  checkId,
  isDescendantOf,
};

export default driveServices;
