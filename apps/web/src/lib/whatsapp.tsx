// Floating "Chat with us on WhatsApp" button. Set NEXT_PUBLIC_WHATSAPP_NUMBER to the support
// number with country code and digits only (e.g. 9198XXXXXXXX); it is read at build time like the
// other NEXT_PUBLIC_* values. Unset or malformed: no button, rather than a link to a wrong number.
const NUMBER = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER ?? "").replace(/[\s+-]/g, "");
const MESSAGE = "Hi SEctOr, I have a question about my NGO's website.";

export function whatsappLink(number = NUMBER): string | null {
  return /^[1-9]\d{9,14}$/.test(number) ? `https://wa.me/${number}?text=${encodeURIComponent(MESSAGE)}` : null;
}

export function WhatsAppSupport() {
  const href = whatsappLink();
  if (!href) return null;
  return <a className="whatsapp-support" href={href} target="_blank" rel="noopener noreferrer" aria-label="Chat with SEctOr support on WhatsApp (opens WhatsApp)">
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.6 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.2-.2-.5-.3Z" /></svg>
    <span className="whatsapp-support-label">Chat with us</span>
  </a>;
}
