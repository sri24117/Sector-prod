import { notFound } from "next/navigation";
import { DemoChooser } from "./chooser";

export const dynamic = "force-dynamic";

export default function DemoPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <DemoChooser />;
}
