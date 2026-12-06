import SegmentedControl from './SegmentedControl';

interface WeekdaySelectorProps {
  value: string;
  onChange: (weekday: string) => void;
  className?: string;
}

const weekdays = [
  { value: 'Mon', label: '周一' },
  { value: 'Tue', label: '周二' },
  { value: 'Wed', label: '周三' },
  { value: 'Thu', label: '周四' },
  { value: 'Fri', label: '周五' },
  { value: 'Sat', label: '周六' },
  { value: 'Sun', label: '周日' },
];

/** 获取今天对应的星期英文缩写（与 bgm.tv calendar 的 weekday.en 一致） */
export const getTodayWeekday = (): string => {
  const weekdayMap = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
  return weekdayMap[new Date().getDay()];
};

/**
 * Backwards-compatible name for the card variant of SegmentedControl. The
 * shared "pick one of N with a sliding indicator" behaviour now lives in one
 * component; this wrapper only supplies the weekday options and skin.
 */
const WeekdaySelector = ({ value, onChange, className = '' }: WeekdaySelectorProps) => (
  <SegmentedControl
    options={weekdays}
    active={value}
    onChange={onChange}
    className={className}
    variant="card"
    ariaLabel="选择星期"
  />
);

export default WeekdaySelector;
