export function withdrawalShare(a: { balanceCents: number | null; startingBalance: number; profitSplit: number }) {
  if (a.balanceCents == null) return null;
  const profitCents = a.balanceCents - a.startingBalance * 100;
  return { profitCents, shareCents: Math.max(0, Math.floor((profitCents * a.profitSplit) / 100)) };
}
