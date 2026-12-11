import { useId, useState } from 'react';
import { compareContextTokens } from '../token-comparison.js';

const integers = new Intl.NumberFormat();
const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumSignificantDigits: 4 });
const dollars = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumSignificantDigits: 8 });
const display = (format, value) => value === null ? 'N/A' : format.format(value);

export function TokenComparison({ baselineTokens, optimizedTokens }) {
  const [price, setPrice] = useState('');
  const [priceB, setPriceB] = useState('');
  const [compareSecond, setCompareSecond] = useState(false);
  const id = useId();
  const comparison = compareContextTokens(baselineTokens, optimizedTokens, price);
  const comparisonB = compareSecond ? compareContextTokens(baselineTokens, optimizedTokens, priceB) : null;
  const { baseline, optimized, tokensSaved, reductionPercent, invalidPrice } = comparison;
  const max = Math.max(baseline ?? 0, optimized ?? 0);

  return <section className="token-comparison" aria-labelledby={`${id}-title`}>
    <h3 id={`${id}-title`}>Token and cost comparison</h3>
    <ul className="token-bars">
      {[['Full-context baseline', baseline], ['Optimized export', optimized]].map(([label, count]) => (
        <li key={label}>
          <div className="row spread"><span>{label}</span><strong>{display(integers, count)}{count !== null && ' tokens'}</strong></div>
          {count !== null && max > 0 && <meter aria-hidden="true" min={0} max={max} value={count} />}
        </li>
      ))}
    </ul>
    <dl className="context-metrics">
      <div><dt>Tokens saved</dt><dd>{display(integers, tokensSaved)}</dd></div>
      <div><dt>Reduction</dt><dd>{display(percent, reductionPercent === null ? null : reductionPercent / 100)}</dd></div>
    </dl>
    <div className="form-stack">
      <label>Input price — Rate A (USD per one million tokens)
        <input type="text" inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)}
          aria-invalid={invalidPrice} aria-describedby={invalidPrice ? `${id}-price-error` : `${id}-price-help`} />
      </label>
      <p className="muted hint" id={`${id}-price-help`}>Estimates cover input tokens only. Prices apply to this view only and never change your saved project price.</p>
      {invalidPrice && <p className="notice error" id={`${id}-price-error`} role="status">Enter a Rate A price from 0 to 100,000 USD.</p>}
      <label className="compare-toggle">
        <input type="checkbox" checked={compareSecond} onChange={(event) => setCompareSecond(event.target.checked)}
          aria-controls={`${id}-rate-b`} />
        Compare a second price (Rate B)
      </label>
      {compareSecond && (
        <>
          <label>Input price — Rate B (USD per one million tokens)
            <input id={`${id}-rate-b`} type="text" inputMode="decimal" value={priceB} onChange={(event) => setPriceB(event.target.value)}
              aria-invalid={comparisonB.invalidPrice} aria-describedby={comparisonB.invalidPrice ? `${id}-price-b-error` : `${id}-price-b-help`} />
          </label>
          <p className="muted hint" id={`${id}-price-b-help`}>Rate B is independent of Rate A. A blank or invalid Rate B hides only Rate B estimates.</p>
          {comparisonB.invalidPrice && <p className="notice error" id={`${id}-price-b-error`} role="status">Enter a Rate B price from 0 to 100,000 USD, or leave it blank.</p>}
        </>
      )}
    </div>
    <dl className="context-metrics">
      <div><dt>Estimated full-context cost (Rate A)</dt><dd>{display(dollars, comparison.baselineCost)}</dd></div>
      <div><dt>Estimated optimized cost (Rate A)</dt><dd>{display(dollars, comparison.optimizedCost)}</dd></div>
      <div><dt>Estimated cost savings (Rate A)</dt><dd>{display(dollars, comparison.estimatedSavings)}</dd></div>
      {comparisonB && <>
        <div><dt>Estimated full-context cost (Rate B)</dt><dd>{display(dollars, comparisonB.baselineCost)}</dd></div>
        <div><dt>Estimated optimized cost (Rate B)</dt><dd>{display(dollars, comparisonB.optimizedCost)}</dd></div>
        <div><dt>Estimated cost savings (Rate B)</dt><dd>{display(dollars, comparisonB.estimatedSavings)}</dd></div>
      </>}
    </dl>
  </section>;
}
