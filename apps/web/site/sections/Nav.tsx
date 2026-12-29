import { track } from "../analytics.ts";
import { APP_URL, GITHUB_URL } from "../links.ts";
import { Wordmark } from "./Wordmark.tsx";

/** It keeps to the edges of the window, outside the page's columns. */
export function Nav() {
  return (
    <header className="flex h-(--top-bar-height) items-center justify-between pr-5 pl-5 md:pl-7">
      {/* Back to this page's own address: `/` sends people who use the app
          there, and `/home` is how they still reach the page. */}
      <a
        href=""
        aria-label="EQNX"
        className="block rounded-[2px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
      >
        {/* The Q's tail hangs below the letters; the margin centers them. */}
        <Wordmark className="mt-[3.14px] block h-auto w-12" />
      </a>
      <nav className="flex items-center gap-5">
        <a
          href={GITHUB_URL}
          onClick={() => track("github_opened", { from: "nav" })}
          aria-label="EQNX on GitHub"
          className="t-control -m-3 rounded-sm p-3 text-secondary! hover:text-heading! focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-accent"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            aria-hidden="true"
            className="block"
          >
            <path
              fill="currentColor"
              d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"
            />
          </svg>
        </a>
        <a
          href={APP_URL}
          onClick={() => track("app_opened", { from: "nav" })}
          className="t-control flex h-8 items-center rounded-sm border border-accent bg-accent-soft px-3 text-[13px] leading-[18px] font-semibold text-highlight! no-underline hover:border-highlight hover:text-heading! focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Open the app
        </a>
      </nav>
    </header>
  );
}
