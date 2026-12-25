export function KaioLogo({
  dark = false,
  showTagline = false,
  className = '',
}: {
  dark?: boolean;
  showTagline?: boolean;
  className?: string;
}) {
  // Original Kaio branding: script wordmark in ocean blue, yellow sun, teal wave.
  const text = dark ? '#7dd3fc' : '#0369a1';
  const tagline = dark ? '#5eead4' : '#0a5e5e';

  return (
    <svg
      className={className}
      viewBox="0 0 720 220"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Kaio"
    >
      <circle cx="470" cy="52" r="30" fill="#fbbf24" />
      <text
        x="110"
        y="140"
        fontFamily="Pacifico, 'Segoe Script', cursive"
        fontSize="118"
        fill={text}
      >
        Kaio
      </text>
      <path
        d="M105 168 C 190 138, 260 196, 345 166 C 420 140, 470 188, 545 160"
        stroke="#14b8a6"
        strokeWidth="13"
        strokeLinecap="round"
        fill="none"
      />
      {showTagline && (
        <text x="112" y="208" fontFamily="Poppins, Inter, Arial, sans-serif" fontSize="24" fontWeight="700" fill={tagline}>
          Food Safety. Made Simple.
        </text>
      )}
    </svg>
  );
}

export function KaioMark({ className = '', size = 40 }: { className?: string; size?: number }) {
  return (
    <img
      className={className}
      src={`${import.meta.env.BASE_URL}kaio-icon.svg`}
      alt="Kaio"
      width={size}
      height={size}
    />
  );
}
