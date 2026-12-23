import { WORKFLOW_STEPS } from '../../utils/feeWorkflowUtils'
import { ArrowLeftIcon, ArrowRightIcon } from '../Icons'

/** Title and a plain sentence on what this step is for; `id` matches the section's aria-labelledby. */
export function StepHeader({ number, title, children }) {
  return (
    <header className="flex flex-col gap-1">
      <p className="m-0 text-xs font-bold uppercase tracking-wider text-(--primary)">Bước {number}/{WORKFLOW_STEPS.length}</p>
      <h2 id="workflow-step-title" className="m-0 text-xl font-bold text-slate-900">{title}</h2>
      {children && <div className="m-0 max-w-3xl text-sm text-slate-600">{children}</div>}
    </header>
  )
}

/**
 * Previous / next at the end of every step. The next button names where it goes ("Tiếp tục:
 * Phí phát sinh") so nobody has to guess what comes after.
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

export const STEP_CARD = 'flex flex-col gap-4 rounded-xl border border-solid border-slate-200 bg-white p-5 shadow-sm'

/** Heading of a card inside a step, with its icon and optional controls on the right. */
export function SectionTitle({ id, icon: Icon, title, optional = false, children }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-(--primary-light) text-(--primary)" aria-hidden="true"><Icon size={20} /></span>
        <div>
          <h3 id={id} className="m-0 text-lg font-semibold text-slate-900">{title}</h3>
          {optional && <p className="m-0 text-sm text-slate-500">Không bắt buộc</p>}
        </div>
      </div>
      {children}
    </div>
  )
}
