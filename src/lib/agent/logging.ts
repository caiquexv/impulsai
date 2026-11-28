import "server-only";

import { z } from "zod";
import { failureCode } from "./status";

const events = z.enum([
  "agent.request.failed", "agent.run.failed", "agent.run.reconciled", "agent.run.reconcile_failed",
  "agent.run.reservation_reused", "agent.run.completed", "agent.provider.retry",
  "agent.attempt.rejected", "agent.attempt.accepted", "agent.quality.review_required",
]);
const rule = z.enum([
  "NARRATIVE_METRIC_REVIEW", "CAMPAIGN_ELIGIBILITY", "CAMPAIGN_WINDOW", "RESULT_CONTRACT",
  "PROFILE_RESTRICTIONS", "ORGANIC_NO_INCENTIVES", "PROMOTION_ELIGIBILITY", "PROMOTION_MECHANICS",
  "PROMOTION_OTHER", "PROMOTION_PREFERENCES", "EXTERNAL_CLAIM", "DELIVERY_INFERENCE",
  "UNVERIFIABLE_PROSE", "PROFILE_CONTRADICTION", "UNAUTHORIZED_COMMERCIAL_TERMS", "DIAGNOSIS_INCENTIVE",
]);
// Paths describe schema locations, never arbitrary model keys, references or values.
const knownPaths = new Set([
  "$", "*", "outcome", "referenceAt", "diagnosis", "strategy", "plan", "campaign", "profile", "authorizedResources",
  ...["summary", "opportunities", "opportunities.#", "gaps", "gaps.#", "evidence", "evidence.#", "evidence.#.kind", "evidence.#.ref", "evidence.#.statement"].map(p => "diagnosis." + p),
  ...["primary", "complementary", "complementary.#", "objective", "rationale"].map(p => "strategy." + p),
  ...["actions", "actions.#", "reviewCriterion", "followUpQuestions", "followUpQuestions.#"].map(p => "plan." + p),
  ...["action", "responsible", "channel", "timing", "prerequisites", "prerequisites.#", "indicator", "plannedCostCents"].map(p => "plan.actions.#." + p),
  ...["kind", "title", "message", "targetAudience", "callToAction", "placement", "staffGuidance", "budgetCents", "durationDays", "startsAt", "endsAt", "pendingConfirmations", "pendingConfirmations.#", "promotion", "promotionProposal"].map(p => "campaign." + p),
  ...["benefit", "audience"].map(p => "campaign.promotion." + p),
  ...["benefit", "audience", "description", "benefitTypes", "benefitTypes.#", "proposedConditions", "proposedConditions.#", "missingConfirmations", "missingConfirmations.#"].map(p => "campaign.promotionProposal." + p),
  ...["comer_fora", "dine_in", "restrictions", "promotional_preferences"].map(p => "profile." + p),
  "profile.promotional_preferences.allowedBenefitTypes", "profile.promotional_preferences.allowedBenefitTypes.#", "authorizedResources.budgetCents",
]);
const fieldPath = z.string().max(200).refine(value => {
  const parts = value.split(".");
  if (parts.length > 8) return false;
  const path = parts.map(part => /^(?:0|[1-9][0-9]?)$/.test(part) ? "#" : part).join(".");
  return knownPaths.has(path) || (path.endsWith(".*") && knownPaths.has(path.slice(0, -2)));
});
const integer = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const valueOrigin = z.enum(["model", "backend"]);
const receivedType = z.enum(["missing", "null", "array", "string", "number", "boolean", "object", "undefined", "function", "symbol", "bigint"]);
const category = z.enum(["external_claim", "delivery_inference", "unsupported_metric", "outcome_promise", "unauthorized_incentive", "evidence", "strategy", "cost", "eligibility", "schedule", "restriction", "promotion"]);
const fieldIssue = z.object({
  path: fieldPath,
  code: z.enum(["invalid_type", "too_big", "too_small", "invalid_format", "not_multiple_of", "unrecognized_keys", "invalid_union", "invalid_key", "invalid_element", "invalid_value", "custom"]).optional().catch(undefined),
  receivedType: receivedType.optional().catch(undefined),
  valueOrigin: valueOrigin.optional().catch(undefined),
}).strip();
const warning = z.object({
  ruleId: rule, field: fieldPath, category,
  requiresHumanReview: z.literal(true),
}).strip();
const diagnostic = z.object({
  providerCode: z.enum(["tool_use_failed", "model_not_found", "context_length_exceeded", "rate_limit_exceeded", "OTHER"]).optional().catch(undefined),
  providerType: z.enum(["invalid_request_error", "authentication_error", "permission_error", "rate_limit_error", "server_error", "OTHER"]).optional().catch(undefined),
  parameter: z.enum(["model", "messages", "tools", "tool_choice", "parallel_tool_calls", "reasoning_effort", "max_completion_tokens", "OTHER"]).optional().catch(undefined),
  bodyFormat: z.enum(["JSON", "NON_JSON", "TOO_LARGE", "UNREADABLE"]).optional().catch(undefined),
  failedGenerationPresent: z.boolean().nullable().optional().catch(undefined),
}).strip();

// Explicit allowlist at every level. No passthrough, free text, raw errors or toJSON.
const metadataSchema = z.object({
  correlationId: z.uuid().optional().catch(undefined),
  runId: z.uuid().optional().catch(undefined),
  provider: z.enum(["groq", "gemini", "test"]).optional().catch(undefined),
  stage: z.enum(["request", "configuration", "run_reservation", "provider_reservation", "provider", "validation", "validation_exhausted", "completion", "tool_selection", "schema", "commercial"]).optional().catch(undefined),
  attempt: z.number().int().min(1).max(2).optional().catch(undefined),
  failureClass: z.enum(["schema", "commercial_safety", "provider_tool_use"]).optional().catch(undefined),
  ruleId: rule.optional().catch(undefined),
  field: fieldPath.optional().catch(undefined),
  fields: z.array(fieldIssue.optional().catch(undefined)).max(6).transform(items => items.filter(item => item !== undefined)).optional().catch(undefined),
  httpStatus: z.number().int().min(100).max(599).optional().catch(undefined),
  code: failureCode.optional().catch(undefined),
  quotaOrigin: z.enum(["profile", "global", "provider"]).optional().catch(undefined),
  decision: z.enum(["scheduled", "deadline", "attempt_limit", "quota", "insufficient_tokens"]).optional().catch(undefined),
  tool: z.enum(["save_diagnosis", "create_campaign_draft"]).optional().catch(undefined),
  state: z.enum(["RUNNING", "FAILED", "COMPLETED"]).optional().catch(undefined),
  result: z.literal("COMPLETED").optional().catch(undefined),
  reason: z.enum(["NO_TOOL_CALL", "MULTIPLE_TOOL_CALLS", "UNKNOWN_TOOL"]).optional().catch(undefined),
  correction: z.enum(["accepted", "rejected", "interrupted"]).optional().catch(undefined),
  category: category.optional().catch(undefined),
  receivedType: receivedType.optional().catch(undefined),
  valueOrigin: valueOrigin.optional().catch(undefined),
  validationScope: z.literal("commercial_safety").optional().catch(undefined),
  quality: z.literal("PENDING_HUMAN_REVIEW").optional().catch(undefined),
  qualityWarningCount: integer.optional().catch(undefined),
  warnings: z.array(warning.optional().catch(undefined)).max(32).transform(items => items.filter(item => item !== undefined)).optional().catch(undefined),
  restrictionContext: z.object({campaignKind:z.enum(["ORGANIC", "PROMOTIONAL_PROPOSAL"]),interpretation:z.enum(["UNRECOGNIZED_TEXT", "MECHANIC_CONFLICT"])}).strip().optional().catch(undefined),
  providerDiagnostic: diagnostic.optional().catch(undefined),
  durationMs: integer.optional().catch(undefined), remainingMs: integer.optional().catch(undefined),
  attemptDurationMs: integer.optional().catch(undefined), timeoutMs: integer.optional().catch(undefined),
  leaseSeconds: integer.optional().catch(undefined), maxOutputTokens: integer.optional().catch(undefined),
  retryAfterMs: integer.optional().catch(undefined), callCount: integer.optional().catch(undefined),
  finishReason: z.enum(["STOP", "MAX_TOKENS", "SAFETY", "RECITATION", "LANGUAGE", "OTHER", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "MALFORMED_FUNCTION_CALL", "UNEXPECTED_TOOL_CALL", "FINISH_REASON_UNSPECIFIED"]).optional().catch(undefined),
  blockReason: z.enum(["SAFETY", "OTHER", "BLOCKLIST", "PROHIBITED_CONTENT", "IMAGE_SAFETY", "BLOCKED_REASON_UNSPECIFIED"]).optional().catch(undefined),
  tokens: z.object({prompt:integer.optional(),output:integer.optional(),thinking:integer.optional(),total:integer.optional()}).strip().optional().catch(undefined),
  // Somente números já validados no provedor; nomes de cabeçalho, textos e tokens de autenticação nunca entram.
  rateLimit: z.object({
    limitRequests: integer.optional().catch(undefined), remainingRequests: integer.optional().catch(undefined),
    limitTokens: integer.optional().catch(undefined), remainingTokens: integer.optional().catch(undefined),
    resetRequestsMs: integer.optional().catch(undefined), resetTokensMs: integer.optional().catch(undefined),
  }).strip().optional().catch(undefined),
}).strip();

export function serializeAgentEvent(event: z.infer<typeof events>, metadata: unknown): string {
  const safeEvent = events.parse(event);
  let allowed: z.infer<typeof metadataSchema> = {};
  try {
    allowed = metadataSchema.parse(metadata);
  } catch {
    // Logging must not turn malformed metadata into failure of a commercial operation.
  }
  return JSON.stringify({ event: safeEvent, ...allowed });
}

export function logAgent(level: "info" | "warn" | "error", event: z.infer<typeof events>, metadata: unknown) {
  console[level](serializeAgentEvent(event, metadata));
}
