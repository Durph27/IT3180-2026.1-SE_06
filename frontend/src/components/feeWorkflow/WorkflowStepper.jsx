import { STEP_STATE, WORKFLOW_STEPS } from '../../utils/feeWorkflowUtils'
import { AlertTriangleIcon, CheckIcon } from '../Icons'

const STATE_TEXT = {
  [STEP_STATE.DONE]: 'đã xong',
  [STEP_STATE.WARNING]: 'cần xem lại',
  [STEP_STATE.TODO]: 'chưa xong',
  [STEP_STATE.LOCKED]: 'tạo đợt thu trước',
}

function Marker({ number, state, current }) {
  const base = 'flex size-9 shrink-0 items-center justify-center rounded-full border-2 border-solid text-sm font-bold'
  if (state === STEP_STATE.DONE && !current) return <span className={`${base} border-emerald-600 bg-emerald-600 text-white`} aria-hidden="true"><CheckIcon size={16} /></span>
  if (state === STEP_STATE.WARNING) return <span className={`${base} ${current ? 'border-amber-600 bg-amber-600 text-white' : 'border-amber-500 bg-amber-50 text-amber-700'}`} aria-hidden="true"><AlertTriangleIcon size={16} /></span>
  if (current) return <span className={`${base} border-(--primary) bg-(--primary) text-white`} aria-hidden="true">{number}</span>
  return <span className={`${base} border-slate-300 bg-white text-slate-500`} aria-hidden="true">{number}</span>
}

/**
 * The progress bar at the top of "Thu phí". Each step shows its number, its name and its state in
 * words, not only in colour; the current one is announced with aria-current="step". On a phone it
 * collapses to "Bước 3/4 · Khoản phát sinh" so the names never wrap into a column.
 */
export default function WorkflowStepper({ current, states, onSelect }) {
  const active = WORKFLOW_STEPS.find((step) => step.number === current)
  return (
    <nav aria-label="Các bước lập đợt thu" className="rounded-xl border border-solid border-slate-200 bg-white p-4 shadow-sm">
      <p className="m-0 text-sm font-semibold text-slate-700 sm:hidden" aria-hidden="true">
        Bước {current}/{WORKFLOW_STEPS.length} · <span className="text-slate-900">{active?.label}</span>
      </p>
      <ol className="m-0 mt-3 grid list-none grid-cols-4 gap-1 p-0 sm:mt-0 sm:gap-2">
        {WORKFLOW_STEPS.map((step, index) => {
          const state = states[index]
          const isCurrent = step.number === current
          const locked = state === STEP_STATE.LOCKED
          return (
            <li key={step.number} className="relative min-w-0">
              {index > 0 && (
                <span
                  className={`absolute top-[18px] right-1/2 -z-0 hidden h-0.5 w-full sm:block ${states[index - 1] === STEP_STATE.DONE ? 'bg-emerald-500' : 'bg-slate-200'}`}
                  aria-hidden="true"
                />
              )}
              <button
                type="button"
                className={`relative z-10 flex w-full cursor-pointer flex-col items-center gap-1.5 rounded-lg border-0 bg-transparent px-1 py-1 text-center disabled:cursor-not-allowed disabled:opacity-60 ${isCurrent ? '' : 'hover:bg-slate-50'}`}
                aria-current={isCurrent ? 'step' : undefined}
                disabled={locked}
                onClick={() => onSelect(step.number)}
              >
                <Marker number={step.number} state={state} current={isCurrent} />
                <span className="sr-only">Bước {step.number}: </span>
                <span className={`hidden text-sm leading-tight sm:block ${isCurrent ? 'font-bold text-slate-900' : 'font-semibold text-slate-700'}`}>{step.label}</span>
                <span className="sr-only sm:hidden">{step.label}</span>
                <span className={`hidden text-xs leading-tight md:block ${state === STEP_STATE.WARNING ? 'font-semibold text-amber-800' : 'text-slate-500'}`}>
                  {isCurrent ? 'Đang làm' : STATE_TEXT[state]}
                </span>
                <span className="sr-only">({isCurrent ? 'đang ở bước này, ' : ''}{STATE_TEXT[state]})</span>
                {isCurrent && <span className="absolute -bottom-1 left-1/4 hidden h-1 w-1/2 rounded-full bg-(--primary) sm:block" aria-hidden="true" />}
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
