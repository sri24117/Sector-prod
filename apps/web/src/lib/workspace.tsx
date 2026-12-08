"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { AppShell } from "./ui";
import { Assistant } from "./assistant";

const ROUTES = new Set(["dashboard", "audits", "research", "content", "calendar", "account", "plan", "campaigns", "competitors"]);

export function Workspace({ children }: { children: ReactNode }) {
  const path = usePathname();
  if (!ROUTES.has(path.split("/")[1] ?? "")) return <>{children}</>;
  return <AppShell>{() => <>{children}<Assistant /></>}</AppShell>;
}
