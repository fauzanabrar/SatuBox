import { getUserSession } from "@/lib/next-auth/user-session";
import { UserSession } from "@/types/api/auth";
import { redirect } from "next/navigation";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import FormGoogleOAuth from "./form-google-oauth";

export const metadata = {
  title: "System Configuration",
};

export default async function ConfigPage() {
  const userSession: UserSession = await getUserSession();

  if (userSession.role !== "admin") redirect("/list");

  const accordionItemClassName =
    "mt-4 first:mt-0 rounded-2xl border border-border/50 border-b-0 bg-background";
  const accordionTriggerClassName =
    "rounded-2xl px-5 py-4 hover:bg-muted/40 hover:no-underline data-[state=open]:bg-muted/50";

  return (
    <div className="col-span-3 lg:col-span-4 lg:border-l">
      <div className="h-full px-4 py-6 lg:px-8">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">
            System Configuration
          </h2>
          <p className="text-sm text-muted-foreground">
            Manage system-wide settings and integrations.
          </p>
        </div>

        <div className="mt-8 max-w-2xl rounded-2xl border bg-background p-4">
          <Accordion type="single" collapsible defaultValue="google-oauth">
            <AccordionItem
              value="google-oauth"
              className={accordionItemClassName}
            >
              <AccordionTrigger className={accordionTriggerClassName}>
                <div className="flex flex-col text-left">
                  <span>Google Drive OAuth</span>
                  <span className="text-xs text-muted-foreground">
                    Manage Google Drive API authentication tokens.
                  </span>
                </div>
              </AccordionTrigger>
              <AccordionContent className="px-4">
                <div className="rounded-xl bg-muted/30 p-4">
                  <FormGoogleOAuth />
                </div>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </div>
      </div>
    </div>
  );
}
