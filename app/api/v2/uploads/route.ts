import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getUserSession } from "@/lib/next-auth/user-session";
import { getUrlUploadQueue } from "@/lib/queue/url-upload";
import { updateUploadProgress } from "@/lib/supabase/db/upload-progress";

const getSupabaseClient = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    throw new Error("Missing Supabase configuration");
  }

  return createClient(supabaseUrl, supabaseKey);
};

export async function GET() {
  const userSession = await getUserSession();
  if (!userSession?.username) {
    return NextResponse.json(
      {
        status: 401,
        message: "Unauthorized",
      },
      { status: 401 },
    );
  }

  try {
    const supabase = getSupabaseClient();
    const username = userSession.username;

    // Get all active uploads (not completed or deleted)
    const query = supabase
      .from("upload_progress")
      .select("*")
      .in("state", ["queued", "uploading", "error"]);

    if (userSession.role !== "admin") {
      query.or(
        `uploader_username.eq.${username},storage_owner_username.eq.${username}`,
      );
    }

    const { data, error } = await query.order("created_at", {
      ascending: false,
    });

    if (error) {
      console.error("Failed to get upload progress:", error);
      return NextResponse.json(
        {
          status: 500,
          message: "Failed to fetch uploads",
          error: error.message,
        },
        { status: 500 },
      );
    }

    return NextResponse.json({
      status: 200,
      message: "success",
      uploads: data || [],
    });
  } catch (error: any) {
    console.error("Upload list error:", error);
    return NextResponse.json(
      {
        status: 500,
        message: "error",
        error: error?.message,
      },
      { status: 500 },
    );
  }
}

// POST - resume failed uploads (single or all)
export async function POST(request: Request) {
  const userSession = await getUserSession();
  if (!userSession?.username) {
    return NextResponse.json(
      { status: 401, message: "Unauthorized" },
      { status: 401 },
    );
  }

  const { action, uploadId } = await request.json().catch(() => ({}));
  const queue = getUrlUploadQueue();

  const isOwner = (job: any) =>
    userSession.role === "admin" ||
    job?.data?.uploaderUsername === userSession.username ||
    job?.data?.storageOwnerUsername === userSession.username;

  try {
    if (action === "resume") {
      if (!uploadId) {
        return NextResponse.json(
          { status: 400, message: "uploadId is required" },
          { status: 400 },
        );
      }

      const job = await queue.getJob(uploadId);
      if (!job) {
        return NextResponse.json(
          { status: 404, message: "Upload not found" },
          { status: 404 },
        );
      }

      if (!isOwner(job)) {
        return NextResponse.json(
          { status: 403, message: "Forbidden" },
          { status: 403 },
        );
      }

      await job.retry();
      await updateUploadProgress(uploadId, {
        state: "queued",
        error: undefined,
      });

      return NextResponse.json({
        status: 200,
        message: "Upload resumed",
      });
    }

    if (action === "resumeAll") {
      const failedJobs = await queue.getFailed(0, 1000);
      const resumable = failedJobs.filter(isOwner);

      await Promise.all(
        resumable.map(async (job) => {
          await job.retry();
          await updateUploadProgress(job.id!, {
            state: "queued",
            error: undefined,
          });
        }),
      );

      return NextResponse.json({
        status: 200,
        message: "Resumed failed uploads",
        count: resumable.length,
      });
    }

    return NextResponse.json(
      { status: 400, message: "Invalid action" },
      { status: 400 },
    );
  } catch (error: any) {
    console.error("Resume upload error:", error);
    return NextResponse.json(
      { status: 500, message: "error", error: error?.message },
      { status: 500 },
    );
  }
}

// DELETE - Cancel/remove an upload
export async function DELETE(request: Request) {
  const userSession = await getUserSession();
  if (!userSession?.username) {
    return NextResponse.json(
      {
        status: 401,
        message: "Unauthorized",
      },
      { status: 401 },
    );
  }

  try {
    const { uploadId } = await request.json();

    if (!uploadId) {
      return NextResponse.json(
        {
          status: 400,
          message: "Upload ID is required",
        },
        { status: 400 },
      );
    }

    const supabase = getSupabaseClient();
    const username = userSession.username;

    // Verify ownership before deletion
    const { data: progress, error: fetchError } = await supabase
      .from("upload_progress")
      .select("uploader_username, storage_owner_username")
      .eq("upload_id", uploadId)
      .maybeSingle();

    if (fetchError) {
      console.error("Failed to fetch upload for deletion:", fetchError);
      return NextResponse.json(
        {
          status: 500,
          message: "Failed to delete upload",
          error: fetchError.message,
        },
        { status: 500 },
      );
    }

    if (!progress) {
      return NextResponse.json(
        {
          status: 404,
          message: "Upload not found",
        },
        { status: 404 },
      );
    }

    if (
      userSession.role !== "admin" &&
      progress.uploader_username !== username &&
      progress.storage_owner_username !== username
    ) {
      return NextResponse.json(
        {
          status: 403,
          message: "Forbidden",
        },
        { status: 403 },
      );
    }

    // Delete the upload progress record
    const { error } = await supabase
      .from("upload_progress")
      .delete()
      .eq("upload_id", uploadId);

    if (error) {
      console.error("Failed to delete upload:", error);
      return NextResponse.json(
        {
          status: 500,
          message: "Failed to delete upload",
          error: error.message,
        },
        { status: 500 },
      );
    }

    return NextResponse.json({
      status: 200,
      message: "Upload cancelled successfully",
    });
  } catch (error: any) {
    console.error("Cancel upload error:", error);
    return NextResponse.json(
      {
        status: 500,
        message: "error",
        error: error?.message,
      },
      { status: 500 },
    );
  }
}
