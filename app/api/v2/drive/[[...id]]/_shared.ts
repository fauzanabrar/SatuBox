import { Transform } from "node:stream";
import { getUserSession } from "@/lib/next-auth/user-session";
import type { UserSession } from "@/types/api/auth";
import userServices from "@/services/userServices";
import driveServices from "@/services/driveServices";
import { getDriveAccessToken } from "@/lib/gdrive";

/**
 * Shared helpers and access-control context for the drive route family.
 * Extracted from the former 1400-line route.ts (strangler refactor). Behavior
 * is preserved verbatim — only the module boundaries changed.
 */

export type RouteParams = {
  id?: string[];
};

export type ParamsType = {
  params: Promise<RouteParams>;
};

export type UploadResult = {
  id?: string;
  size: number;
};

export const createByteCounter = () => {
  let bytes = 0;
  const counter = new Transform({
    transform(chunk, _encoding, callback) {
      bytes += chunk.length;
      callback(null, chunk);
    },
  });
  return { counter, getBytes: () => bytes };
};

export const parseUploadHeaderNumber = (value: string | null) => {
  if (!value) return NaN;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : NaN;
};

export const parseContentLength = (value: string | null) => {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

export const mapUrlUploadState = (state: string) => {
  switch (state) {
    case "completed":
      return "completed";
    case "failed":
      return "error";
    case "active":
      return "uploading";
    case "waiting":
    case "delayed":
    case "paused":
    case "waiting-children":
    default:
      return "queued";
  }
};

export const getFilenameFromContentDisposition = (
  contentDisposition: string | null,
) => {
  if (!contentDisposition) return "";

  const filenameStarMatch = /filename\*=UTF-8''([^;]+)/i.exec(
    contentDisposition,
  );
  if (filenameStarMatch?.[1]) {
    try {
      return decodeURIComponent(filenameStarMatch[1]);
    } catch {
      return filenameStarMatch[1];
    }
  }

  const filenameMatch = /filename=\"?([^\";]+)\"?/i.exec(contentDisposition);
  return filenameMatch?.[1] ?? "";
};

export const getFilenameFromUrl = (url: string) => {
  try {
    const urlObj = new URL(url);
    const name = urlObj.pathname.split("/").pop();
    return name ? decodeURIComponent(name) : "";
  } catch {
    return "";
  }
};

export const parseOwnerUsername = (folderName: string) => {
  if (folderName.startsWith("user-")) {
    return folderName.slice(5);
  }
  return folderName;
};

export type UserAccessContext = {
  userSession: UserSession;
  userProfile: Awaited<ReturnType<typeof userServices.ensureProfile>>;
  rootFolderId: string;
  allowedRootFolderIds: string[];
};

export const getUserAccessContext =
  async (): Promise<UserAccessContext | null> => {
    const userSession = await getUserSession();
    if (!userSession?.username) return null;

    const userProfile = await userServices.ensureProfile(userSession.username);
    const rootFolderId = await userServices.ensureRootFolder(
      userSession.username,
    );
    const allowedRootFolderIds = [
      rootFolderId,
      ...(userProfile.shared_root_folder_ids ?? []),
    ].filter(Boolean);

    return {
      userSession,
      userProfile,
      rootFolderId,
      allowedRootFolderIds,
    };
  };

export const getAccessRootId = async (
  folderId: string,
  context: UserAccessContext,
) => {
  if (context.userSession.role === "admin") {
    return context.rootFolderId;
  }

  for (const rootId of context.allowedRootFolderIds) {
    if (await driveServices.isDescendantOf(folderId, rootId)) {
      return rootId;
    }
  }

  return null;
};

export const canAccessFolder = async (
  folderId: string,
  context: UserAccessContext,
) => {
  const rootId = await getAccessRootId(folderId, context);
  return Boolean(rootId);
};

export const getStorageOwnerUsername = async (
  folderId: string,
  context: UserAccessContext,
) => {
  const accessRootId = await getAccessRootId(folderId, context);
  if (!accessRootId) return null;

  if (accessRootId === context.rootFolderId) {
    return context.userSession.username;
  }

  try {
    const rootName = await driveServices.folderName(accessRootId);
    const ownerUsername = parseOwnerUsername(rootName);
    return ownerUsername || context.userSession.username;
  } catch {
    return context.userSession.username;
  }
};

export const getStorageStatus = async (
  folderId: string,
  context: UserAccessContext,
) => {
  const ownerUsername = await getStorageOwnerUsername(folderId, context);
  if (!ownerUsername) return null;

  const billing = await userServices.resolveBillingStatus(ownerUsername);
  const ownerProfile = billing.profile;
  const usedBytes = ownerProfile.storage_used_bytes ?? 0;
  const limitBytes = ownerProfile.storage_limit_bytes ?? 0;

  return {
    ownerUsername,
    usedBytes,
    limitBytes,
    blocked: billing.blocked,
  };
};

export const createResumableSession = async (
  name: string,
  mimeType: string,
  size: number,
  folderId: string,
) => {
  const accessToken = await getDriveAccessToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json; charset=UTF-8",
    "X-Upload-Content-Type": mimeType,
  };

  if (Number.isFinite(size) && size > 0) {
    headers["X-Upload-Content-Length"] = size.toString();
  }

  const response = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size",
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        name,
        parents: [folderId],
      }),
    },
  );

  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    throw new Error(errorText || "Failed to create resumable upload session");
  }

  const uploadUrl = response.headers.get("location");
  if (!uploadUrl) {
    throw new Error("Missing resumable upload session URL");
  }

  return uploadUrl;
};
