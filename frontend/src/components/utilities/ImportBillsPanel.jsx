import { useId, useRef, useState } from 'react'
import { importUtilityBillsApi } from '../../api/utilities'
import { apiErrorMessage } from '../../api/errors'
import { formatMoney, generateIdempotencyKey, periodMonthLabel, toCents } from '../../utils/billingUtils'
import { saveBlobAs } from '../../utils/paymentUtils'
import {
  applyServerErrors,
  billTemplateCsv,
  buildImportPreview,
  errorReportCsv,
  importPayload,
  MAX_IMPORT_ROWS,
  readBillFile,
  summarizePreview,
} from '../../utils/utilityUtils'
import StatusBadge from '../StatusBadge'
import Pagination from '../Pagination'
import { DownloadIcon, FileTextIcon } from '../Icons'

const PAGE_SIZE = 20
const RESULT = {
  ok: { label: 'Sẵn sàng nhập', tone: 'success' },
  duplicate: { label: 'Đã nhập trước đó, bỏ qua', tone: 'neutral' },
  error: { label: 'Lỗi', tone: 'error' },
}

/** Provider files are usually UTF-8; a CSV saved by Excel on Windows is Windows-1258. */
async function readText(file) {
  const bytes = await file.arrayBuffer()
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1258').decode(bytes)
  }
}

const csvBlob = (text) => new Blob([text], { type: 'text/csv;charset=utf-8' })

/**
 * Upload of a provider's bill file (CSV: ma_khach_hang, so_hoa_don, so_tien). Every row is checked
 * here first and shown with its result; nothing is sent while a row has an error, and the server
 * imports the whole file or nothing.
 */
export default function ImportBillsPanel({ provider, providers = [], period, subscriptions, existingBills, placeOf, disabled, onImported }) {
  const inputId = useId()
  const inputRef = useRef(null)
  const [file, setFile] = useState(null) // { name, preview, key }
  const [fileError, setFileError] = useState('')
  const [error, setError] = useState('')
  const [onlyErrors, setOnlyErrors] = useState(false)
  const [page, setPage] = useState(0)
  const [saving, setSaving] = useState(false)

  const reset = () => {
    setFile(null)
    setFileError('')
    setError('')
    setPage(0)
    if (inputRef.current) inputRef.current.value = ''
  }

  const choose = async (event) => {
    const chosen = event.target.files?.[0]
    if (!chosen) return
    setError('')
    setPage(0)
    if (!/\.csv$/i.test(chosen.name)) {
      setFile(null)
      setFileError('Chỉ nhận file .csv. Trong Excel, chọn Lưu thành → CSV UTF-8.')
      return
    }
    const read = readBillFile(await readText(chosen))
    if (read.error) {
      setFile(null)
      setFileError(read.error)
      return
    }
    setFileError('')
    const preview = buildImportPreview(read.rows, { subscriptions, providerId: provider.id, period, existingBills, placeOf, providers })
    setFile({ name: chosen.name, preview, key: generateIdempotencyKey() })
    setOnlyErrors(preview.some((row) => row.status === 'error'))
  }

  const submit = async () => {
    if (!file || saving) return
    setSaving(true)
    setError('')
    try {
      const result = await importUtilityBillsApi(importPayload(file.preview, period.id), { idempotencyKey: file.key })
      reset()
      onImported(result)
    } catch (err) {
      const details = err.response?.data?.details ?? []
      if (details.length > 0) {
        // The rows are fixed in the file and uploaded again, so this upload is over: a new key next time.
        setFile((current) => ({ ...current, preview: applyServerErrors(current.preview, details), key: generateIdempotencyKey() }))
        setOnlyErrors(true)
        setPage(0)
      }
      setError(apiErrorMessage(err, 'Không nhập được hóa đơn. Chưa hóa đơn nào được lưu.'))
    } finally {
      setSaving(false)
    }
  }

  const summary = file ? summarizePreview(file.preview) : null
  const rows = file ? file.preview.filter((row) => !onlyErrors || row.status === 'error') : []
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages - 1)
  const pageRows = rows.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)
  const fileStem = `hoa-don-${provider.code.toLowerCase()}-${period.startDate.slice(0, 7)}`

  return (
    <section className="table-card" aria-labelledby={`${inputId}-title`}>
      <h2 id={`${inputId}-title`} className="section-title">Nhập hóa đơn {provider.name} · {periodMonthLabel(period).toLowerCase()}</h2>
      <div className="grid gap-4 px-6 pb-5">
        <p className="m-0 text-sm text-slate-600">
          File CSV gồm ba cột <code>ma_khach_hang</code>, <code>so_hoa_don</code>, <code>so_tien</code>, tối đa {MAX_IMPORT_ROWS} dòng.
          Mã khách hàng phải được gắn với căn hộ ở thẻ “Mã khách hàng”. Hệ thống kiểm tra từng dòng trước khi nhập; file có dòng lỗi sẽ không được nhập dòng nào.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor={inputId} className={`btn btn-primary min-h-11 mb-0! ${disabled || saving ? 'pointer-events-none opacity-60' : 'cursor-pointer'}`}>
            <FileTextIcon size={16} />
            <span>{file ? 'Chọn file khác' : 'Chọn file hóa đơn'}</span>
          </label>
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={choose}
            disabled={disabled || saving}
            aria-describedby={fileError ? `${inputId}-error` : undefined}
          />
          <button type="button" className="btn btn-secondary min-h-11" onClick={() => saveBlobAs(csvBlob(billTemplateCsv()), 'mau-hoa-don-thu-ho.csv')}>
            <DownloadIcon size={16} />
            <span>Tải file mẫu</span>
          </button>
          {file && <span className="text-sm text-slate-600">Đang xem: <strong className="text-slate-900">{file.name}</strong></span>}
        </div>

        {fileError && <p id={`${inputId}-error`} className="alert alert-error m-0" role="alert"><span>{fileError}</span></p>}

        {file && (
          <>
            <div className="flex flex-wrap items-center gap-2" aria-live="polite">
              <StatusBadge tone="info">{summary.total} dòng</StatusBadge>
              <StatusBadge tone="success">{summary.ready} sẵn sàng nhập · {formatMoney(summary.amount)}</StatusBadge>
              {summary.duplicates > 0 && <StatusBadge tone="neutral">{summary.duplicates} đã nhập trước đó</StatusBadge>}
              {summary.errors > 0 && <StatusBadge tone="error">{summary.errors} dòng lỗi</StatusBadge>}
            </div>

            {error && <p className="alert alert-error m-0" role="alert"><span>{error}</span></p>}
            {summary.errors > 0 && !error && (
              <p className="m-0 rounded-xl border border-solid border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900" role="status">
                <span>Sửa {summary.errors} dòng lỗi trong file rồi chọn lại file. Chưa hóa đơn nào được nhập.</span>
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="mb-0! flex! cursor-pointer items-center gap-2 font-normal!">
                <input type="checkbox" checked={onlyErrors} onChange={(event) => { setOnlyErrors(event.target.checked); setPage(0) }} disabled={summary.errors === 0} />
                Chỉ xem dòng lỗi
              </label>
              {summary.errors > 0 && (
                <button type="button" className="btn btn-secondary btn-sm min-h-11" onClick={() => saveBlobAs(csvBlob(errorReportCsv(file.preview)), `${fileStem}-loi.csv`)}>
                  <DownloadIcon size={14} />
                  <span>Tải danh sách lỗi</span>
                </button>
              )}
            </div>

            <div tabIndex={0} role="region" aria-label="Kết quả kiểm tra file" className="table-wrapper rounded-xl border border-solid border-slate-200">
              <table className="modern-table">
                <thead>
                  <tr>
                    <th scope="col">Dòng</th>
                    <th scope="col">Mã khách hàng</th>
                    <th scope="col">Căn hộ · Hộ</th>
                    <th scope="col">Số hóa đơn</th>
                    <th scope="col" className="text-right!">Số tiền</th>
                    <th scope="col">Kết quả</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((row) => (
                    <tr key={row.line}>
                      <th scope="row" className="row-header-th normal-case! tracking-normal! text-sm! font-semibold! text-slate-900!">{row.line}</th>
                      <td data-label="Mã khách hàng" className="font-mono text-[13px]">{row.customerCode || '—'}</td>
                      <td data-label="Căn hộ · Hộ">{row.place || '—'}</td>
                      <td data-label="Số hóa đơn" className="font-mono text-[13px]">{row.billNo || '—'}</td>
                      <td data-label="Số tiền" className="text-right! whitespace-nowrap">{row.amount ? formatMoney(toCents(row.amount)) : row.amountText || '—'}</td>
                      <td data-label="Kết quả">
                        <StatusBadge tone={RESULT[row.status].tone}>{RESULT[row.status].label}</StatusBadge>
                        {row.errors.length > 0 && (
                          <ul className="mt-1 mb-0 pl-4 text-xs text-red-700">
                            {row.errors.map((message) => <li key={message}>{message}</li>)}
                          </ul>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination page={currentPage} totalPages={totalPages} totalElements={rows.length} unit="dòng" onPageChange={setPage} />
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn btn-outline min-h-11" onClick={reset} disabled={saving}>Bỏ file này</button>
              <button type="button" className="btn btn-primary min-h-11" onClick={submit} disabled={saving || summary.errors > 0 || summary.ready === 0}>
                {saving ? 'Đang nhập…' : summary.ready === 0 && summary.errors === 0 ? 'Không có hóa đơn mới' : `Nhập ${summary.ready} hóa đơn`}
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  )
}
