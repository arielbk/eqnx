import { APP_URL, GITHUB_URL, NPM_URL } from "../links.ts";
import "./footer.css";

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
    <footer className="footer">
      <div className="footer-horizon">
        <Wordmark />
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

/** Where the horizon cuts the letters. The band in footer.css starts there too. */
const HORIZON = 381;

/** E, Q, N and X. */
const LETTERS = [
  "M0 740V10H450V138H147V302H415V430H147V612H450V740Z",
  "M920 920 808 736 839 749Q835 749 830 750Q825 750 820 750Q748 750 694 722Q640 695 610 645Q580 595 580 530V220Q580 153 610 104Q640 55 694 28Q748 0 820 0Q892 0 946 28Q1000 55 1030 104Q1060 154 1060 220V530Q1060 595 1032 644Q1005 694 953 720L1076 920ZM820 619Q867 619 888 596Q910 573 910 530V220Q910 176 887 153Q864 130 820 130Q777 130 754 153Q730 176 730 220V530Q730 573 752 596Q774 619 820 619Z",
  "M1180 740V10H1355L1544 575Q1541 538 1537 490Q1533 441 1530 392Q1528 344 1528 310V10H1660V740H1485L1298 175Q1301 207 1304 251Q1307 295 1310 340Q1312 385 1312 420V740Z",
  "M1740 740 1936 363 1753 10H1918L1994 170Q2005 192 2012 210Q2020 228 2022 236Q2024 228 2031 210Q2038 192 2048 170L2126 10H2287L2104 363L2300 740H2135L2047 560Q2037 538 2029 519Q2021 500 2017 490Q2014 500 2007 519Q2000 538 1989 560L1901 740Z",
].join("");

/**
 * JetBrains Mono at its heaviest, as outlines: they fill the width exactly, and
 * do not wait for the font. Light over the horizon and dark under it.
 */
function Wordmark() {
  return (
    <svg viewBox="0 0 2300 920" role="img" aria-label="EQNX">
      <clipPath id="above-horizon">
        <rect width="2300" height={HORIZON} />
      </clipPath>
      <path className="wordmark-below" d={LETTERS} />
      <path
        className="wordmark-above"
        d={LETTERS}
        clipPath="url(#above-horizon)"
      />
    </svg>
  );
}
