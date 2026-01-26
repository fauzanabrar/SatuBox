"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/use-toast";
import { Loader2 } from "lucide-react";

export default function FormGoogleOAuth() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [refreshToken, setRefreshToken] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!refreshToken.trim()) {
      toast({
        title: "Error",
        description: "Refresh token is required",
        variant: "destructive",
      });
      return;
    }

    setLoading(true);

    try {
      const response = await fetch("/api/settings", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          key: "google_oauth_refresh_token",
          value: refreshToken.trim(),
        }),
      });

      const data = await response.json();

      if (response.ok) {
        toast({
          title: "Success",
          description: "Google OAuth refresh token updated successfully",
        });
        setRefreshToken("");
      } else {
        toast({
          title: "Error",
          description: data.message || "Failed to update token",
          variant: "destructive",
        });
      }
    } catch (error) {
      toast({
        title: "Error",
        description: "An unexpected error occurred",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 dark:border-blue-900 dark:bg-blue-950">
        <h4 className="mb-2 text-sm font-semibold text-blue-900 dark:text-blue-100">
          📖 How to Generate New Refresh Token
        </h4>
        <ol className="space-y-1.5 text-xs text-blue-800 dark:text-blue-200">
          <li>
            1. Go to{" "}
            <a
              href="https://developers.google.com/oauthplayground/"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium underline"
            >
              OAuth Playground
            </a>
          </li>
          <li>
            2. Click gear icon ⚙️ (top right) → Check "Use your own OAuth
            credentials"
          </li>
          <li>3. Enter your OAuth Client ID and Client Secret</li>
          <li>
            4. In left panel: Select "Drive API v3" →{" "}
            <code className="rounded bg-blue-100 px-1 dark:bg-blue-900">
              https://www.googleapis.com/auth/drive
            </code>
          </li>
          <li>5. Click "Authorize APIs" → Sign in with Google account</li>
          <li>6. Click "Exchange authorization code for tokens"</li>
          <li>7. Copy the "Refresh token" and paste below</li>
        </ol>
        <p className="mt-3 text-xs text-blue-700 dark:text-blue-300">
          ⚠️ <strong>When to update:</strong> When you see "invalid_grant"
          errors in logs (token expired/revoked)
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="refresh-token">Google OAuth Refresh Token</Label>
          <Input
            id="refresh-token"
            type="text"
            value={refreshToken}
            onChange={(e) => setRefreshToken(e.target.value)}
            placeholder="1//0gqwertyuiop..."
            disabled={loading}
          />
          <p className="text-xs text-muted-foreground">
            Changes take effect immediately - no redeployment needed
          </p>
        </div>

        <Button type="submit" disabled={loading}>
          {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Update Token
        </Button>
      </form>
    </div>
  );
}
