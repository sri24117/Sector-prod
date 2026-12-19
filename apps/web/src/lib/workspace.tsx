"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { AppShell } from "./ui";
import { Assistant } from "./assistant";

const ROUTES = new Set(["dashboard", "impact", "media", "admin", "audits", "research", "content", "calendar", "account", "plan", "campaigns", "competitors", "ad-grants"]);

export function Workspace({ children }: { children: ReactNode }) {
  const path = usePathname();
  if (!ROUTES.has(path.split("/")[1] ?? "")) return <>{children}</>;
  return <AppShell tools={<Assistant />}>{() => <>{children}</>}</AppShell>;
}
