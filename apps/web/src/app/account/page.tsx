"use client";

import { useCallback, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { hasFeature } from "@sector/shared/plans";
import { API_URL, api } from "../../lib/api";
import {
  AppShell,
  WorkspaceSession,
  Field,
  Mark,
  Message,
  PageHead,
  Section,
  useGuard,
  when,
  type Me,
} from "../../lib/ui";
import { SessionsCard } from "./Sessions";

interface OrganizationProfile {
  organizationId: string;
  name: string;
  plan: string;
  orgType: string | null;
  websiteUrl: string | null;
  panNumber: string | null;
  section12ANumber: string | null;
  section80GNumber: string | null;
  fcraSelfDeclared: boolean;
  fcraRegistrationNo: string | null;
  fcraConfirmedAt: string | null;
}

interface PendingInvitation {
  id: string;
  email: string;
  role: "owner" | "staff" | "viewer";
  expiresAt: string;
}

interface InvitationsResponse {
  emailConfigured: boolean;
  invitations: PendingInvitation[];
  memberCount: number;
  seatLimit: number | null;
}

const ORG_TYPES = [
  { value: "ngo", label: "Non-Governmental Organization / Charity" },
  { value: "trust", label: "Public Charitable Trust" },
  { value: "society", label: "Registered Society" },
  { value: "section_8", label: "Section 8 Non-Profit Company" },
  { value: "csr", label: "Corporate Social Responsibility (CSR) Foundation" },
  { value: "foundation", label: "Private / Family Foundation" },
  { value: "social_enterprise", label: "Social Enterprise" },
];

function AccountSettingsView({ me }: { me: Me }) {
  const workspace = useContext(WorkspaceSession);
  const canWrite = me.role !== "viewer";
  const [profile, setProfile] = useState<OrganizationProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  // Form state
  const [name, setName] = useState("");
  const [orgType, setOrgType] = useState("ngo");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [panNumber, setPanNumber] = useState("");
  const [section12ANumber, setSection12ANumber] = useState("");
  const [section80GNumber, setSection80GNumber] = useState("");
  const [fcraSelfDeclared, setFcraSelfDeclared] = useState(false);
  const [fcraRegistrationNo, setFcraRegistrationNo] = useState("");

  // Team invitations (owner-only)
  const isOwner = me.role === "owner";
  const [invitesData, setInvitesData] = useState<InvitationsResponse | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"staff" | "owner" | "viewer">("staff");
  const [inviting, setInviting] = useState(false);

  const guard = useGuard((m) => {
    setMsg(m);
    if (m) setOk(null);
  });

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<OrganizationProfile>("/organization/profile");
      setProfile(data);
      setName(data.name || "");
      setOrgType(data.orgType || "ngo");
      setWebsiteUrl(data.websiteUrl || "");
      setPanNumber(data.panNumber || "");
      setSection12ANumber(data.section12ANumber || "");
      setSection80GNumber(data.section80GNumber || "");
      setFcraSelfDeclared(data.fcraSelfDeclared ?? false);
      setFcraRegistrationNo(data.fcraRegistrationNo || "");
      if (isOwner) {
        const inv = await api<InvitationsResponse>("/invitations").catch(() => null);
        if (inv) setInvitesData(inv);
      }
    } finally {
      setLoading(false);
    }
  }, [isOwner]);

  useEffect(() => {
    void guard(loadProfile);
    // Initial load is intentionally performed once on mount
  }, []);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;

    void guard(async () => {
      setBusy(true);
      setOk(null);
      try {
        const updated = await api<OrganizationProfile>("/organization/profile", {
          method: "PATCH",
          body: {
            name: name.trim(),
            orgType,
            websiteUrl: websiteUrl.trim(),
            panNumber: panNumber.trim(),
            section12ANumber: section12ANumber.trim(),
            section80GNumber: section80GNumber.trim(),
            fcraSelfDeclared,
            fcraRegistrationNo: fcraRegistrationNo.trim(),
          },
        });
        setProfile(updated);
        await workspace?.refresh();
        setOk("Organization profile updated successfully.");
      } finally {
        setBusy(false);
      }
    });
  };

  const isFcraVerified = profile?.fcraConfirmedAt !== null && profile?.fcraConfirmedAt !== undefined;
  const canDownloadEligibilityPdf = hasFeature(profile?.plan, "full_report");

  const handleDownloadEligibilityPdf = async () => {
    if (!canDownloadEligibilityPdf || downloadingPdf) return;
    setDownloadingPdf(true);
    setMsg(null);
    try {
      const res = await fetch(`${API_URL}/organization/fcra-report/pdf`, {
        method: "GET",
        credentials: "include",
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(errJson?.message || "Could not generate report — try again in a moment.");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `sector-eligibility-${new Date().toISOString().slice(0, 10)}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Could not generate report — try again in a moment.");
    } finally {
      setDownloadingPdf(false);
    }
  };

  const canInviteTeam = isOwner && hasFeature(profile?.plan, "team_invite");

  const handleSendInvite = () => {
    if (!canInviteTeam || inviting || !inviteEmail.trim() || !invitesData?.emailConfigured) return;
    void guard(async () => {
      setInviting(true);
      setOk(null);
      try {
        const created = await api<{ email: string; emailSent: boolean }>("/invitations", {
          method: "POST",
          body: { email: inviteEmail.trim(), role: inviteRole },
        });
        setInviteEmail("");
        const inv = await api<InvitationsResponse>("/invitations");
        setInvitesData(inv);
        setOk(
          created.emailSent
            ? `Invitation sent to ${created.email}.`
            : `Invitation saved for ${created.email} (email delivery not configured locally).`,
        );
      } finally {
        setInviting(false);
      }
    });
  };

  const handleRevokeInvite = (id: string) => {
    if (!isOwner) return;
    void guard(async () => {
      await api(`/invitations/${id}`, { method: "DELETE" });
      const inv = await api<InvitationsResponse>("/invitations");
      setInvitesData(inv);
    });
  };

  useEffect(() => {
    if (loading) return;
    const reveal = () => {
      const target = document.getElementById(window.location.hash.slice(1));
      if (target instanceof HTMLDetailsElement) { target.open = true; target.scrollIntoView(); }
    };
    reveal(); window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, [loading]);
  return (
    <>
      <PageHead title="Organization profile">
        Manage your organization’s identification, primary website, and statutory compliance records.
      </PageHead>

      <Message text={msg} />
      <Message text={ok} tone="ok" />

      {loading && <p className="muted" role="status">Loading profile details…</p>}

      {!loading && profile && (
        <form onSubmit={handleSave} style={{ maxWidth: "680px" }}>
          {/* Section 1: Profile Details */}
          <Section title="Organization details" id="details">
            <Field label="Organization name" hint="The legal or primary operating name of your non-profit.">
              <input
                className="input"
                type="text"
                required
                disabled={!canWrite || busy}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>

            <Field label="Type of organization" hint="Determines organizational reporting structure and regulatory context.">
              <select
                className="input"
                disabled={!canWrite || busy}
                value={orgType}
                onChange={(e) => setOrgType(e.target.value)}
              >
                {ORG_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </Field>

            <Field
              label="Primary website address"
              hint="The canonical domain audited by SEctOr and verified for structured data fixes."
            >
              <input
                className="input"
                type="text"
                inputMode="url"
                disabled={!canWrite || busy}
                placeholder="yourorganization.org"
                value={websiteUrl}
                onChange={(e) => setWebsiteUrl(e.target.value)}
              />
              <span className="small muted" style={{ display: "block", marginTop: "var(--s-1)" }}>
                Changing your website address resets ownership verification for full audits and research scans.
              </span>
            </Field>
          </Section>

          {/* Section 2: Statutory Compliance */}
          <details className="workspace-disclosure" id="statutory"><summary>Statutory registrations</summary>
            <p className="small muted prose" style={{ marginBottom: "var(--s-4)" }}>
              These records are maintained for your organization’s profile and documentation exports.
              Self-declared numbers are not independently verified at entry.
            </p>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "var(--s-4)" }}>
              <Field label="Permanent Account Number (PAN)" hint="10-digit entity PAN issued by Income Tax Dept.">
                <input
                  className="input"
                  type="text"
                  style={{ textTransform: "uppercase" }}
                  maxLength={20}
                  disabled={!canWrite || busy}
                  placeholder="AAAAA9999A"
                  value={panNumber}
                  onChange={(e) => setPanNumber(e.target.value.toUpperCase())}
                />
              </Field>

              <Field label="FCRA Registration Number" hint="Unique registration under FCRA (if held).">
                <input
                  className="input"
                  type="text"
                  maxLength={50}
                  disabled={!canWrite || busy}
                  placeholder="e.g. 010230456"
                  value={fcraRegistrationNo}
                  onChange={(e) => setFcraRegistrationNo(e.target.value)}
                />
              </Field>

              <Field label="Section 12A Registration" hint="Income tax exemption certificate number.">
                <input
                  className="input"
                  type="text"
                  maxLength={50}
                  disabled={!canWrite || busy}
                  placeholder="e.g. AAAT0123EF20214"
                  value={section12ANumber}
                  onChange={(e) => setSection12ANumber(e.target.value)}
                />
              </Field>

              <Field label="Section 80G Registration" hint="Donor tax deduction eligibility certificate number.">
                <input
                  className="input"
                  type="text"
                  maxLength={50}
                  disabled={!canWrite || busy}
                  placeholder="e.g. AAAT0123EF20218"
                  value={section80GNumber}
                  onChange={(e) => setSection80GNumber(e.target.value)}
                />
              </Field>
            </div>
          </details>

          {/* Section 3: FCRA Status & Verification Badge */}
          <details className="workspace-disclosure" id="fcra"><summary>FCRA status</summary>
            <div className="card" style={{ marginBottom: "var(--s-4)" }}>
              <div className="card-head">
                <p className="finding-title">FCRA Verification Status</p>
                {isFcraVerified ? (
                  <span className="status-pill status-pill-pass">
                    <Mark passed /> Verified by SEctOr Ops
                  </span>
                ) : fcraSelfDeclared ? (
                  <span className="status-pill status-pill-attention">
                    <span aria-hidden="true">•</span> Self-Declared (Unverified)
                  </span>
                ) : (
                  <span className="status-pill status-pill-unverified">
                    — Not Registered
                  </span>
                )}
              </div>

              <div style={{ marginTop: "var(--s-3)" }}>
                {isFcraVerified ? (
                  <p className="prose small" style={{ color: "var(--pine)" }}>
                    <strong>Confirmed:</strong> SEctOr operations confirmed your FCRA registration on {when(profile.fcraConfirmedAt!)}.
                  </p>
                ) : fcraSelfDeclared ? (
                  <p className="prose small muted">
                    <strong>Pending confirmation:</strong> Your organization has declared FCRA registration. SEctOr has not confirmed it yet. Your declaration is kept separate from SEctOr&apos;s confirmation.
                  </p>
                ) : (
                  <p className="prose small muted">
                    <strong>No FCRA declared:</strong> If your NGO is registered, enter its details above so our team can review them.
                  </p>
                )}
              </div>
            </div>

            <label className="check" style={{ marginTop: "var(--s-4)" }}>
              <input
                type="checkbox"
                disabled={!canWrite || busy}
                checked={fcraSelfDeclared}
                onChange={(e) => setFcraSelfDeclared(e.target.checked)}
              />
              <span className="small">
                Our organization holds an active, valid Foreign Contribution Regulation Act (FCRA) registration certificate.
              </span>
            </label>
          </details>

          {/* Form Actions */}
          {canWrite && (
            <div className="actions" style={{ marginTop: "var(--s-6)" }}>
              <button type="submit" className="btn" disabled={busy}>
                {busy ? "Saving changes…" : "Save profile"}
              </button>
            </div>
          )}

          {/* Section 4: Eligibility Summary PDF */}
          <details className="workspace-disclosure" id="eligibility-summary"><summary>Eligibility summary</summary>
            <div className="card">
              <div className="card-head">
                <div>
                  <p className="finding-title">Website &amp; FCRA Eligibility PDF</p>
                  <p className="prose small muted" style={{ marginTop: "var(--s-2)" }}>
                    Download a single-page summary of your statutory records and latest website readiness checks to share with trustees or grant reviewers.
                  </p>
                </div>
              </div>
              <div className="actions" style={{ marginTop: "var(--s-4)" }}>
                {canDownloadEligibilityPdf ? (
                  <button
                    type="button"
                    className="btn"
                    data-testid="download-eligibility-pdf"
                    disabled={downloadingPdf}
                    onClick={() => void handleDownloadEligibilityPdf()}
                  >
                    {downloadingPdf ? "Preparing PDF…" : "Download Eligibility PDF"}
                  </button>
                ) : (
                  <div className="prose small muted" data-testid="eligibility-pdf-locked">
                    Available on Starter —{" "}
                    <Link href="/plan" style={{ color: "var(--pine)", textDecoration: "underline" }}>
                      Contact SEctOr to upgrade
                    </Link>
                    .
                  </div>
                )}
              </div>
            </div>
          </details>

          {/* Section 5: Team Invitations (Owner only) */}
          {isOwner && (
            <details className="workspace-disclosure" id="team-invitations"><summary>Team invitations</summary>
              <div className="card">
                <div className="card-head">
                  <div>
                    <p className="finding-title">Invite colleagues</p>
                    <p className="prose small muted" style={{ marginTop: "var(--s-1)" }}>
                      Add comms or programme staff so your team can review audits and draft content together.
                    </p>
                  </div>
                  {invitesData?.seatLimit !== null && invitesData?.seatLimit !== undefined && invitesData.seatLimit > 0 && (
                    <span className="chip" style={{ fontSize: "12px" }}>
                      {invitesData.memberCount + invitesData.invitations.length}/{invitesData.seatLimit} seats used
                    </span>
                  )}
                </div>

                {!canInviteTeam ? (
                  <p className="prose small muted" style={{ marginTop: "var(--s-3)" }}>
                    Available on Growth —{" "}
                    <Link href="/plan" style={{ color: "var(--pine)", textDecoration: "underline" }}>
                      Contact SEctOr to upgrade
                    </Link>
                    .
                  </p>
                ) : (
                  <>
                    {!invitesData?.emailConfigured && <p className="readiness-note" role="status">Email delivery is not configured. Operations must set up transactional email before invitations can be sent. Your existing members and pending invitations are unchanged.</p>}
                    <div className="team-invite-form">
                      <Field label="Colleague email">
                        <input
                          className="input"
                          type="email"
                          placeholder="comms@ngo.org"
                          disabled={inviting}
                          data-testid="invite-email-input"
                          value={inviteEmail}
                          onChange={(e) => setInviteEmail(e.target.value)}
                        />
                      </Field>
                      <Field label="Role">
                        <select
                          className="input"
                          disabled={inviting}
                          data-testid="invite-role-select"
                          value={inviteRole}
                          onChange={(e) => setInviteRole(e.target.value as "staff" | "owner" | "viewer")}
                        >
                          <option value="staff">Staff</option>
                          <option value="owner">Owner</option>
                          <option value="viewer">Viewer</option>
                        </select>
                      </Field>
                      <button
                        type="button"
                        className="btn"
                        disabled={inviting || !inviteEmail.trim() || !invitesData?.emailConfigured}
                        data-testid="send-invite-btn"
                        onClick={handleSendInvite}
                      >
                        {inviting ? "Sending…" : "Send invite"}
                      </button>
                    </div>

                    {invitesData && invitesData.invitations.length > 0 && (
                      <ul className="plain-list" style={{ marginTop: "var(--s-4)", borderTop: "1px solid var(--line)", paddingTop: "var(--s-3)" }}>
                        {invitesData.invitations.map((inv) => (
                          <li key={inv.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "var(--s-2) 0" }}>
                            <div>
                              <span className="small"><strong>{inv.email}</strong> ({inv.role})</span>
                              <span className="small muted" style={{ marginLeft: "var(--s-2)" }}>
                                expires {when(inv.expiresAt)}
                              </span>
                            </div>
                            <button
                              type="button"
                              className="btn btn-quiet"
                              data-testid={`revoke-invite-${inv.id}`}
                              onClick={() => handleRevokeInvite(inv.id)}
                            >
                              Revoke
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </div>
            </details>
          )}
        </form>
      )}

      {!loading && <div style={{ maxWidth: "680px" }}><SessionsCard /></div>}
    </>
  );
}

export default function AccountPage() {
  return (
    <AppShell>
      {(me) => <AccountSettingsView me={me} />}
    </AppShell>
  );
}
