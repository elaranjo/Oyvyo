'use strict';

// Serialized into the isolated fixture renderer; no settings values leave it.
function probeImageConsentControl() {
  const modal = document.querySelector('.settings-modal-overlay.active');
  if (!modal) {
    window.dispatchEvent(new Event('browser:open-settings'));
    return false;
  }
  const label = [...modal.querySelectorAll('label')].find(node => node.textContent.includes('Permitir análise remota de screenshots'));
  if (label?.querySelector('input[type="checkbox"]')) return true;
  window.dispatchEvent(new Event('browser:open-settings'));
  return false;
}

module.exports = { probeImageConsentControl };
