import { APP_URL, GITHUB_URL, NPM_URL } from "../links.ts";

const LINKS = [
  { label: "Open the app", href: APP_URL },
  { label: "GitHub", href: GITHUB_URL },
  { label: "npm", href: NPM_URL },
  { label: "Changelog", href: `${GITHUB_URL}/blob/main/CHANGELOG.md` },
  { label: "Report a problem", href: `${GITHUB_URL}/issues` },
];

/** Edge to edge like the menu, so the page ends the way it starts. */
export function Footer() {
  return (
    <footer className="border-t border-line bg-panel px-5 py-10 md:px-7 md:py-12">
      <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex flex-col gap-3">
          <span className="font-mono text-[13px] leading-4 font-bold text-heading">
            EQNX
          </span>
          <p className="m-0 text-[14px] leading-5 text-secondary">
            Open source, MIT. Best on macOS today.
          </p>
        </div>
        <nav aria-label="Footer">
          <ul className="m-0 flex list-none flex-wrap gap-x-7 gap-y-1 p-0">
            {LINKS.map(({ label, href }) => (
              <li key={label}>
                <a
                  href={href}
                  className="block rounded-[2px] py-2 text-[14px] leading-5 text-secondary! no-underline hover:text-heading! focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent md:py-0"
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </footer>
  );
}
