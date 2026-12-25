import { randomUUID } from "node:crypto";
import type { LyricDocument, LyricsCandidate, LyricsQuery, MatchResult, TrackDto } from "../../model/index.ts";
import type { LyricsProvider, ProviderContext, Registration } from "../../base/sdk/index.ts";
import { validateLyricDocument } from "../../base/sdk/index.ts";

type RegisteredProvider = { provider: LyricsProvider; priority: number };

export class LyricsService {
  readonly #providers = new Map<string, RegisteredProvider>();
  readonly #timeoutMs: number;

  constructor(timeoutMs = 8_000) {
    this.#timeoutMs = timeoutMs;
  }

  registerProvider(provider: LyricsProvider, priority = 0): Registration {
    if (!provider.id || typeof provider.search !== "function" || typeof provider.match !== "function" || typeof provider.fetch !== "function") {
      throw new Error("歌词提供方接口无效");
    }
    if (this.#providers.has(provider.id)) throw new Error(`歌词提供方已注册：${provider.id}`);
    this.#providers.set(provider.id, { provider, priority });
    let disposed = false;
    return { id: provider.id, dispose: () => { if (!disposed) { disposed = true; this.#providers.delete(provider.id); } } };
  }

  async resolve(query: LyricsQuery): Promise<LyricDocument | null> {
    const context: ProviderContext = { signal: AbortSignal.timeout(this.#timeoutMs), requestId: randomUUID(), languagePreferences: query.languagePreferences };
    const providers = [...this.#providers.values()].sort((a, b) => b.priority - a.priority);
    const candidates: Array<{ provider: RegisteredProvider; candidate: LyricsCandidate }> = [];
    for (const provider of providers) {
      try {
        const found = await this.#withTimeout(provider.provider.search(query, context));
        for (const candidate of found.slice(0, 30)) candidates.push({ provider, candidate });
      } catch {
        // A failing source is isolated from other lyric sources.
      }
    }
    const ranked: Array<{ provider: RegisteredProvider; candidate: LyricsCandidate; score: number }> = [];
    for (const provider of providers) {
      const sourceCandidates = candidates.filter((entry) => entry.provider === provider).map((entry) => entry.candidate);
      if (!sourceCandidates.length) continue;
      try {
        const results = await this.#withTimeout(provider.provider.match(query.track, sourceCandidates, context));
        const scores = new Map(results.map((result: MatchResult) => [result.candidateId, result.score]));
        sourceCandidates.forEach((candidate) => ranked.push({ provider, candidate, score: scores.get(candidate.id) ?? 0 }));
      } catch {
        // Matching failures simply remove that provider from this resolution.
      }
    }
    ranked.sort((a, b) => b.score - a.score || b.provider.priority - a.provider.priority);
    for (const item of ranked) {
      try {
        const document = await this.#withTimeout(item.provider.provider.fetch(item.candidate, context));
        return validateLyricDocument(document);
      } catch {
        // Invalid or unavailable documents fall through to the next candidate.
      }
    }
    return null;
  }

  #withTimeout<T>(promise: Promise<T>) {
    return Promise.race([
      promise,
      new Promise<T>((_, reject) => setTimeout(() => reject(new Error("歌词提供方超时")), this.#timeoutMs)),
    ]);
  }
}
