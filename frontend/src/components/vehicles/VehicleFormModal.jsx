import { useId, useMemo, useState } from 'react'
import { createVehicleApi, updateVehicleApi } from '../../api/vehicles'
import { apiErrorMessage } from '../../api/errors'
import { useModalDialog } from '../../hooks/useModalDialog'
import { todayInVietnam } from '../../residents/validation'
import { formatDateVn } from '../../utils/residentDirectoryUtils'
import { displayPlate, PLATE_MAX_LENGTH, PLATE_PATTERN, VEHICLE_TYPE_OPTIONS, validateVehicleForm } from '../../utils/vehicleUtils'

/**
 * Registers a vehicle for a household, or edits the plate and type of one. Stopping and resuming
 * parking have their own dialog, so the dates of an existing registration are not edited here.
 */
export default function VehicleFormModal({ vehicle = null, vehicles = [], households = [], places = {}, housed = new Set(), onClose, onSaved }) {
  const editing = vehicle
  const [form, setForm] = useState(() => ({
    householdId: vehicle?.householdId ?? '',
    plateNo: vehicle?.plateNo ?? '',
    vehicleType: vehicle?.vehicleType ?? 'MOTORBIKE',
    registeredFrom: vehicle?.registeredFrom ?? todayInVietnam(),
    registeredTo: vehicle?.registeredTo ?? '',
  }))
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const dialogRef = useModalDialog(onClose, saving)
  const titleId = useId()
  const ids = { household: useId(), plate: useId(), from: useId(), to: useId() }

  const openHouseholds = useMemo(
    () => households.filter((household) => !household.closedAt).sort((a, b) => a.code.localeCompare(b.code, 'vi')),
    [households],
  )
  const homeless = form.householdId && !housed.has(form.householdId)

  const update = (name, value) => {
    setForm((current) => ({ ...current, [name]: value }))
    if (errors[name]) setErrors((current) => ({ ...current, [name]: undefined }))
  }

  const submit = async (event) => {
    event.preventDefault()
    if (saving) return
    const result = validateVehicleForm(form, { vehicles, editing })
    setErrors(result.errors)
    setError('')
    if (!result.payload) {
      const first = Object.keys(result.errors)[0]
      dialogRef.current?.querySelector(`[name="${first}"]`)?.focus()
      return
    }
    if (editing && Object.keys(result.payload).length === 0) {
      onClose()
      return
    }
    setSaving(true)
    try {
      const saved = editing ? await updateVehicleApi(editing.id, result.payload) : await createVehicleApi(result.payload)
      onSaved(editing ? `Đã cập nhật xe ${saved.plateNo}.` : `Đã đăng ký xe ${saved.plateNo}.`)
      onClose()
    } catch (err) {
      setError(apiErrorMessage(err, editing ? 'Không cập nhật được xe.' : 'Không đăng ký được xe.'))
    } finally {
      setSaving(false)
    }
  }

  const fieldError = (name, id) => errors[name] && <span id={`${id}-error`} className="field-hint text-danger">{errors[name]}</span>
  const describedBy = (name, id, hint) => [errors[name] && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined

  return (
    <dialog ref={dialogRef} className="native-modal-dialog residence-change-dialog" aria-labelledby={titleId}>
      <div className="modal-content">
        <div className="modal-header">
          <h2 id={titleId}>{editing ? `Sửa thông tin xe ${editing.plateNo}` : 'Đăng ký xe'}</h2>
          <button type="button" className="modal-close" disabled={saving} onClick={onClose} aria-label="Đóng hộp thoại">&times;</button>
        </div>
        <form onSubmit={submit} className="residence-change-form modern-form" aria-busy={saving} noValidate>
          <div className="modal-body">
            {error && <p className="alert alert-error" role="alert"><span>{error}</span></p>}

            {editing ? (
              <div className="mb-4 rounded-xl border border-solid border-slate-200 bg-slate-50 p-3.5 text-sm">
                <p className="m-0 font-bold text-slate-900">{places[editing.householdId] ?? 'Hộ gửi xe'}</p>
                <p className="mt-1 mb-0 text-xs text-slate-600">Gửi từ {formatDateVn(editing.registeredFrom)}{editing.registeredTo ? ` đến ${formatDateVn(editing.registeredTo)}` : ''}</p>
              </div>
            ) : (
              <div className="form-group">
                <label htmlFor={ids.household}>Hộ gửi xe <span aria-hidden="true">*</span></label>
                <select
                  id={ids.household}
                  name="householdId"
                  className="form-control"
                  value={form.householdId}
                  onChange={(event) => update('householdId', event.target.value)}
                  disabled={saving}
                  required
                  aria-invalid={Boolean(errors.householdId)}
                  aria-describedby={describedBy('householdId', ids.household, homeless)}
                >
                  <option value="">Chọn hộ…</option>
                  {openHouseholds.map((household) => <option key={household.id} value={household.id}>{places[household.id] ?? household.code}</option>)}
                </select>
                {fieldError('householdId', ids.household)}
                {homeless && (
                  <span id={`${ids.household}-hint`} className="field-hint text-amber-800">
                    Hộ này chưa ở căn hộ nào nên xe chưa bị tính phí cho đến khi hộ được gắn vào căn hộ.
                  </span>
                )}
              </div>
            )}

            <fieldset className="form-group m-0 border-0 p-0">
              <legend className="mb-1.5 block p-0 text-[0.85rem] font-semibold text-slate-700">Loại xe <span aria-hidden="true">*</span></legend>
              <div className="grid grid-cols-2 gap-2">
                {VEHICLE_TYPE_OPTIONS.map((option) => (
                  <label key={option.value} className={`mb-0! flex! min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-solid px-3 font-normal! ${form.vehicleType === option.value ? 'border-(--primary) bg-(--primary-light)' : 'border-slate-200'}`}>
                    <input type="radio" name="vehicleType" value={option.value} checked={form.vehicleType === option.value} onChange={() => update('vehicleType', option.value)} disabled={saving} />
                    {option.label}
                  </label>
                ))}
              </div>
              {errors.vehicleType && <span className="field-hint text-danger">{errors.vehicleType}</span>}
            </fieldset>

            <div className="form-group">
              <label htmlFor={ids.plate}>Biển số <span aria-hidden="true">*</span></label>
              <input
                id={ids.plate}
                name="plateNo"
                className="form-control font-mono"
                value={form.plateNo}
                maxLength={PLATE_MAX_LENGTH}
                pattern={PLATE_PATTERN}
                autoComplete="off"
                spellCheck={false}
                placeholder="VD: 29A-123.45"
                onChange={(event) => update('plateNo', event.target.value)}
                onBlur={(event) => update('plateNo', displayPlate(event.target.value))}
                disabled={saving}
                required
                aria-invalid={Boolean(errors.plateNo)}
                aria-describedby={describedBy('plateNo', ids.plate, true)}
              />
              {fieldError('plateNo', ids.plate)}
              <span id={`${ids.plate}-hint`} className="field-hint">Xe đạp không có biển số: nhập mã thẻ gửi xe.</span>
            </div>

            {!editing && (
              <div className="form-grid-2">
                <div className="form-group">
                  <label htmlFor={ids.from}>Gửi từ ngày <span aria-hidden="true">*</span></label>
                  <input
                    id={ids.from}
                    name="registeredFrom"
                    type="date"
                    className="form-control"
                    value={form.registeredFrom}
                    onChange={(event) => update('registeredFrom', event.target.value)}
                    disabled={saving}
                    required
                    aria-invalid={Boolean(errors.registeredFrom)}
                    aria-describedby={describedBy('registeredFrom', ids.from)}
                  />
                  {fieldError('registeredFrom', ids.from)}
                </div>
                <div className="form-group">
                  <label htmlFor={ids.to}>Ngừng gửi từ ngày</label>
                  <input
                    id={ids.to}
                    name="registeredTo"
                    type="date"
                    className="form-control"
                    min={form.registeredFrom || undefined}
                    value={form.registeredTo}
                    onChange={(event) => update('registeredTo', event.target.value)}
                    disabled={saving}
                    aria-invalid={Boolean(errors.registeredTo)}
                    aria-describedby={describedBy('registeredTo', ids.to, true)}
                  />
                  {fieldError('registeredTo', ids.to)}
                  <span id={`${ids.to}-hint`} className="field-hint">Để trống nếu gửi lâu dài.</span>
                </div>
              </div>
            )}

            <p className="alert alert-info mb-0 text-xs" role="note">
              <span>
                {editing
                  ? 'Xe đã được tính phí thì không đổi được loại xe; hãy cho xe ngừng gửi rồi đăng ký lại. Phiếu báo phí đã lập vẫn giữ biển số cũ.'
                  : 'Xe được tính phí gửi xe ở mọi đợt thu có ngày chốt nằm trong thời gian gửi.'}
              </span>
            </p>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-outline" disabled={saving} onClick={onClose}>Hủy</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Đang lưu…' : editing ? 'Lưu thay đổi' : 'Đăng ký'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  )
}
