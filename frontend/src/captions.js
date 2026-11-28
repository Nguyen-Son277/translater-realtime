export function voiceTurn(message) {
  return message.source === 'voice' && message.client_message_id?.startsWith('audio:')
    ? message.client_message_id.slice(6) : null;
}

// Rebuild finalizing captions from persisted pending messages after reconnect.
export function conversationView(messages, partials) {
  const live = { ...partials }, history = [];
  for (const message of messages) {
    const id = voiceTurn(message);
    if (id && message.status === 'pending') {
      live[id] = { ...live[id], turn_id: id, phase: 'finalizing', text: message.text, speaker: message.speaker };
    } else {
      if (id) delete live[id];
      history.push(message);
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
