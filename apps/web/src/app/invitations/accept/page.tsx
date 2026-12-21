"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { api } from "../../../lib/api";
import { Field, Message, PageHead } from "../../../lib/ui";

function AcceptInvitationForm() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token") ?? "";

  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      setMsg("Missing invitation token.");
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      await api("/invitations/accept", {
        method: "POST",
        body: { token, name: name.trim(), password, acceptTerms },
      });
      router.push("/");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Could not accept invitation.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main style={{ maxWidth: "460px", margin: "var(--s-10) auto", padding: "0 var(--s-4)" }}>
      <PageHead title="Accept invitation">
        Join your organization on SEctOr. Set your name and password to activate your account.
      </PageHead>
      <Message text={msg} />
      {!token ? (
        <div className="card">
          <p className="prose small muted">Open the complete invitation link from your email, or ask your organization owner to send a new invitation.</p>
          <p style={{ marginTop: "var(--s-3)" }}>
            <Link href="/login" style={{ color: "var(--pine)", textDecoration: "underline" }}>
              Go to login
            </Link>
          </p>
        </div>
      ) : (
        <form className="card" onSubmit={(e) => void handleSubmit(e)}>
          <Field label="Your name">
            <input
              className="input"
              type="text"
              required
              disabled={busy}
              data-testid="accept-invite-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label="Choose a password" hint="At least 10 characters.">
            <input
              className="input"
              type="password"
              required
              minLength={10}
              disabled={busy}
              data-testid="accept-invite-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <label className="check" style={{ marginTop: "var(--s-4)" }}>
            <input
              type="checkbox"
              required
              disabled={busy}
              data-testid="accept-invite-terms"
              checked={acceptTerms}
              onChange={(e) => setAcceptTerms(e.target.checked)}
            />
            <span className="small">I agree to the SEctOr Terms of Service and Privacy Policy.</span>
          </label>
          <div className="actions" style={{ marginTop: "var(--s-5)" }}>
            <button type="submit" className="btn" disabled={busy} data-testid="accept-invite-submit">
              {busy ? "Joining…" : "Accept & join"}
            </button>
          </div>
        </form>
      )}
    </main>
  );
}

export default function AcceptInvitationPage() {
  return (
    <Suspense fallback={<p className="muted" style={{ padding: "var(--s-8)" }}>Loading invitation…</p>}>
      <AcceptInvitationForm />
    </Suspense>
  );
}
