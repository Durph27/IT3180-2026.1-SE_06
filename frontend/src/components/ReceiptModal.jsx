import { useState } from 'react'
import { downloadReceiptPdfApi } from '../api/payments'
import { formatMoney, toCents } from '../utils/billingUtils'
import {
  PAYMENT_CHANNEL_LABELS,
  formatDateTime,
  numberToVietnameseWords,
  saveBlobAs,
} from '../utils/paymentUtils'
import StatusBadge from './StatusBadge'
import {
  XIcon,
  AlertTriangleIcon,
  CheckCircleIcon,
  CopyIcon,
  DownloadIcon,
} from './Icons'

export default function ReceiptModal({
  isOpen,
  receipt,
  payment,
  justRecorded = false,
  onClose,
}) {
  const [isDownloading, setIsDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState('')
  const [copiedField, setCopiedField] = useState('')

  if (!isOpen || !receipt) return null

  const snapshot = receipt.snapshot || {}
  const isVoided = payment?.status === 'VOIDED' || receipt.status === 'VOIDED'
  const amountCents = toCents(snapshot.amount)
  const amountWords = numberToVietnameseWords(amountCents)
  const allocations = snapshot.allocations || []
  const aptCodes = Array.isArray(snapshot.apartmentCodes) && snapshot.apartmentCodes.length > 0
    ? snapshot.apartmentCodes.join(', ')
    : '—'
  const receiptNoValue = snapshot.receiptNo || receipt.receiptNo || '—'
  const paymentNoValue = snapshot.paymentNo || payment?.paymentNo || '—'

  const handleCopy = async (field, value) => {
    if (!value || value === '—') return
    try {
      await navigator.clipboard?.writeText(value)
      setCopiedField(field)
      setTimeout(() => setCopiedField((cur) => (cur === field ? '' : cur)), 1800)
    } catch {
      // Clipboard API may be unavailable in non-HTTPS or test environments.
    }
  }

  const handleDownloadPdf = async () => {
    setIsDownloading(true)
    setDownloadError('')
    try {
      const blob = await downloadReceiptPdfApi(receipt.id)
      saveBlobAs(blob, `bien-lai-${snapshot.receiptNo || receipt.receiptNo || receipt.id}.pdf`)
    } catch {
      setDownloadError('Không thể tải file PDF biên lai. Vui lòng thử lại.')
    } finally {
      setIsDownloading(false)
    }
  }

  const handlePrint = () => {
    window.print()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-6 backdrop-blur-xs print:static print:block print:bg-white print:p-0"
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-modal-title"
    >
      <div className="relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-solid border-slate-200 bg-white shadow-2xl print:max-h-none print:max-w-none print:overflow-visible print:rounded-none print:border-0 print:shadow-none">
        {/* Header bar (no-print) */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-0 border-b border-solid border-slate-200 px-6 py-4 print:hidden">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <h3 id="receipt-modal-title" className="text-lg font-bold text-slate-900">
              Biên lai thu tiền điện tử
            </h3>
            <StatusBadge tone={isVoided ? 'error' : 'success'}>
              {isVoided ? 'Đã hủy' : 'Đã ghi sổ'}
            </StatusBadge>
          </div>
          <button
            type="button"
            className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            onClick={onClose}
            aria-label="Đóng biên lai"
          >
            <XIcon size={20} />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto overscroll-contain print:overflow-visible">
          {justRecorded && !isVoided && (
            <div
              className="mx-6 mt-5 flex items-start gap-2.5 rounded-xl border border-solid border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900 print:hidden"
              role="status"
            >
              <CheckCircleIcon size={18} className="mt-0.5 shrink-0 text-emerald-600" />
              <div className="min-w-0">
                <p className="font-bold text-emerald-950">Thanh toán hoàn tất!</p>
                <p className="mt-0.5 text-emerald-800">
                  Đã ghi nhận thanh toán thành công và phát hành biên lai điện tử.
                </p>
              </div>
            </div>
          )}

          {downloadError && (
            <div className="mx-6 mt-4 alert alert-error flex items-center gap-2 print:hidden" role="alert">
              <AlertTriangleIcon size={16} className="shrink-0" />
              <span className="text-xs">{downloadError}</span>
            </div>
          )}

          {/* Printable Receipt Canvas */}
          <div className="p-6 sm:p-8 text-slate-800 print:p-0" id="printable-receipt">
            <div className={`mb-5 h-1.5 w-full rounded-full ${isVoided ? 'bg-rose-700' : 'bg-blue-900'}`} />

            {/* Official National Header */}
            <div className="mb-5 text-center border-0 border-b border-solid border-slate-200 pb-5">
              <p className="text-xs font-bold uppercase tracking-widest text-slate-500">
                Cộng hòa Xã hội Chủ nghĩa Việt Nam
              </p>
              <p className="text-[11px] italic text-slate-500 mb-2">Độc lập - Tự do - Hạnh phúc</p>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Ban Quản Lý Tòa Nhà BlueMoon
              </h2>
              <h1 className={`mt-2 text-2xl font-extrabold uppercase tracking-tight ${isVoided ? 'text-rose-700' : 'text-slate-950'}`}>
                {isVoided ? 'Biên Lai Thu Tiền — ĐÃ HỦY' : 'Biên Lai Thu Tiền'}
              </h1>

              {/* Document code cards (wrapped cleanly so long codes never overflow) */}
              <div className="mt-4 grid grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
                <div className="flex items-start justify-between gap-2 rounded-lg border border-solid border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="min-w-0">
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      Số biên lai
                    </span>
                    <strong className="mt-0.5 block break-all font-mono text-xs text-slate-900">
                      {receiptNoValue}
                    </strong>
                  </div>
                  {receiptNoValue !== '—' && (
                    <button
                      type="button"
                      className="inline-flex size-6 shrink-0 items-center justify-center rounded border-0 bg-transparent p-0 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 print:hidden"
                      onClick={() => handleCopy('receiptNo', receiptNoValue)}
                      title="Sao chép số biên lai"
                      aria-label={`Sao chép số biên lai ${receiptNoValue}`}
                    >
                      {copiedField === 'receiptNo' ? (
                        <CheckCircleIcon size={13} className="text-emerald-600" />
                      ) : (
                        <CopyIcon size={13} />
                      )}
                    </button>
                  )}
                </div>

                <div className="flex items-start justify-between gap-2 rounded-lg border border-solid border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="min-w-0">
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      Mã giao dịch
                    </span>
                    <strong className="mt-0.5 block break-all font-mono text-xs text-slate-900">
                      {paymentNoValue}
                    </strong>
                  </div>
                  {paymentNoValue !== '—' && (
                    <button
                      type="button"
                      className="inline-flex size-6 shrink-0 items-center justify-center rounded border-0 bg-transparent p-0 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 print:hidden"
                      onClick={() => handleCopy('paymentNo', paymentNoValue)}
                      title="Sao chép mã giao dịch"
                      aria-label={`Sao chép mã giao dịch ${paymentNoValue}`}
                    >
                      {copiedField === 'paymentNo' ? (
                        <CheckCircleIcon size={13} className="text-emerald-600" />
                      ) : (
                        <CopyIcon size={13} />
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Voided Alert Banner */}
            {isVoided && (
              <div className="mb-5 rounded-lg border-2 border-dashed border-rose-400 bg-rose-50 p-3 text-center text-xs font-bold text-rose-800 uppercase tracking-widest">
                Phiếu thu này đã bị hủy — Không còn giá trị thanh toán hoặc thanh quyết toán
              </div>
            )}

            {/* Metadata Grid */}
            <div className="mb-6 grid grid-cols-1 gap-x-6 gap-y-2.5 rounded-xl border border-solid border-slate-200 bg-slate-50/70 p-4 text-xs sm:grid-cols-2">
              <div className="min-w-0 break-words">
                <span className="text-slate-500">Hộ gia đình: </span>
                <strong className="text-slate-900">{snapshot.householdCode ? `Hộ ${snapshot.householdCode}` : '—'}</strong>
              </div>
              <div className="min-w-0 break-words">
                <span className="text-slate-500">Căn hộ / Phòng: </span>
                <strong className="text-slate-900">{aptCodes}</strong>
              </div>
              <div className="min-w-0 break-words">
                <span className="text-slate-500">Người nộp tiền: </span>
                <strong className="text-slate-900">{snapshot.payerDisplayName || '—'}</strong>
              </div>
              <div className="min-w-0 break-words">
                <span className="text-slate-500">Ngày thu tiền: </span>
                <strong className="text-slate-900">{formatDateTime(snapshot.paidAt)}</strong>
              </div>
              <div className="min-w-0 break-words">
                <span className="text-slate-500">Hình thức nộp: </span>
                <strong className="text-slate-900">
                  {PAYMENT_CHANNEL_LABELS[snapshot.channel] || snapshot.channel}
                </strong>
              </div>
              <div className="min-w-0 break-words">
                <span className="text-slate-500">Ngày phát hành biên lai: </span>
                <strong className="text-slate-900">{formatDateTime(snapshot.issuedAt || receipt.issuedAt)}</strong>
              </div>
            </div>

            {/* Allocations Table */}
            <div className="mb-6 overflow-x-auto rounded-lg border border-solid border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50 font-bold text-slate-700">
                  <tr>
                    <th className="px-4 py-2.5 w-12">STT</th>
                    <th className="px-4 py-2.5">Nội dung khoản thu</th>
                    <th className="px-4 py-2.5 text-right! whitespace-nowrap">Số tiền (VND)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {allocations.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-4 py-3 text-center italic text-slate-500">
                        Không có dòng phân bổ chi tiết.
                      </td>
                    </tr>
                  ) : (
                    allocations.map((alloc, idx) => (
                      <tr key={alloc.invoiceLineId ?? alloc.contributionId ?? idx}>
                        <td className="px-4 py-2 text-slate-500">{idx + 1}</td>
                        <td className="px-4 py-2 font-medium text-slate-900 break-words">{alloc.description}</td>
                        <td className="px-4 py-2 text-right! font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                          {formatMoney(toCents(alloc.amount))}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="border-t border-slate-200 bg-slate-50/80 font-bold text-slate-900">
                  <tr>
                    <td colSpan={2} className="px-4 py-3 text-right">Tổng cộng:</td>
                    <td className="px-4 py-3 text-right! text-base font-extrabold text-blue-900 whitespace-nowrap tabular-nums">
                      {formatMoney(amountCents)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Amount in words */}
            <div className="mb-8 rounded-lg border border-solid border-slate-200 bg-slate-50 p-3 text-xs italic text-slate-700">
              Số tiền viết bằng chữ: <strong className="font-semibold text-slate-900 not-italic">{amountWords}</strong>
            </div>

            {/* Signatures */}
            <div className="grid grid-cols-1 gap-6 text-center text-xs sm:grid-cols-2">
              <div>
                <p className="font-bold text-slate-800">Người nộp tiền</p>
                <p className="text-[11px] italic text-slate-400 mt-0.5">(Ký, ghi rõ họ tên)</p>
                <div className="h-14" />
                <p className="font-medium text-slate-800 break-words">{snapshot.payerDisplayName || ''}</p>
              </div>
              <div>
                <p className="font-bold text-slate-800">Người lập phiếu / Kế toán</p>
                <p className="text-[11px] italic text-slate-400 mt-0.5">(Ký, đóng dấu)</p>
                <div className="h-14" />
                <p className="font-medium text-slate-800 break-words">{snapshot.recordedByDisplayName || 'Ban Quản Lý'}</p>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions (no-print) */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-0 border-t border-solid border-slate-200 bg-slate-50 px-6 py-4 rounded-b-2xl print:hidden">
          <div className="text-xs text-slate-500">
            File PDF chính thức được kết xuất trực tiếp từ máy chủ tài chính.
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handlePrint}
            >
              In biên lai
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleDownloadPdf}
              disabled={isDownloading}
            >
              <DownloadIcon size={14} />
              {isDownloading ? (
                <span>Đang tải PDF…</span>
              ) : (
                <span>Tải biên lai PDF</span>
              )}
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={onClose}
            >
              Đóng
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
