"use client";

import { Loader, PackageOpen, Radio, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatBytes } from "@/lib/formatters/bytes";
import { useObjects } from "@/hooks/useObjects";

export default function ObjectsBrowser() {
  const { objects, loading, error, live, refresh } = useObjects();

  return (
    <div className="container mx-auto max-w-4xl space-y-6 px-4 py-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-3xl font-bold">Objects</h1>
            {live && (
              <Badge variant="secondary" className="gap-1">
                <Radio className="h-3 w-3 text-green-500" /> Live
              </Badge>
            )}
          </div>
          <p className="mt-2 text-gray-600">
            Objects stored through the API (<code>/api/v2/objects</code>). This
            list updates in real time.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => refresh()}
          disabled={loading}
          className="shrink-0"
        >
          <RefreshCw
            className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`}
          />
          Refresh
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      )}

      <Card className="overflow-hidden p-0">
        {loading && objects.length === 0 ? (
          <div className="flex items-center justify-center py-16">
            <Loader className="h-8 w-8 animate-spin text-gray-400" />
          </div>
        ) : objects.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-gray-500">
            <PackageOpen className="h-8 w-8" />
            <p className="text-sm">
              No objects yet. Upload one with{" "}
              <code>PUT /api/v2/objects/&lt;key&gt;</code>.
            </p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Key</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="text-right">Size</TableHead>
                <TableHead className="text-right">Updated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {objects.map((o) => (
                <TableRow key={o.object_key}>
                  <TableCell className="break-all font-medium">
                    {o.object_key}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {o.content_type ?? "—"}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    {formatBytes(o.size_bytes)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right text-muted-foreground">
                    {new Date(o.updated_at).toLocaleString()}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      <p className="text-xs text-muted-foreground">
        {objects.length} object{objects.length === 1 ? "" : "s"} · scoped to
        your account via row-level security.
      </p>
    </div>
  );
}
