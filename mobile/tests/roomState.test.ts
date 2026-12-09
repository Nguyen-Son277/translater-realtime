import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCaptionEvent,
  buildConversationView,
  classifySocketEvent,
  computePeerInfo,
  createInitialFeedState,
  mergeMessages,
  reconnectDelayMs,
  reduceTranslationFeed,
} from '../src/roomState.ts';
import type { MessageItem, Room } from '../src/types.ts';

function makeMessage(overrides: Partial<MessageItem> = {}): MessageItem {
  return {
    id: 'm1',
    sequence: 1,
    room_id: 'r1',
    author_id: 'u1',
    client_message_id: 'client-1',
    source: 'text',
    speaker: 'A',
    source_language: 'vi',
    target_language: 'en',
    text: 'Xin chào',
    translation: null,
    status: 'pending',
    error_code: null,
    version: 1,
    created_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z',
    ...overrides,
  };
}

function makeRoom(overrides: Partial<Room> = {}): Room {
  return {
    id: 'r1',
    title: 'Test Room',
    mode: 'remote',
    language_a: 'vi',
    language_b: 'en',
    owner_id: 'u1',
    side: 'A',
    created_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z',
    members: [
      { side: 'A', username: 'alice', name: 'Alice' },
      { side: 'B', username: 'bob', name: 'Bob' },
    ],
    ...overrides,
  };
}

test('reconnectDelayMs uses exponential backoff capped at 10s with jitter', () => {
  assert.equal(reconnectDelayMs(0, 0), 800);
  assert.equal(reconnectDelayMs(0, 1), 1000);
  assert.equal(reconnectDelayMs(3, 1), 8000);
  assert.equal(reconnectDelayMs(4, 1), 10000);
  assert.equal(reconnectDelayMs(10, 0), 8000);
});

test('mergeMessages keeps newest version and sorts by sequence', () => {
  const m2 = makeMessage({ id: 'm2', sequence: 2, version: 1, text: 'Second' });
  const m1v2 = makeMessage({
    id: 'm1',
    sequence: 1,
    version: 2,
    status: 'translated',
    translation: 'Hello',
  });
  const m1v1Stale = makeMessage({ id: 'm1', sequence: 1, version: 1, status: 'pending' });

  const merged = mergeMessages([m2, m1v2], [m1v1Stale]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'm1');
  assert.equal(merged[0].version, 2);
  assert.equal(merged[0].translation, 'Hello');
  assert.equal(merged[1].id, 'm2');
});

test('reduceTranslationFeed accepts monotonic progress and clears on final upsert', () => {
  let state = createInitialFeedState();
  state = reduceTranslationFeed(state, {
    type: 'upsert',
    items: [makeMessage({ id: 'm1', version: 1, status: 'pending' })],
  });

  state = reduceTranslationFeed(state, {
    type: 'translation.progress',
    room_id: 'r1',
    message_id: 'm1',
    version: 1,
    seq: 2,
    translation: 'Hello wor',
  });
  assert.equal(state.progress.get('m1')?.translation, 'Hello wor');

  // Out-of-order lower seq must be ignored.
  const same = reduceTranslationFeed(state, {
    type: 'translation.progress',
    room_id: 'r1',
    message_id: 'm1',
    version: 1,
    seq: 1,
    translation: 'Hel',
  });
  assert.equal(same.progress.get('m1')?.translation, 'Hello wor');

  // Final translated upsert clears progress prefix.
  state = reduceTranslationFeed(state, {
    type: 'upsert',
    items: [
      makeMessage({
        id: 'm1',
        version: 2,
        status: 'translated',
        translation: 'Hello world',
      }),
    ],
  });
  assert.equal(state.progress.size, 0);
  assert.equal(state.messages[0].translation, 'Hello world');
});

test('applyCaptionEvent rejects stale versions and tombstones cleared turns', () => {
  const versions = new Map<string, number>();
  let partials = {};

  partials = applyCaptionEvent(
    partials,
    { turn_id: 't1', version: 2, text: 'Xin chào', phase: 'listening' },
    versions,
  );
  assert.equal(Object.keys(partials).length, 1);

  // Stale version 1 ignored.
  const stale = applyCaptionEvent(
    partials,
    { turn_id: 't1', version: 1, text: 'Xin', phase: 'listening' },
    versions,
  );
  assert.equal(stale['t1']?.text, 'Xin chào');

  // Empty text clears turn and prevents reopening.
  partials = applyCaptionEvent(partials, { turn_id: 't1', version: 3, text: '' }, versions);
  assert.equal(Object.keys(partials).length, 0);

  const reopened = applyCaptionEvent(
    partials,
    { turn_id: 't1', version: 4, text: 'Late event' },
    versions,
  );
  assert.equal(Object.keys(reopened).length, 0);
});

test('buildConversationView rebuilds finalizing voice turn from pending message', () => {
  const pendingVoice = makeMessage({
    id: 'mv1',
    source: 'voice',
    client_message_id: 'audio:turn-42',
    status: 'pending',
    text: 'Tôi muốn đặt bàn',
    speaker: 'A',
  });
  const progress = new Map([
    ['mv1', { version: 1, seq: 3, translation: 'I would like to book' }],
  ]);

  const view = buildConversationView([pendingVoice], {}, progress);
  assert.equal(view.messages.length, 0);
  assert.equal(view.partials['turn-42']?.phase, 'finalizing');
  assert.equal(view.partials['turn-42']?.translation, 'I would like to book');
  assert.equal(view.partials['turn-42']?.streaming, true);
});

test('classifySocketEvent and computePeerInfo match backend protocol', () => {
  assert.equal(
    classifySocketEvent({ type: 'translation.progress', room_id: 'r1' }, 'r1', false),
    'ignore',
  );
  assert.equal(
    classifySocketEvent({ type: 'translation.progress', room_id: 'r1' }, 'r1', true),
    'progress',
  );
  assert.equal(classifySocketEvent({ type: 'ping' }, 'r1', true), 'pong');
  assert.equal(classifySocketEvent({ type: 'room.deleted' }, 'r1', true), 'deleted');

  const room = makeRoom();
  assert.equal(
    computePeerInfo(room, [{ side: 'B', online: true, recording: true }], 'connected')
      .statusKey,
    'room.peerRecording',
  );
  assert.equal(
    computePeerInfo(room, [{ side: 'B', online: false, recording: false }], 'connected')
      .statusKey,
    'room.peerOffline',
  );
  assert.equal(
    computePeerInfo(
      makeRoom({ members: [{ side: 'A', username: 'alice', name: 'Alice' }] }),
      [],
      'connected',
    ).statusKey,
    'room.peerNotJoined',
  );
});
