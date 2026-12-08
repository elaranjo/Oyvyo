export type AssistancePath = 'reobserve' | 'public_sources' | 'skip_source';
export interface AssistanceOffer {
  source:string;
  checked:string[];
  paths:AssistancePath[];
}
export const assistanceLabels:Record<AssistancePath,string> = {
  reobserve:'Já entrei, verificar novamente',
  public_sources:'Continuar com as fontes públicas disponíveis',
  skip_source:'Pular esta fonte e indicar a limitação',
};

export function assistanceOffer(dependency:string | undefined, url:string, checked:string[],
  required:string[], publicAlternatives:string[], research:boolean):AssistanceOffer | undefined {
  if (dependency !== 'authentication') return;
  let source:string;
  try {
    const parsed = new URL(url);
    if (!['https:','http:'].includes(parsed.protocol) || parsed.username || parsed.password) return;
    source = parsed.origin;
  } catch { return; }
  const paths:AssistancePath[] = ['reobserve'];
  if (research && !required.includes(url)) {
    if (publicAlternatives.some(other => other !== url && /^https?:\/\//i.test(other))) paths.push('public_sources');
    paths.push('skip_source');
  }
  return {source,checked:checked.slice(-6),paths};
}
