import { GITHUB_URL, NPM_URL } from "../links.ts";
import "./footer.css";
import { Wordmark } from "./Wordmark.tsx";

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
                <a href={href}>{label}</a>
              </li>
            ))}
          </ul>
        </nav>
        <p className="footer-note">Open source, MIT. Best on macOS today.</p>
      </div>
    </footer>
  );
}
