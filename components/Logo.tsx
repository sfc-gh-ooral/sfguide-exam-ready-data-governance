// Logo mark: a binder tab with a check (docs/DESIGN.md).
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="#A4471F" />
      <path d="M8 9h7l2 3h7v11H8z" fill="none" stroke="#FFF7EF" strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M12.5 17.5l2.6 2.6 4.6-5" fill="none" stroke="#FFF7EF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
