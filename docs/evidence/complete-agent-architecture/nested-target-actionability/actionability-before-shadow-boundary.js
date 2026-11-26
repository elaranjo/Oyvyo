"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ACTIONABILITY_SOURCE = void 0;
exports.targetIsActionable = targetIsActionable;
/** Serialized into Chromium. Requires the exact observed node and pointer location. */
function targetIsActionable(target, point, operation) {
    if (!target?.el?.isConnected || !Number.isFinite(point.x) || !Number.isFinite(point.y))
        return false;
    const element = target.el;
    if (element.innerText !== target.text || element.value !== target.value)
        return false;
    if (element.matches(':disabled') || element.getAttribute('aria-disabled') === 'true')
        return false;
    if (operation === 'text') {
        if (element.readOnly || element.getAttribute('aria-readonly') === 'true')
            return false;
        const tag = element.tagName.toLowerCase();
        const input = tag === 'input' && !['hidden', 'button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'image', 'range', 'color'].includes((element.type ?? '').toLowerCase());
        if (!input && tag !== 'textarea' && !element.isContentEditable)
            return false;
    }
    if (operation === 'select' && element.tagName !== 'SELECT')
        return false;
    let ancestor = element;
    while (ancestor) {
        const view = ancestor.ownerDocument.defaultView;
        if (!view || ancestor.hasAttribute('inert') || ancestor.getAttribute('aria-disabled') === 'true')
            return false;
        const style = view.getComputedStyle(ancestor);
        if (style.display === 'none' || style.visibility !== 'visible' || Number(style.opacity) === 0)
            return false;
        const root = ancestor.getRootNode();
        ancestor = ancestor.parentElement ?? (root.nodeType === 11 ? root.host : null);
    }
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0 || !['x', 'y', 'width', 'height'].every(key => Math.abs(rect[key] - target.rect[key]) < 2))
        return false;
    let x = rect.x + rect.width / 2;
    let y = rect.y + rect.height / 2;
    let node = element;
    let view = element.ownerDocument.defaultView;
    // A decorative descendant belongs to the observed control. A nested
    // control has its own activation/focus and must not inherit that authority.
    function ownsHit(hit, owner, x, y) {
        let leaf = hit;
        for (let depth = 0; leaf.shadowRoot; depth++) {
            if (depth >= 32)
                return false;
            const nested = leaf.shadowRoot.elementFromPoint(x, y);
            if (!nested || nested === leaf)
                break;
            leaf = nested;
        }
        const native = new Set(['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'SUMMARY', 'IFRAME', 'OBJECT', 'EMBED']);
        const roles = new Set(['button', 'link', 'textbox', 'searchbox', 'combobox', 'checkbox', 'radio', 'switch', 'slider', 'spinbutton', 'scrollbar', 'tab', 'option', 'treeitem', 'menuitem', 'menuitemcheckbox', 'menuitemradio']);
        let cursor = leaf;
        for (let depth = 0; cursor && depth < 128; depth++) {
            if (cursor === owner)
                return true;
            if (typeof cursor.tagName !== 'string')
                return false;
            const tag = cursor.tagName.toUpperCase(), role = cursor.getAttribute('role')?.trim().toLowerCase();
            if ((native.has(tag) && (tag !== 'A' || cursor.hasAttribute('href'))) ||
                ((tag === 'AUDIO' || tag === 'VIDEO') && cursor.hasAttribute('controls')) ||
                (role && role.split(/\s+/).some(token => roles.has(token))) || cursor.hasAttribute('tabindex') || cursor.hasAttribute('onclick') ||
                (cursor.hasAttribute('contenteditable') && cursor.getAttribute('contenteditable')?.trim().toLowerCase() !== 'false'))
                return false;
            const root = cursor.getRootNode();
            cursor = cursor.parentElement ?? (root.nodeType === 11 ? root.host : null);
        }
        return false;
    }
    // Check each shadow root and containing frame, not just the top document.
    while (view) {
        if (x < 0 || y < 0 || x >= view.innerWidth || y >= view.innerHeight)
            return false;
        let root = node.getRootNode();
        while (true) {
            const hit = root.elementFromPoint(x, y);
            if (!hit || !ownsHit(hit, node, x, y))
                return false;
            if (root.nodeType === 9)
                break;
            node = root.host;
            root = node.getRootNode();
        }
        if (view === view.top)
            return Math.abs(x - point.x) < 2 && Math.abs(y - point.y) < 2;
        const frame = view.frameElement;
        if (!frame?.isConnected || frame.ownerDocument.defaultView?.getComputedStyle(frame).transform !== 'none')
            return false;
        const bounds = frame.getBoundingClientRect();
        x += bounds.x + frame.clientLeft;
        y += bounds.y + frame.clientTop;
        node = frame;
        view = frame.ownerDocument.defaultView;
    }
    return false;
}
exports.ACTIONABILITY_SOURCE = `(${targetIsActionable.toString()})`;
//# sourceMappingURL=actionability.js.map