import { ArrowLeftIcon, ArrowRightIcon } from '../Icons'

/** Title and a plain sentence on what this step is for; `id` matches the section's aria-labelledby. */
export function StepHeader({ number, title, children }) {
  return (
    <header className="flex flex-col gap-1">
      <p className="m-0 text-xs font-bold uppercase tracking-wider text-(--primary)">Bước {number}/4</p>
      <h2 id="workflow-step-title" className="m-0 text-xl font-bold text-slate-900">{title}</h2>
      {children && <div className="m-0 max-w-3xl text-sm text-slate-600">{children}</div>}
    </header>
  )
}

/**
 * Previous / next at the end of every step. The next button names where it goes ("Tiếp tục:
 * Khoản phát sinh") so nobody has to guess what comes after.
 */
export function StepFooter({ onBack, backLabel, onNext, nextLabel, nextDisabled = false, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-0 border-t border-solid border-slate-200 pt-4">
      {onBack ? (
        <button type="button" className="btn btn-outline min-h-11" onClick={onBack}>
          <ArrowLeftIcon size={16} />
          <span>{backLabel}</span>
        </button>
      ) : <span />}
      <div className="flex flex-wrap items-center gap-2">
        {children}
        {onNext && (
          <button type="button" className="btn btn-primary min-h-11" onClick={onNext} disabled={nextDisabled}>
            <span>{nextLabel}</span>
            <ArrowRightIcon size={16} />
          </button>
        )}
      </div>
    </div>
  )
}
