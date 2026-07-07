"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/components/ui/use-toast";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useUploadRealtime } from "@/hooks/useUploadRealtime";

type UploadProgress = {
  upload_id: string;
  state: "queued" | "uploading" | "completed" | "error";
  uploaded_bytes?: number;
  total_bytes?: number;
  file_name?: string;
  file_id?: string;
  error?: string;
  created_at?: string;
  updated_at?: string;
};

export default function UploadProgressDialog() {
  const [uploads, setUploads] = useState<UploadProgress[]>([]);
  const [loading, setLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const { toast } = useToast();

  const fetchUploads = async () => {
    try {
      setLoading(true);
      const response = await fetch("/api/v2/uploads");
      const data = await response.json();

      if (data.status === 200) {
        setUploads(data.uploads || []);
      }
    } catch (error: any) {
      console.error("Failed to fetch uploads:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchUploads();
      // Realtime pushes updates; poll on a relaxed interval as a fallback.
      const interval = setInterval(fetchUploads, 15000);
      return () => clearInterval(interval);
    }
  }, [isOpen]);

  // Live updates via Supabase Realtime (RLS-scoped to this user); refetches the
  // list on any upload_progress change. Degrades to the polling above.
  useUploadRealtime(fetchUploads, isOpen);

  const handleCancel = async (uploadId: string) => {
    try {
      setCancelling(uploadId);
      const response = await fetch("/api/v2/uploads", {
        method: "DELETE",
        body: JSON.stringify({ uploadId }),
      });

      const data = await response.json();

      if (data.status === 200) {
        toast({
          variant: "success",
          title: "Upload Cancelled",
          duration: 3000,
        });
        fetchUploads();
      } else {
        throw new Error(data.message || "Failed to cancel upload");
      }
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Failed to Cancel",
        description: error.message,
        duration: 5000,
      });
    } finally {
      setCancelling(null);
    }
  };

  const getProgressPercentage = (upload: UploadProgress) => {
    if (!upload.total_bytes || upload.total_bytes === 0) return 0;
    return Math.round(
      ((upload.uploaded_bytes || 0) / upload.total_bytes) * 100,
    );
  };

  const formatBytes = (bytes?: number) => {
    if (!bytes) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + " " + sizes[i];
  };

  const getStatusIcon = (state: UploadProgress["state"]) => {
    switch (state) {
      case "uploading":
        return <Loader className="h-5 w-5 animate-spin text-blue-500" />;
      case "completed":
        return <CheckCircle2 className="h-5 w-5 text-green-500" />;
      case "error":
        return <AlertCircle className="h-5 w-5 text-red-500" />;
      case "queued":
      default:
        return <Download className="h-5 w-5 text-gray-500" />;
    }
  };

  const getStatusText = (state: UploadProgress["state"]) => {
    switch (state) {
      case "uploading":
        return "Uploading...";
      case "completed":
        return "Completed";
      case "error":
        return "Error";
      case "queued":
      default:
        return "Queued";
    }
  };

  const activeUploads = uploads.filter((u) => u.state !== "completed");

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="relative">
          <Download className="mr-2 h-4 w-4" />
          Uploads
          {activeUploads.length > 0 && (
            <span className="absolute -right-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-xs text-white">
              {activeUploads.length}
            </span>
          )}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-96 max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Upload Progress</DialogTitle>
        </DialogHeader>

        {loading && uploads.length === 0 ? (
          <div className="flex items-center justify-center py-8">
            <Loader className="h-8 w-8 animate-spin text-gray-400" />
          </div>
        ) : uploads.length === 0 ? (
          <div className="py-8 text-center text-gray-500">
            No active uploads
          </div>
        ) : (
          <div className="space-y-4">
            {uploads.map((upload) => {
              const percentage = getProgressPercentage(upload);
              const isError = upload.state === "error";

              return (
                <div
                  key={upload.upload_id}
                  className={`rounded-lg border p-4 ${
                    isError ? "border-red-200 bg-red-50" : "bg-gray-50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex flex-1 items-start gap-3">
                      {getStatusIcon(upload.state)}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="truncate font-medium">
                            {upload.file_name || "Unnamed file"}
                          </p>
                          <span className="whitespace-nowrap text-sm text-gray-500">
                            {getStatusText(upload.state)}
                          </span>
                        </div>

                        {isError ? (
                          <p className="mt-1 text-sm text-red-600">
                            {upload.error || "Upload failed"}
                          </p>
                        ) : (
                          <>
                            <div className="mt-2">
                              <Progress value={percentage} className="h-2" />
                            </div>
                            <div className="mt-1 flex items-center justify-between">
                              <p className="text-xs text-gray-500">
                                {formatBytes(upload.uploaded_bytes)} /{" "}
                                {formatBytes(upload.total_bytes)}
                              </p>
                              <p className="text-xs text-gray-500">
                                {percentage}%
                              </p>
                            </div>
                          </>
                        )}
                      </div>
                    </div>

                    {upload.state !== "completed" && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleCancel(upload.upload_id)}
                        disabled={cancelling === upload.upload_id}
                      >
                        {cancelling === upload.upload_id ? (
                          <Loader className="h-4 w-4 animate-spin" />
                        ) : (
                          <X className="h-4 w-4" />
                        )}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
