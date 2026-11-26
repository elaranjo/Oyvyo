import type { MarkedElement } from './visual_perception';

/** Serialized into the inspected document; keep this function self-contained. */
export function interactionContextForElement(element: Element): NonNullable<MarkedElement['interactionContext']> {
  const control = element as HTMLElement & Partial<HTMLInputElement & HTMLAnchorElement>;
  const owner = control.form ?? element.closest('form,[role="form"],[role="dialog"],[role="search"]');
  const form = owner?.tagName === 'FORM' ? owner as HTMLFormElement : undefined;
  const fields = form ? [...form.elements].filter(field => ['INPUT', 'TEXTAREA', 'SELECT'].includes(field.tagName)).slice(0, 24) :
    owner ? [...owner.querySelectorAll('input,textarea,select')].slice(0, 24) : [];
  const formRoot = form?.getRootNode() as Document | ShadowRoot | undefined;
  const defaultSubmitter = formRoot ? [...formRoot.querySelectorAll('button,input')].find(candidate => {
    const button = candidate as HTMLButtonElement | HTMLInputElement;
    return button.form === form && ['submit', 'image'].includes(button.type.toLowerCase());
  }) as HTMLButtonElement | HTMLInputElement | undefined : undefined;
  const submitter = ['submit', 'image'].includes((control.type ?? '').toLowerCase()) ? control :
    defaultSubmitter;
  const root = element.getRootNode() as Document | ShadowRoot;
  let active = root.activeElement === element && !element.shadowRoot?.activeElement;
  let view = element.ownerDocument.defaultView;
  while (active && view && view !== view.top) {
    const frame = view.frameElement;
    if (!frame || (frame.getRootNode() as Document | ShadowRoot).activeElement !== frame) { active = false; break; }
    view = frame.ownerDocument.defaultView;
  }
  const method = form ? (submitter?.hasAttribute('formmethod') ? submitter.formMethod ?? null : form.method) : null;
  const role = owner?.getAttribute('role') ?? null;
  const readOnlySearchForm = role === 'search' && method?.toLowerCase() === 'get';
  return {
    document_origin: element.ownerDocument.location?.origin ?? null,
    active,
    control_type: (control.type || element.getAttribute('type') || '').toLowerCase(),
    destination: control.href || null,
    form_action: form ? (submitter?.hasAttribute('formaction') ? submitter.formAction ?? null : form.action) : null,
    form_method: method,
    form_role: role,
    form_name: owner ? (owner.getAttribute('aria-label') || (owner as HTMLElement).innerText || '').slice(0, 512) : null,
    form_fields: fields.map(field => {
      // Native input[type=submit] describes how the control is activated.
      // Carry its name/label, but don't present its type as form content.
      const type = field.getAttribute('type');
      return [readOnlySearchForm && type?.toLowerCase() === 'submit' ? null : type, field.getAttribute('name'),
        field.getAttribute('aria-label'), field.getAttribute('autocomplete')]
        .filter(Boolean).join(' ').slice(0, 160);
    }),
  };
}
export const INTERACTION_CONTEXT_SOURCE = `(${interactionContextForElement.toString()})`;
