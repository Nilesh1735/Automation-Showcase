/** TableNine wordmark: a table seen from above (a rounded square with nine seats' worth of dots) and the name. */
export function Logo({ className = "", light = false }: { className?: string; light?: boolean }) {
  return (
    <span className={`flex w-fit items-center gap-2 ${className}`}>
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
        <rect x="2" y="2" width="28" height="28" rx="8" fill="#D51520" />
        {[9, 16, 23].flatMap((cy) =>
          [9, 16, 23].map((cx) => (
            <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={cx === 16 && cy === 16 ? 3.2 : 2} fill="#fff" />
          ))
        )}
      </svg>
      <span className={`text-lg font-semibold tracking-tight ${light ? "text-white" : "text-ink"}`}>TableNine</span>
    </span>
  );
}
