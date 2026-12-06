import { memo } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

interface PrimaryButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
}

/**
 * The one canonical "primary action" button — filled with the theme accent.
 *
 * Before this existed the same visual (bg-primary + text-deep + rounded-lg +
 * hover:opacity-90) was hand-written in several pages and had already drifted
 * (some copies used hover:bg-primary-glow, some added a focus ring, one used a
 * different wrapper). Centralising it means a future change to the primary
 * action lands in one place, and every primary action stays visually identical
 * (Apple §16 Familiarity).
 *
 * Size/pacing differences (mt-4, px-5, touch-target) stay with the caller via
 * className — those are layout concerns, not part of the button's identity.
 */
const PrimaryButton = memo(function PrimaryButton({
  children,
  className = '',
  type = 'button',
  ...rest
}: PrimaryButtonProps) {
  return (
    <button
      type={type}
      className={`rounded-lg bg-primary px-4 py-2 text-sm font-medium text-deep transition-opacity hover:opacity-90 ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
});

export default PrimaryButton;
