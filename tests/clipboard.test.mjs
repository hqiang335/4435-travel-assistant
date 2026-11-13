import test from 'node:test';
import assert from 'node:assert/strict';
import { copyInputText } from '../public/demo/clipboard.js';

function fixture(copy = () => false) {
    const doc = { activeElement: null, execCommand: command => {
        assert.equal(command, 'copy');
        assert.equal(doc.activeElement, input);
        assert.deepEqual(input.selection, [0, input.value.length]);
        return copy(input.value);
    } };
    const button = { focus() { doc.activeElement = button; } };
    const input = {
        value: 'https://example.test/#share=z' + '中文长链接'.repeat(500), ownerDocument: doc,
        focus() { doc.activeElement = input; },
        select() { this.selection = [0, this.value.length]; },
        setSelectionRange(start, end) { this.selection = [start, end]; },
    };
    return { input, doc, button };
}

test('missing Clipboard API still copies the entire link without a manual copy action', async () => {
    let stored;
    const { input, doc, button } = fixture(text => { stored = text; return true; });
    assert.equal(await copyInputText(input, { clipboard: null, returnFocus: button }), true);
    assert.equal(stored, input.value);
    assert.equal(doc.activeElement, button);
    assert.deepEqual(input.selection, [0, 0]);
});

test('denied modern clipboard falls back during the original click, before awaiting rejection', async () => {
    let copied = false;
    const { input } = fixture(() => { copied = true; return true; });
    const result = copyInputText(input, { clipboard: { writeText: () => Promise.reject(new Error('NotAllowedError')) } });
    assert.equal(copied, true, 'fallback must execute synchronously to retain user activation');
    assert.equal(await result, true);
});

test('modern clipboard succeeds even when the legacy command is unavailable', async () => {
    const { input } = fixture(() => { throw new Error('unsupported'); });
    let stored;
    assert.equal(await copyInputText(input, { clipboard: { writeText: async text => { stored = text; } } }), true);
    assert.equal(stored, input.value);
});

test('both failed paths report failure and leave the full link selected for manual copying', async () => {
    const { input, doc } = fixture();
    assert.equal(await copyInputText(input, { clipboard: { writeText: async () => { throw new Error('denied'); } } }), false);
    assert.equal(doc.activeElement, input);
    assert.deepEqual(input.selection, [0, input.value.length]);
});

test('synchronous API rejection and a throwing legacy command never report success', async () => {
    const { input } = fixture(() => { throw new Error('unsupported'); });
    assert.equal(await copyInputText(input, { clipboard: { writeText() { throw new Error('denied'); } } }), false);
    assert.equal(await copyInputText(null), false);
    input.value = '';
    assert.equal(await copyInputText(input), false);
});

test('focus restoration failure does not change a successful clipboard result', async () => {
    const { input } = fixture(() => true);
    assert.equal(await copyInputText(input, { clipboard: null, returnFocus: { focus() { throw new Error('closed dialog'); } } }), true);
});
