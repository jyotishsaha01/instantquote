"use client";

import { createContext, useContext, type ReactNode } from "react";
import { builtInCatalogue, type CatalogueView } from "../domain/product-catalogue";

const Catalogue = createContext(builtInCatalogue);
export function ProductCatalogue({ value, children }: { value?: CatalogueView; children: ReactNode }) {
  return <Catalogue.Provider value={value ?? builtInCatalogue}>{children}</Catalogue.Provider>;
}
export const useProductCatalogue = () => useContext(Catalogue);

export function ProductHelp({ context }: { context: "builder" | "templates" | "onboarding" }) {
  const items = useProductCatalogue().help.filter((item) => item.context === context);
  if (!items.length) return null;
  return <aside className="panel space-y-2" aria-label="Product help">
    {items.map((item) => <details key={item.title}><summary>{item.title}</summary><p>{item.body}</p></details>)}
  </aside>;
}
