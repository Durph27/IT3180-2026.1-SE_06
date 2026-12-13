import { useId, useState } from 'react'
import { addTicketUpdateApi, ticketErrorMessage } from '../../api/tickets'
import { useModalDialog } from '../../hooks/useModalDialog'
import { COMMENT_MAX } from '../../utils/ticketValidation'

/** Rejecting needs a reason: the resident reads it on the ticket. */
export default function RejectTicketModal({ ticket, placeLabel = '', onClose, onRejected }) {
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const dialogRef = useModalDialog(onClose, saving)
  const titleId = useId()
  const reasonId = useId()

  const submit = async (event) => {
    event.preventDefault()
    if (saving) return
    const text = reason.trim()
    if (!text) {
      setReasonError('Vui lòng nhập lý do từ chối để cư dân biết vì sao.')
      dialogRef.current?.querySelector('[name="reason"]')?.focus()
      return
    }
    setSaving(true)
    setError('')
    try {
      await addTicketUpdateApi(ticket.id, { newStatus: 'REJECTED', comment: text })
      onRejected?.()
      onClose()
    } catch (cause) {
      setError(ticketErrorMessage(cause, 'Không từ chối được phản ánh. Vui lòng thử lại.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="native-modal-dialog residence-change-dialog" aria-labelledby={titleId}>
      <div className="modal-content">
        <div className="modal-header">
          <h2 id={titleId}>Từ chối phản ánh</h2>
          <button type="button" className="modal-close" disabled={saving} onClick={onClose} aria-label="Đóng hộp thoại">&times;</button>
        </div>
        <form onSubmit={submit} className="residence-change-form modern-form" aria-busy={saving} noValidate>
          <div className="modal-body flex flex-col gap-4">
            <p className="m-0 text-sm text-slate-600">
              <strong className="text-slate-900 wrap-anywhere">“{ticket.title}”</strong>
              {placeLabel && <> · {placeLabel}</>}
            </p>
            {error && <p className="alert alert-error mb-0!" role="alert">{error}</p>}
            <div className="form-group mb-0!">
              <label htmlFor={reasonId}>Lý do từ chối <span className="font-normal text-slate-500">(cư dân sẽ thấy lý do này)</span></label>
              <textarea
                id={reasonId}
                name="reason"
                className="form-control"
                rows={4}
                maxLength={COMMENT_MAX}
                value={reason}
                onChange={(event) => { setReason(event.target.value); if (reasonError) setReasonError('') }}
                disabled={saving}
                required
                aria-invalid={Boolean(reasonError)}
                aria-describedby={reasonError ? `${reasonId}-error` : undefined}
                placeholder="Ví dụ: Giấy tờ đính kèm không khớp với CCCD đã đăng ký."
              />
              {reasonError && <span id={`${reasonId}-error`} className="field-hint text-danger">{reasonError}</span>}
            </div>
          </div>
          <div className="modal-actions flex-wrap!">
            <button type="button" className="btn btn-outline" disabled={saving} onClick={onClose}>Hủy</button>
            <button type="submit" className="btn btn-danger" disabled={saving}>{saving ? 'Đang xử lý…' : 'Xác nhận từ chối'}</button>
          </div>
        </form>
      </div>
    </dialog>
  )
}
