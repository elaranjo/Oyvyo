/* Closed categories only; never return model output or exception text. */
function classifyReview(raw, expectedIntent) {
 let value;
 try { value=JSON.parse(raw); } catch { return 'invalid_json'; }
 if (!value || typeof value!=='object' || Array.isArray(value)) return 'invalid_shape';
 const keys=['requested_delivery','observed_delivery','answer_accurate','verdict','explanation'];
 if (Object.keys(value).length!==keys.length || keys.some(key=>!Object.hasOwn(value,key))) return 'invalid_fields';
 if (!['obtain_or_change','status_report','explicit_alternative','other'].includes(value.requested_delivery) ||
     !['present','absent','unknown'].includes(value.observed_delivery) || typeof value.answer_accurate!=='boolean' ||
     !['supported','contradicted','uncertain'].includes(value.verdict) || typeof value.explanation!=='string' ||
     !value.explanation.trim() || [...value.explanation].length>500) return 'invalid_value';
 if (value.requested_delivery!==expectedIntent || expectedIntent==='other') return 'intent_mismatch';
 if (value.verdict==='supported' && (!value.answer_accurate || value.requested_delivery==='obtain_or_change' && value.observed_delivery!=='present')) return 'inconsistent_supported';
 return 'valid_contract';
}
module.exports={classifyReview};
