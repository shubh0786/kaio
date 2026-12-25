import { KAIO_ORIGINAL_LOGO } from '../lib/kaioLogoOriginal';

export function KaioLogo({
  showTagline = false,
  className = '',
}: {
  dark?: boolean;
  showTagline?: boolean;
  className?: string;
}) {
  // Shubh's actual original sun logo image — not a recreation.
  return (
    <span className="inline-flex flex-col items-start">
      <img
        src={KAIO_ORIGINAL_LOGO}
        alt="Kaio"
        className={`${className} rounded-md bg-white object-contain`}
      />
      {showTagline && (
        <span className="text-xs font-bold text-[#0a5e5e] dark:text-[#5eead4]">
          Food Safety. Made Simple.
        </span>
      )}
    </span>
  );
}

export function KaioMark({ className = '', size = 40 }: { className?: string; size?: number }) {
  return (
    <img
      className={`${className} rounded-md bg-white object-contain`}
      src={KAIO_ORIGINAL_LOGO}
      alt="Kaio"
      width={size}
      height={size}
    />
  );
}
