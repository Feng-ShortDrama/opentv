// Cloud applies the highest matching tier to the whole purchase, not marginal bands.
export const repeatTiers = [
  { minimum: 200, percent: 10 },
  { minimum: 500, percent: 15 },
  { minimum: 1000, percent: 20 },
  { minimum: 3000, percent: 25 },
];

export function repeatPercent(amount: number) {
  return repeatTiers.findLast(tier => amount >= tier.minimum)?.percent ?? 0;
}
