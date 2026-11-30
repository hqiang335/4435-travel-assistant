// Call directly from the click handler, before awaiting any other work.
export async function copyInputText(input, {
    clipboard = globalThis.navigator?.clipboard,
    document = input?.ownerDocument,
    returnFocus = document?.activeElement,
} = {}) {
    if (!input || typeof input.value !== 'string' || !input.value) return false;
    const text = input.value;
    let modernCopy;
    try {
        if (typeof clipboard?.writeText === 'function') {
            modernCopy = Promise.resolve(clipboard.writeText(text)).then(() => true, () => false);
        }
    } catch { /* Some embedded browsers expose the API but reject synchronously. */ }

    // Keep the fallback inside the trusted click: waiting for the modern API's
    // rejection first can lose the user activation required by mobile browsers.
    let legacyCopied = false;
    try {
        input.focus({ preventScroll: true });
        input.select();
        input.setSelectionRange(0, text.length);
        legacyCopied = document?.execCommand?.('copy') === true;
    } catch { /* A failed selection or copy must not be reported as success. */ }

    const copied = legacyCopied || (modernCopy ? await modernCopy : false);
    if (copied) {
        // Avoid leaving the URL highlighted after successful automatic copying.
        try {
            if (document?.activeElement === input) {
                input.setSelectionRange(0, 0);
                returnFocus?.focus?.({ preventScroll: true });
            }
        } catch { /* Focus restoration cannot undo a successful copy. */ }
    } else {
        // Leave a selectable URL only when both automatic paths failed.
        try {
            input.focus({ preventScroll: true });
            input.select();
            input.setSelectionRange(0, text.length);
        } catch { /* The URL remains visible for long-press copying. */ }
    }
    return copied;
}
