import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { startAnalytics } from "./analytics.ts";
import { ProductPage } from "./ProductPage.tsx";
import "./site.css";

const container = document.getElementById("root");
if (!container) throw new Error("missing #root");

const page = (
  <StrictMode>
    <ProductPage />
  </StrictMode>
);

// The build writes the page's HTML into #root; the dev server does not.
if (container.firstElementChild) hydrateRoot(container, page);
else createRoot(container).render(page);

startAnalytics();
