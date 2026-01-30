import { NextRequest } from "next/server";
import { jest } from "@jest/globals";

// Mocks
jest.mock("@/lib/next-auth/user-session", () => ({
  getUserSession: jest.fn(),
}));

jest.mock("@supabase/supabase-js", () => ({
  createClient: jest.fn(),
}));

jest.mock("@/lib/api/middleware", () => ({
  // Bypass API-key middleware; just return handler directly
  apiRoute:
    (handler: any) =>
    (...args: any[]) =>
      handler(...args),
}));

jest.mock("@/lib/supabase/db/upload-progress", () => ({
  getUploadProgress: jest.fn(),
}));

const { getUserSession } = require("@/lib/next-auth/user-session");
const { createClient } = require("@supabase/supabase-js");
const { getUploadProgress } = require("@/lib/supabase/db/upload-progress");

describe("Upload progress authorization", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-key";
  });

  const buildSelectClient = (data: any[] = [], expectOr: boolean = true) => {
    const order = jest.fn().mockResolvedValue({ data, error: null });
    const or = jest.fn().mockReturnThis();
    const builder = {
      select: jest.fn().mockReturnThis(),
      in: jest.fn().mockReturnThis(),
      or,
      order,
    };
    (createClient as jest.Mock).mockReturnValue({
      from: jest.fn().mockReturnValue(builder),
    });
    return { order, or };
  };

  it("GET /api/v2/uploads filters to owner for non-admin", async () => {
    (getUserSession as jest.Mock).mockResolvedValue({
      username: "alice",
      role: "user",
    });
    const { or } = buildSelectClient([{ upload_id: "1" }], true);

    const { GET } = await import("@/app/api/v2/uploads/route");
    const res = await GET();
    expect(res.status).toBe(200);
    expect(or).toHaveBeenCalledWith(
      "uploader_username.eq.alice,storage_owner_username.eq.alice",
    );
  });

  it("GET /api/v2/uploads does not filter for admin", async () => {
    (getUserSession as jest.Mock).mockResolvedValue({
      username: "admin",
      role: "admin",
    });
    const { or } = buildSelectClient([{ upload_id: "1" }], false);

    const { GET } = await import("@/app/api/v2/uploads/route");
    const res = await GET();
    expect(res.status).toBe(200);
    expect(or).not.toHaveBeenCalled();
  });

  it("DELETE /api/v2/uploads forbids non-owner", async () => {
    (getUserSession as jest.Mock).mockResolvedValue({
      username: "alice",
      role: "user",
    });

    const maybeSingle = jest.fn().mockResolvedValue({
      data: {
        uploader_username: "bob",
        storage_owner_username: "carol",
      },
      error: null,
    });
    const selectBuilder = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnValue({ maybeSingle }),
    };

    const deleteBuilder = {
      delete: jest.fn().mockReturnThis(),
      eq: jest.fn().mockResolvedValue({ error: null }),
    };

    (createClient as jest.Mock).mockReturnValue({
      from: jest
        .fn()
        .mockImplementationOnce(() => selectBuilder)
        .mockImplementationOnce(() => deleteBuilder),
    });

    const { DELETE } = await import("@/app/api/v2/uploads/route");
    const res = await DELETE(
      new Request("http://localhost/api/v2/uploads", {
        method: "DELETE",
        body: JSON.stringify({ uploadId: "job-1" }),
      }),
    );

    expect(res.status).toBe(403);
    expect(deleteBuilder.eq).not.toHaveBeenCalled();
  });

  it("DELETE /api/v2/uploads allows owner", async () => {
    (getUserSession as jest.Mock).mockResolvedValue({
      username: "alice",
      role: "user",
    });

    const maybeSingle = jest.fn().mockResolvedValue({
      data: {
        uploader_username: "alice",
        storage_owner_username: "carol",
      },
      error: null,
    });
    const selectBuilder = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnValue({ maybeSingle }),
    };

    const deleteEq = jest.fn().mockResolvedValue({ error: null });
    const deleteBuilder = {
      delete: jest.fn().mockReturnThis(),
      eq: deleteEq,
    };

    (createClient as jest.Mock).mockReturnValue({
      from: jest
        .fn()
        .mockImplementationOnce(() => selectBuilder)
        .mockImplementationOnce(() => deleteBuilder),
    });

    const { DELETE } = await import("@/app/api/v2/uploads/route");
    const res = await DELETE(
      new Request("http://localhost/api/v2/uploads", {
        method: "DELETE",
        body: JSON.stringify({ uploadId: "job-1" }),
      }),
    );

    expect(res.status).toBe(200);
    expect(deleteEq).toHaveBeenCalledWith("upload_id", "job-1");
  });

  it("GET /api/v2/upload/progress/[id] blocks other users", async () => {
    (getUserSession as jest.Mock).mockResolvedValue({
      username: "alice",
      role: "user",
    });
    (getUploadProgress as jest.Mock).mockResolvedValue({
      upload_id: "job-1",
      state: "queued",
      uploader_username: "bob",
      storage_owner_username: "carol",
      uploaded_bytes: 0,
      total_bytes: 0,
    });

    const { GET } = await import("@/app/api/v2/upload/progress/[id]/route");

    const res = await GET(
      new NextRequest("http://localhost/api/v2/upload/progress/job-1"),
      { params: Promise.resolve({ id: ["job-1"] }) },
    );

    expect(res.status).toBe(401);
  });
});
