import type { SyntheticEvent } from 'react';
import { LANGUAGES } from '../i18n';
import type { Lang } from '../i18n';

// Inline SVG: emoji flags are missing on Windows.
const UnionJack = () => (
  <svg viewBox="0 0 60 30" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <clipPath id="flag-uk">
      <path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z" />
    </clipPath>
    <path d="M0,0 h60 v30 h-60 z" fill="#012169" />
    <path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" strokeWidth="6" />
    <path d="M0,0 L60,30 M60,0 L0,30" clipPath="url(#flag-uk)" stroke="#c8102e" strokeWidth="4" />
    <path d="M30,0 v30 M0,15 h60" stroke="#fff" strokeWidth="10" />
    <path d="M30,0 v30 M0,15 h60" stroke="#c8102e" strokeWidth="6" />
  </svg>
);
const Sweden = () => (
  <svg viewBox="0 0 16 10" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <path d="M0,0 h16 v10 h-16 z" fill="#006aa7" />
    <path d="M6,0 v10 M0,5 h16" stroke="#fecc02" strokeWidth="2" />
  </svg>
);
const FLAGS: Record<Lang, () => React.JSX.Element> = { en: UnionJack, sv: Sweden };

// the game must not see these presses
const stop = (e: SyntheticEvent) => e.stopPropagation();

/** The language switch: flags in the top right corner of the screen. */
export function LangFlags({ lang, onLang }: { lang: Lang; onLang: (l: Lang) => void }) {
  return (
    <div
      className="lang-flags"
      role="radiogroup"
      aria-label="Language · Språk"
      onPointerDown={stop}
      onMouseDown={(e) => e.preventDefault() /* keep the focus where the game has it */}
      onKeyDown={stop}
      onKeyUp={stop}
    >
      {LANGUAGES.map(({ id, label }) => {
        const Flag = FLAGS[id];
        return (
          <button key={id} type="button" role="radio" aria-checked={lang === id} lang={id} title={label} aria-label={label} onClick={() => onLang(id)}>
            <Flag />
          </button>
        );
      })}
    </div>
  );
}
