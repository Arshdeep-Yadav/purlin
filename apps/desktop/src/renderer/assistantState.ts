/** Pure chat-state helpers shared by the Assistant view and its tests. */

export type ChatMessageRef = { id: number };

/** Allocate ids above every restored id so reloads can never reuse a React key. */
export function nextMessageId(messages: ReadonlyArray<ChatMessageRef>): number {
  let highest = 0;
  for (const message of messages) {
    if (Number.isInteger(message.id) && message.id > highest) highest = message.id;
  }
  return highest + 1;
}

/** Clear chat removes the transcript and every live A2UI surface together. */
export function clearChatState<T, S>(messages: ReadonlyArray<T>, surfaces: ReadonlyArray<S>): { messages: T[]; surfaces: S[] } {
  return { messages: messages.slice(0, 0), surfaces: surfaces.slice(0, 0) };
}
