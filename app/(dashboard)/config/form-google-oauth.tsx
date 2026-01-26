"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/use-toast";
import { Loader2, CheckCircle2, XCircle, AlertCircle } from "lucide-react";

type TokenStatus = "valid" | "invalid" | "unknown" | "checking";

export default function FormGoogleOAuth() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [refreshToken, setRefreshToken] = useState("");
  const [currentToken, setCurrentToken] = useState<string>("");
  const [tokenUpdatedAt, setTokenUpdatedAt] = useState<string>("");
  const [tokenStatus, setTokenStatus] = useState<TokenStatus>("unknown");

  useEffect(() => {
    fetchCurrentSettings();
  }, []);

  const fetchCurrentSettings = async () => {
    try {
      const response = await fetch("/api/settings");
      const data = await response.json();
      
      if (response.ok && data.settings) {
        const tokenSetting = data.settings.google_oauth_refresh_token;
        const token = tokenSetting?.value || "";
        const updatedAt = tokenSetting?.updated_at || "";
        
        setCurrentToken(token);
        setTokenUpdatedAt(updatedAt);
      }
    } catch (error) {
      console.error("Failed to fetch settings:", error);
    }
  };

  const checkTokenStatus = async () => {
    if (!currentToken) {
      setTokenStatus("unknown");
      return;
    }

    setTokenStatus("checking");
    
    try {
      // Test the token by making a simple Drive API request
      const response = await fetch("/api/v2/drive");
      
      if (response.ok) {
        setTokenStatus("valid");
      } else {
        const data = await response.json();
        if (data.error?.includes("invalid_grant") || data.error?.includes("unauthorized")) {
          setTokenStatus("invalid");
        } else {
          setTokenStatus("unknown");
        }
      }
    } catch (error) {
      setTokenStatus("unknown");
    }
  };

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
        setCurrentToken(refreshToken.trim());
        // Check the new token status
        setTimeout(checkTokenStatus, 1000);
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

  const getStatusIcon = () => {
    switch (tokenStatus) {
      case "valid":
        return <CheckCircle2 className="h-4 w-4 text-green-600" />;
      case "invalid":
        return <XCircle className="h-4 w-4 text-red-600" />;
      case "checking":
        return <Loader2 className="h-4 w-4 animate-spin text-blue-600" />;
      default:
        return <AlertCircle className="h-4 w-4 text-gray-400" />;
    }
  };

  const getStatusText = () => {
    switch (tokenStatus) {
      case "valid":
        return "Token is valid";
      case "invalid":
        return "Token is invalid or expired";
      case "checking":
        return "Checking...";
      default:
        return "Not checked";
    }
  };

  const getStatusColor = () => {
    switch (tokenStatus) {
      case "valid":
        return "text-green-600";
      case "invalid":
        return "text-red-600";
      case "checking":
        return "text-blue-600";
      default:
        return "text-gray-500";
    }
  };

  const getTokenAge = () => {
    if (!tokenUpdatedAt) return null;
    
    const updated = new Date(tokenUpdatedAt);
    const now = new Date();
    const daysDiff = Math.floor((now.getTime() - updated.getTime()) / (1000 * 60 * 60 * 24));
    
    return daysDiff;
  };

  const getTokenAgeWarning = () => {
    const age = getTokenAge();
    if (age === null) return null;
    
    // Google expires unused tokens after ~180 days (6 months)
    if (age > 150) {
      return { level: "danger", message: `Token is ${age} days old - may expire soon!` };
    } else if (age > 90) {
      return { level: "warning", message: `Token is ${age} days old` };
    }
    
    return { level: "info", message: `Last updated ${age} days ago` };
  };

  const formatDate = (dateString: string) => {
    if (!dateString) return "Unknown";
    const date = new Date(dateString);
    return date.toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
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

      <div className="rounded-lg border bg-muted/50 p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex-1">
            <h4 className="text-sm font-semibold">Current Token Status</h4>
            <p className="text-xs text-muted-foreground">
              {currentToken ? `Token: ${currentToken.slice(0, 20)}...` : "No token configured"}
            </p>
            {tokenUpdatedAt && (
              <p className="mt-1 text-xs text-muted-foreground">
                Updated: {formatDate(tokenUpdatedAt)}
              </p>
            )}
            {getTokenAgeWarning() && (
              <div className={`mt-2 flex items-center gap-1 text-xs ${
                getTokenAgeWarning()!.level === "danger" ? "text-red-600" :
                getTokenAgeWarning()!.level === "warning" ? "text-orange-600" :
                "text-blue-600"
              }`}>
                <AlertCircle className="h-3 w-3" />
                <span>{getTokenAgeWarning()!.message}</span>
              </div>
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={checkTokenStatus}
            disabled={!currentToken || tokenStatus === "checking"}
          >
            {tokenStatus === "checking" ? (
              <Loader2 className="mr-2 h-3 w-3 animate-spin" />
            ) : null}
            Check Status
          </Button>
        </div>
        <div className={`flex items-center gap-2 text-sm ${getStatusColor()}`}>
          {getStatusIcon()}
          <span>{getStatusText()}</span>
        </div>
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
