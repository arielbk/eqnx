import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { ProductPage } from "./ProductPage.tsx";

export function render(): string {
  return renderToString(
    <StrictMode>
      <ProductPage />
    </StrictMode>,
  );
}
