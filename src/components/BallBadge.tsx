interface BallBadgeProps {
  label: string;
  size?: 'sm' | 'md' | 'lg';
}

export function BallBadge({ label, size = 'md' }: BallBadgeProps) {
  const upper = label.toUpperCase();
  const isWicket = upper === 'W';
  const isSix = upper === '6';
  const isFour = upper === '4';
  const isExtra = upper.startsWith('WD') || upper.startsWith('NB') || upper === 'LB' || upper === 'B';
  const isDot = upper === '0';

  let styleClass = 'bg-[#172236] text-slate-200 border-[#26354f]';
  if (isWicket) {
    styleClass = 'bg-rose-500/20 text-rose-300 border-rose-500/50';
  } else if (isSix) {
    styleClass = 'bg-[#A3FF12] text-[#060A12] border-[#A3FF12]';
  } else if (isFour) {
    styleClass = 'bg-[#A3FF12]/20 text-[#A3FF12] border-[#A3FF12]/50';
  } else if (isExtra) {
    styleClass = 'bg-amber-500/15 text-amber-300 border-amber-500/40';
  } else if (isDot) {
    styleClass = 'bg-[#0F1728] text-slate-400 border-[#1C2940]';
  }

  const sizeClass =
    size === 'sm'
      ? 'h-7 min-w-7 px-1.5 text-[11px]'
      : size === 'lg'
        ? 'h-12 min-w-12 px-3 text-base'
        : 'h-9 min-w-9 px-2 text-xs';

  return (
    <span
      className={`inline-flex items-center justify-center rounded-md border font-mono font-semibold tabular-nums whitespace-nowrap shrink-0 transition-transform duration-150 ${sizeClass} ${styleClass}`}
    >
      {label === '0' ? '•' : label}
    </span>
  );
}
