import { CircleUser } from "lucide-react";
import { Link } from "react-router";
import { useCloudAccount } from "../lib/cloud-session.ts";
import { SIGN_OUT_FAILED, useCloudSignOut } from "../lib/use-cloud-sign-out.ts";
import { cn } from "../lib/utils.ts";
import { Dropdown, DropdownContent, DropdownTrigger } from "./ui/Dropdown.tsx";
import "./project-menu.css";
import "./account-menu.css";

export const ABOUT_URL = "https://eqnx.ai/home";
const PRIVACY_URL = "https://github.com/arielbk/eqnx/blob/main/PRIVACY.md";

/** Who is signed in, and what they can do about it. */
export function CloudAccountMenu({
  variant = "default",
}: {
  variant?: "default" | "bare";
}) {
  const account = useCloudAccount();
  const signOut = useCloudSignOut();
  if (!account) return null;
  const { name, email } = account.user;

  return (
    <Dropdown>
      <DropdownTrigger
        className={cn(
          "t-control inline-flex shrink-0 cursor-pointer items-center justify-center",
          variant === "bare"
            ? "size-7 rounded-md border-0 bg-transparent text-subtle hover:text-heading"
            : "size-8 rounded-full border border-border bg-surface text-text hover:border-border-strong hover:text-accent",
        )}
        aria-label="Account"
      >
        <CircleUser size={variant === "bare" ? 15 : 16} aria-hidden="true" />
      </DropdownTrigger>
      <DropdownContent
        aria-label="Account"
        align="end"
        sideOffset={8}
        className="project-menu account-menu"
      >
        {({ close }) => (
          <>
            <span className="account-menu-name" title={email}>
              {name || email}
            </span>
            <Link
              className="project-menu-item"
              to="/connected-apps"
              onClick={close}
            >
              Connected apps
            </Link>
            <a className="project-menu-item" href={ABOUT_URL}>
              About EQNX
            </a>
            <a className="project-menu-item" href={PRIVACY_URL}>
              What EQNX counts
            </a>
            <button
              type="button"
              className="project-menu-item"
              disabled={signOut.isPending}
              onClick={() => signOut.mutate()}
            >
              {signOut.isPending ? "Signing out…" : "Sign out"}
            </button>
            {signOut.isError ? (
              <p role="alert" className="m-0 px-2 pb-1.5 text-meta text-danger">
                {SIGN_OUT_FAILED}
              </p>
            ) : null}
          </>
        )}
      </DropdownContent>
    </Dropdown>
  );
}
