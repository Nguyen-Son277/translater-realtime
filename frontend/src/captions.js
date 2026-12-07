import { captionCore, roomReduce } from './web-core.js';

// Maps stay at the React boundary; the Rust reducer owns all merge and ordering rules.
export function translationFeed(state, action) {
  const result = roomReduce('feed', { messages: state?.messages, progress: Object.fromEntries(state?.progress ?? []), action });
  if (!result) return state;
  if (result.prefix) return { ...state, progress: new Map(state.progress).set(result.id, result.prefix) };
  return { messages: result.messages, progress: new Map(Object.entries(result.progress)) };
}

export function voiceTurn(message) {
  return message.source === 'voice' && message.client_message_id?.startsWith('audio:')
    ? message.client_message_id.slice(6) : null;
}

// Rebuild finalizing captions from persisted pending messages after reconnect.
export function conversationView(messages, partials, progress) {
  const result = roomReduce('view', { messages, partials, progress: Object.fromEntries(progress ?? []) });
  return { partials: result.partials, messages: result.history.map(([i, prefix]) => prefix ? { ...messages[i], translation: prefix } : messages[i]) };
}

export function applyCaption(current, event, versions) {
  const id = event.turn_id || event.segment_id;
  const version = event.version ?? 0;
  if (!id || typeof version !== 'number' || !captionCore.accept_caption(versions.get(id) ?? -1, version)) return current;
  versions.set(id, event.text ? version : Infinity);
  const next = { ...current };
  if (event.text) next[id] = event;
  else delete next[id];
  return next;
}
