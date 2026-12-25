import { KAIO_ORIGINAL_LOGO, KAIO_ORIGINAL_LOGO_DARK } from '../lib/kaioLogoOriginal';

export function KaioLogo({
  dark = false,
  showTagline = false,
  className = '',
}: {
  dark?: boolean;
  showTagline?: boolean;
  className?: string;
}) {
  // Shubh's actual original sun logo, transparent background.
  // Dark variant only lightens the blue script so it reads on dark headers.
  return (
    <span className="inline-flex flex-col items-start">
      <img
        src={dark ? KAIO_ORIGINAL_LOGO_DARK : KAIO_ORIGINAL_LOGO}
        alt="Kaio"
        className={`kaio-logo-img ${className} object-contain`}
      />
      {showTagline && (
        <span className="text-xs font-bold text-[#0a5e5e] dark:text-[#5eead4]">
          Food Safety. Made Simple.
        </span>
      )}
    </span>
  );
}

export function KaioMark({ className = '', size = 40, dark = false }: { className?: string; size?: number; dark?: boolean }) {
  return (
    <img
      className={`${className} object-contain`}
      src={dark ? KAIO_ORIGINAL_LOGO_DARK : KAIO_ORIGINAL_LOGO}
      alt="Kaio"
      width={size}
      height={size}
    />
  );
}
