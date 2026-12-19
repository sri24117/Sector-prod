import { DemoChooser } from "./chooser";
import { PitchDemo } from "./pitch";

export const dynamic = "force-dynamic";

// Production: only the shared read-only sample. Local development: the sample plus the five
// per-plan accounts from `pnpm demo:seed`.
export default function DemoPage() {
  if (process.env.NODE_ENV === "production") return <main className="page demo-page"><PitchDemo /></main>;
  return <><div className="page demo-page"><PitchDemo /></div><DemoChooser /></>;
}
