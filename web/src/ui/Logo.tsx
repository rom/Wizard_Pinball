import { useId } from 'react';

const EMBLEM = '/favicon.svg';

/** The emblem: a chrome pinball wearing a wizard hat (same art as the favicon). */
export function Emblem({ size = 28, className }: { size?: number; className?: string }) {
  return <img src={EMBLEM} width={size} height={size} alt="" aria-hidden="true" className={className} draggable={false} />;
}

/**
 * Wizard Pinball logotype: emblem + two-tone neon wordmark with a flipper swoosh.
 * `stacked` puts PINBALL under WIZARD (menu); `inline` keeps one line (backbox).
 */
export function Logo({ layout = 'stacked', className }: { layout?: 'stacked' | 'inline'; className?: string }) {
  const id = useId().replace(/:/g, '');
  const stacked = layout === 'stacked';
  const w = stacked ? 560 : 640;
  const h = stacked ? 160 : 96;
  return (
    <svg className={`logotype ${className ?? ''}`} viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Wizard Pinball">
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.15" stopColor="#fffbe8" />
          <stop offset="0.6" stopColor="#ffd25e" />
          <stop offset="1" stopColor="#ff9d1c" />
        </linearGradient>
        <linearGradient id={`${id}p`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.15" stopColor="#fff0fb" />
          <stop offset="0.6" stopColor="#ff6ee0" />
          <stop offset="1" stopColor="#b42cff" />
        </linearGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#a879ff" stopOpacity="0" />
          <stop offset="0.3" stopColor="#a879ff" />
          <stop offset="1" stopColor="#ff4fd8" />
        </linearGradient>
        <filter id={`${id}f`} x="-10%" y="-30%" width="120%" height="160%">
          <feGaussianBlur stdDeviation="4" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {stacked ? (
        <>
          <image href={EMBLEM} x="0" y="8" width="134" height="134" />
          <g filter={`url(#${id}f)`} fontFamily="Orbitron, system-ui, sans-serif" fontWeight="900">
            <text x="150" y="70" fontSize="62" letterSpacing="5" fill={`url(#${id}g)`}>
              WIZARD
            </text>
            <text x="150" y="128" fontSize="62" letterSpacing="5" fill={`url(#${id}p)`}>
              PINBALL
            </text>
          </g>
          {/* flipper swoosh */}
          <path d="M150 142 L520 142 Q548 142 548 149 Q548 156 520 156 L170 150 Z" fill={`url(#${id}s)`} opacity="0.85" />
          <circle cx="532" cy="149" r="5" fill="#fff" />
        </>
      ) : (
        <>
          <image href={EMBLEM} x="0" y="4" width="88" height="88" />
          <g filter={`url(#${id}f)`} fontFamily="Orbitron, system-ui, sans-serif" fontWeight="900" fontSize="50" letterSpacing="3">
            <text x="102" y="62" fill={`url(#${id}g)`}>
              WIZARD
            </text>
            <text x="370" y="62" fill={`url(#${id}p)`}>
              PINBALL
            </text>
          </g>
          <path d="M102 74 L600 74 Q628 74 628 80 Q628 86 600 86 L120 80 Z" fill={`url(#${id}s)`} opacity="0.85" />
        </>
      )}
    </svg>
  );
}
