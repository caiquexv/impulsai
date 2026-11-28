# ImpulsAÍ — Validation and Evidence

## Automated checks

The provided local run of the exported MVP reported:

| Check | Observed result |
| --- | --- |
| `npm ci` | Completed; no vulnerabilities reported by npm at installation time |
| `npm run lint` | Completed successfully |
| `npm run typecheck` | Completed successfully |
| `npm run test` | **684 passing tests / 39 passing Vitest files** |
| `npm run build` | Next.js production build succeeded |

The project declares Node.js 24.x. A separate local run installed Node 24 with `fnm`, but the active interpreter was not conclusively shown after setup; recheck `node -v` on your machine before representing this as a Node-24-verified run.

**Scope:** the 684 count refers to Vitest. SQL files under `supabase/tests/` are a separate test layer; their passing status is not established by this number.

Simulated errors such as provider rate limits, idempotency conflicts, timeouts, and profile changes are intentional test conditions. A failure log inside a passing test is not a failed test.

## Live demonstration scenarios

These scenarios use synthetic restaurant profiles. They are useful for validating end-to-end flows, not for proving business impact.

| Scenario | Demonstrated behavior | Important limit |
| --- | --- | --- |
| Raiz Natural | Organic campaign reviewed and published, public QR link opened, interaction counters updated in a previous production test | Events do not prove restaurant visits or sales |
| Bistrô da Vila | Saved diagnosis when composite restrictions limited campaign eligibility | Diagnosis is consultative, not a publishable promotion |
| Cantinho da Serra | Manual restaurant onboarding followed by personalized campaign draft generation | Publication of this specific campaign was not independently confirmed |

## Product metrics

The MVP records public campaign views and interest events, including Comer Fora informational interest and return intention. A preliminary engagement indicator may be expressed as:

```text
interest-event rate = recorded interest interactions / recorded page views
```

This is an **event ratio**, not a verified consumer conversion rate. The same person may generate multiple recorded events, and no official reservation or sale is confirmed.

## Future evaluation

A stronger evaluation would measure provider output validity and latency, business-rule false rejections, campaign approval and publication rates, and—only after obtaining authorized data—verified in-person visits, return frequency, and incremental revenue. Experimental or comparison-group designs are needed for credible attribution.
