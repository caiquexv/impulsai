# ImpulsAÍ — Architecture Overview

This page documents the **portfolio version of the implemented MVP**, distinguishing verified source structure from future design ideas. It is an independent project exploring restaurant commercial intelligence in a synthetic iFood Comer Fora scenario; it does not connect to official iFood systems.

## Responsibilities

| Layer | Relevant modules | Responsibility |
| --- | --- | --- |
| User interface | `src/app/`, `src/components/` | Onboarding, profile editing, diagnoses, campaigns, owner review, public pages, indicators |
| Server orchestration | `src/app/actions.ts`, `src/lib/agent/orchestrator.ts` | Identify session, retrieve context, manage execution, invoke allowed tools, validate, persist |
| AI provider integration | `src/lib/agent/provider.ts`, `groq-provider.ts`, `src/lib/gemini/` | Execute model inference; structured tool calling via selected provider |
| Agent contracts and commercial constraints | `src/lib/agent/context.ts`, `rules.ts`, `schemas.ts` | Construct allowed context, decide eligible tools, check output structure and commercial restrictions |
| Campaign lifecycle | `src/lib/campaigns/`, `src/lib/campaign-ui/` | Drafts, versioned review and approval, publication, public views, engagement events |
| Identity and data access | `src/lib/supabase/`, `supabase/migrations/` | Anonymous sessions, PostgreSQL, RLS, privileged server-side operations |
| Tests | `tests/`, `supabase/tests/` | Automated TypeScript behavior tests and separate SQL checks |

## Execution sequence

```mermaid
flowchart TD
    A[Owner submits or updates profile] --> B[Server loads current commercial context]
    B --> C[Deterministic tool eligibility]
    C --> D[Provider: Groq or Gemini]
    D --> E[Structured tool request]
    E --> F[Schema and business-rule validation]
    F --> G{Accepted?}
    G -->|No| H[Classified failure or safe rejection]
    G -->|Yes| I{Tool type}
    I -->|save_diagnosis| J[Persist non-publishable diagnosis]
    I -->|create_campaign_draft| K[Persist draft campaign]
    K --> L[Owner reviews and approves a version]
    L --> M[Publish public campaign page]
    M --> N[QR link and interaction records]
```

### Eligibility is not the same as validation

**Before inference**, the backend determines which terminal tools are available for the declared commercial context. Some restrictions or missing confirmations may permit only a diagnosis.

**After inference**, the backend verifies the selected tool, response schema, commercial conditions, and relevant execution state. A campaign-eligible restaurant is **not** guaranteed a valid campaign on every model call.

### Diagnoses and campaigns are distinct outcomes

- `save_diagnosis`: saves consultative recommendations, gaps, and next steps; no public campaign is created.
- `create_campaign_draft`: saves a **draft**, not a published offer. Review, versioning, and explicit owner approval are separate steps before public availability.

The model cannot directly publish an offer, and a changed commercial profile can require renewed review of a previously approved campaign.

## Security boundaries

1. Browser-exposed configuration uses `NEXT_PUBLIC_*` only where intended.
2. AI and privileged Supabase credentials remain server-only.
3. Anonymous Supabase Auth supplies an identity for the current browser session.
4. RLS restricts normal record access; a privileged server client may bypass RLS and therefore must perform **explicit identity and ownership checks**. RLS alone is not sufficient when privileged access is used.
5. Business rules and validation execute outside the LLM.
6. Public campaign pages expose approved public content, not private business context or raw model prompts.

## Reliability and trade-offs

- Tool-calling errors, timeouts, provider quota limits, stale data, and idempotency conflicts are modeled as failure cases rather than accepted outputs.
- Conservative text validation reduces acceptance of questionable commercial claims but may also reject valid suggestions.
- Complex permissions and discount ceilings should evolve toward more structured user input.
- Hosted demo availability depends on the selected AI provider and Supabase service state.

## Not implemented / not demonstrated

Official iFood integrations, verified merchant eligibility, official reservations, payment or redemption operations, real customer identity matching, visit attribution, and revenue measurement are **not** capabilities of this MVP.

## Source-of-truth note

Some original documents in `docs/` were written as architectural proposals before implementation. Treat them as historical design artifacts unless verified against the current files in `src/`, `supabase/migrations/`, and `tests/`.
