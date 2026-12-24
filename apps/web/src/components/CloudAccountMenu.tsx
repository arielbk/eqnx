import { useMutation } from "@tanstack/react-query";
import { CircleUser } from "lucide-react";
import { Link } from "react-router";
import { useCloudAccount } from "../lib/cloud-session.ts";
import { cn } from "../lib/utils.ts";
import { ThemeSwitch } from "./ThemeSwitch.tsx";
import { Dropdown, DropdownContent, DropdownTrigger } from "./ui/Dropdown.tsx";

export const ABOUT_URL = "https://eqnx.ai/home";

const ITEM =
  "flex min-h-9 w-full cursor-pointer items-center rounded-sm border-0 bg-transparent px-2.5 text-left text-caption text-text no-underline hover:bg-chip-bg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent disabled:cursor-wait disabled:opacity-60 [@media(hover:none)]:min-h-11";

/** Who is signed in, and what they can do about it. */
export function CloudAccountMenu({
  variant = "default",
}: {
  variant?: "default" | "bare";
}) {
  const account = useCloudAccount();
  const signOut = useMutation({
    mutationFn: () => account?.session.signOut() ?? Promise.resolve(),
  });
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
        className="w-64 text-caption text-text"
      >
        {({ close }) => (
          <>
            <div className="flex flex-col px-4 py-3">
              <span className="truncate font-semibold">{name || email}</span>
              {name && email ? (
                <span className="truncate font-mono text-meta text-text-muted">
                  {email}
                </span>
              ) : null}
            </div>
            <div className="border-t border-border-subtle p-1.5">
              <Link className={ITEM} to="/connected-apps" onClick={close}>
                Connected apps
              </Link>
              <a className={ITEM} href={ABOUT_URL}>
                About EQNX
              </a>
            </div>
            <div className="flex flex-col gap-1.5 border-t border-border-subtle px-4 py-3">
              <p className="m-0 text-meta text-text-muted">Theme</p>
              <ThemeSwitch />
            </div>
            <div className="border-t border-border-subtle p-1.5">
              <button
                type="button"
                className={ITEM}
                disabled={signOut.isPending}
                onClick={() => signOut.mutate()}
              >
                {signOut.isPending ? "Signing out…" : "Sign out"}
              </button>
              {signOut.isError ? (
                <p
                  role="alert"
                  className="m-0 px-2.5 pb-1.5 text-meta text-danger"
                >
                  Couldn’t sign out, so you’re still signed in. Check your
                  connection and try again.
                </p>
              ) : null}
            </div>
          </>
        )}
      </DropdownContent>
    </Dropdown>
  );
}
