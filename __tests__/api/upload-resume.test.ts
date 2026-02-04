import { jest } from "@jest/globals";

jest.mock("@/lib/next-auth/user-session", () => ({
  getUserSession: jest.fn(),
}));

jest.mock("@/lib/queue/url-upload", () => ({
  getUrlUploadQueue: jest.fn(),
}));

jest.mock("@/lib/supabase/db/upload-progress", () => ({
  updateUploadProgress: jest.fn(),
}));

const { getUserSession } = require("@/lib/next-auth/user-session");
const { getUrlUploadQueue } = require("@/lib/queue/url-upload");
const { updateUploadProgress } = require("@/lib/supabase/db/upload-progress");

describe("Upload resume API", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("resumes single job when owned", async () => {
    (getUserSession as jest.Mock).mockResolvedValue({
      username: "alice",
      role: "user",
    });
    const job = {
      id: "job-1",
      data: { uploaderUsername: "alice" },
      retry: jest.fn(),
    };
    (getUrlUploadQueue as jest.Mock).mockReturnValue({
      getJob: jest.fn().mockResolvedValue(job),
    });

    const { POST } = await import("@/app/api/v2/uploads/route");
    const res = await POST(
      new Request("http://localhost/api/v2/uploads", {
        method: "POST",
        body: JSON.stringify({ action: "resume", uploadId: "job-1" }),
      }),
    );

    expect(res.status).toBe(200);
    expect(job.retry).toHaveBeenCalled();
    expect(updateUploadProgress).toHaveBeenCalledWith("job-1", {
      state: "queued",
      error: undefined,
    });
  });

  it("resumes all failed jobs for owner", async () => {
    (getUserSession as jest.Mock).mockResolvedValue({
      username: "alice",
      role: "user",
    });
    const job1 = {
      id: "job-1",
      data: { uploaderUsername: "alice" },
      retry: jest.fn(),
    };
    const job2 = {
      id: "job-2",
      data: { uploaderUsername: "bob" },
      retry: jest.fn(),
    };

    (getUrlUploadQueue as jest.Mock).mockReturnValue({
      getFailed: jest.fn().mockResolvedValue([job1, job2]),
    });

    const { POST } = await import("@/app/api/v2/uploads/route");
    const res = await POST(
      new Request("http://localhost/api/v2/uploads", {
        method: "POST",
        body: JSON.stringify({ action: "resumeAll" }),
      }),
    );

    expect(res.status).toBe(200);
    expect(job1.retry).toHaveBeenCalled();
    expect(job2.retry).not.toHaveBeenCalled();
    expect(updateUploadProgress).toHaveBeenCalledWith("job-1", {
      state: "queued",
      error: undefined,
    });
  });
});
