import { useId, useState } from 'react'
import { updateVehicleApi } from '../../api/vehicles'
import { apiErrorMessage } from '../../api/errors'
import { useModalDialog } from '../../hooks/useModalDialog'
import { todayInVietnam } from '../../residents/validation'
import { formatDateVn } from '../../utils/residentDirectoryUtils'
import { addCalendarDays } from '../../utils/residenceValidation'
import { validateEndDate, vehicleTypeLabel } from '../../utils/vehicleUtils'

/** Stops parking from a date ("end"), or clears the end date of a stopped vehicle ("resume"). */
export default function VehicleParkingModal({ vehicle, mode, place = '', onClose, onSaved }) {
  const ending = mode === 'end'
  const firstDay = addCalendarDays(vehicle.registeredFrom, 1)
  const today = todayInVietnam()
  const [registeredTo, setRegisteredTo] = useState(() => vehicle.registeredTo ?? (today > vehicle.registeredFrom ? today : firstDay))
  const [fieldError, setFieldError] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const dialogRef = useModalDialog(onClose, saving)
  const titleId = useId()
  const dateId = useId()

  const submit = async (event) => {
    event.preventDefault()
    if (saving) return
    setError('')
    if (ending) {
      const problem = validateEndDate(vehicle, registeredTo)
      setFieldError(problem)
      if (problem) {
        dialogRef.current?.querySelector('[name="registeredTo"]')?.focus()
        return
      }
    }
    setSaving(true)
    try {
      await updateVehicleApi(vehicle.id, { registeredTo: ending ? registeredTo : null })
      onSaved(ending
        ? `Xe ${vehicle.plateNo} ngừng gửi từ ${formatDateVn(registeredTo)}.`
        : `Xe ${vehicle.plateNo} đã được gửi lại.`)
      onClose()
    } catch (err) {
      setError(apiErrorMessage(err, ending ? 'Không cho xe ngừng gửi được.' : 'Không cho xe gửi lại được.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="native-modal-dialog residence-change-dialog" aria-labelledby={titleId}>
      <div className="modal-content">
        <div className="modal-header">
          <h2 id={titleId}>{ending ? `Ngừng gửi xe ${vehicle.plateNo}` : `Gửi lại xe ${vehicle.plateNo}`}</h2>
          <button type="button" className="modal-close" disabled={saving} onClick={onClose} aria-label="Đóng hộp thoại">&times;</button>
        </div>
        <form onSubmit={submit} className="residence-change-form modern-form" aria-busy={saving} noValidate>
          <div className="modal-body">
            {error && <p className="alert alert-error" role="alert"><span>{error}</span></p>}
            <div className="mb-4 rounded-xl border border-solid border-slate-200 bg-slate-50 p-3.5 text-sm">
              <p className="m-0 font-bold text-slate-900">{vehicleTypeLabel(vehicle.vehicleType)} · <span className="font-mono">{vehicle.plateNo}</span></p>
              {place && <p className="mt-0.5 mb-0 text-xs text-slate-600">{place}</p>}
              <p className="mt-1 mb-0 text-xs text-slate-600">
                Gửi từ {formatDateVn(vehicle.registeredFrom)}{vehicle.registeredTo ? ` đến ${formatDateVn(vehicle.registeredTo)}` : ''}
              </p>
            </div>
            {ending ? (
              <div className="form-group">
                <label htmlFor={dateId}>Ngừng gửi từ ngày <span aria-hidden="true">*</span></label>
                <input
                  id={dateId}
                  name="registeredTo"
                  type="date"
                  className="form-control"
                  min={firstDay}
                  value={registeredTo}
                  onChange={(event) => { setRegisteredTo(event.target.value); setFieldError('') }}
                  disabled={saving}
                  required
                  aria-invalid={Boolean(fieldError)}
                  aria-describedby={`${dateId}-hint${fieldError ? ` ${dateId}-error` : ''}`}
                />
                {fieldError && <span id={`${dateId}-error`} className="field-hint text-danger">{fieldError}</span>}
                <span id={`${dateId}-hint`} className="field-hint">
                  Từ ngày này xe không còn được tính phí. Phiếu báo phí đã phát hành giữ nguyên.
                </span>
              </div>
            ) : (
              <p className="alert alert-info mb-0 text-xs" role="note">
                <span>Xe sẽ được gửi tiếp không thời hạn và được tính phí ở các đợt thu sau.</span>
              </p>
            )}
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-outline" disabled={saving} onClick={onClose}>Hủy</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Đang lưu…' : ending ? 'Ngừng gửi' : 'Gửi lại'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  )
}
