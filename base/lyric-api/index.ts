import type { LyricDocument, TrackDto } from "../../model/index.ts";
import type { ProviderContext, Registration } from "../sdk/index.ts";

export type LyricCandidate = { id: string; title?: string; artist?: string; source: string };
export type LyricProviderApi = {
  search(query: unknown, context: ProviderContext): Promise<LyricCandidate[]>;
  match(track: TrackDto, candidates: LyricCandidate[], context: ProviderContext): Promise<LyricCandidate[]>;
  fetch(candidate: LyricCandidate, context: ProviderContext): Promise<LyricDocument>;
};
export type LyricProviderRegistration = Registration;
