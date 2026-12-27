import { fmtCurrency } from '../lib/format';
import type { SchemeHolding } from '../lib/types';

const PALETTE = [
  '#143d2e',
  '#4b8a6c',
  '#bf6237',
  '#b4873d',
  '#35608a',
  '#8a5a7a',
  '#6d7f4f',
  '#a94f3d',
];

const shortName = (name: string): string =>
  name.length <= 30 ? name : `${name.slice(0, 27)}…`;

/** Scheme allocation donut + legend. */
export function AllocationDonut({
  holdings,
  size = 176,
}: {
  holdings: SchemeHolding[];
  size?: number;
}) {
  const total = holdings.reduce((sum, holding) => sum + holding.currentValue, 0);
  const stroke = 18;
  const radius = size / 2 - stroke;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;

  let offset = 0;

  return (
    <div className="donut-wrap">
      <svg
        className="donut"
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label="Portfolio allocation by scheme"
      >
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke="#ece7dc"
          strokeWidth={stroke}
        />
        {total > 0 &&
          holdings.map((holding, index) => {
            const fraction = holding.currentValue / total;
            const dash = fraction * circumference;
            const circle = (
              <circle
                key={`${holding.schemeCode}-${holding.schemeName}`}
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke={PALETTE[index % PALETTE.length]}
                strokeWidth={stroke}
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={-offset}
                strokeLinecap="butt"
                transform={`rotate(-90 ${center} ${center})`}
              />
            );
            offset += dash;
            return circle;
          })}
        <text
          x={center}
          y={center - 6}
          textAnchor="middle"
          fontSize="9"
          letterSpacing="1.2"
          fill="#6c7871"
        >
          CURRENT VALUE
        </text>
        <text
          x={center}
          y={center + 15}
          textAnchor="middle"
          fontSize="15"
          fontWeight="600"
          fill="#18211c"
        >
          {fmtCurrency(total)}
        </text>
      </svg>

      <div className="legend">
        {holdings.slice(0, 8).map((holding, index) => (
          <div className="legend-row" key={`${holding.schemeCode}-${holding.schemeName}`}>
            <span
              className="legend-swatch"
              style={{ background: PALETTE[index % PALETTE.length] }}
            />
            <span className="legend-name" title={holding.schemeName}>
              {shortName(holding.schemeName)}
            </span>
            <span className="legend-value">{holding.allocationPercent.toFixed(1)}%</span>
          </div>
        ))}
        {holdings.length === 0 && (
          <span className="small muted">No holdings to chart yet.</span>
        )}
      </div>
    </div>
  );
}
