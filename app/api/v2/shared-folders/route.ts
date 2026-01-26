import { NextRequest, NextResponse } from "next/server";
import { getUserSession } from "@/lib/next-auth/user-session";
import userServices from "@/services/userServices";
import driveServices from "@/services/driveServices";
import {
  successResponse,
  errorResponse,
  unauthorizedResponse,
  badRequestResponse,
} from "@/lib/api/response-helpers";

const parseOwnerUsername = (folderName: string) => {
  if (folderName.startsWith("user-")) {
    return folderName.slice(5);
  }
  return folderName;
};

export async function GET() {
  const userSession = await getUserSession();
  if (!userSession?.username) {
    return unauthorizedResponse();
  }

  try {
    const userProfile = await userServices.ensureProfile(userSession.username);
    const sharedRootFolderIds = userProfile.shared_root_folder_ids ?? [];

    const sharedFolders = await Promise.all(
      sharedRootFolderIds.map(async (folderId) => {
        try {
          const name = await driveServices.folderName(folderId);
          return {
            id: folderId,
            name,
            ownerUsername: parseOwnerUsername(name),
          };
        } catch {
          return null;
        }
      }),
    );

    return successResponse(sharedFolders.filter(Boolean));
  } catch (error: any) {
    return errorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  const { folderId } = await request.json();

  if (!folderId) {
    return badRequestResponse("folderId is required", "Bad Request");
  }

  const userSession = await getUserSession();
  if (!userSession?.username) {
    return unauthorizedResponse();
  }

  try {
    await userServices.removeSharedRootFolder(userSession.username, folderId);

    try {
      const folderName = await driveServices.folderName(folderId);
      const ownerUsername = parseOwnerUsername(folderName);
      if (ownerUsername && ownerUsername !== userSession.username) {
        await userServices.removeSharedWithUsername(
          ownerUsername,
          userSession.username,
        );
      }
    } catch {
      // ignore owner cleanup errors
    }

    return successResponse(undefined, "success", 200);
  } catch (error: any) {
    return errorResponse(error);
  }
}
