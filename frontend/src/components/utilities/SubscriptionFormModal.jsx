import { useId, useMemo, useState } from 'react'
import { createSubscriptionApi, updateSubscriptionApi } from '../../api/utilities'
import { apiErrorMessage } from '../../api/errors'
import { useModalDialog } from '../../hooks/useModalDialog'
import { todayInVietnam } from '../../residents/validation'
import { formatDateVn } from '../../utils/residentDirectoryUtils'
import { addCalendarDays } from '../../utils/residenceValidation'
import { customerKey } from '../../utils/utilityUtils'

const activeOn = (row, date) => row.validFrom <= date && (!row.validTo || row.validTo > date)
const overlaps = (from, to, other) => (!other.validTo || from < other.validTo) && (!to || other.validFrom < to)

/**
 * mode "add": ties a provider's customer code to the apartment a household lives in now.
 * mode "end": the code stops (household moved out, meter replaced); bills already imported stay.
 */
export default function SubscriptionFormModal({ mode, provider, subscription = null, context, onClose, onSaved }) {
  const today = todayInVietnam()
  const adding = mode === 'add'
  const [form, setForm] = useState(() => ({
    occupancyId: '',
    customerCode: '',
    validFrom: today,
    validTo: subscription ? (today > subscription.validFrom ? today : addCalendarDays(subscription.validFrom, 1)) : '',
  }))
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const dialogRef = useModalDialog(onClose, saving)
  const titleId = useId()
  const ids = { occupancy: useId(), code: useId(), from: useId(), to: useId() }

  const households = useMemo(() => new Map(context.households.map((row) => [row.id, row])), [context.households])
  const occupancies = useMemo(() => context.occupancies
    .filter((row) => activeOn(row, today) && !households.get(row.householdId)?.closedAt)
    .map((row) => ({ ...row, label: context.placeOfOccupancy(row.id) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'vi')), [context, households, today])
  const withCode = useMemo(() => new Set(context.subscriptions
    .filter((row) => row.providerId === provider.id && activeOn(row, today)).map((row) => row.occupancyId)), [context.subscriptions, provider.id, today])
  const occupancy = occupancies.find((row) => row.id === form.occupancyId)

  const update = (name, value) => {
    setForm((current) => ({ ...current, [name]: value }))
    setErrors((current) => ({ ...current, [name]: undefined }))
  }

  const validate = () => {
    const next = {}
    if (adding) {
      const code = form.customerCode.trim()
      if (!form.occupancyId) next.occupancyId = 'Chọn căn hộ.'
      if (!code) next.customerCode = 'Nhập mã khách hàng in trên hóa đơn.'
      else if (code.length > 50) next.customerCode = 'Mã khách hàng dài quá 50 ký tự.'
      else {
        const clash = context.subscriptions.find((row) => row.providerId === provider.id
          && customerKey(row.customerCode) === customerKey(code) && overlaps(form.validFrom, null, row))
        if (clash) next.customerCode = `Mã ${clash.customerCode} đang gắn với ${context.placeOf(clash)}.`
      }
      if (!form.validFrom) next.validFrom = 'Chọn ngày bắt đầu.'
      else if (occupancy && form.validFrom < occupancy.validFrom) next.validFrom = `Hộ vào ở căn này từ ${formatDateVn(occupancy.validFrom)}; chọn từ ngày đó.`
    } else if (!form.validTo) next.validTo = 'Chọn ngày kết thúc.'
    else if (form.validTo <= subscription.validFrom) next.validTo = `Phải sau ngày bắt đầu ${formatDateVn(subscription.validFrom)}.`
    return next
  }

  const submit = async (event) => {
    event.preventDefault()
    if (saving) return
    const next = validate()
    setErrors(next)
    setError('')
    const first = Object.keys(next)[0]
    if (first) {
      dialogRef.current?.querySelector(`[name="${first}"]`)?.focus()
      return
    }
    setSaving(true)
    try {
      if (adding) {
        const saved = await createSubscriptionApi({ occupancyId: form.occupancyId, providerId: provider.id, customerCode: form.customerCode.trim(), validFrom: form.validFrom })
        onSaved(`Đã gắn mã ${saved.customerCode} cho ${occupancy.label}.`)
      } else {
        await updateSubscriptionApi(subscription.id, { validTo: form.validTo })
        onSaved(`Mã ${subscription.customerCode} kết thúc từ ${formatDateVn(form.validTo)}.`)
      }
      onClose()
    } catch (err) {
      setError(apiErrorMessage(err, adding ? 'Không gắn được mã khách hàng.' : 'Không kết thúc được mã khách hàng.'))
    } finally {
      setSaving(false)
    }
  }

  const field = (key, id, label, input, hint) => (
    <div className="form-group">
      <label htmlFor={id}>{label} <span aria-hidden="true">*</span></label>
      {input}
      {errors[key] && <span id={`${id}-error`} className="field-hint text-danger">{errors[key]}</span>}
      {hint && <span id={`${id}-hint`} className="field-hint">{hint}</span>}
    </div>
  )
  const describedBy = (key, id, hint) => [errors[key] && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined

  return (
    <dialog ref={dialogRef} className="native-modal-dialog residence-change-dialog" aria-labelledby={titleId}>
      <div className="modal-content">
        <div className="modal-header">
          <h2 id={titleId}>{adding ? `Gắn mã khách hàng ${provider.name}` : `Kết thúc mã ${subscription.customerCode}`}</h2>
          <button type="button" className="modal-close" disabled={saving} onClick={onClose} aria-label="Đóng hộp thoại">&times;</button>
        </div>
        <form onSubmit={submit} className="residence-change-form modern-form" aria-busy={saving} noValidate>
          <div className="modal-body">
            {error && <p className="alert alert-error" role="alert"><span>{error}</span></p>}
            {adding ? (
              <>
                {field('occupancyId', ids.occupancy, 'Căn hộ', (
                  <select id={ids.occupancy} name="occupancyId" className="form-control" value={form.occupancyId} onChange={(event) => update('occupancyId', event.target.value)}
                    disabled={saving} required aria-invalid={Boolean(errors.occupancyId)} aria-describedby={describedBy('occupancyId', ids.occupancy)}>
                    <option value="">-- Chọn căn hộ đang có hộ ở --</option>
                    {occupancies.map((row) => <option key={row.id} value={row.id}>{row.label}{withCode.has(row.id) ? ' (đã có mã)' : ''}</option>)}
                  </select>
                ))}
                {field('customerCode', ids.code, 'Mã khách hàng', (
                  <input id={ids.code} name="customerCode" className="form-control font-mono" value={form.customerCode} maxLength={50} autoComplete="off" spellCheck={false}
                    placeholder="VD: PD01000102" onChange={(event) => update('customerCode', event.target.value)} disabled={saving} required
                    aria-invalid={Boolean(errors.customerCode)} aria-describedby={describedBy('customerCode', ids.code, true)} />
                ), 'Mã in trên hóa đơn của nhà cung cấp; file hóa đơn được ghép với căn hộ theo mã này.')}
                {field('validFrom', ids.from, 'Áp dụng từ ngày', (
                  <input id={ids.from} name="validFrom" type="date" className="form-control" value={form.validFrom} min={occupancy?.validFrom}
                    onChange={(event) => update('validFrom', event.target.value)} disabled={saving} required
                    aria-invalid={Boolean(errors.validFrom)} aria-describedby={describedBy('validFrom', ids.from)} />
                ))}
              </>
            ) : (
              <>
                <div className="mb-4 rounded-xl border border-solid border-slate-200 bg-slate-50 p-3.5 text-sm">
                  <p className="m-0 font-bold text-slate-900"><span className="font-mono">{subscription.customerCode}</span> · {provider.name}</p>
                  <p className="mt-0.5 mb-0 text-xs text-slate-600">{context.placeOf(subscription)} · từ {formatDateVn(subscription.validFrom)}</p>
                </div>
                {field('validTo', ids.to, 'Kết thúc từ ngày', (
                  <input id={ids.to} name="validTo" type="date" className="form-control" value={form.validTo} min={addCalendarDays(subscription.validFrom, 1)}
                    onChange={(event) => update('validTo', event.target.value)} disabled={saving} required
                    aria-invalid={Boolean(errors.validTo)} aria-describedby={describedBy('validTo', ids.to, true)} />
                ), 'Từ ngày này hóa đơn mang mã này không nhập được nữa. Hóa đơn đã nhập giữ nguyên.')}
              </>
            )}
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-outline" disabled={saving} onClick={onClose}>Hủy</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Đang lưu…' : adding ? 'Gắn mã' : 'Kết thúc mã'}</button>
          </div>
        </form>
      </div>
    </dialog>
  )
}
