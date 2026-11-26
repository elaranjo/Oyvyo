import { browserToolActionCommand } from '../tools/browser_task_contracts';
import { parseAgentKey } from './agent_key';
import type { SidecarAction } from '../core/rust_sidecar_client';
import type { MarkedElement } from '../ai/visual_perception';
import type { AgentTransferPurpose } from '../agents/agent_permissions';

/** Marker only: the original URL remains in the private live-target witness. */
export function hasRedactedActionDestination(action: SidecarAction, target: MarkedElement | undefined): boolean {
  if (!['click', 'type', 'select', 'key'].includes(action.actionType)) return false;
  if (action.actionType === 'key') {
    try { if (parseAgentKey(action.value ?? '').key !== 'Enter') return false; } catch { return false; }
  }
  const context = target?.interactionContext;
  const raw = action.actionType === 'click' ? context?.destination || context?.form_action : context?.form_action;
  return typeof raw === 'string' && /\[redacted\]|%5bredacted%5d/i.test(raw);
}

/** Display metadata only. Rust owns authorization; this never grants consent. */
export function permissionDestination(action: SidecarAction, target: MarkedElement | undefined, currentUrl: string):
  { destinationOrigin?: string; transferPurpose?: AgentTransferPurpose } {
  const context = target?.interactionContext;
  let key: ReturnType<typeof parseAgentKey> | undefined;
  if (action.actionType === 'key' && action.value) {
    try { key = parseAgentKey(action.value); } catch { return {}; }
    if (key.clipboard === 'paste') {
      try {
        const receiver = context?.active && context.document_origin ? new URL(context.document_origin) : undefined;
        if (receiver && ['http:', 'https:'].includes(receiver.protocol) && !receiver.username && !receiver.password && receiver.hostname !== 'redacted.invalid') {
          return { destinationOrigin: receiver.origin, transferPurpose: 'clipboard_paste' };
        }
      } catch { /* Unknown receiver remains unspecified in the consent display. */ }
      return { transferPurpose: 'clipboard_paste' };
    }
    if (key.clipboard === 'copy') return { transferPurpose: 'clipboard_copy' };
    if (key.clipboard === 'cut') return { transferPurpose: 'clipboard_cut' };
  }
  let destination: string | null | undefined;
  let transferPurpose: AgentTransferPurpose | undefined;
  if (action.actionType === 'native_tool') { const command = browserToolActionCommand({ action_type: action.actionType, value: action.value }); if(command?.tool==='share_page')return {transferPurpose:'native_share'}; if(command?.tool==='copy_url')return {transferPurpose:'clipboard_copy'}; if (command?.tool === 'save_pdf' || command?.tool === 'save_page') return { transferPurpose: 'file_export' }; if (command?.tool === 'tab_create') { destination = command.url; transferPurpose = 'navigation'; } }
  else if (action.actionType === 'navigate') { destination = action.value; transferPurpose = 'navigation'; }
  else if (action.actionType === 'click' && context?.destination) { destination = context.destination; transferPurpose = 'link'; }
  else if (['type', 'select'].includes(action.actionType)) { destination = context?.form_action ?? currentUrl; transferPurpose = 'form_input'; }
  else if ((action.actionType === 'click' || (action.actionType === 'key' && key?.key === 'Enter')) && context?.form_action) {
    destination = context.form_action; transferPurpose = 'form_submission';
  }
  if (!destination || !transferPurpose) return {};
  try {
    const url = new URL(destination, currentUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hostname === 'redacted.invalid') return {};
    return { destinationOrigin: url.origin, transferPurpose };
  } catch { return {}; }
}
