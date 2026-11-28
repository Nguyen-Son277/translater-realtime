import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCaption, conversationView } from '../src/captions.js';

test('delayed draft, final and reconnect keep each speaker’s turn separate', () => {
  const versions = new Map();
  const draft = { turn_id: 'a', version: 2, text: 'xin chào', translation: 'hello' };
  let live = applyCaption({}, draft, versions);
  assert.equal(applyCaption(live, { ...draft, version: 1 }, versions), live);
  live = applyCaption(live, { turn_id: 'b', version: 1, text: 'bye' }, versions);
  const pending = { source: 'voice', client_message_id: 'audio:a', status: 'pending', text: 'xin chào!' };
  let view = conversationView([pending], live);
  assert.equal(view.messages.length, 0);
  assert.equal(view.partials.a.phase, 'finalizing');
  assert.equal(view.partials.a.translation, 'hello');
  assert.equal(conversationView([pending], {}).partials.a.text, pending.text);
  for (const status of ['translated', 'error', 'needs_speaker']) {
    view = conversationView([{ ...pending, status }], live);
    assert.equal(view.messages.length, 1);
    assert.deepEqual(Object.keys(view.partials), ['b']);
  }
  live = applyCaption(live, { ...draft, version: 3, text: '' }, versions);
  assert.equal(applyCaption(live, { ...draft, version: 4 }, versions), live);
});
