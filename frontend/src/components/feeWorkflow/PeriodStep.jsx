import { useState } from 'react'
import { createBillingPeriodApi, updateBillingPeriodApi } from '../../api/billing'
import { apiErrorMessage } from '../../api/errors'
import { todayInVietnam } from '../../residents/validation.js'
import { addMonths, billingMonthOptions, findPeriodForMonth, formatDay, monthLabel, periodDefaultsForMonth, periodMonth } from '../../utils/billingUtils'
import { billsGenerated } from '../../utils/feeWorkflowUtils'
import { StepFooter, StepHeader } from './StepLayout'

const CONTROL = 'form-control block min-h-11 w-full'

// Without a choice the next month that has no period yet, starting from this one.
function firstFreeMonth(periods, thisMonth) {
  for (let offset = 0; offset < 24; offset += 1) {
    const month = addMonths(thisMonth, offset)
    if (!findPeriodForMonth(periods, month)) return month
  }
  return thisMonth
}

function dateErrors({ snapshotDate, dueDate }, { startDate, endDate }) {
  const errors = {}
  if (!/^\d{4}-\d{2}-\d{2}$/.test(snapshotDate)) errors.snapshotDate = 'Chọn ngày chốt.'
  else if (snapshotDate < startDate || snapshotDate > endDate) errors.snapshotDate = `Ngày chốt phải trong tháng, từ ${formatDay(startDate)} đến ${formatDay(endDate)}.`
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) errors.dueDate = 'Chọn hạn nộp.'
  else if (dueDate < endDate) errors.dueDate = `Hạn nộp phải từ ngày ${formatDay(endDate)} trở đi.`
  return errors
}

function DateFields({ values, onChange, errors, snapshotLocked, startDate, endDate, disabled }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="form-group mb-0!">
        <label htmlFor="period-snapshot">Ngày chốt số liệu</label>
        <input id="period-snapshot" type="date" className={CONTROL} min={startDate} max={endDate} value={values.snapshotDate}
          disabled={disabled || Boolean(snapshotLocked)} onChange={(event) => onChange({ ...values, snapshotDate: event.target.value })}
          aria-invalid={Boolean(errors.snapshotDate)} aria-describedby="period-snapshot-hint" />
        <span id="period-snapshot-hint" className={`field-hint ${errors.snapshotDate ? 'text-danger' : ''}`}>
          {errors.snapshotDate ?? snapshotLocked ?? 'Tính số người, số xe và giá theo ngày này.'}
        </span>
      </div>
      <div className="form-group mb-0!">
        <label htmlFor="period-due">Hạn nộp</label>
        <input id="period-due" type="date" className={CONTROL} min={endDate} value={values.dueDate} disabled={disabled}
          onChange={(event) => onChange({ ...values, dueDate: event.target.value })}
          aria-invalid={Boolean(errors.dueDate)} aria-describedby="period-due-hint" />
        <span id="period-due-hint" className={`field-hint ${errors.dueDate ? 'text-danger' : ''}`}>
          {errors.dueDate}
        </span>
      </div>
    </div>
  )
}

/** Step 1: which month to bill, the day its numbers are counted and the due date. */
export default function PeriodStep({ period, data, can, notify, onStep, onOpenPeriod }) {
  if (!period) return <NewPeriod data={data} canWrite={can.write} notify={notify} onOpenPeriod={onOpenPeriod} />
  return <ExistingPeriod key={`${period.id}|${period.snapshotDate}|${period.dueDate}`} period={period} data={data} canWrite={can.write} notify={notify} onStep={onStep} />
}

function NewPeriod({ data, canWrite, notify, onOpenPeriod }) {
  const today = todayInVietnam()
  const thisMonth = today.slice(0, 7)
  const monthOptions = billingMonthOptions(data.periods, thisMonth).filter((month) => !findPeriodForMonth(data.periods, month))
  const [month, setMonth] = useState(() => firstFreeMonth(data.periods, thisMonth))
  if (!monthOptions.includes(month)) monthOptions.unshift(month)
  const defaults = periodDefaultsForMonth(month, today)
  const [values, setValues] = useState({ snapshotDate: defaults.snapshotDate, dueDate: defaults.dueDate })
  const [errors, setErrors] = useState({})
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
    const next = periodDefaultsForMonth(value, today)
    setValues({ snapshotDate: next.snapshotDate, dueDate: next.dueDate })
    setErrors({})
  }

  const submit = async (event) => {
    event.preventDefault()
    const found = dateErrors(values, defaults)
    setErrors(found)
    setServerError('')
    if (Object.keys(found).length > 0) return
    setSaving(true)
    try {
      const created = await createBillingPeriodApi({ ...defaults, ...values })
      notify(`Đã tạo đợt thu tháng ${monthLabel(month)}. Tiếp theo, xem lại giá các khoản phí định kỳ.`)
      onOpenPeriod(created, 2)
    } catch (err) {
      setServerError(apiErrorMessage(err, 'Không tạo được đợt thu. Vui lòng thử lại.'))
      setSaving(false)
    }
  }

  return (
    <>
      <StepHeader number={1} title="Tạo đợt thu" />
      <form className="modern-form flex flex-col gap-4 rounded-xl border border-solid border-slate-200 bg-white p-5 shadow-sm" onSubmit={submit} noValidate aria-busy={saving}>
        {serverError && <p className="alert alert-error m-0" role="alert">{serverError}</p>}
        <div className="form-group mb-0! max-w-xs">
          <label htmlFor="period-month">Tháng thu phí</label>
          <select id="period-month" className={CONTROL} value={month} onChange={(event) => pickMonth(event.target.value)} disabled={saving}>
            {monthOptions.map((value) => <option key={value} value={value}>Tháng {monthLabel(value)}</option>)}
          </select>
        </div>
        <DateFields values={values} onChange={setValues} errors={errors} startDate={defaults.startDate} endDate={defaults.endDate} disabled={saving} />
        <StepFooter>
          <button type="submit" className="btn btn-primary min-h-11" disabled={saving}>{saving ? 'Đang tạo…' : 'Tạo đợt thu và tiếp tục'}</button>
        </StepFooter>
      </form>
    </>
  )
}

function ExistingPeriod({ period, data, canWrite, notify, onStep }) {
  const draft = period.status === 'DRAFT'
  const editable = draft && canWrite
  const [values, setValues] = useState({ snapshotDate: period.snapshotDate, dueDate: period.dueDate })
  const [errors, setErrors] = useState({})
  const [serverError, setServerError] = useState('')
  const [saving, setSaving] = useState(false)
  const hasRounds = (data.maintenanceRounds ?? []).some((round) => round.periodId === period.id)
  const hasBills = (data.utilityBills ?? []).some((bill) => bill.periodId === period.id)
  const hasInvoices = billsGenerated(period, data.invoices)
  // The backend refuses: maintenance was split, and bills were matched, on the current snapshot.
  const snapshotLocked = hasRounds
    ? 'Đã thu bảo trì nên không đổi được.'
    : hasBills ? 'Đã nhập hóa đơn nên không đổi được.' : null
  const changed = values.snapshotDate !== period.snapshotDate || values.dueDate !== period.dueDate

  const save = async (event) => {
    event.preventDefault()
    const found = dateErrors(values, period)
    setErrors(found)
    setServerError('')
    if (Object.keys(found).length > 0) return
    setSaving(true)
    try {
      const changes = {}
      if (values.snapshotDate !== period.snapshotDate) changes.snapshotDate = values.snapshotDate
      if (values.dueDate !== period.dueDate) changes.dueDate = values.dueDate
      await updateBillingPeriodApi(period.id, changes)
      notify(changes.snapshotDate && hasInvoices
        ? 'Đã đổi ngày chốt. Hãy lập lại phiếu ở bước 4.'
        : 'Đã lưu ngày chốt và hạn nộp.')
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
      <form className="modern-form flex flex-col gap-4 rounded-xl border border-solid border-slate-200 bg-white p-5 shadow-sm" onSubmit={save} noValidate aria-busy={saving}>
        {serverError && <p className="alert alert-error m-0" role="alert">{serverError}</p>}
        <p className="m-0 text-sm text-slate-700">Từ {formatDay(period.startDate)} đến {formatDay(period.endDate)}</p>
        <DateFields values={values} onChange={setValues} errors={errors} snapshotLocked={snapshotLocked} startDate={period.startDate} endDate={period.endDate} disabled={!editable || saving} />
        {editable && hasInvoices && values.snapshotDate !== period.snapshotDate && (
          <p className="m-0 rounded-lg border border-solid border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="note">
            Đổi ngày chốt thì cần lập lại phiếu ở bước 4.
          </p>
        )}
        <StepFooter onNext={() => onStep(2)} nextLabel="Tiếp tục: Phí định kỳ" nextDisabled={saving}>
          {editable && changed && <button type="submit" className="btn btn-secondary min-h-11" disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu thay đổi'}</button>}
        </StepFooter>
      </form>
    </>
  )
}
