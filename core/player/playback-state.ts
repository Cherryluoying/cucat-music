import type { PlaybackSnapshot, QueueSnapshot, TrackDto } from "../../model/index.ts";

type Listener = (snapshot: PlaybackSnapshot) => void;
type QueueListener = (snapshot: QueueSnapshot) => void;

export class PlaybackState {
  #snapshot: PlaybackSnapshot = {
    revision: 0, status: "idle", track: null, positionMs: 0, durationMs: null,
    volume: 1, muted: false, repeat: "off", shuffle: false,
  };
  #listeners = new Set<Listener>();
  #queueListeners = new Set<QueueListener>();
  #queue: QueueSnapshot = { revision: 0, entries: [], currentEntryId: null };

  get snapshot() { return structuredClone(this.#snapshot); }
  get queue() { return structuredClone(this.#queue); }

  subscribe(listener: Listener) {
    this.#listeners.add(listener);
    listener(this.snapshot);
    return () => this.#listeners.delete(listener);
  }

  subscribeQueue(listener: QueueListener) {
    this.#queueListeners.add(listener);
    listener(this.queue);
    return () => this.#queueListeners.delete(listener);
  }

  patch(patch: Partial<PlaybackSnapshot>) {
    this.#snapshot = { ...this.#snapshot, ...patch, revision: this.#snapshot.revision + 1 };
    const snapshot = this.snapshot;
    this.#listeners.forEach((listener) => listener(snapshot));
    return snapshot;
  }

  setTrack(track: TrackDto | null, durationMs: number | null = null) {
    return this.patch({ track, durationMs, positionMs: 0, status: track ? "loading" : "idle" });
  }

  replaceQueue(entries: QueueSnapshot["entries"], currentEntryId: string | null = null) {
    this.#queue = { revision: this.#queue.revision + 1, entries: [...entries], currentEntryId };
    const queue = this.queue;
    this.#queueListeners.forEach((listener) => listener(queue));
    return queue;
  }
}
