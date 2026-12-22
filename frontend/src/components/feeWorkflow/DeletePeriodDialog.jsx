import { useState } from 'react'
import { deleteBillingPeriodApi } from '../../api/billing'
import { apiErrorMessage } from '../../api/errors'
import { useModalDialog } from '../../hooks/useModalDialog'
import { monthLabel, periodMonth } from '../../utils/billingUtils'
import { periodContents } from '../../utils/feeWorkflowUtils'

export default function DeletePeriodDialog({ period, data, onClose, onDeleted }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ref = useModalDialog(onClose, busy)
  const month = monthLabel(periodMonth(period))
  const { invoices, rounds, bills } = periodContents(period, data)
  const lost = [
    invoices > 0 && `${invoices} phiếu nháp`,
    rounds > 0 && `${rounds} khoản bảo trì`,
    bills > 0 && `${bills} hóa đơn điện nước`,
  ].filter(Boolean)

  const confirm = async () => {
    setBusy(true)
    setError('')
    try {
      await deleteBillingPeriodApi(period.id)
      onDeleted(`Đã xóa đợt thu tháng ${month}.`)
    } catch (err) {
      setError(apiErrorMessage(err, 'Không xóa được đợt thu. Vui lòng thử lại.'))
      setBusy(false)
    }
  }

  return (
    <dialog ref={ref} className="native-modal-dialog account-edit-dialog" aria-labelledby="delete-period-title">
      <div className="modal-content">
        <div className="modal-header">
          <h2 id="delete-period-title">Xóa đợt thu tháng {month}?</h2>
          <button type="button" className="modal-close" disabled={busy} onClick={onClose} aria-label="Đóng hộp thoại">&times;</button>
        </div>
        <div className="modal-body">
          {error && <p className="alert alert-error" role="alert">{error}</p>}
          <p>{lost.length > 0 ? `Sẽ xóa luôn ${lost.join(', ')}.` : 'Đợt thu chưa có dữ liệu nào.'} Không hoàn tác được.</p>
          <div className="modal-actions">
            <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>Hủy</button>
            <button type="button" className="btn btn-danger" disabled={busy} onClick={confirm}>{busy ? 'Đang xóa…' : 'Xóa đợt thu'}</button>
          </div>
        </div>
      </div>
    </dialog>
  )
}
