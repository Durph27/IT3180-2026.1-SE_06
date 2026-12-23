import { useEffect, useState } from 'react'
import { apiErrorMessage } from '../../api/errors'
import { createReconciliationApi, getAllProvidersApi, getAllReconciliationsApi, getAllUtilityBillsApi, remitCollectedApi } from '../../api/utilities'
import { useModalDialog } from '../../hooks/useModalDialog'
import { useUtilityContext } from '../../hooks/useUtilityContext'
import { formatMoney, generateIdempotencyKey, toCents } from '../../utils/billingUtils'
import { downloadXlsx } from '../../utils/excelExport'
import { reconciliationSheets, summarizeReconciliation } from '../../utils/utilityUtils'
import { DownloadIcon, ZapIcon } from '../Icons'
import StatusBadge from '../StatusBadge'
import { SectionTitle, STEP_CARD } from './StepLayout'

function RemitDialog({ row, onClose, onDone }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [key] = useState(generateIdempotencyKey)
  const ref = useModalDialog(onClose, busy)
  const { summary } = row
  const confirm = async () => {
    setBusy(true)
    setError('')
    try {
      await remitCollectedApi(row.reconciliation.id, { idempotencyKey: key })
      onDone(`Đã ghi chuyển ${formatMoney(summary.unremitted)} cho ${row.provider.name}.`)
    } catch (err) {
      setError(apiErrorMessage(err, 'Không ghi được. Vui lòng thử lại.'))
      setBusy(false)
    }
  }
  return (
    <dialog ref={ref} className="native-modal-dialog account-edit-dialog" aria-labelledby="remit-title">
      <div className="modal-content">
        <div className="modal-header">
          <h2 id="remit-title">Đã chuyển tiền cho {row.provider.name}?</h2>
          <button type="button" className="modal-close" disabled={busy} onClick={onClose} aria-label="Đóng hộp thoại">&times;</button>
        </div>
        <div className="modal-body">
          {error && <p className="alert alert-error" role="alert">{error}</p>}
          <p className="m-0 text-2xl font-bold tabular-nums text-slate-900">{formatMoney(summary.unremitted)}</p>
          <p className="mt-1">
            {summary.unremitted > 0n ? 'Số cư dân đã nộp mà chưa chuyển.' : 'Cư dân chưa nộp thêm khoản nào để chuyển.'}
            {summary.uncollected > 0n && <> Cư dân còn nợ {formatMoney(summary.uncollected)}; khi nộp thêm, ghi tiếp ở đây.</>}
          </p>
          <div className="modal-actions">
            <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>Hủy</button>
            <button type="button" className="btn btn-primary" disabled={busy || summary.unremitted <= 0n} onClick={confirm}>{busy ? 'Đang ghi…' : 'Ghi đã chuyển'}</button>
          </div>
        </div>
      </div>
    </dialog>
  )
}

/**
 * Step 5 after sending: for each provider, what residents owe on its bills, how much they paid and
 * how much of that was passed on. One button records that the money collected so far was sent.
 */
export default function UtilityRemittance({ period, canWrite }) {
  const { context } = useUtilityContext()
  const [revision, setRevision] = useState(0)
  const [data, setData] = useState({ revision: -1, rows: [], error: '' })
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [remitting, setRemitting] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    Promise.all([getAllProvidersApi(signal), getAllReconciliationsApi({ periodId: period.id }, signal)])
      .then(async ([providers, reconciliations]) => {
        const rows = await Promise.all(providers.map(async (provider) => {
          const bills = await getAllUtilityBillsApi({ periodId: period.id, providerId: provider.id }, signal)
          const reconciliation = reconciliations.find((row) => row.providerId === provider.id) ?? null
          const billed = bills.reduce((sum, bill) => sum + toCents(bill.amount), 0n)
          return { provider, bills, billed, reconciliation, summary: reconciliation ? summarizeReconciliation(reconciliation.items) : null }
        }))
        if (!signal.aborted) setData({ revision, rows: rows.filter((row) => row.bills.length > 0), error: '' })
      })
      .catch((err) => {
        if (!signal.aborted) setData({ revision, rows: [], error: apiErrorMessage(err, 'Không tải được tiền thu hộ.') })
      })
    return () => controller.abort()
  }, [period.id, revision])

  if (data.revision < 0 || (data.rows.length === 0 && !data.error)) return null

  // The figures come from the provider's settlement record, made on first use (it changes nothing).
  const open = async (row) => {
    setError('')
    if (row.reconciliation) return setRemitting(row)
    setBusy(row.provider.id)
    try {
      const reconciliation = await createReconciliationApi({ providerId: row.provider.id, periodId: period.id })
      setRemitting({ ...row, reconciliation, summary: summarizeReconciliation(reconciliation.items) })
      setRevision((value) => value + 1)
    } catch (err) {
      setError(apiErrorMessage(err, 'Không mở được đối soát. Vui lòng thử lại.'))
    } finally {
      setBusy('')
    }
  }

  const exportRow = (row) => {
    const bills = new Map(row.bills.map((bill) => [bill.id, bill]))
    const lines = row.reconciliation.items.map((item) => {
      const bill = bills.get(item.utilityBillId)
      const subscription = context?.subscriptionById.get(bill?.subscriptionId)
      return { ...item, billNo: bill?.providerBillNo ?? '', customerCode: subscription?.customerCode ?? '', place: context?.placeOf(subscription) ?? '' }
    }).sort((a, b) => a.place.localeCompare(b.place, 'vi'))
    downloadXlsx(`thu-ho-${row.provider.code.toLowerCase()}-${period.startDate.slice(0, 7)}`, reconciliationSheets(lines))
  }

  return (
    <section className={STEP_CARD} aria-labelledby="remittance-title">
      <SectionTitle id="remittance-title" icon={ZapIcon} title="Tiền điện nước thu hộ" />
      {notice && <p className="alert alert-success m-0" role="status">{notice}</p>}
      {(error || data.error) && <p className="alert alert-error m-0" role="alert">{error || data.error}</p>}
      <div className="table-wrapper">
        <table className="modern-table">
          <thead>
            <tr>
              <th scope="col">Nhà cung cấp</th>
              <th scope="col" className="text-right!">Phải thu</th>
              <th scope="col" className="text-right!">Cư dân đã nộp</th>
              <th scope="col" className="text-right!">Đã chuyển</th>
              <th scope="col"><span className="sr-only">Thao tác</span></th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row) => {
              const { summary } = row
              const settled = row.reconciliation?.status === 'CONFIRMED'
              return (
                <tr key={row.provider.id}>
                  <th scope="row" className="row-header-th normal-case! tracking-normal! text-sm! font-semibold! text-slate-900!">{row.provider.name}</th>
                  <td data-label="Phải thu" className="text-right! tabular-nums">{formatMoney(row.billed)}</td>
                  <td data-label="Cư dân đã nộp" className="text-right! tabular-nums">{summary ? formatMoney(summary.collected) : '—'}</td>
                  <td data-label="Đã chuyển" className="text-right! tabular-nums">{summary ? formatMoney(summary.remitted) : '—'}</td>
                  <td data-label="Thao tác" className="text-right!">
                    <div className="flex flex-wrap justify-end gap-2">
                      {settled ? <StatusBadge tone="success">Đã chốt</StatusBadge>
                        : summary && summary.unremitted <= 0n && summary.collected > 0n ? <StatusBadge tone="success">Đã chuyển đủ</StatusBadge>
                          : canWrite && (
                            <button type="button" className="btn btn-primary btn-sm min-h-11" onClick={() => open(row)} disabled={Boolean(busy)}>
                              {busy === row.provider.id ? 'Đang mở…' : 'Ghi đã chuyển tiền'}
                            </button>
                          )}
                      {row.reconciliation && (
                        <button type="button" className="btn btn-outline btn-sm min-h-11" onClick={() => exportRow(row)} aria-label={`Xuất Excel ${row.provider.name}`}>
                          <DownloadIcon size={14} />
                          <span>Excel</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {remitting && (
        <RemitDialog row={remitting} onClose={() => setRemitting(null)}
          onDone={(message) => { setRemitting(null); setNotice(message); setRevision((value) => value + 1) }} />
      )}
    </section>
  )
}
