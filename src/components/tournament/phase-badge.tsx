import { Badge } from "@/components/ui/badge";
import type { Tone } from "@/lib/labels";
import { PHASE_FA, type TournamentPhase } from "@/server/services/tournaments";

const TONE: Record<TournamentPhase, Tone> = {
  draft: "neutral",
  upcoming: "info",
  running: "good",
  ended: "warn",
  finalized: "warn",
  published: "gold",
  cancelled: "bad",
};

export function PhaseBadge({ phase }: { phase: TournamentPhase }) {
  return <Badge tone={TONE[phase]}>{PHASE_FA[phase]}</Badge>;
}
