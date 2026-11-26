/** Closed host diagnostics only. These labels never contain observed values,
 * authorize a transition or establish human provenance. */
export const ASSESSMENT_INVALIDATION_REASONS = [
  'assessment_parent_aborted', 'assessment_cancelled', 'assessment_tab_changed',
  'assessment_recovery_changed', 'assessment_objective_changed', 'assessment_generation_changed',
  'assessment_activity_changed', 'assessment_scope_changed', 'assessment_check_failed',
  'assessment_context_changed', 'assessment_structure_changed', 'assessment_page_unavailable',
  'assessment_viewport_changed', 'assessment_document_changed', 'assessment_identity_changed',
  'assessment_content_changed', 'assessment_fields_changed', 'assessment_page_changed', 'assessment_native_changed',
] as const;
export const ASSESSMENT_INVALIDATION_STAGES = [
  'assessment_before_request', 'assessment_during_request', 'assessment_before_fallback', 'assessment_after_response',
] as const;
export type AssessmentInvalidationReason = typeof ASSESSMENT_INVALIDATION_REASONS[number];
export type AssessmentInvalidationStage = typeof ASSESSMENT_INVALIDATION_STAGES[number];
export const isAssessmentInvalidationReason = (value: unknown): value is AssessmentInvalidationReason =>
  typeof value === 'string' && (ASSESSMENT_INVALIDATION_REASONS as readonly string[]).includes(value);
export const isAssessmentInvalidationStage = (value: unknown): value is AssessmentInvalidationStage =>
  typeof value === 'string' && (ASSESSMENT_INVALIDATION_STAGES as readonly string[]).includes(value);
