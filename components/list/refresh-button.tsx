import { Button } from "../ui/button";
import { LucideRefreshCw } from "lucide-react";
import { useState } from "react";

type RefreshButtonSWR = {
  handleClick: () => Promise<void> | void;
};

export default function RefreshButtonSWR({ handleClick }: RefreshButtonSWR) {
  const [isRefreshing, setIsRefreshing] = useState(false);
  
  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await handleClick();
    } finally {
      setIsRefreshing(false);
    }
  };
  
  return (
    <Button
      variant={"outline"}
      className="w-fit flex-none px-2"
      onClick={handleRefresh}
      disabled={isRefreshing}
    >
      <LucideRefreshCw className={`mr-1 h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
      Refresh
    </Button>
  );
}
