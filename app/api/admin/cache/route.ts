import { NextResponse, NextRequest } from "next/server";
import { getUserSession } from "@/lib/next-auth/user-session";
import { clearCache } from "@/lib/node-cache";
import { createClient } from "@supabase/supabase-js";

const getSupabaseClient = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    throw new Error("Missing Supabase configuration");
  }

  return createClient(supabaseUrl, supabaseKey);
};

export async function POST(request: NextRequest) {
  const userSession = await getUserSession();
  
  if (!userSession?.username || userSession.role !== "admin") {
    return NextResponse.json({
      status: 403,
      message: "Forbidden - Admin access required",
    }, { status: 403 });
  }

  try {
    const { action } = await request.json();

    if (action === "clear-node-cache") {
      // Clear in-memory cache
      clearCache();
      return NextResponse.json({
        status: 200,
        message: "Node cache cleared successfully",
      });
    }

    if (action === "clear-supabase-cache") {
      // Get all upload_progress and hidden_files records and clear old ones
      const supabase = getSupabaseClient();
      
      // Clear old upload progress (older than 24 hours)
      const cutoff = new Date();
      cutoff.setHours(cutoff.getHours() - 24);
      
      const { error: uploadError } = await supabase
        .from("upload_progress")
        .delete()
        .lt("updated_at", cutoff.toISOString());
      
      if (uploadError && uploadError.code !== "PGRST116") {
        console.error("Error clearing old uploads:", uploadError);
      }

      return NextResponse.json({
        status: 200,
        message: "Supabase cache cleared successfully",
      });
    }

    if (action === "clear-all") {
      // Clear all caches
      clearCache();
      
      const supabase = getSupabaseClient();
      const cutoff = new Date();
      cutoff.setHours(cutoff.getHours() - 24);
      
      const { error: uploadError } = await supabase
        .from("upload_progress")
        .delete()
        .lt("updated_at", cutoff.toISOString());
      
      if (uploadError && uploadError.code !== "PGRST116") {
        console.error("Error clearing old uploads:", uploadError);
      }

      return NextResponse.json({
        status: 200,
        message: "All caches cleared successfully",
      });
    }

    return NextResponse.json({
      status: 400,
      message: "Invalid action",
    }, { status: 400 });
  } catch (error: any) {
    console.error("Cache management error:", error);
    return NextResponse.json({
      status: 500,
      message: "error",
      error: error?.message,
    }, { status: 500 });
  }
}
