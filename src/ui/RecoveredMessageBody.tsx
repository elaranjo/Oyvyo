import React, { useEffect, useRef } from 'react';
import { isRecoveredTaskDeliveryReference, type RecoveredTaskDeliveryReference } from '../tools/recovered_task_delivery';

/** Acknowledge only this exact answer after its body is committed and visible.
 * This is a renderer delivery receipt, never consent or assessment of the task. */
export const RecoveredMessageBody: React.FC<{ messageId: string; body: string; delivery?: RecoveredTaskDeliveryReference }> = ({ messageId, body, delivery }) => {
  const node = useRef<HTMLDivElement>(null);
  const deliveryMessageId = delivery?.messageId, token = delivery?.token, textSha256 = delivery?.textSha256;
  useEffect(() => {
    const reference = { messageId: deliveryMessageId, token, textSha256 };
    if (!isRecoveredTaskDeliveryReference(reference) || reference.messageId !== messageId || !window.electronBrowser?.confirmRecoveredTaskDelivery || !window.IntersectionObserver) return;
    const element = node.current;
    if (!element) return;
    let retired = false, intersecting = false, inFlight = false, accepted = false, attempts = 0, frame = 0;
    const current = () => {
      if (retired || !element.isConnected || element.textContent !== body || document.visibilityState !== 'visible' || !intersecting) return false;
      for (let parent: HTMLElement | null = element; parent; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || Number(style.opacity) === 0) return false;
      }
      return true;
    };
    const check = () => {
      if (!current() || inFlight || accepted || attempts >= 2) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!current() || inFlight || accepted || attempts >= 2) return;
        inFlight = true; attempts++;
        void (async () => {
          try {
            const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
            const hash = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
            if (hash !== reference.textSha256 || !current()) return;
            const response = await window.electronBrowser!.confirmRecoveredTaskDelivery!(reference);
            if (!retired) accepted = response.success === true;
          } catch { /* A lost renderer/native ACK does not erase the checkpoint. */ }
          finally { inFlight = false; }
        })();
      });
    };
    const observer = new IntersectionObserver(entries => { intersecting = entries.some(e => e.target === element && e.isIntersecting && e.intersectionRatio > 0); check(); });
    observer.observe(element);
    document.addEventListener('visibilitychange', check); window.addEventListener('focus', check);
    return () => { retired = true; cancelAnimationFrame(frame); observer.disconnect(); document.removeEventListener('visibilitychange', check); window.removeEventListener('focus', check); };
  }, [body, messageId, deliveryMessageId, token, textSha256]);
  return <div ref={node} data-recovered-message={delivery?.messageId} style={{ whiteSpace: 'pre-wrap' }}>{body}</div>;
};
