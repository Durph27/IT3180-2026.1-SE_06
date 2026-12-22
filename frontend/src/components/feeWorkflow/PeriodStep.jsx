import { useState } from 'react'
import { createBillingPeriodApi, updateBillingPeriodApi } from '../../api/billing'
import { apiErrorMessage } from '../../api/errors'
import { todayInVietnam } from '../../residents/validation.js'
import { addMonths, billingMonthOptions, findPeriodForMonth, formatDay, monthLabel, periodDefaultsForMonth, periodMonth } from '../../utils/billingUtils'
import { TrashIcon } from '../Icons'
import DeletePeriodDialog from './DeletePeriodDialog'
import { StepFooter, StepHeader } from './StepLayout'

const CONTROL = 'form-control block min-h-11 w-full'
const CARD = 'modern-form flex flex-col gap-4 rounded-xl border border-solid border-slate-200 bg-white p-5 shadow-sm'

// Without a choice the next month that has no period yet, starting from this one.
function firstFreeMonth(periods, thisMonth) {
  for (let offset = 0; offset < 24; offset += 1) {
    const month = addMonths(thisMonth, offset)
    if (!findPeriodForMonth(periods, month)) return month
  }
  return thisMonth
}

function dueDateError(dueDate, endDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return 'Chọn hạn nộp.'
  if (dueDate < endDate) return `Hạn nộp phải từ ngày ${formatDay(endDate)} trở đi.`
  return null
}

function DueDateField({ value, onChange, error, endDate, disabled }) {
  return (
    <div className="form-group mb-0! max-w-xs">
      <label htmlFor="period-due">Hạn nộp</label>
      <input id="period-due" type="date" className={CONTROL} min={endDate} value={value} disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={Boolean(error)} aria-describedby={error ? 'period-due-error' : undefined} />
      {error && <span id="period-due-error" className="field-hint text-danger">{error}</span>}
    </div>
  )
}

/**
 * Step 1: which month to bill and its due date. Numbers are counted on the first day of the
 * month, so there is no snapshot date to pick.
 */
export default function PeriodStep({ period, data, can, notify, onStep, onOpenPeriod }) {
  if (!period) return <NewPeriod data={data} canWrite={can.write} notify={notify} onOpenPeriod={onOpenPeriod} />
  return <ExistingPeriod key={`${period.id}|${period.dueDate}`} period={period} data={data} canWrite={can.write} notify={notify} onStep={onStep} onOpenPeriod={onOpenPeriod} />
}

function NewPeriod({ data, canWrite, notify, onOpenPeriod }) {
  const thisMonth = todayInVietnam().slice(0, 7)
  const monthOptions = billingMonthOptions(data.periods, thisMonth).filter((month) => !findPeriodForMonth(data.periods, month))
  const [month, setMonth] = useState(() => firstFreeMonth(data.periods, thisMonth))
  if (!monthOptions.includes(month)) monthOptions.unshift(month)
  const defaults = periodDefaultsForMonth(month)
  const [dueDate, setDueDate] = useState(defaults.dueDate)
  const [error, setError] = useState(null)
  const [serverError, setServerError] = useState('')
  const [saving, setSaving] = useState(false)

  if (!canWrite) {
    return (
      <>
        <StepHeader number={1} title="Tạo đợt thu" />
        <p className="alert alert-info m-0">Chỉ kế toán tạo được đợt thu mới.</p>
      </>
    )
  }

  const pickMonth = (value) => {
    setMonth(value)
    setDueDate(periodDefaultsForMonth(value).dueDate)
    setError(null)
  }

  const submit = async (event) => {
    event.preventDefault()
    const found = dueDateError(dueDate, defaults.endDate)
    setError(found)
    setServerError('')
    if (found) return
    setSaving(true)
    try {
      const created = await createBillingPeriodApi({ ...defaults, dueDate })
      notify(`Đã tạo đợt thu tháng ${monthLabel(month)}.`)
      onOpenPeriod(created, 2)
    } catch (err) {
      setServerError(apiErrorMessage(err, 'Không tạo được đợt thu. Vui lòng thử lại.'))
      setSaving(false)
    }
  }

  return (
    <>
      <StepHeader number={1} title="Tạo đợt thu" />
      <form className={CARD} onSubmit={submit} noValidate aria-busy={saving}>
        {serverError && <p className="alert alert-error m-0" role="alert">{serverError}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="form-group mb-0! max-w-xs">
            <label htmlFor="period-month">Tháng thu phí</label>
            <select id="period-month" className={CONTROL} value={month} onChange={(event) => pickMonth(event.target.value)} disabled={saving}>
              {monthOptions.map((value) => <option key={value} value={value}>Tháng {monthLabel(value)}</option>)}
            </select>
          </div>
          <DueDateField value={dueDate} onChange={setDueDate} error={error} endDate={defaults.endDate} disabled={saving} />
        </div>
        <StepFooter>
          <button type="submit" className="btn btn-primary min-h-11" disabled={saving}>{saving ? 'Đang tạo…' : 'Tạo đợt thu và tiếp tục'}</button>
        </StepFooter>
      </form>
    </>
  )
}

function ExistingPeriod({ period, data, canWrite, notify, onStep, onOpenPeriod }) {
  const draft = period.status === 'DRAFT'
  const editable = draft && canWrite
  const [dueDate, setDueDate] = useState(period.dueDate)
  const [error, setError] = useState(null)
  const [serverError, setServerError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const changed = dueDate !== period.dueDate

  const save = async (event) => {
    event.preventDefault()
    const found = dueDateError(dueDate, period.endDate)
    setError(found)
    setServerError('')
    if (found) return
    setSaving(true)
    try {
      await updateBillingPeriodApi(period.id, { dueDate })
      notify('Đã lưu hạn nộp.')
    } catch (err) {
      setServerError(apiErrorMessage(err, 'Không lưu được đợt thu. Vui lòng thử lại.'))
      setSaving(false)
    }
  }

  return (
    <>
      <StepHeader number={1} title={`Đợt thu tháng ${monthLabel(periodMonth(period))}`}>
        {!draft && 'Đã gửi cho cư dân, không sửa được.'}
      </StepHeader>
      <form className={CARD} onSubmit={save} noValidate aria-busy={saving}>
        {serverError && <p className="alert alert-error m-0" role="alert">{serverError}</p>}
        <p className="m-0 text-sm text-slate-700">Từ {formatDay(period.startDate)} đến {formatDay(period.endDate)}</p>
        <DueDateField value={dueDate} onChange={setDueDate} error={error} endDate={period.endDate} disabled={!editable || saving} />
        <StepFooter onNext={() => onStep(2)} nextLabel="Tiếp tục: Phí định kỳ" nextDisabled={saving}>
          {editable && (
            <button type="button" className="btn btn-outline min-h-11 text-red-700!" onClick={() => setDeleting(true)} disabled={saving}>
              <TrashIcon size={16} />
              <span>Xóa đợt thu</span>
            </button>
          )}
          {editable && changed && <button type="submit" className="btn btn-secondary min-h-11" disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu thay đổi'}</button>}
        </StepFooter>
      </form>
      {deleting && (
        <DeletePeriodDialog period={period} data={data} onClose={() => setDeleting(false)}
          onDeleted={(message) => { onOpenPeriod(null); notify(message) }} />
      )}
    </>
  )
}
