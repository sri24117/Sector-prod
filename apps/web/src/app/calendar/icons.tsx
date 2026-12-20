import type { ReactNode } from "react";

// Drawn at the app's icon weight. Always paired with the channel or status in words.
function Icon({ children }: { children: ReactNode }) {
  return <svg className="cal-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
}
const WEBSITE = <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3.5 3 3.5 15 0 18M12 3c-3.5 3-3.5 15 0 18" /></>;
const CHANNEL: Record<string, ReactNode> = {
  facebook: <><rect x="3.5" y="3.5" width="17" height="17" rx="5" /><path d="M12.5 20.5v-10c0-1.7.8-2.5 2.5-2.5h1.5M9.5 13h6" /></>,
  instagram: <><rect x="3.5" y="3.5" width="17" height="17" rx="5" /><circle cx="12" cy="12" r="4" /><path d="M17 7h.01" /></>,
  email: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></>,
  website: WEBSITE,
  linkedin: <><rect x="3.5" y="3.5" width="17" height="17" rx="3" /><path d="M8 11v5M8 8h.01M12 16v-5M12 13.5c0-3 4-3 4 0V16" /></>,
};
const STATUS: Record<string, ReactNode> = {
  ready_to_post: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  consent_required: <path d="M12 5.5v8M12 18h.01" />,
};

export function ChannelIcon({ channel }: { channel: string }) { return <Icon>{CHANNEL[channel] ?? WEBSITE}</Icon>; }
export function StatusIcon({ status }: { status: string }) { return <Icon>{STATUS[status] ?? <path d="m5 19 1-4L16 5l3 3L9 18z" />}</Icon>; }
export function Chevron({ back = false }: { back?: boolean }) { return <Icon><path d={back ? "m14.5 6-6 6 6 6" : "m9.5 6 6 6-6 6"} /></Icon>; }
