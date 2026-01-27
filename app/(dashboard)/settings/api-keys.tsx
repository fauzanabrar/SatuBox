"use client";

import { useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/use-toast";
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
import { cn } from "@/lib/utils";

type ApiKeyListItem = {
  id: string;
  name: string;
  scope: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  description: string | null;
};

type CreateResponse = {
  id: string;
  key: string;
  name: string;
};

const fetcher = (url: string) => fetch(url).then((res) => res.json());

export default function ApiKeys({ className }: { className?: string }) {
  const { toast } = useToast();
  const { data, isLoading, mutate } = useSWR("/api/v2/api-keys", fetcher);
  const keys: ApiKeyListItem[] = Array.isArray(data?.data) ? data.data : [];

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [newKey, setNewKey] = useState<CreateResponse | null>(null);

  const handleCreate = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) return;
    try {
      setBusy(true);
      const response = await fetch("/api/v2/api-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          description: description.trim() || undefined,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result?.message || "Failed to create API key");
      }
      const payload = result?.data as CreateResponse;
      setNewKey(payload || null);
      setName("");
      setDescription("");
      toast({
        variant: "success",
        title: "API key created",
        description: "Copy the key now. It won't be shown again.",
        duration: 4000,
      });
      await mutate();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Creation failed",
        description: error?.message || "Something went wrong.",
        duration: 5000,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      setBusy(true);
      const response = await fetch(
        `/api/v2/api-keys?id=${encodeURIComponent(id)}`,
        {
          method: "DELETE",
        },
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result?.message || "Failed to delete API key");
      }
      toast({
        variant: "success",
        title: "API key deleted",
        description: "The key has been removed.",
        duration: 3000,
      });
      await mutate();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Delete failed",
        description: error?.message || "Something went wrong.",
        duration: 5000,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cn("rounded-xl bg-muted/30 p-4", className)}>
      <div className="space-y-3">
        <div>
          <p className="text-sm font-medium">Create API Key</p>
          <p className="text-xs text-muted-foreground">
            Name it for future reference. The secret is shown only once.
          </p>
        </div>
        <div className="flex gap-2">
          <Input
            placeholder="Key name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            placeholder="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Button onClick={handleCreate} disabled={busy || !name.trim()}>
            Create
          </Button>
        </div>
      </div>

      <div className="mt-5">
        <p className="text-sm font-medium">Your Keys</p>
        <div className="mt-2 space-y-2 text-sm">
          {isLoading && (
            <p className="text-muted-foreground">Loading keys...</p>
          )}
          {!isLoading && keys.length === 0 && (
            <p className="text-muted-foreground">No API keys yet.</p>
          )}
          {keys.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between rounded-md border px-3 py-2"
            >
              <div className="flex flex-col">
                <span className="font-medium">{item.name}</span>
                <span className="text-xs text-muted-foreground">
                  Scope: {item.scope} · Created:{" "}
                  {new Date(item.created_at).toLocaleString()}{" "}
                  {item.last_used_at
                    ? `· Last used: ${new Date(item.last_used_at).toLocaleString()}`
                    : ""}
                </span>
              </div>
              <Button
                variant="destructive"
                size="sm"
                disabled={busy}
                onClick={() => setPendingDeleteId(item.id)}
              >
                Delete
              </Button>
            </div>
          ))}
        </div>
      </div>

      {/* Newly created key modal */}
      <AlertDialog
        open={Boolean(newKey)}
        onOpenChange={(open) => {
          if (!open) setNewKey(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>API Key Created</AlertDialogTitle>
            <AlertDialogDescription>
              Copy and store this secret now. It won&apos;t be shown again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="rounded-md border bg-muted/40 p-3 text-xs">
            <div className="mb-1 font-medium">{newKey?.name}</div>
            <div className="break-all">{newKey?.key}</div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setNewKey(null)}>
              Close
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (newKey?.key) {
                  navigator.clipboard.writeText(newKey.key).then(() => {
                    toast({
                      variant: "success",
                      title: "Copied",
                      description: "API key copied to clipboard.",
                      duration: 2000,
                    });
                  });
                }
              }}
            >
              Copy
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete confirm modal */}
      <AlertDialog
        open={Boolean(pendingDeleteId)}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete API key?</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={busy}
              onClick={() => {
                if (pendingDeleteId) {
                  handleDelete(pendingDeleteId);
                  setPendingDeleteId(null);
                }
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
