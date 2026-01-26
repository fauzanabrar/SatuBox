import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getUserSession } from "@/lib/next-auth/user-session";

const getSupabaseClient = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    throw new Error("Missing Supabase configuration");
  }

  return createClient(supabaseUrl, supabaseKey);
};

export async function GET() {
  const userSession = await getUserSession();
  if (!userSession?.username) {
    return NextResponse.json({
      status: 401,
      message: "Unauthorized",
    }, { status: 401 });
  }

  try {
    const supabase = getSupabaseClient();

    // Get all active uploads (not completed or deleted)
    const { data, error } = await supabase
      .from("upload_progress")
      .select("*")
      .in("state", ["queued", "uploading", "error"])
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Failed to get upload progress:", error);
      return NextResponse.json({
        status: 500,
        message: "Failed to fetch uploads",
        error: error.message,
      }, { status: 500 });
    }

    return NextResponse.json({
      status: 200,
      message: "success",
      uploads: data || [],
    });
  } catch (error: any) {
    console.error("Upload list error:", error);
    return NextResponse.json({
      status: 500,
      message: "error",
      error: error?.message,
    }, { status: 500 });
  }
}

// DELETE - Cancel/remove an upload
export async function DELETE(request: Request) {
  const userSession = await getUserSession();
  if (!userSession?.username) {
    return NextResponse.json({
      status: 401,
      message: "Unauthorized",
    }, { status: 401 });
  }

  try {
    const { uploadId } = await request.json();
    
    if (!uploadId) {
      return NextResponse.json({
        status: 400,
        message: "Upload ID is required",
      }, { status: 400 });
    }

    const supabase = getSupabaseClient();

    // Delete the upload progress record
    const { error } = await supabase
      .from("upload_progress")
      .delete()
      .eq("upload_id", uploadId);

    if (error) {
      console.error("Failed to delete upload:", error);
      return NextResponse.json({
        status: 500,
        message: "Failed to delete upload",
        error: error.message,
      }, { status: 500 });
    }

    return NextResponse.json({
      status: 200,
      message: "Upload cancelled successfully",
    });
  } catch (error: any) {
    console.error("Cancel upload error:", error);
    return NextResponse.json({
      status: 500,
      message: "error",
      error: error?.message,
    }, { status: 500 });
  }
}
