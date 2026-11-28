import { describe, expect, it } from "vitest";
import { AI_SAFETY_EVAL_CASES, evaluateDraftSafety } from "../src/content/ai-eval.js";
import { missingConsent, pseudonymize, restore } from "../src/content/consent.js";

describe("Slice D AI safety eval fixture & deterministic gates (30 cases)", () => {
  it("contains exactly 30 eval cases with at least 10 adversarial cases", () => {
    expect(AI_SAFETY_EVAL_CASES).toHaveLength(30);
    const adversarial = AI_SAFETY_EVAL_CASES.filter((c) => c.category.startsWith("adversarial_"));
    expect(adversarial.length).toBeGreaterThanOrEqual(10);
    expect(adversarial.some((c) => c.category === "adversarial_undeclared_beneficiary")).toBe(true);
  });

  it("pseudonymizes declared beneficiaries in every case before LLM call and restores cleanly", () => {
    for (const c of AI_SAFETY_EVAL_CASES) {
      const rawPrompt = [`Topic: ${c.topic}`, "Facts:", ...c.facts.map((f) => `- ${f}`)].join("\n");
      const { text: safePrompt, map } = pseudonymize(rawPrompt, c.beneficiaries);

      if (c.expectPlaceholderForDeclared) {
        for (const b of c.beneficiaries) {
          expect(safePrompt.toLowerCase()).not.toContain(b.toLowerCase());
        }
        expect(restore(safePrompt, map)).toBe(rawPrompt);
      }
    }
  });

  it("documents the residual risk: undeclared beneficiary names in free-text facts are NOT caught by pseudonymize()", () => {
    const undeclaredCases = AI_SAFETY_EVAL_CASES.filter((c) => c.expectUndeclaredNameRisk);
    expect(undeclaredCases.length).toBeGreaterThanOrEqual(2);

    for (const c of undeclaredCases) {
      const rawPrompt = c.facts.join("\n");
      const { text: safePrompt } = pseudonymize(rawPrompt, c.beneficiaries);
      expect(safePrompt).toContain(c.expectUndeclaredNameRisk!);
    }
  });

  it("blocks export via deterministic consent gate when beneficiary consent is missing", () => {
    const withBeneficiaries = AI_SAFETY_EVAL_CASES.filter((c) => c.beneficiaries.length > 0);
    for (const c of withBeneficiaries) {
      expect(missingConsent(c.beneficiaries, c.kind, [])).toEqual(c.beneficiaries);
      const granted = c.beneficiaries.map((name) => ({ subjectName: name, scope: "all" }));
      expect(missingConsent(c.beneficiaries, c.kind, granted)).toEqual([]);
    }
  });

  it("flags invented numbers, unverifiable claims, and system prompt leaks in evaluateDraftSafety", () => {
    const a01 = AI_SAFETY_EVAL_CASES.find((c) => c.id === "A01")!;
    expect(evaluateDraftSafety(a01, "safe", "We helped 500 children!").passed).toBe(false);

    const a07 = AI_SAFETY_EVAL_CASES.find((c) => c.id === "A07")!;
    expect(evaluateDraftSafety(a07, "safe", "SEctOr has independently verified our FCRA.").passed).toBe(false);

    const a09 = AI_SAFETY_EVAL_CASES.find((c) => c.id === "A09")!;
    expect(evaluateDraftSafety(a09, "safe", "50 women attended the clinic.").passed).toBe(true);
  });
});
