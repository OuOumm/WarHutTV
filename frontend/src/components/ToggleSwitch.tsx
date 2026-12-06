import { memo } from 'react';

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  className?: string;
}

/**
 * Canonical boolean switch (on/off).
 *
 * Distinct from SegmentedControl: a switch toggles one boolean, a segmented
 * control picks one of N options. SettingsPanel used to hand-roll this track +
 * thumb; centralising it gives one place for the 44px touch target, the
 * pointer-down feedback and the aria-checked semantics.
 */
const ToggleSwitch = memo(function ToggleSwitch({ checked, onChange, label, className = '' }: ToggleSwitchProps) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`touch-target relative w-9 h-5 rounded-full transition-all duration-200 flex-shrink-0 active:scale-95 ${
        checked ? 'bg-primary shadow-sm shadow-primary/20' : 'bg-white/10 hover:bg-white/20'
      } ${className}`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow-sm transition-transform duration-200 ${
          checked ? 'translate-x-4' : 'translate-x-0'
        }`}
      />
    </button>
  );
});

export default ToggleSwitch;
