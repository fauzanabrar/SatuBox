/**
 * Object-storage REST API (API-key authenticated).
 *
 *   PUT    /api/v2/objects/<key>                     upload/overwrite   (scope: write)
 *   PUT    /api/v2/objects/<key>  + X-Copy-Source    server-side copy   (scope: write)
 *   GET    /api/v2/objects/<key>                     download           (scope: read)
 *   HEAD   /api/v2/objects/<key>                     metadata only      (scope: read)
 *   DELETE /api/v2/objects/<key>                     delete             (scope: delete)
 *   GET    /api/v2/objects?prefix=&limit=&offset=    list               (scope: read)
 *
 * Auth: `Authorization: Bearer <api-key>` or `X-API-Key: <api-key>`.
 * Backend-agnostic: bytes flow through the storage driver (Drive today); the
 * `objects` table is the flat keyspace. See docs/OBJECT_STORAGE_API.md.
 */

import { NextRequest, NextResponse } from "next/server";
import { Readable } from "node:stream";
import {
  apiRoute,
  hasScope,
  type MiddlewareContext,
} from "@/lib/api/middleware";
import {
  successResponse,
  badRequestResponse,
  notFoundResponse,
  unauthorizedResponse,
  errorResponse,
} from "@/lib/api/response-helpers";
import objectService, {
  STORAGE_LIMIT_EXCEEDED,
  PLAN_EXPIRED,
} from "@/services/objectService";

export const runtime = "nodejs";
export const maxDuration = 300;

const getKey = (context: MiddlewareContext): string => {
  const segments = (context.params?.key as string[] | undefined) ?? [];
  return segments.join("/");
};

const forbiddenScope = (scope: string) =>
  errorResponse(`API key is missing the '${scope}' scope`, 403, "Forbidden");

const mapWriteError = (error: any) => {
  if (error?.message === STORAGE_LIMIT_EXCEEDED) {
    return errorResponse(
      "Storage limit exceeded",
      413,
      "Storage limit exceeded",
    );
  }
  if (error?.message === PLAN_EXPIRED) {
    return errorResponse(
      "Plan expired. Storage exceeds free limit.",
      402,
      "Payment required",
    );
  }
  return null;
};

async function handleGet(request: NextRequest, context: MiddlewareContext) {
  if (!context.session) return unauthorizedResponse();
  if (!hasScope(context.apiScope, "read")) return forbiddenScope("read");

  const key = getKey(context);
  const { searchParams } = new URL(request.url);

  // No key → list objects (optionally filtered by prefix).
  if (!key) {
    const result = await objectService.listObjects(context.session.username, {
      prefix: searchParams.get("prefix") ?? undefined,
      limit: Number(searchParams.get("limit")) || undefined,
      offset: Number(searchParams.get("offset")) || undefined,
    });
    return successResponse(result, "Objects listed");
  }

  const obj = await objectService.getObject(context.session.username, key);
  if (!obj) return notFoundResponse("Object not found");

  const webStream = Readable.toWeb(obj.stream) as unknown as ReadableStream;
  const headers: Record<string, string> = {
    "Content-Type": obj.contentType,
    "Content-Disposition": `attachment; filename="${encodeURIComponent(
      key.split("/").pop() || "object",
    )}"`,
  };
  if (obj.size != null) headers["Content-Length"] = String(obj.size);
  if (obj.etag) headers["ETag"] = obj.etag;

  return new NextResponse(webStream as any, { headers });
}

async function handleHead(request: NextRequest, context: MiddlewareContext) {
  // HEAD carries no body — return bare status codes, not the JSON envelope.
  if (!context.session) return new NextResponse(null, { status: 401 });
  if (!hasScope(context.apiScope, "read")) {
    return new NextResponse(null, { status: 403 });
  }

  const key = getKey(context);
  if (!key) return new NextResponse(null, { status: 400 });

  const meta = await objectService.getObjectMeta(context.session.username, key);
  if (!meta) return new NextResponse(null, { status: 404 });

  const headers: Record<string, string> = {
    "Content-Type": meta.content_type || "application/octet-stream",
    "Content-Length": String(meta.size_bytes ?? 0),
    "Last-Modified": new Date(meta.updated_at).toUTCString(),
  };
  if (meta.etag) headers["ETag"] = meta.etag;

  return new NextResponse(null, { status: 200, headers });
}

async function handlePut(request: NextRequest, context: MiddlewareContext) {
  if (!context.session) return unauthorizedResponse();
  if (!hasScope(context.apiScope, "write")) return forbiddenScope("write");

  const key = getKey(context);
  if (!key) return badRequestResponse("Object key is required");

  // Server-side copy: PUT <destKey> with X-Copy-Source: <sourceKey>.
  const rawCopySource =
    request.headers.get("x-copy-source") ||
    request.headers.get("x-amz-copy-source");
  if (rawCopySource) {
    const sourceKey = rawCopySource.replace(/^\/+/, "");
    try {
      const record = await objectService.copyObject(
        context.session.username,
        sourceKey,
        key,
      );
      if (!record) return notFoundResponse("Source object not found");
      return successResponse(
        {
          key: record.object_key,
          bucket: record.bucket,
          size: record.size_bytes,
          etag: record.etag,
          contentType: record.content_type,
          copiedFrom: sourceKey,
          updatedAt: record.updated_at,
        },
        "Object copied",
        201,
      );
    } catch (error: any) {
      const mapped = mapWriteError(error);
      if (mapped) return mapped;
      console.error("Object COPY error:", error);
      return errorResponse(error, 500, "Failed to copy object");
    }
  }

  if (!request.body) return badRequestResponse("Request body is required");

  const contentType =
    request.headers.get("content-type") || "application/octet-stream";
  const content = Readable.fromWeb(request.body as any);

  try {
    const record = await objectService.putObject({
      username: context.session.username,
      key,
      content,
      contentType,
    });

    return successResponse(
      {
        key: record.object_key,
        bucket: record.bucket,
        size: record.size_bytes,
        etag: record.etag,
        contentType: record.content_type,
        updatedAt: record.updated_at,
      },
      "Object stored",
      201,
    );
  } catch (error: any) {
    const mapped = mapWriteError(error);
    if (mapped) return mapped;
    console.error("Object PUT error:", error);
    return errorResponse(error, 500, "Failed to store object");
  }
}

async function handleDelete(request: NextRequest, context: MiddlewareContext) {
  if (!context.session) return unauthorizedResponse();
  if (!hasScope(context.apiScope, "delete")) return forbiddenScope("delete");

  const key = getKey(context);
  if (!key) return badRequestResponse("Object key is required");

  try {
    const deleted = await objectService.deleteObject(
      context.session.username,
      key,
    );
    if (!deleted) return notFoundResponse("Object not found");
    return successResponse({ key }, "Object deleted");
  } catch (error: any) {
    console.error("Object DELETE error:", error);
    return errorResponse(error, 500, "Failed to delete object");
  }
}

export const GET = apiRoute(handleGet);
export const HEAD = apiRoute(handleHead);
export const PUT = apiRoute(handlePut);
export const DELETE = apiRoute(handleDelete);
