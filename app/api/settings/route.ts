import { NextRequest, NextResponse } from "next/server";
import { getUserSession } from "@/lib/next-auth/user-session";
import {
  getAllSystemSettings,
  updateSystemSetting,
} from "@/lib/supabase/db/system-settings";

export const runtime = "nodejs";

// GET - Get all system settings
export async function GET(request: NextRequest) {
  try {
    const userSession = await getUserSession();

    if (!userSession || userSession.role !== "admin") {
      return NextResponse.json(
        {
          status: 403,
          message: "Forbidden - Admin access required",
        },
        { status: 403 }
      );
    }

    const settings = await getAllSystemSettings();

    return NextResponse.json({
      status: 200,
      message: "success",
      settings,
    });
  } catch (error: any) {
    return NextResponse.json(
      {
        status: 500,
        message: "error",
        error: error?.message ?? "Failed to get system settings",
      },
      { status: 500 }
    );
  }
}

// PUT - Update system settings
export async function PUT(request: NextRequest) {
  try {
    const userSession = await getUserSession();

    if (!userSession || userSession.role !== "admin") {
      return NextResponse.json(
        {
          status: 403,
          message: "Forbidden - Admin access required",
        },
        { status: 403 }
      );
    }

    const body = await request.json();
    const { key, value } = body;

    if (!key || typeof key !== "string") {
      return NextResponse.json(
        {
          status: 400,
          message: "Bad Request - key is required",
        },
        { status: 400 }
      );
    }

    if (typeof value !== "string") {
      return NextResponse.json(
        {
          status: 400,
          message: "Bad Request - value must be a string",
        },
        { status: 400 }
      );
    }

    // Validate allowed keys
    const allowedKeys = [
      "google_oauth_refresh_token",
      "google_oauth_client_id",
      "google_oauth_client_secret",
    ];

    if (!allowedKeys.includes(key)) {
      return NextResponse.json(
        {
          status: 400,
          message: `Bad Request - Invalid key. Allowed: ${allowedKeys.join(", ")}`,
        },
        { status: 400 }
      );
    }

    await updateSystemSetting(key as any, value);

    return NextResponse.json({
      status: 200,
      message: "Setting updated successfully",
      key,
    });
  } catch (error: any) {
    return NextResponse.json(
      {
        status: 500,
        message: "error",
        error: error?.message ?? "Failed to update system setting",
      },
      { status: 500 }
    );
  }
}
