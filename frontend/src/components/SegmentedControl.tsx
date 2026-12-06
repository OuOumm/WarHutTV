export interface SegmentOption<T extends string = string> {
  label: string;
  value: T;
}

interface SegmentedControlProps<T extends string = string> {
  options: SegmentOption<T>[];
  active: T;
  onChange: (value: T) => void;
  className?: string;
  /** 'capsule' (pill, gradient indicator — top bar tabs) or 'card' (square-ish,
   *  subtle indicator — weekday picker). Both share the same behaviour. */
  variant?: 'capsule' | 'card';
  /** Accessible name for the group. */
  ariaLabel?: string;
}

/**
 * One control for "pick exactly one of N options" with a sliding indicator.
 *
 * CapsuleSwitch (the 首页/收藏 pill) and WeekdaySelector (the 周一..周日 picker)
 * were two hand-written copies of the same interaction: a row of mutually
 * exclusive options plus an indicator that slides to the active one. They
 * differed only in skin — pill + gradient vs. square + card. This component
 * keeps the behaviour in one place and expresses the skin as a `variant`.
 *
 * The indicator is positioned with CSS percentages (no JS measurement), so it
 * is immune to ancestor transforms such as the mobile header's `scale-90`.
 */
function SegmentedControlInner<T extends string = string>({
  options,
  active,
  onChange,
  className = '',
  variant = 'capsule',
  ariaLabel,
}: SegmentedControlProps<T>) {
  const activeIndex = Math.max(0, options.findIndex((o) => o.value === active));
  const count = options.length;
  const isCapsule = variant === 'capsule';
  // Inset gap: capsule uses p-0.5 (2px each side) + 2px between; card uses
  // p-1 (4px). The indicator sits inside that padding.
  const GAP = isCapsule ? 4 : 2;

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`${isCapsule ? 'rounded-full glass-panel shadow-sm' : 'bg-surface rounded-lg'} ${className}`}
    >
      <div className={`relative flex ${isCapsule ? 'p-0.5' : 'p-1'}`}>
        {/* Sliding indicator — percentage-based, no measurement, transform-proof */}
        <div
          className={`absolute shadow-sm motion-reduce:transition-none ${
            isCapsule
              // capsule: filled gradient, white active text sits on it
              ? 'top-0.5 rounded-full duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]'
              // card: SUBTLE dark surface, so the primary-coloured active text
              // stays legible. Using bg-primary here made the red text vanish
              // into a red block — the original weekday picker used bg-card.
              : 'top-1 bottom-1 rounded-md duration-200 bg-card'
          } transition-transform will-change-transform`}
          style={{
            // Animate with transform (GPU-composited) instead of `left`, which
            // forces layout on every frame and made weekday switching stutter.
            // Indicator width = one slot minus the gap; each step moves one
            // slot = (its own width + gap). `left:0` is the anchor.
            width: `calc(${100 / count}% - ${GAP}px)`,
            height: isCapsule ? 'calc(100% - 4px)' : undefined,
            left: 0,
            transform: `translateX(calc(${activeIndex * 100}% + ${activeIndex * GAP}px + ${GAP / 2}px))`,
            background: isCapsule
              ? 'linear-gradient(135deg, rgba(var(--color-primary-rgb), 0.9), rgba(var(--color-primary-dim-rgb), 0.9))'
              : undefined,
            pointerEvents: 'none',
          }}
        />
        {options.map((option) => {
          const isActive = option.value === active;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={isActive}
              onClick={() => onChange(option.value)}
              className={`touch-target flex-1 relative z-10 ${
                isCapsule ? 'px-5 py-2.5 rounded-full text-xs font-medium' : 'px-3 py-1.5 text-sm'
              } whitespace-nowrap select-none ${
                isActive
                  ? isCapsule ? 'text-white' : 'text-primary font-medium'
                  : 'text-muted hover:text-text hover:bg-white/[0.06]'
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Generic components can't be memoised without losing the type parameter, so
// export the inner function directly — the two callers already memoise where
// it matters and the option lists are module-level constants.
export const SegmentedControl = SegmentedControlInner;

export default SegmentedControl;
