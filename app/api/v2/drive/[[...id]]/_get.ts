import { NextRequest, NextResponse } from "next/server";
import { FileResponse } from "@/types/api/file";
import { getUserSession } from "@/lib/next-auth/user-session";
import { deleteCache } from "@/lib/node-cache";
import driveServices from "@/services/driveServices";
import {
  getUrlUploadQueue,
  type UrlUploadJobData,
} from "@/lib/queue/url-upload";
import { getUploadProgress } from "@/lib/supabase/db/upload-progress";
import {
  getUserAccessContext,
  getAccessRootId,
  canAccessFolder,
  mapUrlUploadState,
} from "./_shared";

/**
 * GET /api/v2/drive/...
 * - /api/v2/drive/url/status/<uploadId> → poll URL-upload job progress
 * - ?parents=true                        → breadcrumb chain
 * - /api/v2/drive/<folderId?>            → list folder contents
 */
export async function handleGet(
  request: NextRequest,
  idParam: string[] | undefined,
): Promise<NextResponse<FileResponse>> {
  const id = idParam?.[idParam.length - 1];

  if (idParam?.[0] === "url" && idParam?.[1] === "status") {
    const userSession = await getUserSession();
    if (!userSession?.username) {
      return NextResponse.json({
        status: 401,
        message: "Unauthorized",
      });
    }

    const uploadId = idParam?.[2]?.trim();
    if (!uploadId) {
      return NextResponse.json(
        {
          status: 400,
          message: "Bad Request! Upload id is required!",
        },
        { status: 400 },
      );
    }

    try {
      const queue = getUrlUploadQueue();
      const job = await queue.getJob(uploadId);
      if (!job) {
        return NextResponse.json(
          {
            status: 404,
            message: "Upload session not found",
          },
          { status: 404 },
        );
      }

      const jobData = job.data as UrlUploadJobData;
      if (
        jobData.uploaderUsername !== userSession.username &&
        userSession.role !== "admin"
      ) {
        return NextResponse.json(
          {
            status: 403,
            message: "Forbidden",
          },
          { status: 403 },
        );
      }

      // Get progress from Supabase instead of Redis
      const progressData = await getUploadProgress(uploadId);
      const state = mapUrlUploadState(await job.getState());

      console.log(
        `Progress API - uploadId: ${uploadId}, progressData:`,
        progressData,
      );

      return NextResponse.json({
        status: 200,
        message: "success",
        uploadId,
        state: progressData?.state || state,
        uploadedBytes: progressData?.uploaded_bytes ?? 0,
        totalBytes: progressData?.total_bytes ?? null,
        fileName: progressData?.file_name ?? "",
        fileId: progressData?.file_id,
        error: progressData?.error,
      });
    } catch (error: any) {
      return NextResponse.json(
        {
          status: 500,
          message: "error",
          error: error?.message ?? "Failed to check upload status",
        },
        { status: 500 },
      );
    }
  }

  const limit = request.nextUrl.searchParams.get("limit") as string;
  const page = request.nextUrl.searchParams.get("page") as string;

  const parents = request.nextUrl.searchParams.get("parents") as string;

  const clear = request.nextUrl.searchParams.get("clear") as boolean | null;

  const context = await getUserAccessContext();
  if (!context) {
    return NextResponse.json({
      status: 401,
      message: "Unauthorized",
    });
  }

  const requestedId = id && id !== "undefined" ? id : undefined;
  const targetFolderId = requestedId ?? context.rootFolderId;

  if (clear) {
    deleteCache(targetFolderId);
  }

  if (parents === "true" && !id) {
    return NextResponse.json({
      status: 200,
      message: "success",
      parents: [],
    });
  }

  if (parents === "true" && requestedId) {
    const accessRootId = await getAccessRootId(requestedId, context);
    if (!accessRootId) {
      return NextResponse.json(
        {
          status: 403,
          message: "Forbidden",
        },
        { status: 403 },
      );
    }
    try {
      const parents = await driveServices.parentsFolder(
        requestedId,
        accessRootId,
      );
      if (accessRootId !== context.rootFolderId) {
        const rootName = await driveServices.folderName(accessRootId);
        parents.unshift({ id: accessRootId, name: rootName });
      }

      return NextResponse.json({
        status: 200,
        message: "success",
        parents,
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

  // get list files in limit and page
  if (limit && page) {
    return NextResponse.json({
      status: 200,
      message: "success",
      data: {
        limit,
        page,
      },
    });
  }

  // get all list files
  try {
    if (!(await canAccessFolder(targetFolderId, context))) {
      return NextResponse.json(
        {
          status: 403,
          message: "Forbidden",
        },
        { status: 403 },
      );
    }

    const files = await driveServices.list(
      {
        username: context.userSession.username,
        role: context.userSession.role ?? "user",
      },
      targetFolderId,
    );

    const response = NextResponse.json({
      status: 200,
      message: "success",
      files,
    });

    // Add no-cache headers when clear parameter is used
    if (clear) {
      response.headers.set(
        "Cache-Control",
        "no-store, no-cache, must-revalidate, proxy-revalidate",
      );
      response.headers.set("Pragma", "no-cache");
      response.headers.set("Expires", "0");
    }

    return response;
  } catch (error: any) {
    return NextResponse.json({
      status: 500,
      message: "error",
      error: error.message,
    });
  }
}
