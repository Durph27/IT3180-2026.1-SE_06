import { useId, useState } from 'react'
import { apiErrorMessage } from '../../api/errors'
import { useModalDialog } from '../../hooks/useModalDialog'
import { formatMoney } from '../../utils/billingUtils'

/** Confirming freezes the figures for good, so the dialog restates them and what is still open. */
export default function ConfirmReconciliationDialog({ title, summary, onClose, onConfirm }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const dialogRef = useModalDialog(onClose, saving)
  const titleId = useId()

  const submit = async (event) => {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    setError('')
    try {
      await onConfirm()
      onClose()
    } catch (err) {
      setError(apiErrorMessage(err, 'Không chốt được đối soát.'))
      setSaving(false)
    }
  }

  const line = (label, value, strong = false) => (
    <div className="flex justify-between gap-4 py-1">
      <dt className="text-slate-600">{label}</dt>
      <dd className={`m-0 text-right ${strong ? 'font-bold text-slate-900' : ''}`}>{value}</dd>
    </div>
  )

  return (
    <dialog ref={dialogRef} className="native-modal-dialog residence-change-dialog" aria-labelledby={titleId}>
      <div className="modal-content">
        <div className="modal-header">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="modal-close" disabled={saving} onClick={onClose} aria-label="Đóng hộp thoại">&times;</button>
        </div>
        <form onSubmit={submit} className="residence-change-form modern-form" aria-busy={saving} noValidate>
          <div className="modal-body">
            {error && <p className="alert alert-error" role="alert"><span>{error}</span></p>}
            <dl className="m-0 mb-4 rounded-xl border border-solid border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm">
              {line('Phải thu theo hóa đơn', formatMoney(summary.billed))}
              {line('Đã thu từ cư dân', formatMoney(summary.collected))}
              {line('Đã chuyển nhà cung cấp', formatMoney(summary.remitted), true)}
            </dl>
            {summary.unremitted > 0n && (
              <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                Còn {formatMoney(summary.unremitted)} đã thu nhưng chưa ghi là đã chuyển. Sau khi chốt, số này được báo cáo là chưa chuyển.
              </p>
            )}
            <p className="m-0 text-sm text-slate-700">
              Sau khi chốt, số đã thu được giữ cố định, bảng đối soát không sửa được và các khoản thu liên quan không hủy được.
              Khoản cư dân nộp sau ngày chốt không làm thay đổi bảng này.
            </p>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-outline" disabled={saving} onClick={onClose}>Hủy</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Đang chốt…' : 'Chốt đối soát'}</button>
          </div>
        </form>
      </div>
    </dialog>
  )
}
