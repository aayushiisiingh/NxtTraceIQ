const maxInputPrice = 100_000;
const tokenCount = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null;

export function compareContextTokens(baselineTokens, optimizedTokens, priceInput = '') {
  const baseline = tokenCount(baselineTokens);
  const optimized = tokenCount(optimizedTokens);
  const tokensSaved = baseline === null || optimized === null ? null : baseline - optimized;
  const reductionPercent = tokensSaved !== null && baseline > 0 ? tokensSaved / baseline * 100 : null;

  const input = priceInput.trim();
  const price = Number(input);
  const validPrice = /^(?:\d+\.?\d*|\.\d+)$/.test(input) && price >= 0 && price <= maxInputPrice;
  const estimate = (tokens) => tokens === null || !validPrice ? null : tokens * price / 1_000_000;
  const baselineCost = estimate(baseline);
  const optimizedCost = estimate(optimized);
  const estimatedSavings = baselineCost === null || optimizedCost === null ? null : baselineCost - optimizedCost;
  return {
    baseline, optimized, tokensSaved, reductionPercent, baselineCost, optimizedCost, estimatedSavings,
    invalidPrice: input !== '' && !validPrice,
  };
}
