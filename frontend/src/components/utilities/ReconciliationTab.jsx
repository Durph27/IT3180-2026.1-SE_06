import { useEffect, useMemo, useState } from 'react'
import {
  confirmReconciliationApi,
  createReconciliationApi,
  getAllReconciliationsApi,
  getAllUtilityBillsApi,
  updateReconciliationItemApi,
} from '../../api/utilities'
import { apiErrorMessage } from '../../api/errors'
import { formatMoney, generateIdempotencyKey, periodMonthLabel, toCents } from '../../utils/billingUtils'
import { downloadXlsx } from '../../utils/excelExport'
import { ITEM_STATUS, itemStatus, parseBillAmount, reconciliationSheets, summarizeReconciliation } from '../../utils/utilityUtils'
import StatCard from '../StatCard'
import StatusBadge from '../StatusBadge'
import ConfirmReconciliationDialog from './ConfirmReconciliationDialog'
import { AlertTriangleIcon, CheckCircleIcon, DownloadIcon, WalletIcon } from '../Icons'

const STATUS_FILTERS = [
  { value: '', label: 'Tất cả hóa đơn' },
  { value: 'UNREMITTED', label: ITEM_STATUS.UNREMITTED.label },
  { value: 'UNCOLLECTED', label: ITEM_STATUS.UNCOLLECTED.label },
  { value: 'MATCHED', label: ITEM_STATUS.MATCHED.label },
]
const money = (value) => formatMoney(toCents(value))
const plain = (value) => String(toCents(value) / 100n)

/**
 * Settlement with one provider for one billing period (UC-46): what was billed, what households
 * paid, what was passed on. While a draft, "đã thu" follows payments; confirming freezes it.
 */
export default function ReconciliationTab({ provider, period, context, canWrite, canConfirm }) {
  const [revision, setRevision] = useState(0)
  const [data, setData] = useState({ revision: -1, reconciliation: null, billCount: 0, bills: new Map(), error: '' })
  const [drafts, setDrafts] = useState({}) // itemId → { remitted, note, error }
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState('') // '' | 'create' | 'bulk' | itemId
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirming, setConfirming] = useState(false)
  const loading = Boolean(period) && data.revision !== revision

  useEffect(() => {
    if (!period) return undefined
    const controller = new AbortController()
    const { signal } = controller
    Promise.all([
      getAllReconciliationsApi({ providerId: provider.id, periodId: period.id }, signal),
      getAllUtilityBillsApi({ providerId: provider.id, periodId: period.id }, signal),
    ])
      .then(([reconciliations, bills]) => {
        if (signal.aborted) return
        setData({ revision, reconciliation: reconciliations[0] ?? null, billCount: bills.length, bills: new Map(bills.map((bill) => [bill.id, bill])), error: '' })
        setDrafts({})
      })
      .catch((err) => {
        if (!signal.aborted) setData({ revision, reconciliation: null, billCount: 0, bills: new Map(), error: apiErrorMessage(err, 'Không tải được đối soát.') })
      })
    return () => controller.abort()
  }, [period, provider.id, revision])

  const reconciliation = data.reconciliation
  const editable = reconciliation?.status === 'DRAFT' && canWrite
  const rows = useMemo(() => (reconciliation?.items ?? []).map((item) => {
    const bill = data.bills.get(item.utilityBillId)
    const subscription = context.subscriptionById.get(bill?.subscriptionId)
    return { ...item, billNo: bill?.providerBillNo ?? '—', customerCode: subscription?.customerCode ?? '—', place: context.placeOf(subscription) }
  }).sort((a, b) => a.place.localeCompare(b.place, 'vi') || a.billNo.localeCompare(b.billNo, 'vi')), [reconciliation, data.bills, context])
  const summary = useMemo(() => summarizeReconciliation(rows), [rows])
  const shown = filter ? rows.filter((row) => itemStatus(row) === filter) : rows

  const replaceItem = (saved) => setData((current) => ({
    ...current,
    reconciliation: { ...current.reconciliation, items: current.reconciliation.items.map((item) => (item.id === saved.id ? saved : item)) },
  }))

  const start = async () => {
    setBusy('create')
    setError('')
    try {
      const created = await createReconciliationApi({ providerId: provider.id, periodId: period.id })
      setData((current) => ({ ...current, reconciliation: created }))
      setNotice('Đã lập bảng đối soát. Nhập số tiền đã chuyển cho nhà cung cấp ở từng hóa đơn, rồi chốt.')
    } catch (err) {
      setError(apiErrorMessage(err, 'Không lập được bảng đối soát.'))
    } finally {
      setBusy('')
    }
  }

  const draftOf = (row) => drafts[row.id] ?? { remitted: plain(row.remittedAmount), note: row.note ?? '', error: '' }
  const edit = (row, field, value) => setDrafts((current) => ({ ...current, [row.id]: { ...draftOf(row), [field]: value, error: '' } }))
  const changed = (row) => {
    const draft = drafts[row.id]
    return Boolean(draft) && (draft.remitted !== plain(row.remittedAmount) || draft.note.trim() !== (row.note ?? ''))
  }

  const save = async (row) => {
    const draft = draftOf(row)
    const remitted = parseBillAmount(draft.remitted)
    const problem = !remitted ? 'Nhập số đồng nguyên, ví dụ 452300.'
      : toCents(remitted) > toCents(row.collectedAmount) ? `Không vượt số đã thu (${money(row.collectedAmount)}).` : ''
    if (problem) {
      setDrafts((current) => ({ ...current, [row.id]: { ...draft, error: problem } }))
      return
    }
    setBusy(row.id)
    setError('')
    setNotice('')
    try {
      replaceItem(await updateReconciliationItemApi(reconciliation.id, row.id, { remittedAmount: remitted, note: draft.note.trim() || null }))
      setDrafts((current) => { const next = { ...current }; delete next[row.id]; return next })
    } catch (err) {
      setDrafts((current) => ({ ...current, [row.id]: { ...draft, error: apiErrorMessage(err, 'Không lưu được.') } }))
    } finally {
      setBusy('')
    }
  }

  // "Đã chuyển" = "đã thu" for every bill still short, the usual case when the whole sum is wired at once.
  const remitAll = async () => {
    setBusy('bulk')
    setError('')
    setNotice('')
    let count = 0
    try {
      for (const row of rows) {
        if (toCents(row.remittedAmount) >= toCents(row.collectedAmount)) continue
        replaceItem(await updateReconciliationItemApi(reconciliation.id, row.id, { remittedAmount: row.collectedAmount, note: row.note ?? null }))
        count += 1
      }
      setDrafts({})
      setNotice(`Đã ghi chuyển đủ số đã thu cho ${count} hóa đơn.`)
    } catch (err) {
      setError(apiErrorMessage(err, 'Không ghi được số đã chuyển.'))
      setRevision((value) => value + 1)
    } finally {
      setBusy('')
    }
  }

  const exportSheet = () => downloadXlsx(`doi-soat-${provider.code.toLowerCase()}-${period.startDate.slice(0, 7)}`, reconciliationSheets(rows))

  if (!period) {
    return (
      <div className="table-card">
        <div className="empty-state-box">
          <p className="font-semibold text-slate-900">Chưa có đợt thu nào đã gửi cư dân</p>
          <p>Đối soát với nhà cung cấp làm sau khi phiếu báo phí của tháng đã được gửi cho cư dân.</p>
        </div>
      </div>
    )
  }
  if (loading) return <div className="table-card"><div className="table-loading-box"><div className="loading-spinner-ring" /><p>Đang tải đối soát…</p></div></div>
  if (data.error) {
    return (
      <div className="table-card">
        <div className="empty-state-box" role="alert">
          <AlertTriangleIcon size={32} className="text-red-600" />
          <p>{data.error}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRevision((value) => value + 1)}>Thử lại</button>
        </div>
      </div>
    )
  }

  const month = periodMonthLabel(period).toLowerCase()
  if (!reconciliation) {
    return (
      <div className="table-card">
        <div className="empty-state-box">
          <WalletIcon size={32} className="text-slate-400" />
          {data.billCount === 0 ? (
            <>
              <p className="font-semibold text-slate-900">{provider.name} không có hóa đơn trong đợt thu {month}</p>
              <p>Không có gì để đối soát.</p>
            </>
          ) : (
            <>
              <p className="font-semibold text-slate-900">Chưa đối soát {provider.name} cho {month}</p>
              <p>{data.billCount} hóa đơn đã nhập. Bảng đối soát lấy số phải thu từ hóa đơn và số đã thu từ các khoản cư dân đã nộp.</p>
              {error && <p className="alert alert-error m-0" role="alert"><span>{error}</span></p>}
              {canWrite && (
                <button type="button" className="btn btn-primary min-h-11" onClick={start} disabled={busy === 'create'}>
                  {busy === 'create' ? 'Đang lập…' : 'Bắt đầu đối soát'}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    )
  }

  const confirmed = reconciliation.status === 'CONFIRMED'
  const short = rows.filter((row) => toCents(row.remittedAmount) < toCents(row.collectedAmount)).length
  const pendingEdits = rows.some(changed)

  return (
    <>
      {notice && (
        <div className="alert alert-success" role="status">
          <CheckCircleIcon size={18} className="shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && <p className="alert alert-error m-0" role="alert"><span>{error}</span></p>}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Phải thu theo hóa đơn" value={formatMoney(summary.billed)} icon={WalletIcon} />
        <StatCard label="Đã thu từ cư dân" value={formatMoney(summary.collected)} />
        <StatCard label="Đã chuyển nhà cung cấp" value={formatMoney(summary.remitted)} tone={summary.unremitted === 0n ? 'success' : 'default'} />
        <StatCard label="Còn phải chuyển" value={formatMoney(summary.unremitted)} tone={summary.unremitted > 0n ? 'warning' : 'default'} />
      </div>

      <div className="table-card">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5 pb-3">
          <div className="min-w-0">
            <h2 id="reconciliation-title" className="m-0 text-lg font-bold text-slate-900">Đối soát {provider.name} · {month}</h2>
            <p className="mt-1 mb-0 flex flex-wrap items-center gap-2 text-sm text-slate-600">
              <StatusBadge tone={confirmed ? 'success' : 'info'}>{confirmed ? 'Đã chốt' : 'Đang đối soát'}</StatusBadge>
              <span>{summary.matched}/{summary.count} hóa đơn khớp{summary.uncollected > 0n ? ` · cư dân còn nợ ${formatMoney(summary.uncollected)}` : ''}</span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <select aria-label="Lọc theo trạng thái" className="form-control min-h-11 w-auto!" value={filter} onChange={(event) => setFilter(event.target.value)}>
              {STATUS_FILTERS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            <button type="button" className="btn btn-secondary min-h-11" onClick={exportSheet}>
              <DownloadIcon size={16} />
              <span>Xuất Excel</span>
            </button>
            {editable && short > 0 && (
              <button type="button" className="btn btn-secondary min-h-11" onClick={remitAll} disabled={Boolean(busy)}>
                {busy === 'bulk' ? 'Đang ghi…' : 'Chuyển đủ số đã thu'}
              </button>
            )}
            {reconciliation.status === 'DRAFT' && canConfirm && (
              <button type="button" className="btn btn-primary min-h-11" onClick={() => { setNotice(''); setConfirming(true) }} disabled={Boolean(busy) || pendingEdits}
                title={pendingEdits ? 'Lưu các dòng đang sửa trước khi chốt' : undefined}>
                Chốt đối soát
              </button>
            )}
          </div>
        </div>
        {!confirmed && (
          <div className="px-6 pb-3">
            <p className="m-0 text-xs text-slate-500">
              Số “đã thu” cập nhật theo các khoản cư dân nộp cho đến khi chốt. Sau khi chốt, bảng không sửa được nữa và các khoản thu liên quan không hủy được.
            </p>
          </div>
        )}
        <div tabIndex={0} role="region" aria-labelledby="reconciliation-title" className="table-wrapper">
          <table className="modern-table">
            <thead>
              <tr>
                <th scope="col">Căn hộ · Hộ</th>
                <th scope="col">Mã KH · Số HĐ</th>
                <th scope="col" className="text-right!">Phải thu</th>
                <th scope="col" className="text-right!">Đã thu</th>
                <th scope="col" className="text-right!">Đã chuyển</th>
                <th scope="col">Ghi chú</th>
                <th scope="col">Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 ? (
                <tr><td colSpan={7} className="empty-table-cell"><div className="empty-state-box"><p>Không có hóa đơn ở trạng thái này.</p></div></td></tr>
              ) : shown.map((row) => {
                const status = ITEM_STATUS[itemStatus(row)]
                const draft = draftOf(row)
                const inputId = `remit-${row.id}`
                return (
                  <tr key={row.id}>
                    <th scope="row" className="row-header-th normal-case! tracking-normal! text-sm! font-semibold! text-slate-900!">{row.place}</th>
                    <td data-label="Mã KH · Số HĐ" className="font-mono text-[13px]">
                      {row.customerCode}
                      <span className="block text-xs text-slate-500">HĐ {row.billNo}</span>
                    </td>
                    <td data-label="Phải thu" className="text-right! whitespace-nowrap">{money(row.billedAmount)}</td>
                    <td data-label="Đã thu" className="text-right! whitespace-nowrap">{money(row.collectedAmount)}</td>
                    <td data-label="Đã chuyển" className="text-right! whitespace-nowrap">
                      {editable ? (
                        <>
                          <label htmlFor={inputId} className="sr-only">Đã chuyển cho hóa đơn {row.billNo}</label>
                          <input
                            id={inputId}
                            inputMode="numeric"
                            className="form-control ml-auto block min-h-11 w-32 text-right"
                            value={draft.remitted}
                            onChange={(event) => edit(row, 'remitted', event.target.value)}
                            onKeyDown={(event) => { if (event.key === 'Enter') save(row) }}
                            disabled={Boolean(busy)}
                            aria-invalid={Boolean(draft.error)}
                            aria-describedby={draft.error ? `${inputId}-error` : undefined}
                          />
                          {draft.error && <span id={`${inputId}-error`} className="mt-1 block text-xs whitespace-normal text-red-700">{draft.error}</span>}
                        </>
                      ) : money(row.remittedAmount)}
                    </td>
                    <td data-label="Ghi chú">
                      {editable ? (
                        <div className="flex min-w-0 items-center gap-2">
                          <input
                            aria-label={`Ghi chú cho hóa đơn ${row.billNo}`}
                            className="form-control block min-h-11 w-full min-w-0 sm:min-w-36"
                            value={draft.note}
                            maxLength={2000}
                            onChange={(event) => edit(row, 'note', event.target.value)}
                            onKeyDown={(event) => { if (event.key === 'Enter') save(row) }}
                            disabled={Boolean(busy)}
                          />
                          {changed(row) && (
                            <button type="button" className="btn btn-primary btn-sm min-h-11" onClick={() => save(row)} disabled={Boolean(busy)}>
                              {busy === row.id ? 'Đang lưu…' : 'Lưu'}
                            </button>
                          )}
                        </div>
                      ) : row.note || '—'}
                    </td>
                    <td data-label="Trạng thái"><StatusBadge tone={status.tone}>{status.label}</StatusBadge></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {confirming && (
        <ConfirmReconciliationDialog
          title={`Chốt đối soát ${provider.name} · ${month}`}
          summary={summary}
          onClose={() => setConfirming(false)}
          onConfirm={async () => {
            const saved = await confirmReconciliationApi(reconciliation.id, { idempotencyKey: generateIdempotencyKey() })
            setData((current) => ({ ...current, reconciliation: saved }))
            setNotice(`Đã chốt đối soát ${provider.name} ${month}.`)
          }}
        />
      )}
    </>
  )
}
