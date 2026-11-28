# ImpulsAÍ

**AI-powered commercial intelligence for restaurants**

[Live application](https://restaurantgrowthai.vercel.app/) · [Architecture](docs/PORTFOLIO_ARCHITECTURE.md) · [Validation](docs/PORTFOLIO_VALIDATION.md) · [Português](#em-português)

ImpulsAÍ is an independent full-stack Generative AI project that helps restaurant owners turn business context into **actionable commercial diagnoses** and **personalized marketing campaign drafts**. It combines structured restaurant profiles, constrained AI tool calling, deterministic commercial checks, persistent workflows, and explicit owner approval before publication.

The project explores a realistic dine-in growth scenario involving **iFood Comer Fora**: how can restaurants better communicate their in-store experience, identify commercial opportunities, and encourage customer interest without advertising unapproved offers?

> **Independent project.** ImpulsAÍ is not affiliated with, endorsed by, or officially integrated with iFood. The Comer Fora context is used as a business scenario. Demo restaurant profiles and commercial figures are synthetic, and program participation is declared rather than verified through an official API.

## Live demo

**[Explore ImpulsAÍ →](https://restaurantgrowthai.vercel.app/)**

The published demo showcases restaurant onboarding, AI-assisted analysis, saved diagnoses, campaign review, public campaign pages, QR-code sharing, and recorded engagement indicators. Some operations require an anonymous application session, Supabase availability, and available AI-provider quota. The hosted demo is maintained independently of this public portfolio repository.

## The problem

Restaurant owners often know their goals and constraints but still need to translate scattered information—budget, customer demand, operational capacity, promotional permissions, and missing data—into practical next steps.

A generic marketing-text generator is not enough: it might suggest a discount the restaurant never authorized, treat unknown costs as zero, or make claims unsupported by the available information.

**ImpulsAÍ approaches this as a decision-support workflow, not an automatic publishing system.**

## Features

| Capability | What it does |
| --- | --- |
| **Restaurant onboarding** | Create a commercial profile manually or start from a fictional demonstration scenario. |
| **Structured business context** | Capture goals, resources, budgets, restrictions, participation declarations, and unknown information. |
| **AI commercial diagnosis** | Persist opportunities, gaps, rationale, and action plans without creating a publishable offer. |
| **AI campaign drafting** | Generate personalized campaign drafts when backend-defined commercial eligibility permits it. |
| **Deterministic safeguards** | Validate structured tool responses and reject unsupported or unauthorized commercial conditions. |
| **Human approval** | Review and approve a specific campaign version before publication. |
| **Public campaigns and QR codes** | Share approved content through a dedicated public page and scannable link. |
| **Engagement indicators** | Record public-page views and interest interactions; these are not verified visits or sales. |
| **Persistent workflows** | Store restaurant context, executions, diagnoses, campaigns, approvals, and events in Supabase. |

## System architecture

```mermaid
flowchart TD
    A[Restaurant owner] --> B[Next.js application]
    B --> C[Server-side workflow]
    C --> D[Supabase Auth and PostgreSQL]
    C --> E[Commercial eligibility rules]
    E --> F[Allowed AI tools]
    F --> G[LLM provider: Groq or Gemini]
    G --> H[Schema and business-rule validation]
    H --> I{Validated result}
    I --> J[Saved diagnosis]
    I --> K[Campaign draft]
    K --> L[Owner review and versioned approval]
    L --> M[Public campaign page and QR code]
    M --> N[Recorded engagement events]
    N --> D
```

**The AI proposes. The backend validates. The owner decides.**

The model does not publish campaigns or write directly to the database. The backend controls available tools, validates responses, and manages persistence and approvals. See the [architecture notes](docs/PORTFOLIO_ARCHITECTURE.md) for implementation boundaries and trade-offs.

### AI tools

- `save_diagnosis`: records a non-publishable commercial diagnosis, including opportunities, missing information, and recommendations.
- `create_campaign_draft`: creates a campaign **draft** subject to structured and commercial validation, followed by owner review and approval.

Eligibility is checked **before** the model call; validation of the proposed tool arguments happens **after** the model responds. A profile may be restricted to diagnosis if commercial permissions cannot be interpreted safely. A permitted campaign path does not guarantee that an LLM response will be accepted.

### Technology stack

| Layer | Technology |
| --- | --- |
| Application | Next.js 16, React 19, TypeScript 5, Tailwind CSS |
| AI inference | Groq for the deployed demo; Gemini adapter available in the source |
| Validation | Zod schemas and deterministic TypeScript business rules |
| Authentication and data | Supabase Auth, PostgreSQL, Row Level Security (RLS) |
| Hosting | Vercel |
| Testing | Vitest and separate SQL test files |

The provider is selected by `AGENT_PROVIDER=groq|gemini`. The repository's sample configuration uses Groq; **the current source code defaults to Gemini if that variable is omitted**. Neither provider can bypass backend eligibility and validation by design.

## Getting started

### Prerequisites

- Node.js **24.x** (the version declared in `package.json` and `.node-version`)
- npm
- Your own Supabase development project and an AI-provider API key for full functionality

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The landing page and build can work without service credentials; authenticated, persistent and AI-powered features require the corresponding configuration.

### Environment variables

Fill in `.env.local` with **your own development credentials**. Do not commit the file.

```dotenv
# Public Supabase configuration
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=

# Server-only privileged Supabase credential
SUPABASE_SECRET_KEY=

# AI provider used by the application
AGENT_PROVIDER=groq
GROQ_API_KEY=

# Optional Gemini alternative
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.1-flash-lite

# Absolute base URL used when creating public campaign links
APP_URL=http://localhost:3000

# Optional execution lease configuration
AGENT_LEASE_SECONDS=45
```

`NEXT_PUBLIC_*` values are intentionally browser-visible. `SUPABASE_SECRET_KEY`, `GROQ_API_KEY`, and `GEMINI_API_KEY` must remain server-side. Consult `.env.example` for the current configuration template.

### Database setup

The project includes ordered migrations in `supabase/migrations/` and SQL test cases in `supabase/tests/`. Create a **separate Supabase development project**, enable the required anonymous-authentication setup, and review migrations before applying them.

Use the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) to link your **own development project** and inspect its pending migrations. Do not run a database push against an unverified project or the hosted demo's production database. The SQL migrations contain the synthetic partner data used for demonstration.

## Development and quality checks

```bash
npm run lint
npm run typecheck
npm run test
npm run build
```

**Verified development snapshot:** **684 passing Vitest tests across 39 test files**, with successful ESLint, TypeScript checks, and Next.js production build in the provided local run logs. The repository also includes separate SQL test files; those are **not included** in the 684 Vitest count.

Coverage includes commercial rules, tool eligibility, schema and provider behavior, simulated quota/timeouts, idempotency, profile changes, campaign review, public pages, and session-related flows. Error logs emitted by intentionally simulated failure cases do not indicate failed tests.

Automated success does not guarantee a defect-free application, successful live inference on every attempt, or measurable commercial uplift. See [validation and evidence](docs/PORTFOLIO_VALIDATION.md).

## Selected engineering decisions

- **Structured tools instead of free-form outputs:** downstream code receives explicit contracts rather than arbitrary marketing text.
- **Backend-controlled commercial eligibility:** uncertain or insufficient commercial conditions can restrict the agent to a diagnosis.
- **Schema checks plus business rules:** a syntactically valid LLM response may still be commercially unacceptable.
- **Versioned human approval:** publication requires confirmation of reviewed content; changes to commercial context can invalidate publication eligibility.
- **Failure-aware execution:** provider errors, quota limits, timeouts, idempotency conflicts, and stale profile data are treated as distinct failure scenarios.
- **Controlled persistence:** Supabase RLS supports data isolation for normal authenticated access; privileged server-side operations require explicit ownership and authorization checks.

## Limitations

- **Inference quotas and reliability:** external providers may return rate limits, tool-calling errors, or timeouts.
- **Conservative validation:** legitimate natural-language proposals may be rejected to avoid accepting potentially unauthorized conditions.
- **Complex restrictions:** free-text commercial permissions and numerical limits are not universally machine-verifiable.
- **Anonymous sessions:** losing the browser session can make a restaurant profile difficult to recover.
- **No official iFood integration:** eligibility declarations and synthetic demonstration data are not verified against official merchant systems.
- **Engagement is not revenue:** recorded page views, Comer Fora interest events, and return-intention interactions are not proof of reservations, dine-in visits, purchases, or unique customers.

## Roadmap

1. Make commercial permissions and discount limits more explicit and machine-verifiable.
2. Evaluate providers for output validity, latency, cost, and tool-calling reliability.
3. Add recoverable accounts and more robust ownership/permission management.
4. Validate usability and recommendation quality with restaurant operators.
5. Explore permissioned ecosystem integrations and verified metrics such as incremental visits and revenue.

## Repository map

```text
src/app/                Next.js pages, routes, and server actions
src/components/         Restaurant, diagnosis, campaign, and analytics UI
src/lib/agent/          Agent context, providers, rules, schemas, orchestration
src/lib/campaigns/      Campaign contracts and lifecycle operations
src/lib/commercial/     Restaurant profiles and business rules
src/lib/supabase/       Session, server, and privileged data access
supabase/migrations/    Ordered database schema migrations
supabase/tests/         Database-level SQL tests
tests/                  Vitest suite
scripts/                Benchmark and development utilities
docs/                   Technical and project documentation
```

Some original technical documents in `docs/` describe earlier **design proposals**. Their original dates and statuses should be respected; the implemented code, migrations, and passing tests are the reference for current behavior.

## Em português

O **ImpulsAÍ** é um projeto independente de inteligência comercial com IA para restaurantes. A aplicação transforma informações sobre objetivos, orçamento, recursos e restrições em **diagnósticos comerciais** ou **rascunhos de campanhas**, com validações determinísticas no backend e aprovação humana antes da publicação.

O cenário de negócio considera o **iFood Comer Fora**, mas **não existe integração oficial com o iFood**. Os restaurantes e dados demonstrativos são fictícios. As métricas registradas indicam interações, não visitas ou faturamento comprovados.

**[Acessar a demonstração](https://restaurantgrowthai.vercel.app/)**

---

*ImpulsAÍ is an independent educational and portfolio project. iFood and Comer Fora are referenced solely to describe the business scenario; no affiliation, endorsement, or official access is implied.*
