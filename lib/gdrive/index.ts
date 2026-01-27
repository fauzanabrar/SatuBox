import { drive } from "@googleapis/drive";
import { JWT, OAuth2Client } from "googleapis-common";
import type { JWTInput } from "google-auth-library";
import { Buffer } from "buffer";
import { Readable } from "stream";
import { cache, cacheKey, deleteCache, deleteCaches } from "../node-cache";
import { getSystemSetting } from "../supabase/db/system-settings";

let dClient: ReturnType<typeof drive> | undefined;
let parsedCredentials: JWTInput | undefined;
let authClient: OAuth2Client | undefined;
let authMode: "oauth" | "service" | undefined;

export const resetDriveClient = () => {
  dClient = undefined;
  authClient = undefined;
  authMode = undefined;
};

const getCredentials = (): JWTInput => {
  if (parsedCredentials) return parsedCredentials;

  const raw = process.env.GOOGLE_SERVICE_ACCOUNT;
  if (!raw) {
    throw new Error("GOOGLE_SERVICE_ACCOUNT is not defined");
  }

  try {
    parsedCredentials = JSON.parse(raw) as JWTInput;
  } catch (error: any) {
    throw new Error(
      `Failed to parse GOOGLE_SERVICE_ACCOUNT: ${error?.message ?? error}`,
    );
  }

  return parsedCredentials;
};

type OAuthEnvConfig = {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
};

const getOAuthConfig = async (): Promise<OAuthEnvConfig | null> => {
  try {
    // Try database first, fallback to env variables
    const clientId = await getSystemSetting(
      "google_oauth_client_id",
      "GOOGLE_OAUTH_CLIENT_ID",
    );
    const clientSecret = await getSystemSetting(
      "google_oauth_client_secret",
      "GOOGLE_OAUTH_CLIENT_SECRET",
    );
    const refreshToken = await getSystemSetting(
      "google_oauth_refresh_token",
      "GOOGLE_OAUTH_REFRESH_TOKEN",
    );

    // If none are set, OAuth is not configured
    if (!clientId && !clientSecret && !refreshToken) {
      return null;
    }

    // If any are set, all must be set
    if (!clientId || !clientSecret || !refreshToken) {
      const missing = [];
      if (!clientId) missing.push("client_id");
      if (!clientSecret) missing.push("client_secret");
      if (!refreshToken) missing.push("refresh_token");

      console.warn(
        `Incomplete OAuth configuration: missing ${missing.join(", ")}. ` +
          `Falling back to service account authentication. ` +
          `Please set GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and GOOGLE_OAUTH_REFRESH_TOKEN in Vercel environment.`,
      );
      return null;
    }

    return { clientId, clientSecret, refreshToken };
  } catch (error) {
    console.warn(
      "Failed to load OAuth config:",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
};

const createOAuthClient = (config: OAuthEnvConfig) => {
  const client = new OAuth2Client(config.clientId, config.clientSecret);
  client.setCredentials({ refresh_token: config.refreshToken });
  return client;
};

export async function getDriveClient() {
  const auth = await getDriveAuthClient();
  if (!dClient) {
    dClient = drive({
      version: "v3",
      auth,
    });
  }

  return dClient;
}

const getDriveAuthClient = async (): Promise<OAuth2Client> => {
  const oauthConfig = await getOAuthConfig();
  const desiredMode = oauthConfig ? "oauth" : "service";

  if (authClient && authMode === desiredMode) {
    return authClient;
  }

  if (oauthConfig) {
    authClient = createOAuthClient(oauthConfig);
    authMode = "oauth";
    dClient = undefined;
    return authClient;
  }

  const credentials = getCredentials();
  const clientEmail = credentials.client_email;
  const privateKey = credentials.private_key;

  if (!clientEmail || !privateKey) {
    throw new Error(
      "GOOGLE_SERVICE_ACCOUNT is missing client_email or private_key",
    );
  }

  const client = new JWT({
    email: clientEmail,
    key: privateKey,
    scopes: "https://www.googleapis.com/auth/drive",
  });
  authClient = client as unknown as OAuth2Client;
  authMode = "service";
  dClient = undefined;
  return authClient;
};

export async function getDriveAccessToken() {
  const authClient = await getDriveAuthClient();
  const token = await authClient.getAccessToken();
  const accessToken = typeof token === "string" ? token : token?.token;

  if (!accessToken) {
    throw new Error("Failed to get Google Drive access token");
  }

  return accessToken;
}

type FileGD = {
  id: string;
  mimeType: string;
  name: string;
  size?: string;
};

async function listFiles(folderId: string): Promise<FileGD[]> {
  const [cacheData, setCacheData] = cache(cacheKey.folder(folderId));

  if (cacheData) return cacheData as FileGD[];

  try {
    const driveClient = await getDriveClient();

    const list = await driveClient.files.list({
      q: folderId
        ? `'${folderId}' in parents AND trashed = false`
        : "trashed = false",
      fields: "files(id, mimeType, name, size, parents)",
    });

    if (
      !list.data.files ||
      list.data.files.length === 0 ||
      !list.data.files === undefined
    ) {
      return [];
    }
    setCacheData(list.data.files as FileGD[]);

    return list.data.files as FileGD[];
  } catch (error: any) {
    throw new Error(error);
  }
}

async function getFile(id: string) {
  const [cacheData, setCacheData] = cache(cacheKey.file(id));

  if (cacheData) return cacheData;

  const driveClient = await getDriveClient();

  const file = await driveClient.files.get({
    fileId: id,
    fields: "id, name, mimeType, size, parents",
  });

  setCacheData(file.data);

  return file;
}

async function getFolderName(id: string): Promise<string> {
  const [cacheData, setCacheData] = cache(cacheKey.folderName(id));

  if (cacheData) return cacheData;

  const driveClient = await getDriveClient();

  const file = await driveClient.files.get({
    fileId: id,
    fields: "name",
  });

  setCacheData(file.data.name);

  return file.data.name as string;
}

async function getMedia(id: string): Promise<string> {
  const [cacheData, setCacheData] = cache(cacheKey.media(id));

  if (cacheData) return cacheData;

  const driveClient = await getDriveClient();

  const file = await driveClient.files.get(
    {
      fileId: id,
      alt: "media",
    },
    { responseType: "stream" },
  );

  return new Promise((resolve, reject) => {
    let buf: any = [];
    file.data
      .on("data", (d) => {
        buf.push(d);
      })
      .on("end", () => {
        const img = Buffer.concat(buf).toString("base64");

        setCacheData(img);

        resolve(img);
      });
  });
}

async function getAllParentsFolder(folderId: string): Promise<any> {
  const [cacheData, setCacheData] = cache(cacheKey.parentsFolder(folderId));

  if (cacheData) return cacheData;

  const driveClient = await getDriveClient();

  const file = await driveClient.files.get({
    fileId: folderId,
    fields: "id, name, mimeType, parents",
  });

  if (!file.data.parents || file.data.parents.length === 0) {
    return [];
  }

  const parents = {
    currentId: file.data.id,
    currentName: file.data.name,
    id: file.data.parents[0],
  };

  setCacheData(parents);

  return parents;
}

async function createFolder(name: string, parent: string[]) {
  const driveClient = await getDriveClient();

  const folderMetadata = {
    name,
    mimeType: "application/vnd.google-apps.folder",
    parents: parent,
  };

  const folder = await driveClient.files.create({
    requestBody: folderMetadata,
    fields: "id",
  });

  deleteCache(parent[0]);

  return folder.data.id as string;
}

async function renameFileOrFolder(id: string, name: string, parents: string[]) {
  const driveClient = await getDriveClient();

  const fileMetadata = {
    name,
  };

  const file = await driveClient.files.update({
    fileId: id,
    requestBody: fileMetadata,
  });

  deleteCaches(parents);

  return file.data as { id: string; name: string };
}

type UploadFileOptions = {
  resumable?: boolean;
};

async function uploadFile(
  name: string,
  mimeType: string,
  content: Readable,
  parent?: string[],
  options?: UploadFileOptions,
) {
  const driveClient = await getDriveClient();

  const fileMetadata = {
    name,
    parents: parent,
  };

  const media = {
    mimeType,
    body: content,
  };

  const useResumable = options?.resumable ?? true;

  const response = await driveClient.files.create({
    requestBody: fileMetadata,
    media,
    fields: "id, size",
    uploadType: useResumable ? "resumable" : undefined,
  });

  deleteCaches((parent as string[]) ?? [process.env.GOOGLE_SERVICE_ACCOUNT]);

  return response.data as { id?: string; size?: string };
}

async function deleteFileOrFolder(id: string, parents: string[]) {
  const driveClient = await getDriveClient();

  try {
    // Try direct delete first
    const file = await driveClient.files.delete({
      fileId: id,
    });

    deleteCaches(parents);
    return file;
  } catch (error: any) {
    console.log("Direct delete failed, trying trash:", error?.message);

    // If direct delete fails due to permissions, try moving to trash
    try {
      const file = await driveClient.files.update({
        fileId: id,
        requestBody: {
          trashed: true,
        },
      });

      deleteCaches(parents);
      return file;
    } catch (trashError: any) {
      console.log(
        "Trash failed, trying to remove from parent:",
        trashError?.message,
      );

      // If trash also fails, try removing from parent folder
      try {
        if (parents && parents.length > 0) {
          const file = await driveClient.files.update({
            fileId: id,
            removeParents: parents.join(","),
          });

          deleteCaches(parents);
          return file;
        }
      } catch (removeError: any) {
        console.error("All delete strategies failed:", removeError?.message);
      }

      // If all strategies fail, throw the original error
      throw error;
    }
  }
}

const gdrive = {
  listFiles,
  getMedia,
  getFolderName,
  getFile,
  getAllParentsFolder,
  createFolder,
  uploadFile,
  renameFileOrFolder,
  deleteFileOrFolder,
};

export default gdrive;
