export function getInitials(name: string): string {
  const parts = name
    .replace(/\./g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function TeamBadge({
  shortCode,
  color,
  size = 32,
}: {
  shortCode: string;
  color: string;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      role="img"
      aria-label={`${shortCode} badge`}
      className="shrink-0"
    >
      <path
        d="M18 2L32 7V18C32 25.5 26 31.2 18 34C10 31.2 4 25.5 4 18V7L18 2Z"
        fill={color}
        stroke="#FFFFFF"
        strokeWidth="1.5"
      />
      <text
        x="18"
        y="21.5"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="10"
        fontWeight="700"
        fontFamily="Barlow Condensed, system-ui, sans-serif"
      >
        {shortCode}
      </text>
    </svg>
  );
}

export function PlayerAvatar({
  name,
  color,
  size = 28,
}: {
  name: string;
  color: string;
  size?: number;
}) {
  return (
    <span
      className="inline-flex items-center justify-center rounded-full shrink-0 font-score font-bold text-[#FFFFFF] leading-none"
      style={{
        width: size,
        height: size,
        backgroundColor: color,
        fontSize: Math.max(10, Math.round(size * 0.42)),
      }}
      aria-hidden="true"
    >
      {getInitials(name)}
    </span>
  );
}
