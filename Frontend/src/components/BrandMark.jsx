/**
 * DocDash brand mark: a rounded tile holding three squares and one dot.
 * Colours come from CSS (`.brand-mark`) so it inverts per theme.
 */
export default function BrandMark({ size = 22, className = '', title = 'DocDash' }) {
  return (
    <svg
      className={`brand-mark ${className}`.trim()}
      width={size}
      height={size}
      viewBox="0 0 32 32"
      role="img"
      aria-label={title}
    >
      <rect width="32" height="32" rx="9" fill="currentColor" />
      <rect x="7" y="7" width="8" height="8" rx="2.4" fill="var(--brand-ink)" />
      <rect x="7" y="17" width="8" height="8" rx="2.4" fill="var(--brand-ink)" />
      <rect x="17" y="17" width="8" height="8" rx="2.4" fill="var(--brand-ink)" />
      <circle cx="21" cy="11" r="4" fill="var(--brand-ink)" />
    </svg>
  )
}
