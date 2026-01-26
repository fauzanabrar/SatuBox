"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/use-toast";
import { AlertCircle, Loader, Trash2, Eye } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";

type HiddenFile = {
  file_id: string;
  username: string;
  hidden_at: string;
  reason?: string;
};

export default function HiddenFilesManagementPage() {
  const [hiddenFiles, setHiddenFiles] = useState<HiddenFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [showConfirm, setShowConfirm] = useState<{
    type: "single" | "user" | "all";
    username?: string;
    fileId?: string;
  } | null>(null);
  const { toast } = useToast();

  const fetchHiddenFiles = async () => {
    try {
      setLoading(true);
      const response = await fetch("/api/admin/hidden-files");
      const data = await response.json();

      if (data.status === 200) {
        setHiddenFiles(data.hiddenFiles || []);
      } else {
        throw new Error(data.message);
      }
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Error Loading",
        description: error.message,
        duration: 5000,
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHiddenFiles();
  }, []);

  const handleDelete = async () => {
    if (!showConfirm) return;

    try {
      setDeleting("loading");

      if (showConfirm.type === "all") {
        const response = await fetch("/api/admin/hidden-files", {
          method: "POST",
          body: JSON.stringify({ action: "clear-all" }),
        });

        const data = await response.json();

        if (data.status === 200) {
          toast({
            variant: "success",
            title: "Success",
            description: data.message,
            duration: 3000,
          });
          fetchHiddenFiles();
        } else {
          throw new Error(data.message);
        }
      } else if (showConfirm.type === "user") {
        const response = await fetch("/api/admin/hidden-files", {
          method: "POST",
          body: JSON.stringify({
            action: "delete-all-for-user",
            username: showConfirm.username,
          }),
        });

        const data = await response.json();

        if (data.status === 200) {
          toast({
            variant: "success",
            title: "Success",
            description: data.message,
            duration: 3000,
          });
          fetchHiddenFiles();
        } else {
          throw new Error(data.message);
        }
      } else if (showConfirm.type === "single") {
        const response = await fetch("/api/admin/hidden-files", {
          method: "DELETE",
          body: JSON.stringify({
            fileId: showConfirm.fileId,
            username: showConfirm.username,
          }),
        });

        const data = await response.json();

        if (data.status === 200) {
          toast({
            variant: "success",
            title: "Success",
            description: data.message,
            duration: 3000,
          });
          fetchHiddenFiles();
        } else {
          throw new Error(data.message);
        }
      }

      setShowConfirm(null);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message,
        duration: 5000,
      });
    } finally {
      setDeleting(null);
    }
  };

  const groupedByUser = hiddenFiles.reduce((acc, file) => {
    if (!acc[file.username]) {
      acc[file.username] = [];
    }
    acc[file.username].push(file);
    return acc;
  }, {} as Record<string, HiddenFile[]>);

  const usernames = Object.keys(groupedByUser);

  return (
    <div className="container mx-auto max-w-2xl py-6 px-4 space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Hidden Files Management</h1>
        <p className="text-gray-600 mt-2">
          Manage files that couldn't be deleted from Google Drive due to permission restrictions
        </p>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader className="h-8 w-8 animate-spin text-gray-400" />
        </div>
      ) : hiddenFiles.length === 0 ? (
        <Card className="p-8 text-center bg-green-50 border-green-200">
          <Eye className="h-12 w-12 text-green-600 mx-auto mb-3" />
          <p className="text-lg font-semibold text-green-900">No Hidden Files</p>
          <p className="text-sm text-green-800 mt-1">
            All files that couldn't be deleted have been cleaned up!
          </p>
        </Card>
      ) : (
        <>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-lg font-semibold">
                Total: <Badge>{hiddenFiles.length}</Badge> files
              </p>
              <p className="text-sm text-gray-600">
                From <Badge variant="outline">{usernames.length}</Badge> users
              </p>
            </div>
            <Button
              variant="destructive"
              onClick={() =>
                setShowConfirm({
                  type: "all",
                })
              }
              disabled={deleting !== null}
            >
              {deleting === "loading" ? (
                <>
                  <Loader className="mr-2 h-4 w-4 animate-spin" />
                  Clearing...
                </>
              ) : (
                <>
                  <Trash2 className="mr-2 h-4 w-4" />
                  Clear All
                </>
              )}
            </Button>
          </div>

          <div className="space-y-6">
            {usernames.map((username) => (
              <Card key={username} className="p-4">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="font-semibold text-lg">@{username}</h3>
                    <p className="text-sm text-gray-600">
                      {groupedByUser[username].length} hidden files
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setShowConfirm({
                        type: "user",
                        username,
                      })
                    }
                    disabled={deleting !== null}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete All
                  </Button>
                </div>

                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {groupedByUser[username].map((file) => (
                    <div
                      key={`${file.file_id}-${file.username}`}
                      className="flex items-center justify-between p-2 bg-gray-50 rounded border border-gray-200 text-sm"
                    >
                      <div className="flex-1 min-w-0">
                        <p className="font-mono text-xs truncate text-gray-600">
                          {file.file_id}
                        </p>
                        {file.reason && (
                          <p className="text-xs text-gray-500 mt-1">
                            {file.reason}
                          </p>
                        )}
                        <p className="text-xs text-gray-400 mt-1">
                          {new Date(file.hidden_at).toLocaleString()}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setShowConfirm({
                            type: "single",
                            fileId: file.file_id,
                            username,
                          })
                        }
                        disabled={deleting !== null}
                      >
                        <Trash2 className="h-4 w-4 text-red-600" />
                      </Button>
                    </div>
                  ))}
                </div>
              </Card>
            ))}
          </div>
        </>
      )}

      <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 flex gap-3">
        <AlertCircle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
        <div className="text-sm text-amber-800">
          <p className="font-semibold mb-1">What are hidden files?</p>
          <p className="mb-2">
            Files that couldn't be deleted from Google Drive due to permission restrictions. 
            Users can't see these files in their view, but they still exist in Google Drive.
          </p>
          <p>Deleting them here only removes the record from the database, not from Google Drive.</p>
        </div>
      </div>

      <AlertDialog open={showConfirm !== null} onOpenChange={() => setShowConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Hidden Files?</AlertDialogTitle>
            <AlertDialogDescription>
              {showConfirm?.type === "all" && (
                <>
                  This will delete ALL {hiddenFiles.length} hidden files from the database.
                  The files will still exist in Google Drive.
                </>
              )}
              {showConfirm?.type === "user" && (
                <>
                  This will delete all hidden files for user @{showConfirm.username}.
                  The files will still exist in Google Drive.
                </>
              )}
              {showConfirm?.type === "single" && (
                <>
                  This will delete this hidden file from the database.
                  The file will still exist in Google Drive.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
