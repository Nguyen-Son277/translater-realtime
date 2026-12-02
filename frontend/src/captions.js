import { mergeMessages } from './api.js';

// Prefixes belong to a pending attempt, not to the persisted message history.
export function translationFeed(state, action) {
  if (action.type === 'reset') return { messages: [], progress: new Map() };
  if (action.type === 'disconnect') return { ...state, progress: new Map() };
  if (action.type === 'upsert') {
    const messages = mergeMessages(state.messages, action.items);
    const progress = new Map(state.progress);
    for (const item of action.items) {
      const previous = progress.get(item.id);
      if (previous && (item.version > previous.version ||
          (item.version === previous.version && item.status !== 'pending'))) progress.delete(item.id);
    }
    return { messages, progress };
  }
  if (action.type !== 'translation.progress') return state;
  const { message_id, room_id, version, seq, translation } = action;
  if (!Number.isSafeInteger(version) || !Number.isSafeInteger(seq) || seq < 0 ||
      typeof translation !== 'string' || !translation.length) return state;
  const message = state.messages.find(item => item.id === message_id && item.room_id === room_id);
  if (message?.status !== 'pending' || message.version !== version ||
      seq <= (state.progress.get(message_id)?.seq ?? -1)) return state;
  return { ...state, progress: new Map(state.progress).set(message_id, { version, seq, translation }) };
}

export function voiceTurn(message) {
  return message.source === 'voice' && message.client_message_id?.startsWith('audio:')
    ? message.client_message_id.slice(6) : null;
}

// Rebuild finalizing captions from persisted pending messages after reconnect.
export function conversationView(messages, partials, progress) {
  const live = { ...partials }, history = [];
  for (const message of messages) {
    const id = voiceTurn(message);
    const prefix = progress?.get(message.id)?.translation;
    if (id && message.status === 'pending') {
      live[id] = { ...live[id], turn_id: id, phase: 'finalizing', text: message.text, speaker: message.speaker,
        ...(prefix && { translation: prefix, streaming: true }) };
    } else {
      if (id) delete live[id];
      history.push(prefix ? { ...message, translation: prefix } : message);
    }
  }
  return { messages: history, partials: live };
}

export function applyCaption(current, event, versions) {
  const id = event.turn_id || event.segment_id;
  const version = event.version ?? 0;
  if (!id || version <= (versions.get(id) ?? -1)) return current;
  versions.set(id, event.text ? version : Infinity);
  const next = { ...current };
  if (event.text) next[id] = event;
  else delete next[id];
  return next;
}
