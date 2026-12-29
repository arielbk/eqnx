import { track } from "../analytics.ts";
import { GITHUB_URL, NPM_URL } from "../links.ts";
import "./footer.css";
import { Wordmark } from "./Wordmark.tsx";

const ANALYTICS_URL = `${GITHUB_URL}/blob/main/apps/web/site/analytics.ts`;

const LINKS = [
  { label: "GitHub", href: GITHUB_URL },
  { label: "npm", href: NPM_URL },
  { label: "Changelog", href: `${GITHUB_URL}/blob/main/CHANGELOG.md` },
  { label: "Report a problem", href: `${GITHUB_URL}/issues` },
];

/** The logo's horizon, across the whole page: under it the letters are cut out. */
export function Footer() {
  return (
    <footer className="footer">
      <div className="footer-horizon">
        <div className="footer-sky" />
        <Wordmark className="footer-wordmark" below="var(--site-bg)" />
      </div>
      <div className="footer-end">
        <nav aria-label="Footer">
          <ul className="footer-links">
            {LINKS.map(({ label, href }) => (
              <li key={label}>
                <a
                  href={href}
                  onClick={
                    href === GITHUB_URL
                      ? () => track("github_opened", { from: "footer" })
                      : undefined
                  }
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="footer-note">
          <p>Open source, MIT. Best on macOS today.</p>
          <p>
            This page counts visits, without cookies.{" "}
            <a href={ANALYTICS_URL}>What it counts</a>
          </p>
        </div>
      </div>
    </footer>
  );
}
