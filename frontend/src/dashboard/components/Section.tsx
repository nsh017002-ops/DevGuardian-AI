import { ReactNode } from 'react';

export function Section({
  id,
  title,
  subtitle,
  rightSlot,
  children
}: {
  id: string;
  title: string;
  subtitle?: string;
  rightSlot?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className="py-6 md:py-8"
      style={{ scrollMarginTop: 'calc(var(--app-header-height, 64px) + 16px)' }}
    >
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h2>
          {subtitle ? <p className="mt-1 max-w-2xl text-sm text-slate-300">{subtitle}</p> : null}
        </div>
        {rightSlot ? <div className="md:ml-auto">{rightSlot}</div> : null}
      </div>
      <div className="fade-in-up">{children}</div>
    </section>
  );
}
