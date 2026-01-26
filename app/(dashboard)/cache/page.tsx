"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/use-toast";
import { AlertCircle, Loader, Trash2 } from "lucide-react";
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

export default function CacheManagementPage() {
  const [loading, setLoading] = useState<string | null>(null);
  const [showConfirm, setShowConfirm] = useState<string | null>(null);
  const { toast } = useToast();

  const handleClearCache = async (action: string) => {
    try {
      setLoading(action);
      const response = await fetch("/api/admin/cache", {
        method: "POST",
        body: JSON.stringify({ action }),
      });

      const data = await response.json();

      if (data.status === 200) {
        toast({
          variant: "success",
          title: "Success",
          description: data.message,
          duration: 3000,
        });
        setShowConfirm(null);
      } else {
        throw new Error(data.message);
      }
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message,
        duration: 5000,
      });
    } finally {
      setLoading(null);
    }
  };

  const cacheOptions = [
    {
      id: "clear-node-cache",
      title: "Clear Node Cache",
      description: "Clears in-memory cache used for Google Drive file listings",
      color: "bg-blue-50 border-blue-200",
    },
    {
      id: "clear-supabase-cache",
      title: "Clear Supabase Cache",
      description: "Clears old upload progress records (older than 24 hours)",
      color: "bg-green-50 border-green-200",
    },
    {
      id: "clear-all",
      title: "Clear All Server Caches",
      description: "Clears both Node cache and old Supabase records",
      color: "bg-red-50 border-red-200",
    },
  ];

  const handleClearLocalStorage = () => {
    try {
      // Clear all localStorage
      localStorage.clear();
      sessionStorage.clear();
      
      toast({
        variant: "success",
        title: "Success",
        description: "Local storage cleared successfully",
        duration: 3000,
      });
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to clear local storage",
        duration: 5000,
      });
    }
  };

  const handleHardRefresh = async () => {
    try {
      setLoading("hard-refresh");
      
      // Clear server caches
      await handleClearCache("clear-all");
      
      // Clear client-side caches
      localStorage.clear();
      sessionStorage.clear();
      
      // Hard refresh the page
      setTimeout(() => {
        window.location.href = "/list";
      }, 500);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message,
        duration: 5000,
      });
      setLoading(null);
    }
  };

  return (
    <div className="container mx-auto max-w-2xl py-6 px-4 space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Cache Management</h1>
        <p className="text-gray-600 mt-2">
          Manage and clear application caches for debugging and testing
        </p>
      </div>

      <div className="grid gap-4">
        {cacheOptions.map((option) => (
          <Card
            key={option.id}
            className={`p-4 border ${option.color}`}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-semibold">{option.title}</h3>
                <p className="text-sm text-gray-600 mt-1">
                  {option.description}
                </p>
              </div>
              <Button
                variant="outline"
                onClick={() => setShowConfirm(option.id)}
                disabled={loading !== null}
                className="shrink-0"
              >
                {loading === option.id ? (
                  <>
                    <Loader className="mr-2 h-4 w-4 animate-spin" />
                    Clearing...
                  </>
                ) : (
                  <>
                    <Trash2 className="mr-2 h-4 w-4" />
                    Clear
                  </>
                )}
              </Button>
            </div>
          </Card>
        ))}
      </div>

      <div className="border-t pt-6 space-y-4">
        <h2 className="text-xl font-semibold">Client-Side Cache</h2>
        
        <Card className="p-4 border-orange-200 bg-orange-50">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="font-semibold">Clear Local Storage</h3>
              <p className="text-sm text-gray-600 mt-1">
                Clears browser local/session storage (file lists, user preferences)
              </p>
            </div>
            <Button
              variant="outline"
              onClick={() => setShowConfirm("clear-local")}
              disabled={loading !== null}
              className="shrink-0"
            >
              {loading === "clear-local" ? (
                <>
                  <Loader className="mr-2 h-4 w-4 animate-spin" />
                  Clearing...
                </>
              ) : (
                <>
                  <Trash2 className="mr-2 h-4 w-4" />
                  Clear
                </>
              )}
            </Button>
          </div>
        </Card>

        <Card className="p-4 border-purple-200 bg-purple-50">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="font-semibold">Hard Reset (Nuclear Option)</h3>
              <p className="text-sm text-gray-600 mt-1">
                Clears ALL caches (server + client) and redirects to file list
              </p>
            </div>
            <Button
              variant="destructive"
              onClick={() => setShowConfirm("hard-refresh")}
              disabled={loading !== null}
              className="shrink-0"
            >
              {loading === "hard-refresh" ? (
                <>
                  <Loader className="mr-2 h-4 w-4 animate-spin" />
                  Resetting...
                </>
              ) : (
                <>
                  <Trash2 className="mr-2 h-4 w-4" />
                  Hard Reset
                </>
              )}
            </Button>
          </div>
        </Card>
      </div>

      <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 flex gap-3">
        <AlertCircle className="h-5 w-5 text-blue-600 shrink-0 mt-0.5" />
        <div className="text-sm text-blue-800">
          <p className="font-semibold mb-1">When to use cache clearing:</p>
          <ul className="list-disc pl-5 space-y-1 text-xs">
            <li>After making changes to file structures in Google Drive</li>
            <li>When testing file upload/delete operations</li>
            <li>If you notice stale data or inconsistencies</li>
            <li>After large bulk operations</li>
          </ul>
        </div>
      </div>

      <AlertDialog open={showConfirm !== null} onOpenChange={() => setShowConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear Cache?</AlertDialogTitle>
            <AlertDialogDescription>
              {showConfirm === "hard-refresh" ? (
                "This will clear ALL caches and redirect you to the file list. Use this as a last resort."
              ) : showConfirm === "clear-local" ? (
                "This will clear all browser local storage. You'll need to re-login if session expires."
              ) : (
                "This action will clear the selected cache. This is safe and won't delete any user data."
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (showConfirm === "hard-refresh") {
                  handleHardRefresh();
                } else if (showConfirm === "clear-local") {
                  handleClearLocalStorage();
                } else if (showConfirm) {
                  handleClearCache(showConfirm);
                }
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Clear
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
