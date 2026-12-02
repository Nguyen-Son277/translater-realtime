import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCaption, conversationView, translationFeed } from '../src/captions.js';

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

for (const source of ['text', 'voice']) test(`${source} prefixes replace in place and never enter history`, () => {
  const pending = { id: 'm', room_id: 'r', version: 1, source, client_message_id: 'audio:t', status: 'pending' };
  const upsert = (state, message) => translationFeed(state, { type: 'upsert', items: [message] });
  const event = { type: 'translation.progress', room_id: 'r', message_id: 'm', version: 1, seq: 1, translation: '你' };
  let state = upsert(translationFeed(null, { type: 'reset' }), pending);
  const update = overrides => translationFeed(state, { ...event, ...overrides });
  state = update({});
  state = update({ seq: 3, translation: '你好' });
  for (const invalid of [{ seq: 2 }, { seq: 3 }, { seq: 4, room_id: 'other' },
    { seq: 4, message_id: 'other' }, { seq: 4, version: 2 }]) assert.equal(update(invalid), state);
  state = upsert(state, pending); // duplicate ack does not erase progress
  assert.deepEqual(state.messages, [pending]);
  const view = conversationView(state.messages, {}, state.progress);
  if (source === 'voice') {
    assert.equal(view.messages.length, 0);
    assert.equal(view.partials.t.phase, 'finalizing');
    assert.equal(view.partials.t.translation, '你好');
  } else {
    assert.equal(view.messages.length, 1);
    assert.equal(view.messages[0].translation, '你好');
  }
  for (const status of ['translated', 'error', 'needs_speaker']) {
    const terminal = upsert(state, { ...pending, status, version: 2 });
    assert.equal(terminal.progress.size, 0);
    assert.equal(translationFeed(terminal, { ...event, seq: 100 }), terminal);
  }
  state = upsert(state, { ...pending, version: 3 }); // retry can arrive before the error upsert
  assert.equal(state.progress.size, 0);
  assert.equal(update({ seq: 100 }), state);
  state = update({ version: 3 }); // seq restarts
  state = upsert(state, { ...pending, status: 'error', version: 2 });
  assert.equal(state.progress.get('m').version, 3);
  state = translationFeed(state, { type: 'disconnect' });
  assert.equal(state.progress.size, 0);
  assert.equal(state.messages[0].version, 3);
});
