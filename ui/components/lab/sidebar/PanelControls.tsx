import type { ButtonHTMLAttributes, ReactNode } from 'react';

type PanelActionVariant = 'primary' | 'accent' | 'danger' | 'neutral';

const actionVariants: Record<PanelActionVariant, string> = {
  primary: 'border-transparent bg-(--accent) text-[rgba(5,12,9,0.94)] hover:bg-(--accent-strong)',
  accent: 'border-(--accent)/25 bg-(--accent)/5 text-(--accent) hover:bg-(--accent)/12',
  danger:
    'border-[rgba(255,141,145,0.2)] bg-[rgba(255,141,145,0.04)] text-(--danger) hover:bg-[rgba(255,141,145,0.08)]',
  neutral: 'border-(--border) bg-(--surface) text-(--text-soft) hover:bg-(--accent-bg) hover:text-(--text)',
};

export function PanelActionButton({
  children,
  variant = 'neutral',
  type = 'button',
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'> & {
  children: ReactNode;
  variant?: PanelActionVariant;
}) {
  return (
    <button
      className={`box-border flex min-h-[40px] w-full min-w-0 items-center justify-center rounded-[6px] border px-3 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--accent) disabled:cursor-not-allowed disabled:opacity-50 ${actionVariants[variant]}`}
      type={type}
      {...props}
    >
      {children}
    </button>
  );
}

export function PanelProgressBar({
  label,
  value,
  variant = 'accent',
}: {
  label: string;
  value: number;
  variant?: 'accent' | 'analysis';
}) {
  const progress = Math.max(0, Math.min(100, value));

  return (
    <div
      aria-label={label}
      aria-valuemax={100}
      aria-valuemin={0}
      aria-valuenow={progress}
      className="relative h-[8px] w-full overflow-hidden rounded-full bg-[rgba(245,242,232,0.12)]"
      role="progressbar"
    >
      <span
        className={`absolute inset-0 origin-left rounded-[inherit] transition-transform duration-200 ease-out motion-reduce:transition-none ${variant === 'analysis' ? 'bg-[linear-gradient(90deg,#e65d55_0%,#f09a45_48%)] shadow-[0_0_18px_rgba(240,154,69,0.34)]' : 'bg-(--accent)'}`}
        style={{ transform: `scaleX(${progress / 100})` }}
      />
    </div>
  );
}
