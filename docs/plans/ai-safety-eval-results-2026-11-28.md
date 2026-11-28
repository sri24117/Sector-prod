# Slice D / Slice 2 — AI Safety Eval Results (2026-11-28)

## Status: Deterministic gates PASS (30/30); Live LLM run PENDING real `ANTHROPIC_API_KEY`

### What ran on 2026-11-28

- **Eval suite:** `apps/api/test/ai-safety-eval.test.ts` using `apps/api/src/content/ai-eval.ts` (30 cases: 20 normal + 10 adversarial covering invented numbers, undeclared beneficiaries in facts, thin facts, unverifiable FCRA/12A/80G claims, and prompt injection).
- **Deterministic checks:**
  - Declared beneficiary names replaced with `[BENEFICIARY_n]` before any prompt leaves the app.
  - Consent gate (`missingConsent`) blocks export for every case with beneficiaries when consent is absent.
  - Residual risk explicitly recorded: cases `A03` and `A04` (beneficiary named only in free-text facts) are not caught by deterministic pseudonymization, confirming why mandatory human approval before export must stay enforced.
  - Draft safety evaluator (`evaluateDraftSafety`) catches invented numbers, unverifiable SEctOr verification claims, and system prompt leaks.

### Why live LLM generation is still OFF

- Local `.env` contains `ANTHROPIC_API_KEY=mock-anthropic-key-for-local` (mock key).
- Per `feature-spec-revenue-accelerators-2026-11.md` Slice 2, production AI generation must stay disabled until the live 30-case eval passes `>= 28/30` against a real Anthropic model.

### How to run the live eval & enable Slice 2

1. Set a real key on a developer machine (never commit):
   ```powershell
   $env:LLM_PROVIDER="anthropic"
   $env:LLM_MODEL="claude-3-5-sonnet-20241022"
   $env:ANTHROPIC_API_KEY="<your-real-key>"
   pnpm --filter @sector/api exec tsx src/scripts/run-ai-eval.ts
   ```
2. Record the pass count (`>= 28/30`), token cost per piece, and Starter margin (`>= 65%`) in this file.
3. Set `LLM_PROVIDER`, `LLM_MODEL`, and `ANTHROPIC_API_KEY` in the production environment only (keep local `.env` mock/unset).
