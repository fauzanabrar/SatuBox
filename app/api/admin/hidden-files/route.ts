import { NextResponse } from "next/server";
import { getUserSession } from "@/lib/next-auth/user-session";
import { createClient } from "@supabase/supabase-js";

const getSupabaseClient = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    throw new Error("Missing Supabase configuration");
  }

  return createClient(supabaseUrl, supabaseKey);
};

// GET - List all hidden files
export async function GET() {
  const userSession = await getUserSession();
  
  if (!userSession?.username || userSession.role !== "admin") {
    return NextResponse.json({
      status: 403,
      message: "Forbidden - Admin access required",
    }, { status: 403 });
  }

  try {
    const supabase = getSupabaseClient();

    const { data, error } = await supabase
      .from("hidden_files")
      .select("*")
      .order("hidden_at", { ascending: false });

    if (error) {
      console.error("Failed to get hidden files:", error);
      return NextResponse.json({
        status: 500,
        message: "Failed to fetch hidden files",
        error: error.message,
      }, { status: 500 });
    }

    // Group by username for better overview
    const groupedByUser = (data || []).reduce((acc: any, file: any) => {
      if (!acc[file.username]) {
        acc[file.username] = [];
      }
      acc[file.username].push(file);
      return acc;
    }, {});

    return NextResponse.json({
      status: 200,
      message: "success",
      total: data?.length || 0,
      hiddenFiles: data,
      groupedByUser,
    });
  } catch (error: any) {
    console.error("Hidden files error:", error);
    return NextResponse.json({
      status: 500,
      message: "error",
      error: error?.message,
    }, { status: 500 });
  }
}

// DELETE - Delete specific hidden file
export async function DELETE(request: Request) {
  const userSession = await getUserSession();
  
  if (!userSession?.username || userSession.role !== "admin") {
    return NextResponse.json({
      status: 403,
      message: "Forbidden - Admin access required",
    }, { status: 403 });
  }

  try {
    const { fileId, username } = await request.json();
    
    if (!fileId || !username) {
      return NextResponse.json({
        status: 400,
        message: "File ID and username are required",
      }, { status: 400 });
    }

    const supabase = getSupabaseClient();

    const { error } = await supabase
      .from("hidden_files")
      .delete()
      .eq("file_id", fileId)
      .eq("username", username);

    if (error) {
      console.error("Failed to delete hidden file:", error);
      return NextResponse.json({
        status: 500,
        message: "Failed to delete hidden file",
        error: error.message,
      }, { status: 500 });
    }

    return NextResponse.json({
      status: 200,
      message: "Hidden file deleted successfully",
    });
  } catch (error: any) {
    console.error("Delete hidden file error:", error);
    return NextResponse.json({
      status: 500,
      message: "error",
      error: error?.message,
    }, { status: 500 });
  }
}

// POST - Bulk actions on hidden files
export async function POST(request: Request) {
  const userSession = await getUserSession();
  
  if (!userSession?.username || userSession.role !== "admin") {
    return NextResponse.json({
      status: 403,
      message: "Forbidden - Admin access required",
    }, { status: 403 });
  }

  try {
    const { action, fileIds, username } = await request.json();

    const supabase = getSupabaseClient();

    if (action === "delete-all-for-user") {
      // Delete all hidden files for a specific user
      if (!username) {
        return NextResponse.json({
          status: 400,
          message: "Username is required",
        }, { status: 400 });
      }

      const { error } = await supabase
        .from("hidden_files")
        .delete()
        .eq("username", username);

      if (error) {
        console.error("Failed to delete hidden files:", error);
        return NextResponse.json({
          status: 500,
          message: "Failed to delete hidden files",
          error: error.message,
        }, { status: 500 });
      }

      return NextResponse.json({
        status: 200,
        message: `All hidden files for user ${username} deleted successfully`,
      });
    }

    if (action === "delete-bulk") {
      // Delete multiple specific hidden files
      if (!fileIds || !Array.isArray(fileIds) || fileIds.length === 0) {
        return NextResponse.json({
          status: 400,
          message: "File IDs array is required",
        }, { status: 400 });
      }

      const { error } = await supabase
        .from("hidden_files")
        .delete()
        .in("file_id", fileIds);

      if (error) {
        console.error("Failed to delete hidden files:", error);
        return NextResponse.json({
          status: 500,
          message: "Failed to delete hidden files",
          error: error.message,
        }, { status: 500 });
      }

      return NextResponse.json({
        status: 200,
        message: `${fileIds.length} hidden files deleted successfully`,
      });
    }

    if (action === "clear-all") {
      // Clear ALL hidden files (truncate the table)
      const { error } = await supabase
        .from("hidden_files")
        .delete()
        .neq("file_id", ""); // This deletes all records

      if (error) {
        console.error("Failed to clear all hidden files:", error);
        return NextResponse.json({
          status: 500,
          message: "Failed to clear all hidden files",
          error: error.message,
        }, { status: 500 });
      }

      return NextResponse.json({
        status: 200,
        message: "All hidden files cleared successfully",
      });
    }

    return NextResponse.json({
      status: 400,
      message: "Invalid action",
    }, { status: 400 });
  } catch (error: any) {
    console.error("Hidden files action error:", error);
    return NextResponse.json({
      status: 500,
      message: "error",
      error: error?.message,
    }, { status: 500 });
  }
}
