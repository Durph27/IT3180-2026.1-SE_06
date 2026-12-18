import { useEffect, useMemo, useRef, useState } from 'react'
import QRCode from 'qrcode'
import {
  cancelPaymentIntentApi,
  createPaymentIntentApi,
  getPaymentIntentApi,
  getVietQrConfigApi,
  simulateSePayPaymentApi,
} from '../api/paymentIntents'
import { createContributionApi } from '../api/contributions'
import { downloadReceiptPdfApi, getPaymentReceiptApi } from '../api/payments'
import { apiErrorMessage } from '../api/errors'
import { formatMoney, toCents } from '../utils/billingUtils'
import { saveBlobAs } from '../utils/paymentUtils'
import { extractEmvTransferContent } from '../utils/reportUtils'
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  ClockIcon,
  CopyIcon,
  DownloadIcon,
  FileTextIcon,
  QrCodeIcon,
  RefreshIcon,
  XIcon,
} from './Icons'
import ReceiptModal from './ReceiptModal'

const POLL_INTERVAL_MS = 3000
const QUICK_AMOUNTS = [50000, 100000, 200000, 500000]

function formatCountdown(remainingMs) {
  const totalSec = Math.max(0, Math.floor(remainingMs / 1000))
  const mins = String(Math.floor(totalSec / 60)).padStart(2, '0')
  const secs = String(totalSec % 60).padStart(2, '0')
  return `${mins}:${secs}`
}

export default function VietQrPaymentModal(props) {
  if (!props.isOpen) return null
  const resetKey = `${props.mode}|${props.householdId}|${props.campaign?.id || ''}|${(props.selectableLines || []).map((l) => l.invoiceLineId).join(',')}`
  return <VietQrModalBody key={resetKey} {...props} />
}

function VietQrModalBody({
  onClose,
  householdId,
  title,
  mode = 'invoice',
  selectableLines = [],
  campaign = null,
  onSuccess,
}) {
  const unpaidLines = useMemo(
    () => selectableLines.filter((line) => line.remainingCents > 0n),
    [selectableLines]
  )
  const [selectedIds, setSelectedIds] = useState(() => unpaidLines.map((line) => line.invoiceLineId))
  const [showLinePicker, setShowLinePicker] = useState(false)

  const defaultContributionDong = useMemo(() => {
    const suggested = toCents(campaign?.suggestedAmount)
    return suggested > 0n ? String(suggested / 100n) : '100000'
  }, [campaign])
  const [contributionDong, setContributionDong] = useState(defaultContributionDong)
  const [contributionId, setContributionId] = useState(() => campaign?.existingContributionId || '')

  const [config, setConfig] = useState(null)
  const [intent, setIntent] = useState(null)
  const [qrSvg, setQrSvg] = useState('')
  const [creating, setCreating] = useState(mode === 'invoice' && unpaidLines.length > 0)
  const [submittingAction, setSubmittingAction] = useState(false)
  const [downloadingReceipt, setDownloadingReceipt] = useState(false)
  const [settledReceipt, setSettledReceipt] = useState(null)
  const [showReceiptPreview, setShowReceiptPreview] = useState(false)
  const [loadingReceiptPreview, setLoadingReceiptPreview] = useState(false)
  const [error, setError] = useState('')
  const [copiedField, setCopiedField] = useState('')
  const [nowMs, setNowMs] = useState(() => Date.now())

  const successNotifiedRef = useRef(false)

  const selectedLineObjects = useMemo(
    () => unpaidLines.filter((line) => selectedIds.includes(line.invoiceLineId)),
    [unpaidLines, selectedIds]
  )
  const selectedTotalCents = useMemo(
    () => selectedLineObjects.reduce((sum, line) => sum + line.remainingCents, 0n),
    [selectedLineObjects]
  )

  const intentMatchesCurrentSelection = useMemo(() => {
    if (!intent || mode !== 'invoice') return true
    const intentSet = new Set((intent.items ?? []).map((item) => item.invoiceLineId).filter(Boolean))
    if (intentSet.size !== selectedIds.length) return false
    return selectedIds.every((id) => intentSet.has(id))
  }, [intent, mode, selectedIds])

  // Load VietQR public config and auto-create intent for invoice mode on open
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller

    async function init() {
      try {
        const cfg = await getVietQrConfigApi(signal)
        if (signal.aborted) return
        setConfig(cfg)

        if (mode === 'invoice' && unpaidLines.length > 0) {
          const items = unpaidLines.map((line) => ({
            invoiceLineId: line.invoiceLineId,
            amount: `${line.remainingCents / 100n}.${String(line.remainingCents % 100n).padStart(2, '0')}`,
          }))
          const created = await createPaymentIntentApi(
            {
              householdId,
              providerCode: 'SEPAY',
              channel: 'QR',
              currency: 'VND',
              items,
            },
            {},
            signal
          )
          if (!signal.aborted) {
            setIntent(created)
          }
        }
      } catch (err) {
        if (!signal.aborted && err?.name !== 'CanceledError') {
          setError(apiErrorMessage(err, 'Không thể khởi tạo mã thanh toán VietQR.'))
        }
      } finally {
        if (!signal.aborted) {
          setCreating(false)
        }
      }
    }

    init()
    return () => controller.abort()
  }, [householdId, mode, unpaidLines])

  // Generate QR SVG safely whenever qrContent changes
  useEffect(() => {
    let active = true
    if (!intent?.qrContent) return undefined
    QRCode.toString(intent.qrContent, { type: 'svg', margin: 2, width: 220 })
      .then((svg) => {
        if (active) setQrSvg(svg)
      })
      .catch(() => {
        if (active) setError('Không thể dựng hình ảnh mã QR.')
      })
    return () => {
      active = false
    }
  }, [intent?.qrContent])

  // Poll payment intent status every 3s while PENDING
  useEffect(() => {
    if (!intent?.id || intent.status !== 'PENDING') return undefined
    let active = true
    const pollId = setInterval(() => {
      getPaymentIntentApi(intent.id)
        .then((latest) => {
          if (active) {
            setIntent(latest)
          }
        })
        .catch(() => {})
    }, POLL_INTERVAL_MS)
    return () => {
      active = false
      clearInterval(pollId)
    }
  }, [intent?.id, intent?.status])

  // Live countdown timer while PENDING
  useEffect(() => {
    if (intent?.status !== 'PENDING') return undefined
    const timer = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [intent?.status])

  // Notify parent once when payment succeeds
  useEffect(() => {
    if (intent?.status === 'SUCCEEDED' && !successNotifiedRef.current) {
      successNotifiedRef.current = true
      onSuccess?.(intent)
    }
  }, [intent, onSuccess])

  // Fetch settled receipt metadata automatically so post-payment view shows receipt/payment codes
  useEffect(() => {
    if (intent?.status !== 'SUCCEEDED' || !intent?.paymentId) return undefined
    let active = true
    getPaymentReceiptApi(intent.paymentId)
      .then((data) => {
        if (active && data && (data.id || data.receiptNo)) {
          setSettledReceipt(data)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [intent?.status, intent?.paymentId])

  const toggleLine = (lineId) => {
    setSelectedIds((prev) =>
      prev.includes(lineId) ? prev.filter((id) => id !== lineId) : [...prev, lineId]
    )
  }

  const handleGenerateInvoiceQr = async () => {
    if (selectedLineObjects.length === 0) {
      setError('Vui lòng chọn ít nhất một khoản phí để thanh toán.')
      return
    }
    setCreating(true)
    setError('')
    try {
      if (intent?.id && intent.status === 'PENDING') {
        await cancelPaymentIntentApi(intent.id, intent.version)
      }
      const items = selectedLineObjects.map((line) => ({
        invoiceLineId: line.invoiceLineId,
        amount: `${line.remainingCents / 100n}.${String(line.remainingCents % 100n).padStart(2, '0')}`,
      }))
      const created = await createPaymentIntentApi({
        householdId,
        providerCode: 'SEPAY',
        channel: 'QR',
        currency: 'VND',
        items,
      })
      setIntent(created)
    } catch (err) {
      setError(apiErrorMessage(err, 'Không thể tạo mã VietQR mới.'))
    } finally {
      setCreating(false)
    }
  }

  const handleGenerateContributionQr = async () => {
    const trimmed = String(contributionDong || '').trim()
    if (!/^\d+$/.test(trimmed) || BigInt(trimmed) <= 0n) {
      setError('Số tiền đóng góp phải là số nguyên đồng lớn hơn 0.')
      return
    }
    setCreating(true)
    setError('')
    try {
      let targetContributionId = contributionId
      if (!targetContributionId && campaign?.id) {
        const createdContrib = await createContributionApi(campaign.id, householdId)
        targetContributionId = createdContrib.id
        setContributionId(targetContributionId)
      }
      const created = await createPaymentIntentApi({
        householdId,
        providerCode: 'SEPAY',
        channel: 'QR',
        currency: 'VND',
        items: [{ contributionId: targetContributionId, amount: `${trimmed}.00` }],
      })
      setIntent(created)
    } catch (err) {
      setError(apiErrorMessage(err, 'Không thể tạo mã VietQR đóng góp.'))
    } finally {
      setCreating(false)
    }
  }

  const handleCancelIntent = async () => {
    if (!intent?.id || intent.status !== 'PENDING') return
    setSubmittingAction(true)
    setError('')
    try {
      const updated = await cancelPaymentIntentApi(intent.id, intent.version)
      setIntent(updated)
    } catch (err) {
      setError(apiErrorMessage(err, 'Không thể hủy mã QR.'))
    } finally {
      setSubmittingAction(false)
    }
  }

  const handleSimulateSuccess = async () => {
    if (!intent?.id || intent.status !== 'PENDING') return
    setSubmittingAction(true)
    setError('')
    try {
      const updated = await simulateSePayPaymentApi(intent.id)
      setIntent(updated)
    } catch (err) {
      setError(apiErrorMessage(err, 'Không thể giả lập webhook SePay.'))
    } finally {
      setSubmittingAction(false)
    }
  }

  const handleManualRefreshStatus = async () => {
    if (!intent?.id) return
    setSubmittingAction(true)
    setError('')
    try {
      const latest = await getPaymentIntentApi(intent.id)
      setIntent(latest)
    } catch (err) {
      setError(apiErrorMessage(err, 'Không thể kiểm tra trạng thái giao dịch.'))
    } finally {
      setSubmittingAction(false)
    }
  }

  const handleDownloadReceipt = async () => {
    if (!intent?.paymentId) return
    setDownloadingReceipt(true)
    setError('')
    try {
      const receipt = settledReceipt?.id ? settledReceipt : await getPaymentReceiptApi(intent.paymentId)
      if (!receipt?.id) {
        setError('Không tìm thấy biên lai để tải PDF.')
        return
      }
      if (!settledReceipt?.id) setSettledReceipt(receipt)
      const blob = await downloadReceiptPdfApi(receipt.id)
      saveBlobAs(blob, `bien-lai-${receipt.receiptNo || intent.merchantOrderId}.pdf`)
    } catch (err) {
      setError(apiErrorMessage(err, 'Không thể tải biên lai PDF.'))
    } finally {
      setDownloadingReceipt(false)
    }
  }

  const handleOpenReceiptPreview = async () => {
    if (!intent?.paymentId) return
    if (settledReceipt?.id) {
      setShowReceiptPreview(true)
      return
    }
    setLoadingReceiptPreview(true)
    setError('')
    try {
      const receipt = await getPaymentReceiptApi(intent.paymentId)
      if (receipt && (receipt.id || receipt.receiptNo)) {
        setSettledReceipt(receipt)
        setShowReceiptPreview(true)
      } else {
        setError('Chưa có dữ liệu biên lai cho giao dịch này.')
      }
    } catch (err) {
      setError(apiErrorMessage(err, 'Không thể tải thông tin biên lai.'))
    } finally {
      setLoadingReceiptPreview(false)
    }
  }

  const copyValue = async (field, value) => {
    if (!value) return
    try {
      await navigator.clipboard?.writeText(value)
      setCopiedField(field)
      setTimeout(() => setCopiedField((cur) => (cur === field ? '' : cur)), 2000)
    } catch {
      // Clipboard API may be unavailable in non-HTTPS test environments.
    }
  }

  const transferContent = useMemo(() => {
    if (!intent) return ''
    return extractEmvTransferContent(intent.qrContent) || `BM ${intent.merchantOrderId}`
  }, [intent])

  const expiresAtMs = intent?.expiresAt ? Date.parse(intent.expiresAt) : 0
  const remainingMs = expiresAtMs ? Math.max(0, expiresAtMs - nowMs) : 0
  const isTerminalFailure = intent && ['EXPIRED', 'CANCELLED', 'FAILED'].includes(intent.status)

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-6 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vietqr-modal-title"
    >
      <div className="relative flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-solid border-slate-200 bg-white shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-0 border-b border-solid border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-lg bg-indigo-50 text-indigo-700">
              <QrCodeIcon size={20} />
            </span>
            <div>
              <h3 id="vietqr-modal-title" className="m-0 text-base font-bold text-slate-900">
                {title || 'Thanh toán qua VietQR'}
              </h3>
              <p className="m-0 text-xs text-slate-500">
                Chuyển khoản nhanh 24/7 tự động xác nhận qua SePay
              </p>
            </div>
          </div>
          <button
            type="button"
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            onClick={onClose}
            aria-label="Đóng cửa sổ VietQR"
          >
            <XIcon size={20} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain p-6">
          {error && (
            <div className="alert alert-error flex items-center gap-2" role="alert">
              <AlertTriangleIcon size={16} className="shrink-0" />
              <span className="text-xs">{error}</span>
            </div>
          )}

          {mode === 'contribution' && !intent && (
            <div className="space-y-4">
              <div className="rounded-xl border border-solid border-slate-200 bg-slate-50 p-4">
                <p className="m-0 text-sm font-bold text-slate-900">{campaign?.name}</p>
                {campaign?.purpose && <p className="m-0 mt-1 text-xs text-slate-600">{campaign.purpose}</p>}
              </div>

              <div>
                <label htmlFor="vietqr-contribution-amount" className="mb-1.5 block text-sm font-semibold text-slate-700">
                  Số tiền đóng góp (VND)
                </label>
                <input
                  id="vietqr-contribution-amount"
                  type="number"
                  min={1000}
                  step={1000}
                  className="form-control w-full"
                  value={contributionDong}
                  onChange={(e) => setContributionDong(e.target.value)}
                />
                <div className="mt-2 flex flex-wrap gap-2">
                  {QUICK_AMOUNTS.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => setContributionDong(String(amt))}
                    >
                      {amt.toLocaleString('vi-VN')} ₫
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" className="btn btn-outline" onClick={onClose}>
                  Đóng
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={creating}
                  onClick={handleGenerateContributionQr}
                >
                  <QrCodeIcon size={16} />
                  {creating ? 'Đang tạo mã QR…' : 'Tạo mã VietQR'}
                </button>
              </div>
            </div>
          )}

          {creating && (
            <div className="flex flex-col items-center justify-center py-8 text-center" role="status">
              <div className="loading-spinner-ring mb-3" />
              <p className="m-0 text-sm font-semibold text-slate-700">Đang tạo mã VietQR chuẩn EMVCo…</p>
            </div>
          )}

          {!creating && intent?.status === 'SUCCEEDED' && (
            <div className="space-y-5 py-2 text-center" role="status">
              <div className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-100 text-emerald-700">
                <CheckCircleIcon size={32} />
              </div>
              <div>
                <h4 className="m-0 text-xl font-extrabold text-emerald-800">Thanh toán thành công!</h4>
                <p className="m-0 mt-1 text-sm text-slate-600">
                  Hệ thống đã ghi nhận khoản thanh toán và cập nhật công nợ cho căn hộ của bạn.
                </p>
              </div>
              <div className="divide-y divide-emerald-100 rounded-xl border border-solid border-emerald-200 bg-emerald-50/70 px-4 py-1 text-left text-sm">
                <div className="flex items-start justify-between gap-4 py-2">
                  <span className="shrink-0 text-slate-600">Số tiền đã thanh toán</span>
                  <strong className="min-w-0 text-right font-extrabold text-emerald-800 tabular-nums">
                    {formatMoney(toCents(intent.expectedAmount))}
                  </strong>
                </div>
                <div className="flex items-start justify-between gap-4 py-2">
                  <span className="shrink-0 text-slate-600">Mã đơn thanh toán</span>
                  <strong className="min-w-0 break-all text-right font-mono text-slate-900">
                    {intent.merchantOrderId}
                  </strong>
                </div>
                {(settledReceipt?.receiptNo || settledReceipt?.snapshot?.receiptNo) && (
                  <div className="flex items-start justify-between gap-4 py-2">
                    <span className="shrink-0 text-slate-600">Số biên lai</span>
                    <strong className="min-w-0 break-all text-right font-mono text-slate-900">
                      {settledReceipt.receiptNo || settledReceipt.snapshot?.receiptNo}
                    </strong>
                  </div>
                )}
                {settledReceipt?.snapshot?.paymentNo && (
                  <div className="flex items-start justify-between gap-4 py-2">
                    <span className="shrink-0 text-slate-600">Số phiếu thu</span>
                    <strong className="min-w-0 break-all text-right font-mono text-slate-900">
                      {settledReceipt.snapshot.paymentNo}
                    </strong>
                  </div>
                )}
                <div className="flex items-start justify-between gap-4 py-2">
                  <span className="shrink-0 text-slate-600">Kênh thanh toán</span>
                  <strong className="min-w-0 text-right text-slate-900">VietQR (SePay)</strong>
                </div>
              </div>
              <div className="flex flex-wrap justify-center gap-3">
                {intent.paymentId && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={loadingReceiptPreview}
                    onClick={handleOpenReceiptPreview}
                  >
                    <FileTextIcon size={16} />
                    {loadingReceiptPreview ? 'Đang mở biên lai…' : 'Xem biên lai'}
                  </button>
                )}
                {intent.paymentId && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={downloadingReceipt}
                    onClick={handleDownloadReceipt}
                  >
                    <DownloadIcon size={16} />
                    {downloadingReceipt ? 'Đang tải biên lai…' : 'Tải biên lai PDF'}
                  </button>
                )}
                <button type="button" className="btn btn-primary" onClick={onClose}>
                  Hoàn tất
                </button>
              </div>
            </div>
          )}

          {!creating && isTerminalFailure && (
            <div className="space-y-4 py-4 text-center">
              <div className="rounded-xl border border-solid border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                {intent.status === 'EXPIRED' && 'Mã QR đã hết hiệu lực sau 15 phút.'}
                {intent.status === 'CANCELLED' && 'Mã QR đã được hủy và giải phóng giữ chỗ.'}
                {intent.status === 'FAILED' && 'Giao dịch thanh toán không thành công.'}
              </div>
              <div className="flex justify-center gap-3">
                <button type="button" className="btn btn-outline" onClick={onClose}>
                  Đóng
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={mode === 'invoice' ? handleGenerateInvoiceQr : () => setIntent(null)}
                >
                  <RefreshIcon size={16} />
                  Tạo mã QR mới
                </button>
              </div>
            </div>
          )}

          {!creating && intent?.status === 'PENDING' && (
            <div className="space-y-4">
              {mode === 'invoice' && unpaidLines.length > 1 && (
                <div className="rounded-xl border border-solid border-slate-200 bg-slate-50/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      Đang chọn {selectedLineObjects.length}/{unpaidLines.length} khoản phí · Tổng{' '}
                      <strong className="text-slate-900">{formatMoney(selectedTotalCents)}</strong>
                    </span>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => setShowLinePicker((v) => !v)}
                    >
                      {showLinePicker ? 'Thu gọn' : 'Tùy chỉnh khoản nộp'}
                    </button>
                  </div>
                  {showLinePicker && (
                    <div className="mt-3 space-y-2 border-0 border-t border-solid border-slate-200 pt-2.5">
                      {unpaidLines.map((line) => {
                        const checked = selectedIds.includes(line.invoiceLineId)
                        return (
                          <label
                            key={line.invoiceLineId}
                            className="flex cursor-pointer items-center justify-between gap-2 text-xs text-slate-700"
                          >
                            <span className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleLine(line.invoiceLineId)}
                              />
                              <span>{line.description}</span>
                            </span>
                            <strong className="tabular-nums">{formatMoney(line.remainingCents)}</strong>
                          </label>
                        )
                      })}
                      {!intentMatchesCurrentSelection && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm mt-2 w-full"
                          disabled={selectedLineObjects.length === 0}
                          onClick={handleGenerateInvoiceQr}
                        >
                          Cập nhật mã QR theo lựa chọn mới ({formatMoney(selectedTotalCents)})
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="grid gap-5 md:grid-cols-[230px_1fr] md:items-center">
                <div className="flex flex-col items-center rounded-xl border border-solid border-slate-200 bg-white p-3 shadow-xs">
                  {qrSvg ? (
                    <img
                      src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg)}`}
                      alt="Mã VietQR thanh toán"
                      className="h-52 w-52 object-contain"
                    />
                  ) : (
                    <div className="grid h-52 w-52 place-items-center text-xs text-slate-400">
                      Đang hiển thị QR…
                    </div>
                  )}
                  <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                    <ClockIcon size={13} />
                    Hết hạn sau {formatCountdown(remainingMs)}
                  </span>
                </div>

                <div className="space-y-2.5 text-sm">
                  <div className="rounded-lg bg-slate-50 px-3 py-2">
                    <span className="block text-xs text-slate-500">Ngân hàng thụ hưởng</span>
                    <strong className="text-slate-900">{config?.bankName || 'Ngân hàng thụ hưởng'}</strong>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                    <div>
                      <span className="block text-xs text-slate-500">Số tài khoản</span>
                      <strong className="font-mono text-slate-900">{config?.accountNo || '—'}</strong>
                    </div>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => copyValue('accountNo', config?.accountNo)}
                    >
                      <CopyIcon size={14} />
                      {copiedField === 'accountNo' ? 'Đã chép' : 'Chép'}
                    </button>
                  </div>
                  <div className="rounded-lg bg-slate-50 px-3 py-2">
                    <span className="block text-xs text-slate-500">Chủ tài khoản</span>
                    <strong className="text-slate-900">{config?.accountName || '—'}</strong>
                  </div>
                  <div className="rounded-lg bg-indigo-50 px-3 py-2">
                    <span className="block text-xs text-indigo-700">Số tiền chính xác</span>
                    <strong className="text-lg font-extrabold text-indigo-900 tabular-nums">
                      {formatMoney(toCents(intent.expectedAmount))}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-solid border-amber-200 bg-amber-50/70 px-3 py-2">
                    <div className="min-w-0 pr-2">
                      <span className="block text-xs text-amber-800">Nội dung chuyển khoản (giữ nguyên)</span>
                      <strong className="block truncate font-mono text-slate-900">{transferContent}</strong>
                    </div>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm shrink-0"
                      onClick={() => copyValue('content', transferContent)}
                    >
                      <CopyIcon size={14} />
                      {copiedField === 'content' ? 'Đã chép' : 'Chép'}
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-solid border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                <span>Đang tự động kiểm tra giao dịch mỗi 3 giây…</span>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={submittingAction}
                  onClick={handleManualRefreshStatus}
                >
                  <RefreshIcon size={14} />
                  Kiểm tra ngay
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={submittingAction}
                    onClick={handleCancelIntent}
                  >
                    Hủy mã QR
                  </button>
                  {config?.simulationEnabled === true && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={submittingAction}
                      onClick={handleSimulateSuccess}
                    >
                      Giả lập đã chuyển khoản (Dev)
                    </button>
                  )}
                </div>
                <button type="button" className="btn btn-outline" onClick={onClose}>
                  Đóng
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {showReceiptPreview && settledReceipt && (
        <ReceiptModal
          isOpen
          justRecorded
          receipt={settledReceipt}
          onClose={() => setShowReceiptPreview(false)}
        />
      )}
    </div>
  )
}
