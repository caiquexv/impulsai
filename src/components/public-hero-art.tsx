/**
 * Ilustração gastronômica genérica e própria (SVG inline, sem fotos, marcas ou materiais de terceiros).
 * Decorativa: não transmite informação da campanha.
 */
export function PublicHeroArt() {
  return <svg className="public-hero-art" viewBox="0 0 240 200" aria-hidden focusable="false">
    <defs>
      <radialGradient id="hero-plate" cx="50%" cy="45%" r="55%">
        <stop offset="0" stopColor="#fff9fa" />
        <stop offset="1" stopColor="#f3d9de" />
      </radialGradient>
    </defs>
    <circle cx="120" cy="112" r="74" fill="#ffffff14" />
    <circle cx="120" cy="112" r="60" fill="url(#hero-plate)" />
    <circle cx="120" cy="112" r="42" fill="none" stroke="#e7b9c2" strokeWidth="2" />
    <ellipse cx="120" cy="114" rx="24" ry="15" fill="#f1c7cf" />
    <path d="M104 110c10-6 22 6 32-2" fill="none" stroke="#b72136" strokeWidth="3.5" strokeLinecap="round" />
    <path d="M118 96c4-8 14-8 16-2-6 5-12 6-16 2z" fill="#4d8a5f" />
    <circle cx="110" cy="120" r="3.5" fill="#68182d" />
    <circle cx="130" cy="121" r="3" fill="#ff8794" />
    <g fill="none" stroke="#fff9fa" strokeWidth="5" strokeLinecap="round">
      <path d="M36 62v46M28 62v18a8 8 0 0 0 16 0V62M36 108v46" />
      <path d="M204 62c-10 6-12 26-12 40h12v52" />
    </g>
    <g fill="none" stroke="#ffcbd2" strokeWidth="3" strokeLinecap="round" opacity=".85">
      <path d="M104 40c-6-8 6-12 0-22" />
      <path d="M120 36c-6-8 6-12 0-22" />
      <path d="M136 40c-6-8 6-12 0-22" />
    </g>
    <g fill="#ffcbd2" opacity=".6">
      <circle cx="58" cy="30" r="3" /><circle cx="190" cy="34" r="2.5" /><circle cx="212" cy="176" r="3" /><circle cx="30" cy="180" r="2" />
    </g>
  </svg>;
}
