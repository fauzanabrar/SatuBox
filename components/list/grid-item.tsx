import { FileDrive } from "@/types/api/file";
import { LucideLock, LucideMoreVertical, Link, Download } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem,
} from "../ui/dropdown-menu";
import { useMemo, useRef, useState, useCallback, memo } from "react";
import { mutateList } from "@/hooks/useSWRList";
import dynamic from "next/dynamic";
import DialogItemDelete from "./dialog-item/dialog-item-delete";
import { UserSession } from "@/types/api/auth";
import { useToast } from "../ui/use-toast";
import Switch from "../switch";
import Match from "../match";
import Show from "../show";

const Image = dynamic(() => import("next/image"), { ssr: false });

const DialogItemRename = dynamic(
  () => import("./dialog-item/dialog-item-rename"),
  {
    ssr: false,
  },
);

const DialogItemRestrict = dynamic(
  () => import("./dialog-item/dialog-item-restrict"),
  {
    ssr: false,
  },
);

const DialogItemPaidDownload = dynamic(
  () => import("./dialog-item/dialog-item-paid-download"),
  {
    ssr: false,
  },
);

const DialogItemDetails = dynamic(
  () => import("./dialog-item/dialog-item-details"),
  {
    ssr: false,
  },
);

type GridItemSWRProps = {
  item: FileDrive;
  folderId: string;
  userSession: UserSession;
};

function GridItemSWR({ item, folderId, userSession }: GridItemSWRProps) {
  const router = useRouter();

  const { toast } = useToast();

  // Rename
  const [newName, setNewName] = useState("");
  const [isRename, setIsRename] = useState(false);
  const [renameLoading, setRenameLoading] = useState(false);

  // Restrict
  const [inputWhitelist, setInputWhitelist] = useState("");
  const [isRestrict, setIsRestrict] = useState(false);
  const [restrictLoading, setRestrictLoading] = useState<boolean>(false);
  const [restrictSelected, setRestrictSelected] = useState(item.isRestrict!!);

  // Delete
  const [isDelete, setIsDelete] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState<boolean>(false);

  // Paid download
  const [isPaidDownload, setIsPaidDownload] = useState(false);

  // Details
  const [isDetails, setIsDetails] = useState(false);

  // Dropdown Dialog
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [hasDialogOpen, setHasDialogOpen] = useState(false);
  const dropdownTriggerRef = useRef<null | HTMLButtonElement>(null);
  const focusRef = useRef<null | HTMLButtonElement>(null);

  const fileIcons: Record<string, string> = {
    pdf: "/images/file-pdf.svg",
    doc: "/images/file-doc.svg",
    sheet: "/images/file-sheet.svg",
    slide: "/images/file-slide.svg",
    archive: "/images/file-zip.svg",
    audio: "/images/file-audio.svg",
    text: "/images/file-text.svg",
    file: "/images/file.svg",
  };

  const image = useCallback(
    (item: FileDrive) => {
      if (item.fileType === "folder") {
        return "/images/folder.svg";
      } else if (item.fileType === "image") {
        return `https://drive.google.com/uc?id=${item.id}&export=download`;
      } else if (item.fileType === "video") {
        return "/images/play.svg";
      } else {
        return fileIcons[item.fileType] ?? fileIcons.file;
      }
    },
    [fileIcons],
  );

  const handleOpen = useCallback(() => {
    if (item.fileType === "folder") {
      router.push(`/list/${item.id}`);
      return;
    }
    window.open(`/share/${item.id}`, "_blank", "noopener,noreferrer");
  }, [item.fileType, item.id, router]);

  const handleDownload = useCallback(() => {
    window.open(`/share/${item.id}`, "_blank", "noopener,noreferrer");
    setDropdownOpen(false);
  }, [item.id]);

  const handleShare = useCallback(async () => {
    const shareUrl = `${window.location.origin}/share/${item.id}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast({
        variant: "success",
        title: "Share link copied",
        duration: 3000,
      });
    } catch (error: any) {
      window.prompt("Copy share link", shareUrl);
    } finally {
      setDropdownOpen(false);
    }
  }, [item.id, toast]);

  const handleRename = useCallback(async () => {
    setRenameLoading(true);
    const body = {
      newName,
    };
    try {
      if (newName === item.name) throw Error("Newname is same!");

      const response = await fetch(`/api/v2/drive/${item.id}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.message || `HTTP Error: ${response.status}`);
      }

      const data = await response.json();

      if (data.status === 200 || data.status === undefined) {
        toast({
          variant: "success",
          title: "Rename Success",
          duration: 3000,
        });

        mutateList(folderId);
        handleDialogItemOpenChange(false);
        setDropdownOpen(false);
      } else {
        throw new Error(data.message || "Failed to rename file");
      }
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Rename Failed",
        description: error.message,
        duration: 5000,
      });
    } finally {
      setRenameLoading(false);
    }
  }, [newName, item.name, item.id, folderId, toast]);

  const handleDelete = useCallback(async () => {
    try {
      setDeleteLoading(true);

      const response = await fetch(`/api/v2/drive/${item.id}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        const data = await response.json();
        console.error("Delete API error response:", data);

        // Provide specific error messages based on the error type
        let errorMessage = data.message || `HTTP Error: ${response.status}`;
        let errorTitle = "Delete Failed";

        if (errorMessage.includes("not found")) {
          errorTitle = "File Not Found";
          errorMessage =
            "This file no longer exists in storage. Refresh the page to update the list.";
        } else if (
          errorMessage.includes("permission") ||
          errorMessage.includes("Forbidden")
        ) {
          errorTitle = "Permission Denied";
          errorMessage = "You don't have permission to delete this file.";
        }

        throw new Error(errorMessage);
      }

      const data = await response.json();

      if (data.status === 200 || data.status === undefined) {
        toast({
          variant: "success",
          title: "Delete Success",
          duration: 3000,
        });

        // Close dialog first
        setIsDelete(false);
        handleDialogItemOpenChange(false);
        setDropdownOpen(false);

        // Then refresh the list with cache clear
        await mutateList(folderId);
      } else {
        // Handle non-200 status responses
        console.error("Delete status error:", data);
        throw new Error(data.message || "Failed to delete file");
      }
    } catch (error: any) {
      console.error("Delete error:", error);

      // Extract error title from error message if it contains specific keywords
      let errorTitle = "Delete Failed";
      if (
        error.message?.includes("not found") ||
        error.message?.includes("Not Found")
      ) {
        errorTitle = "File Not Found";
      } else if (
        error.message?.includes("permission") ||
        error.message?.includes("Permission")
      ) {
        errorTitle = "Permission Denied";
      }

      toast({
        variant: "destructive",
        title: errorTitle,
        description:
          error.message || "An error occurred while deleting the file",
        duration: 5000,
      });

      // Close dialog even on error
      setIsDelete(false);
      handleDialogItemOpenChange(false);
      setDropdownOpen(false);

      // Still refresh the list to show current state
      await mutateList(folderId);
    } finally {
      setDeleteLoading(false);
    }
  }, [item.id, folderId, toast]);

  const handleAddWhitelist = useCallback(async () => {
    try {
      const body = {
        fileId: item.id,
        whitelist: inputWhitelist,
        remove: false,
      };

      const response = await fetch(`/api/v2/restrict`, {
        method: "PUT",
        body: JSON.stringify(body),
      });

      const data = await response.json();

      if (data.status === 200 || data.status === 201) {
        mutateList(folderId);
        setInputWhitelist("");
      }
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Add Whitelist Failed",
        description: error.message,
        duration: 5000,
      });
    }
  }, [item.id, inputWhitelist, folderId, toast]);

  const handleRemoveWhitelist = useCallback(
    (username: string) => async () => {
      try {
        const body = {
          fileId: item.id,
          whitelist: username,
          remove: true,
        };

        const response = await fetch(`/api/v2/restrict`, {
          method: "PUT",
          body: JSON.stringify(body),
        });

        const data = await response.json();

        if (data.status === 200 || data.status === 201) {
          mutateList(folderId);
        }
      } catch (error: any) {
        toast({
          variant: "destructive",
          title: "Remove Whitelist Failed",
          description: error.message,
          duration: 5000,
        });
      }
    },
    [item.id, folderId, toast],
  );

  const changeRestrict = useCallback(
    async (newRestrict: boolean) => {
      try {
        const body = {
          fileId: item.id,
        };

        const response = await fetch(`/api/v2/restrict`, {
          method: newRestrict ? "POST" : "DELETE",
          body: JSON.stringify(body),
        });

        const data = await response.json();

        if (data.status === 200 || data.status === 201) {
          mutateList(folderId);
        }
      } catch (error: any) {
        throw error;
      }
    },
    [item.id, folderId],
  );

  const handleRestrict = useCallback(
    async (newRestrict: boolean) => {
      setRestrictLoading(true);
      try {
        await changeRestrict(newRestrict);
      } catch (error: any) {
        toast({
          variant: "destructive",
          title: "Restrict Failed",
          description: error.message,
          duration: 5000,
        });
      } finally {
        handleDialogItemOpenChange(false);
        setDropdownOpen(false);
        setRestrictLoading(false);
      }
    },
    [changeRestrict, toast],
  );

  // Dropdown Handler
  const handleDialogItemSelect = useCallback(() => {
    focusRef.current = dropdownTriggerRef.current;
  }, []);

  const handleDialogItemOpenChange = useCallback(
    (open: boolean) => {
      setHasDialogOpen((prev) => open);

      setIsRestrict(false);
      setRestrictSelected(item.isRestrict!!);
      setIsRename(false);
      setIsDelete(false);
      setIsPaidDownload(false);
      setIsDetails(false);
    },
    [item.isRestrict],
  );

  return (
    <div>
      <div className="w-[150px] space-y-3 rounded-md border-2 border-gray-200">
        <div className="overflow-hidden rounded-md">
          <Image
            src={image(item) as string}
            alt={item.name}
            width={150}
            height={200}
            fetchPriority="low"
            className="aspect-square h-full w-full object-cover transition-all hover:scale-105"
            onClick={handleOpen}
          />
        </div>
        <div className="flex h-fit items-center justify-between space-y-1 py-1 align-middle text-sm">
          <h3 className="line-clamp-3 px-2 py-1 font-medium leading-none">
            {item.name}
          </h3>
          <div className="flex items-center justify-center gap-1 align-middle">
            <Show when={item.isRestrict! && userSession.role === "admin"}>
              <LucideLock className="h-4 w-4" />
            </Show>
            <DropdownMenu open={dropdownOpen} onOpenChange={setDropdownOpen}>
              <DropdownMenuTrigger>
                <LucideMoreVertical className={"h-5 w-5"} />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="w-40"
                align="start"
                hidden={hasDialogOpen}
                onCloseAutoFocus={(event) => {
                  if (focusRef.current) {
                    focusRef.current.focus();
                    focusRef.current = null;
                    event.preventDefault();
                  }
                }}
              >
                <DialogItemRename
                  isOpen={isRename}
                  setIsRename={setIsRename}
                  handleDialogItemSelect={handleDialogItemSelect}
                  handleDialogItemOpenChange={handleDialogItemOpenChange}
                  handleRename={handleRename}
                  newName={newName}
                  setNewName={setNewName}
                  defaultName={item.name}
                  loading={renameLoading}
                />
                <Show when={userSession.role === "admin"}>
                  <DialogItemRestrict
                    loading={restrictLoading}
                    isOpen={isRestrict}
                    setIsOpen={setIsRestrict}
                    handleDialogItemSelect={handleDialogItemSelect}
                    handleDialogItemOpenChange={handleDialogItemOpenChange}
                    handleAddWhitelist={handleAddWhitelist}
                    handleRemoveWhitelist={handleRemoveWhitelist}
                    handleSubmit={handleRestrict}
                    changeRestrict={changeRestrict}
                    inputWhitelist={inputWhitelist}
                    setInputWhitelist={setInputWhitelist}
                    restrictSelected={restrictSelected}
                    setRestrictSelected={setRestrictSelected}
                    whitelist={item.whitelist}
                  />
                </Show>
                <Show when={item.fileType !== "folder"}>
                  <DropdownMenuItem
                    className="flex cursor-pointer items-center gap-2"
                    onSelect={(event) => {
                      event.preventDefault();
                      handleShare();
                    }}
                  >
                    <Link className="h-4 w-4" /> Share link
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="flex cursor-pointer items-center gap-2"
                    onSelect={(event) => {
                      event.preventDefault();
                      handleDownload();
                    }}
                  >
                    <Download className="h-4 w-4" /> Download
                  </DropdownMenuItem>
                  <DialogItemDetails
                    file={item}
                    isOpen={isDetails}
                    setIsOpen={setIsDetails}
                    handleDialogItemSelect={handleDialogItemSelect}
                    handleDialogItemOpenChange={handleDialogItemOpenChange}
                  />
                  <DialogItemPaidDownload
                    fileId={item.id}
                    isOpen={isPaidDownload}
                    setIsOpen={setIsPaidDownload}
                    handleDialogItemSelect={handleDialogItemSelect}
                    handleDialogItemOpenChange={handleDialogItemOpenChange}
                  />
                </Show>

                <DialogItemDelete
                  isOpen={isDelete}
                  setIsOpen={setIsDelete}
                  handleDialogItemSelect={handleDialogItemSelect}
                  handleDialogItemOpenChange={handleDialogItemOpenChange}
                  handleDelete={handleDelete}
                  loading={deleteLoading}
                  itemName={item.name}
                />
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>
    </div>
  );
}

// Memoize component with custom equality check on item ID and folder ID
// Only re-render if these critical values change
const MemoizedGridItemSWR = memo(GridItemSWR, (prevProps, nextProps) => {
  // Only compare item.id, folderId, and userSession.id
  // Skip comparing full item object as its fields may update frequently
  return (
    prevProps.item.id === nextProps.item.id &&
    prevProps.folderId === nextProps.folderId &&
    prevProps.userSession.id === nextProps.userSession.id
  );
});

export default MemoizedGridItemSWR;
