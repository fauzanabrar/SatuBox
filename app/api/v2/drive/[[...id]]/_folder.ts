import { NextRequest, NextResponse } from "next/server";
import { FileResponse } from "@/types/api/file";
import { deleteCache } from "@/lib/node-cache";
import driveServices from "@/services/driveServices";

/** POST /api/v2/drive/folder/<parentId> — create a folder. */
export async function handleCreateFolder(
  request: NextRequest,
  targetFolderId: string,
): Promise<NextResponse<FileResponse>> {
  const { folderName } = await request.json();

  if (!folderName) {
    return NextResponse.json({
      status: 400,
      message: "Bad Request! Folder Name is required!",
    });
  }

  try {
    const folder = await driveServices.addFolder(folderName, targetFolderId);

    // Clear folder cache
    if (targetFolderId) {
      deleteCache(targetFolderId);
    }

    return NextResponse.json({
      status: 201,
      message: "Success Create New Folder!",
      id: folder.id,
    });
  } catch (error: any) {
    return NextResponse.json(
      {
        status: 500,
        message: "error",
        error: error.message,
      },
      { status: 500 },
    );
  }
}
