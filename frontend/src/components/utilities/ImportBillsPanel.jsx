import { useId, useMemo, useRef, useState } from 'react'
import { createSubscriptionApi, importUtilityBillsApi } from '../../api/utilities'
import { apiErrorMessage } from '../../api/errors'
import { formatMoney, generateIdempotencyKey, periodMonthLabel, toCents } from '../../utils/billingUtils'
import { saveBlobAs } from '../../utils/paymentUtils'
import {
  applyServerErrors,
  billTemplateCsv,
  buildImportPreview,
  customerKey,
  errorReportCsv,
  importPayload,
  linksToCreate,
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
  pick: { label: 'Chọn căn', tone: 'warning' },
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
export default function ImportBillsPanel({ provider, providers = [], period, context, existingBills, disabled, onImported }) {
  const inputId = useId()
  const inputRef = useRef(null)
  const [file, setFile] = useState(null) // { name, rows, key, choices, details }
  const [fileError, setFileError] = useState('')
  const [error, setError] = useState('')
  const [onlyErrors, setOnlyErrors] = useState(null) // null: on while some row needs attention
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
    setFile({ name: chosen.name, rows: read.rows, key: generateIdempotencyKey(), choices: new Map(), details: [] })
    setOnlyErrors(null)
  }

  const preview = useMemo(() => {
    if (!file) return []
    const built = buildImportPreview(file.rows, {
      subscriptions: context.subscriptions, providerId: provider.id, period, existingBills, placeOf: context.placeOf, providers,
      occupancies: context.occupancies, choices: file.choices, placeOfOccupancy: context.placeOfOccupancy, apartmentCode: context.apartmentCode,
    })
    return file.details.length > 0 ? applyServerErrors(built, file.details) : built
  }, [file, context, provider.id, period, existingBills, providers])

  // Apartments lived in on the snapshot date, for a code seen for the first time.
  const homes = useMemo(() => context.occupancies
    .filter((row) => row.validFrom <= period.snapshotDate && (!row.validTo || row.validTo > period.snapshotDate))
    .map((row) => ({ id: row.id, label: context.placeOfOccupancy(row.id) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'vi')), [context, period.snapshotDate])

  const pickHome = (code, occupancyId) => setFile((current) => {
    const choices = new Map(current.choices)
    if (occupancyId) choices.set(customerKey(code), occupancyId)
    else choices.delete(customerKey(code))
    return { ...current, choices, details: [] }
  })

  const submit = async () => {
    if (!file || saving) return
    setSaving(true)
    setError('')
    // New codes are saved first, so the bills can point at them; they stay even if the import fails.
    const linked = new Map()
    try {
      for (const link of linksToCreate(preview)) {
        const created = await createSubscriptionApi({ occupancyId: link.occupancyId, providerId: provider.id, customerCode: link.customerCode, validFrom: link.validFrom })
        linked.set(customerKey(link.customerCode), created.id)
      }
    } catch (err) {
      setError(apiErrorMessage(err, 'Không gắn được mã khách hàng. Chưa hóa đơn nào được lưu.'))
      setSaving(false)
      if (linked.size > 0) onImported(null)
      return
    }
    try {
      const result = await importUtilityBillsApi(importPayload(preview, period.id, linked), { idempotencyKey: file.key })
      reset()
      onImported(result)
    } catch (err) {
      const details = err.response?.data?.details ?? []
      if (details.length > 0) {
        // The rows are fixed in the file and uploaded again, so this upload is over: a new key next time.
        setFile((current) => ({ ...current, details, key: generateIdempotencyKey() }))
        setOnlyErrors(true)
        setPage(0)
      }
      setError(apiErrorMessage(err, 'Không nhập được hóa đơn. Chưa hóa đơn nào được lưu.'))
      if (linked.size > 0) onImported(null)
    } finally {
      setSaving(false)
    }
  }

  const summary = file ? summarizePreview(preview) : null
  const needsWork = (row) => row.status === 'error' || row.status === 'pick'
  const onlyProblems = onlyErrors ?? (summary ? summary.errors + summary.toPick > 0 : false)
  const rows = file ? preview.filter((row) => !onlyProblems || needsWork(row)) : []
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
              {summary.toPick > 0 && <StatusBadge tone="warning">{summary.toPick} mã mới cần chọn căn</StatusBadge>}
              {summary.errors > 0 && <StatusBadge tone="error">{summary.errors} dòng lỗi</StatusBadge>}
            </div>

            {error && <p className="alert alert-error m-0" role="alert"><span>{error}</span></p>}
            {summary.errors > 0 && !error && (
              <p className="m-0 rounded-xl border border-solid border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900" role="status">
                <span>Sửa {summary.errors} dòng lỗi rồi chọn lại file.</span>
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="mb-0! flex! cursor-pointer items-center gap-2 font-normal!">
                <input type="checkbox" checked={onlyProblems} onChange={(event) => { setOnlyErrors(event.target.checked); setPage(0) }} disabled={summary.errors + summary.toPick === 0} />
                Chỉ xem dòng cần xử lý
              </label>
              {summary.errors > 0 && (
                <button type="button" className="btn btn-secondary btn-sm min-h-11" onClick={() => saveBlobAs(csvBlob(errorReportCsv(preview)), `${fileStem}-loi.csv`)}>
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
                      <td data-label="Căn hộ · Hộ">
                        {row.status === 'pick' || (row.link && !row.link.moved && file.choices.has(customerKey(row.customerCode))) ? (
                          <select className="form-control min-h-11 w-full min-w-48" aria-label={`Căn của mã khách hàng ${row.customerCode}`}
                            value={file.choices.get(customerKey(row.customerCode)) ?? ''} onChange={(event) => pickHome(row.customerCode, event.target.value)} disabled={saving}>
                            <option value="">Chọn căn…</option>
                            {homes.map((home) => <option key={home.id} value={home.id}>{home.label}</option>)}
                          </select>
                        ) : (
                          <>
                            {row.place || '—'}
                            {row.link?.moved && <span className="block text-xs text-slate-500">Hộ mới ở căn này</span>}
                          </>
                        )}
                      </td>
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
              <button type="button" className="btn btn-primary min-h-11" onClick={submit} disabled={saving || summary.errors > 0 || summary.toPick > 0 || summary.ready === 0}>
                {saving ? 'Đang nhập…' : summary.ready === 0 && summary.errors === 0 ? 'Không có hóa đơn mới' : `Nhập ${summary.ready} hóa đơn`}
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  )
}
