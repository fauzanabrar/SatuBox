"use client";
import { useMemo, useState } from "react";
import useSWRList from "@/hooks/useSWRList";
import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import { UserSession } from "@/types/api/auth";

const BreadcumbsSWR = dynamic(() => import("./breadcumbs"), {
  ssr: false,
});

const RefreshButtonSWR = dynamic(() => import("./refresh-button"), {
  ssr: false,
});

const ListData = dynamic(() => import("./list-data"), { ssr: false });

const UploadProgressDialog = dynamic(() => import("../upload-progress-dialog"), {
  ssr: false,
});

type ListSWRProps = {
  userSession: UserSession;
  canScroll?: boolean;
  type?: "list" | "grid";
};

export default function ListSWR({
  userSession,
  canScroll = false,
  type = "grid",
}: ListSWRProps) {
  // Set the Folder id
  const pathnames = usePathname();
  const lastPath = pathnames.split("/").pop();

  let folderId = "";

  if (lastPath !== "list" && lastPath) {
    folderId = lastPath;
  }

  const [refreshClicked, setRefreshClicked] = useState<boolean>(true);

  const { data, error, mutate, isLoading } = useSWRList({
    folderId: folderId || undefined,
    setRefreshClicked,
  });

  const handleRefresh = async () => {
    try {
      // Clear cache on server
      const url = folderId
        ? `/api/v2/drive/${folderId}?clear=true`
        : "/api/v2/drive?clear=true";
      await fetch(url);
      
      // Force revalidation with fresh data
      setRefreshClicked(true);
      await mutate(undefined, { revalidate: true });
    } catch (error) {
      console.error("Refresh error:", error);
    }
  };

  const loading = refreshClicked || isLoading;

  const dataItems = useMemo(() => data?.files, [data?.files]);

  return (
    <div className="relative">
      <div className="flex w-full items-center gap-2">
        <div className="w-[90%] grow">
          <BreadcumbsSWR items={data.parents} />
        </div>
        <div className="shrink flex gap-2">
          <UploadProgressDialog />
          <RefreshButtonSWR handleClick={handleRefresh} />
        </div>
      </div>
      <ListData
        {...{ dataItems, loading, error, folderId, userSession, canScroll }}
      />
    </div>
  );
}
