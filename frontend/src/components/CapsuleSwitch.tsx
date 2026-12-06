import SegmentedControl from './SegmentedControl';
import type { SegmentOption } from './SegmentedControl';

interface CapsuleSwitchProps {
  options: { label: string; value: string }[];
  active: string;
  onChange: (value: string) => void;
  className?: string;
}

/**
 * Backwards-compatible name for the capsule (pill) variant of SegmentedControl.
 * Kept as a thin wrapper so existing callers (Layout) don't change; the shared
 * interaction now lives in one component with the weekday picker.
 */
export function CapsuleSwitch({ options, active, onChange, className }: CapsuleSwitchProps) {
  return (
    <SegmentedControl
      options={options as SegmentOption[]}
      active={active}
      onChange={onChange}
      className={className}
      variant="capsule"
    />
  );
}

export default CapsuleSwitch;
