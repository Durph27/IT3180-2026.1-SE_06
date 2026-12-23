import { useMemo, useState } from 'react'
import { formatDay, formatMoney, monthLabel, periodMonth, periodStatusLabel, summarizeInvoices } from '../../utils/billingUtils'
import { billsGenerated, PERIOD_STATUS_TONE as STATUS_TONE, resumeStep } from '../../utils/feeWorkflowUtils'
import { ArrowRightIcon, PlusIcon, ReceiptIcon, TrashIcon } from '../Icons'
import StatusBadge from '../StatusBadge'
import DeletePeriodDialog from './DeletePeriodDialog'

/**
 * Where "Thu phí" opens: periods still being prepared, with a button to carry on where the
 * accountant stopped, then every period already sent with how much of it was collected.
 */
export default function PeriodList({ data, canWrite, onOpen, onDeleted }) {
  const [deleting, setDeleting] = useState(null)
  const invoicesByPeriod = useMemo(() => {
    const grouped = new Map()
    for (const invoice of data.invoices) {
      if (!grouped.has(invoice.periodId)) grouped.set(invoice.periodId, [])
      grouped.get(invoice.periodId).push(invoice)
    }
    return grouped
  }, [data.invoices])
  const newestFirst = [...data.periods].sort((a, b) => b.startDate.localeCompare(a.startDate))
  const drafts = newestFirst.filter((row) => row.status === 'DRAFT')
  const sent = newestFirst.filter((row) => row.status !== 'DRAFT')

  return (
    <>
      <section className="rounded-xl border border-solid border-slate-200 bg-white p-5 shadow-sm" aria-labelledby="drafts-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="drafts-title" className="m-0 text-lg font-semibold text-slate-900">Đợt thu đang soạn</h2>
          </div>
          {canWrite && (
            <button type="button" className="btn btn-primary min-h-11" onClick={() => onOpen(null, 1)}>
              <PlusIcon size={16} />
              <span>Tạo đợt thu mới</span>
            </button>
          )}
        </div>

        {drafts.length === 0 ? (
          <p className="m-0 mt-4 text-sm text-slate-600">
            {canWrite ? 'Không có đợt thu nào đang soạn.' : 'Kế toán chưa soạn đợt thu nào.'}
          </p>
        ) : (
          <ul className="m-0 mt-4 flex list-none flex-col gap-3 p-0">
            {drafts.map((period) => {
              const step = resumeStep(period, data.invoices)
              const invoices = (invoicesByPeriod.get(period.id) ?? []).filter((invoice) => invoice.status !== 'CANCELLED')
              return (
                <li key={period.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-solid border-amber-200 bg-amber-50/60 px-4 py-3">
                  <div className="min-w-0">
                    <p className="m-0 font-semibold text-slate-900">Tháng {monthLabel(periodMonth(period))}</p>
                    <p className="m-0 text-sm text-slate-600">
                      Hạn nộp {formatDay(period.dueDate)} ·{' '}
                      {billsGenerated(period, invoices) ? `đã lập ${invoices.length} phiếu nháp` : 'chưa lập phiếu'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {canWrite && (
                      <button type="button" className="btn btn-outline min-h-11 text-red-700!" onClick={() => setDeleting(period)} aria-label={`Xóa đợt thu tháng ${monthLabel(periodMonth(period))}`}>
                        <TrashIcon size={16} />
                        <span>Xóa</span>
                      </button>
                    )}
                    <button type="button" className="btn btn-primary min-h-11" onClick={() => onOpen(period, step)} aria-label={`Tiếp tục đợt thu tháng ${monthLabel(periodMonth(period))} ở bước ${step}`}>
                      <span>{canWrite ? `Tiếp tục ở bước ${step}` : 'Xem'}</span>
                      <ArrowRightIcon size={16} />
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="table-card" aria-labelledby="sent-periods-title">
        <h2 id="sent-periods-title" className="section-title">Đợt thu đã gửi cư dân</h2>
        {sent.length === 0 ? (
          <div className="empty-state-box">
            <ReceiptIcon size={32} className="text-slate-400" />
            <p>Chưa có đợt thu nào được gửi.</p>
          </div>
        ) : (
          <div tabIndex={0} role="region" aria-labelledby="sent-periods-title" className="table-wrapper">
            <table className="modern-table">
              <thead>
                <tr>
                  <th scope="col">Tháng</th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col">Đã thu</th>
                  <th scope="col" className="text-right!">Còn nợ</th>
                  <th scope="col" className="text-right!"><span className="sr-only">Thao tác</span></th>
                </tr>
              </thead>
              <tbody>
                {sent.map((period) => {
                  const summary = summarizeInvoices(invoicesByPeriod.get(period.id) ?? [])
                  const month = monthLabel(periodMonth(period))
                  return (
                    <tr key={period.id}>
                      <th scope="row" className="row-header-th normal-case! tracking-normal! text-sm! font-semibold! text-slate-900!">{month}</th>
                      <td data-label="Trạng thái"><StatusBadge tone={STATUS_TONE[period.status]}>{periodStatusLabel(period.status)}</StatusBadge></td>
                      <td data-label="Đã thu" className="tabular-nums">{summary.percentPaid}% · {summary.paidCount}/{summary.count} căn</td>
                      <td data-label="Còn nợ" className={`text-right! tabular-nums ${summary.outstanding > 0n ? 'font-semibold text-red-700' : 'text-slate-500'}`}>{formatMoney(summary.outstanding)}</td>
                      <td data-label="Thao tác" className="text-right!">
                        <button type="button" className="btn btn-outline btn-sm min-h-11" onClick={() => onOpen(period, 4)} aria-label={`Xem đợt thu tháng ${month}`}>Xem</button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {deleting && (
        <DeletePeriodDialog period={deleting} data={data} onClose={() => setDeleting(null)}
          onDeleted={(message) => { setDeleting(null); onDeleted(message) }} />
      )}
    </>
  )
}
