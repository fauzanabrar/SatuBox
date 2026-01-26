"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Download, Loader, Trash2, X } from "lucide-react";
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
      // Poll every 2 seconds while dialog is open
      const interval = setInterval(fetchUploads, 2000);
      return () => clearInterval(interval);
    }
  }, [isOpen]);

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
    return Math.round(((upload.uploaded_bytes || 0) / upload.total_bytes) * 100);
  };

  const formatBytes = (bytes?: number) => {
    if (!bytes) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round(bytes / Math.pow(k, i) * 100) / 100 + " " + sizes[i];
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

  const activeUploads = uploads.filter(u => u.state !== "completed");

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="relative">
          <Download className="mr-2 h-4 w-4" />
          Uploads
          {activeUploads.length > 0 && (
            <span className="absolute -top-2 -right-2 h-5 w-5 bg-red-500 text-white text-xs rounded-full flex items-center justify-center">
              {activeUploads.length}
            </span>
          )}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl max-h-96 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Upload Progress</DialogTitle>
        </DialogHeader>

        {loading && uploads.length === 0 ? (
          <div className="flex items-center justify-center py-8">
            <Loader className="h-8 w-8 animate-spin text-gray-400" />
          </div>
        ) : uploads.length === 0 ? (
          <div className="text-center py-8 text-gray-500">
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
                  className={`border rounded-lg p-4 ${
                    isError ? "bg-red-50 border-red-200" : "bg-gray-50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 flex-1">
                      {getStatusIcon(upload.state)}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="font-medium truncate">
                            {upload.file_name || "Unnamed file"}
                          </p>
                          <span className="text-sm text-gray-500 whitespace-nowrap">
                            {getStatusText(upload.state)}
                          </span>
                        </div>

                        {isError ? (
                          <p className="text-sm text-red-600 mt-1">
                            {upload.error || "Upload failed"}
                          </p>
                        ) : (
                          <>
                            <div className="mt-2">
                              <Progress value={percentage} className="h-2" />
                            </div>
                            <div className="flex items-center justify-between mt-1">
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
