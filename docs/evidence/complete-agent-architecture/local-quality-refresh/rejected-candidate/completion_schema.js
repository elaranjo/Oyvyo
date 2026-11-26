"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.COMPLETION_DECISION_SCHEMA = void 0;
exports.localCompletionSchema = localCompletionSchema;
const goal_reconciliation_1 = require("./goal_reconciliation");
exports.COMPLETION_DECISION_SCHEMA = {
    type: "object",
    properties: {
        next_requirement: goal_reconciliation_1.NEXT_REQUIREMENT_SCHEMA,
        status: { type: "string", enum: ["complete", "pending", "uncertain"] },
        completed: { type: "boolean" },
        quote: { type: ["string", "null"] },
        confidence: { type: "number", minimum: 0, maximum: 1 },
        evidence: { type: "array", items: { type: "string", enum: ["page_after", "visual_after", "native_after"] }, minItems: 1 },
        explanation: { type: "string", minLength: 1, maxLength: 800 }
    },
    required: ["status", "completed", "quote", "confidence", "evidence", "explanation", "next_requirement"],
    additionalProperties: false
};
/** Local generation shapes only. The unchanged flat schema stays provider-facing;
 * parsing, source checks and Rust still decide whether an assessment is valid. */
function localCompletionSchema(nativeObserved) {
    const requirement = (kind) => ({
        type: 'object',
        properties: { ...goal_reconciliation_1.NEXT_REQUIREMENT_SCHEMA.properties, kind: { type: 'string', const: kind },
            ...(kind === 'action' ? { read: { type: 'null' } } : {}) },
        required: [...goal_reconciliation_1.NEXT_REQUIREMENT_SCHEMA.required], additionalProperties: false,
    });
    // Every local assessment must cite page_after. Native evidence is available
    // only when the host actually supplied its correlated readback. No pixels.
    const evidence = nativeObserved
        ? [['page_after'], ['page_after', 'native_after'], ['native_after', 'page_after']]
        : [['page_after']];
    const branch = (status, quote, next, citations = evidence) => ({
        type: 'object',
        properties: {
            status: { type: 'string', const: status },
            completed: { type: 'boolean', const: status === 'complete' },
            quote,
            // Local grammar engines may not enforce numeric min/max for floating
            // values. Enumerate unit scores for generation; host validation and the
            // provider-facing contract still accept any finite score in [0,1].
            confidence: { type: 'number', enum: Array.from({ length: 101 }, (_, index) => index / 100) },
            evidence: { type: 'array', enum: citations },
            explanation: exports.COMPLETION_DECISION_SCHEMA.properties.explanation,
            next_requirement: next,
        },
        required: [...exports.COMPLETION_DECISION_SCHEMA.required], additionalProperties: false,
    });
    const branches = [
        branch('complete', { type: 'string', minLength: 1 }, { type: 'null' }),
        branch('pending', { type: ['string', 'null'] }, { anyOf: [{ $ref: '#/$defs/action' }, { $ref: '#/$defs/observation' }] }),
        branch('uncertain', { type: ['string', 'null'] }, { anyOf: [{ type: 'null' }, { $ref: '#/$defs/observation' }] }),
    ];
    if (nativeObserved)
        branches.push(branch('complete', { type: 'null' }, { type: 'null' }, evidence.filter(items => items.includes('native_after'))));
    return { type: 'object', anyOf: branches, $defs: { action: requirement('action'), observation: requirement('observation') } };
}
//# sourceMappingURL=completion_schema.js.map