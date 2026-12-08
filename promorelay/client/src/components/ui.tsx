import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { CampaignStatus, MessageStatus } from '../api/types';

export function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-teal-600 text-white hover:bg-teal-500 focus-visible:ring-teal-400',
  secondary: 'border border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700 focus-visible:ring-slate-500',
  ghost: 'text-slate-300 hover:bg-slate-800 hover:text-white focus-visible:ring-slate-500',
  danger: 'border border-red-900/60 bg-red-950/40 text-red-300 hover:bg-red-900/50 focus-visible:ring-red-500',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  loading?: boolean;
}

export function Button({ variant = 'primary', size = 'md', loading, disabled, className, children, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium transition-colors focus:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'px-3 py-1.5 text-sm' : 'px-4 py-2 text-sm',
        BUTTON_VARIANTS[variant],
        className,
      )}
      {...props}
    >
      {loading && <Spinner className="size-4" />}
      {children}
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cx('animate-spin', className ?? 'size-5')} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="4" />
      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('rounded-xl border border-slate-800 bg-slate-900/70', className)}>{children}</div>;
}

export function CardHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-slate-800 px-5 py-4">
      <div>
        <h2 className="font-semibold text-slate-100">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-slate-400">{description}</p>}
      </div>
      {actions}
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">{title}</h1>
        {description && <p className="mt-1 text-sm text-slate-400">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

type Tone = 'neutral' | 'teal' | 'green' | 'blue' | 'amber' | 'red' | 'violet';

const BADGE_TONES: Record<Tone, string> = {
  neutral: 'bg-slate-800 text-slate-300 ring-slate-700',
  teal: 'bg-teal-950/60 text-teal-300 ring-teal-800/60',
  green: 'bg-emerald-950/60 text-emerald-300 ring-emerald-800/60',
  blue: 'bg-sky-950/60 text-sky-300 ring-sky-800/60',
  amber: 'bg-amber-950/60 text-amber-300 ring-amber-800/60',
  red: 'bg-red-950/60 text-red-300 ring-red-800/60',
  violet: 'bg-violet-950/60 text-violet-300 ring-violet-800/60',
};

export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', BADGE_TONES[tone], className)}>
      {children}
    </span>
  );
}

const CAMPAIGN_TONES: Record<CampaignStatus, [Tone, string]> = {
  SENDING: ['teal', 'Sending'],
  PAUSED: ['amber', 'Paused'],
  COMPLETED: ['green', 'Completed'],
  CANCELLED: ['neutral', 'Cancelled'],
};

export function CampaignStatusBadge({ status }: { status: CampaignStatus }) {
  const [tone, label] = CAMPAIGN_TONES[status];
  return (
    <Badge tone={tone}>
      {status === 'SENDING' && <span className="size-1.5 animate-pulse rounded-full bg-teal-400" />}
      {label}
    </Badge>
  );
}

const MESSAGE_TONES: Record<MessageStatus, [Tone, string]> = {
  QUEUED: ['neutral', 'Queued'],
  SENDING: ['neutral', 'Sending'],
  ACCEPTED: ['blue', 'Accepted'],
  SENT: ['blue', 'Sent'],
  DELIVERED: ['teal', 'Delivered'],
  READ: ['green', 'Read'],
  FAILED: ['red', 'Failed'],
  SKIPPED: ['amber', 'Skipped'],
};

export function MessageStatusBadge({ status }: { status: MessageStatus }) {
  const [tone, label] = MESSAGE_TONES[status];
  return <Badge tone={tone}>{label}</Badge>;
}

type AlertTone = 'error' | 'warning' | 'info' | 'success';

const ALERT_TONES: Record<AlertTone, string> = {
  error: 'border-red-900/60 bg-red-950/40 text-red-200',
  warning: 'border-amber-900/60 bg-amber-950/30 text-amber-100',
  info: 'border-sky-900/60 bg-sky-950/30 text-sky-100',
  success: 'border-emerald-900/60 bg-emerald-950/30 text-emerald-100',
};

export function Alert({ tone = 'info', title, children, className }: { tone?: AlertTone; title?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cx('rounded-lg border px-4 py-3 text-sm', ALERT_TONES[tone], className)}>
      {title && <p className="font-medium">{title}</p>}
      {children && <div className={cx(Boolean(title) && 'mt-1', 'opacity-90')}>{children}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'teal' | 'red' | 'amber' }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-3">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <p
        className={cx(
          'mt-1 text-2xl font-semibold tabular-nums',
          tone === 'teal' ? 'text-teal-300' : tone === 'red' ? 'text-red-300' : tone === 'amber' ? 'text-amber-300' : 'text-white',
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function ProgressBar({ value, max, className }: { value: number; max: number; className?: string }) {
  const pct = max ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className={cx('h-2 overflow-hidden rounded-full bg-slate-800', className)} role="progressbar" aria-valuenow={value} aria-valuemax={max}>
      <div className="h-full rounded-full bg-teal-500 transition-[width] duration-500" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="px-6 py-12 text-center">
      <p className="font-medium text-slate-200">{title}</p>
      {children && <div className="mt-1 text-sm text-slate-400">{children}</div>}
    </div>
  );
}

export function Pagination({ page, limit, total, onPage }: { page: number; limit: number; total: number; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-between border-t border-slate-800 px-5 py-3 text-sm text-slate-400">
      <span>
        Page {page} of {pages}
      </span>
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}
