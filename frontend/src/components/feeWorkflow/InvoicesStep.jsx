import { useMemo, useState } from 'react'
import { cancelInvoiceApi, closeBillingPeriodApi, deleteInvoiceLineApi, generateInvoicesApi } from '../../api/billing'
import { apiErrorMessage } from '../../api/errors'
import { useModalDialog } from '../../hooks/useModalDialog'
import { todayInVietnam } from '../../residents/validation.js'
import {
  formatDay, formatMoney, generationWarnings, monthLabel, occupancyLookups, periodMonth, previousPeriod, reconcileInvoices,
  summarizeInvoices,
} from '../../utils/billingUtils'
import { billsGenerated, invoiceStaleness } from '../../utils/feeWorkflowUtils'
import AccountingReconciliation from '../AccountingReconciliation'
import AddInvoiceLineModal from '../AddInvoiceLineModal'
import CancelInvoiceModal from '../CancelInvoiceModal'
import IssueConfirmDialog from '../billing/IssueConfirmDialog'
import { AlertTriangleIcon, LockIcon, ReceiptIcon, SendIcon } from '../Icons'
import InvoiceListTable from '../InvoiceListTable'
import ReceiptModal from '../ReceiptModal'
import RecordPaymentModal from '../RecordPaymentModal'
import { StepFooter, StepHeader } from './StepLayout'
import UtilityRemittance from './UtilityRemittance'

const CARD = 'rounded-xl border border-solid border-slate-200 bg-white p-5 shadow-sm'

function CloseConfirmDialog({ period, onClose, onClosed }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ref = useModalDialog(onClose, busy)
  const confirm = async () => {
    setBusy(true)
    setError('')
    try {
      await closeBillingPeriodApi(period.id)
      onClosed(`Đã khóa sổ tháng ${monthLabel(periodMonth(period))}.`)
    } catch (err) {
      setError(apiErrorMessage(err, 'Không khóa sổ được. Vui lòng thử lại.'))
      setBusy(false)
    }
  }
  return (
    <dialog ref={ref} className="native-modal-dialog account-edit-dialog" aria-labelledby="close-period-title">
      <div className="modal-content">
        <div className="modal-header">
          <h2 id="close-period-title">Khóa sổ tháng {monthLabel(periodMonth(period))}?</h2>
          <button type="button" className="modal-close" disabled={busy} onClick={onClose} aria-label="Đóng hộp thoại">&times;</button>
        </div>
        <div className="modal-body">
          {error && <p className="alert alert-error" role="alert">{error}</p>}
          <p>Không sửa được số liệu nữa. Hộ còn nợ vẫn nộp được.</p>
          <div className="modal-actions">
            <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>Hủy</button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={confirm}>{busy ? 'Đang khóa…' : 'Khóa sổ'}</button>
          </div>
        </div>
      </div>
    </dialog>
  )
}

/** Before the first generation: what the bills will be made of, and the one button that makes them. */
function NotGenerated({ period, data, canWrite, generating, refreshing, onGenerate }) {
  const rounds = (data.maintenanceRounds ?? []).filter((round) => round.periodId === period.id).length
  const bills = (data.utilityBills ?? []).filter((bill) => bill.periodId === period.id).length
  const occupied = (data.occupancies ?? []).filter((row) => row.validFrom <= period.snapshotDate && (!row.validTo || row.validTo > period.snapshotDate)).length
  return (
    <div className={`${CARD} flex flex-col items-start gap-3`}>
      <p className="m-0 font-semibold text-slate-900">Chưa lập phiếu</p>
      <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm text-slate-700">
        {occupied > 0 && <li>{occupied} căn đang ở</li>}
        <li>{rounds} khoản bảo trì · {bills} hóa đơn điện nước</li>
      </ul>
      {canWrite ? (
        <button type="button" className="btn btn-primary min-h-11" onClick={onGenerate} disabled={generating || refreshing}>
          <ReceiptIcon size={16} />
          <span>{generating ? 'Đang tính tiền…' : 'Lập phiếu báo phí'}</span>
        </button>
      ) : <p className="m-0 text-sm text-slate-500">Kế toán chưa lập phiếu.</p>}
    </div>
  )
}

/**
 * Step 4: compute the bills, check them, send them to residents; afterwards, follow collection
 * and close the month. Bills that no longer match steps 2 and 3 must be generated again before
 * they can be sent.
 */
export default function InvoicesStep({ period, data, can, refreshing = false, reload, notify, setError, onStep }) {
  const today = todayInVietnam()
  const [generating, setGenerating] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const [closing, setClosing] = useState(false)
  const [paying, setPaying] = useState(null) // { invoice, householdId }
  const [receipt, setReceipt] = useState(null) // { receipt, payment }
  const [lineInvoice, setLineInvoice] = useState(null)
  const [cancelling, setCancelling] = useState(null) // { invoice, busy }

  const draft = period.status === 'DRAFT'
  const month = monthLabel(periodMonth(period))
  const invoices = useMemo(() => data.invoices.filter((invoice) => invoice.periodId === period.id), [data.invoices, period.id])
  const summary = summarizeInvoices(invoices)
  const generated = billsGenerated(period, invoices)
  const lookups = useMemo(() => occupancyLookups(data), [data])
  const staleness = invoiceStaleness({ period, invoices, feeTypes: data.feeTypes, ratesByFeeType: data.ratesByFeeType, utilityBills: data.utilityBills })
  const warnings = generationWarnings({ ...data, invoices, snapshotDate: period.snapshotDate })
  const previous = previousPeriod(data.periods, period)
  const activeOccupancies = (data.occupancies ?? []).filter((row) => row.validFrom <= today && (!row.validTo || row.validTo > today))

  const apartmentCodeOf = (row) => (row.occupancyId
    ? lookups.apartmentMap[row.occupancyId]?.code
    : data.apartments.find((apartment) => apartment.id === row.apartmentId)?.code) ?? 'Căn chưa rõ mã'
  const placeOf = (invoice) => (lookups.apartmentMap[invoice.occupancyId]?.code ? `căn ${lookups.apartmentMap[invoice.occupancyId].code}` : 'căn này')

  const generate = async () => {
    setGenerating(true)
    setError('')
    try {
      const result = await generateInvoicesApi(period.id)
      const count = (result?.data?.invoices ?? []).filter((invoice) => invoice.status !== 'CANCELLED').length
      notify(generated
        ? `Đã lập lại ${count} phiếu báo phí.`
        : `Đã lập ${count} phiếu báo phí nháp.`)
    } catch (err) {
      setError(apiErrorMessage(err, 'Không lập được phiếu báo phí. Vui lòng thử lại.'))
    } finally {
      setGenerating(false)
    }
  }

  const deleteLine = async (invoice, lineId) => {
    if (!window.confirm('Xóa dòng phí này khỏi phiếu báo phí?')) return
    try {
      await deleteInvoiceLineApi(invoice.id, lineId, { version: invoice.version })
      notify(`Đã xóa dòng phí khỏi phiếu báo phí ${placeOf(invoice)}.`)
    } catch (err) {
      setError(apiErrorMessage(err, 'Không xóa được dòng phí. Vui lòng thử lại.'))
    }
  }

  const confirmCancel = async (reason) => {
    const { invoice } = cancelling
    setCancelling({ invoice, busy: true })
    try {
      await cancelInvoiceApi(invoice.id, { version: invoice.version, reason })
      setCancelling(null)
      notify(`Đã hủy phiếu báo phí ${placeOf(invoice)}.`)
    } catch (err) {
      setCancelling(null)
      setError(apiErrorMessage(err, 'Không hủy được phiếu. Vui lòng thử lại.'))
    }
  }

  return (
    <>
      <StepHeader number={5} title={draft ? 'Phiếu báo phí' : `Phiếu báo phí tháng ${month}`}>
        {!draft && <>Đã gửi · hạn nộp {formatDay(period.dueDate)}</>}
      </StepHeader>

      {draft && !generated && <NotGenerated period={period} data={data} canWrite={can.write} generating={generating} refreshing={refreshing} onGenerate={generate} />}

      {draft && generated && (
        <div className={`${CARD} flex flex-col gap-3`}>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="m-0 text-sm text-slate-600">{summary.count} phiếu nháp</p>
              <p className="m-0 text-2xl font-bold tabular-nums text-slate-900">{formatMoney(summary.total)}</p>
            </div>
            {can.write && (
              <div className="flex flex-wrap gap-2">
                <button type="button" className={`btn min-h-11 ${staleness.stale ? 'btn-primary' : 'btn-outline'}`} onClick={generate} disabled={generating || refreshing}>
                  {generating ? 'Đang tính lại…' : 'Lập lại phiếu'}
                </button>
                <button type="button" className={`btn min-h-11 ${staleness.stale ? 'btn-outline' : 'btn-primary'}`} onClick={() => setReviewing(true)} disabled={staleness.stale || generating || refreshing}>
                  <SendIcon size={16} />
                  <span>Gửi cho cư dân</span>
                </button>
              </div>
            )}
          </div>
          {staleness.stale && (
            <div className="flex gap-2 rounded-lg border border-solid border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
              <AlertTriangleIcon size={16} className="mt-0.5 shrink-0" />
              <div>
                <p className="m-0 font-semibold">Cần lập lại phiếu trước khi gửi.</p>
                <ul className="m-0 mt-1 pl-5">{staleness.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
              </div>
            </div>
          )}
          {warnings.feesWithoutPrice.length > 0 && (
            <p className="m-0 flex gap-2 text-sm text-amber-900">
              <AlertTriangleIcon size={16} className="mt-0.5 shrink-0" />
              <span>{warnings.feesWithoutPrice.map((fee) => fee.name).join(', ')} chưa có giá. <button type="button" className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-(--primary) underline" onClick={() => onStep(2)}>Về bước 2</button></span>
            </p>
          )}
        </div>
      )}

      {!draft && (
        <div className={`${CARD} flex flex-col gap-2`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <p className="m-0 text-2xl font-bold tabular-nums text-slate-900">
              {formatMoney(summary.paid)} <span className="text-base font-normal text-slate-500">/ {formatMoney(summary.total)} đã thu ({summary.percentPaid}%)</span>
            </p>
            {period.status === 'ISSUED' && can.close && (
              <button type="button" className="btn btn-outline btn-sm min-h-11" onClick={() => setClosing(true)}>
                <LockIcon size={14} />
                <span>Khóa sổ</span>
              </button>
            )}
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Tỷ lệ đã thu" aria-valuemin={0} aria-valuemax={100} aria-valuenow={summary.percentPaid}>
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${summary.percentPaid}%` }} />
          </div>
          <p className="m-0 text-sm text-slate-600">{summary.paidCount}/{summary.count} căn đã đóng đủ · còn nợ {formatMoney(summary.outstanding)}</p>
        </div>
      )}

      {!draft && can.readRemittance && can.utilities && <UtilityRemittance period={period} canWrite={can.writeRemittance} />}

      {generated && (
        <>
          <InvoiceListTable
            key={period.id}
            invoices={invoices}
            apartmentMap={lookups.apartmentMap}
            householdMap={lookups.householdMap}
            onRefresh={reload}
            canRecordPayment={!draft && can.recordPayment}
            onRecordPayment={(invoice) => setPaying({ invoice, householdId: lookups.householdMap[invoice.occupancyId]?.id ?? '' })}
            canWriteInvoice={draft && can.writeInvoice}
            onAddLine={setLineInvoice}
            onDeleteLine={deleteLine}
            onCancelInvoice={can.cancelInvoice ? (invoice) => setCancelling({ invoice, busy: false }) : undefined}
          />
          <details className="table-card">
            <summary className="cursor-pointer px-4 py-3 font-semibold text-slate-700">Đối chiếu kế toán</summary>
            <div className="p-4 pt-0">
              <AccountingReconciliation reconciliation={reconcileInvoices(invoices, period)} apartmentMap={lookups.apartmentMap} householdMap={lookups.householdMap} />
            </div>
          </details>
        </>
      )}

      <StepFooter onBack={() => onStep(4)} backLabel="Điện nước" />

      {reviewing && (
        <IssueConfirmDialog
          period={period}
          summary={summary}
          previousSummary={previous ? summarizeInvoices(data.invoices.filter((invoice) => invoice.periodId === previous.id)) : null}
          warnings={warnings}
          apartmentCodeOf={apartmentCodeOf}
          onClose={() => setReviewing(false)}
          onOpenFees={() => { setReviewing(false); onStep(2) }}
          onIssued={(message) => { setReviewing(false); notify(message) }}
        />
      )}
      {closing && <CloseConfirmDialog period={period} onClose={() => setClosing(false)} onClosed={(message) => { setClosing(false); notify(message) }} />}
      {paying && (
        <RecordPaymentModal
          isOpen
          initialHouseholdId={paying.householdId}
          initialInvoice={paying.invoice}
          households={data.households}
          apartments={data.apartments}
          occupancies={activeOccupancies}
          onClose={() => setPaying(null)}
          onSuccess={(payment, paymentReceipt) => {
            setPaying(null)
            notify(`Đã thu tiền. Mã phiếu thu: ${payment.paymentNo}.`)
            if (paymentReceipt) setReceipt({ receipt: paymentReceipt, payment })
          }}
        />
      )}
      {receipt && <ReceiptModal isOpen justRecorded receipt={receipt.receipt} payment={receipt.payment} onClose={() => setReceipt(null)} />}
      {lineInvoice && (
        <AddInvoiceLineModal
          isOpen
          invoice={lineInvoice}
          period={period}
          feeTypes={data.feeTypes}
          apartment={lookups.apartmentMap[lineInvoice.occupancyId] ?? null}
          onClose={() => setLineInvoice(null)}
          onSuccess={(line) => { setLineInvoice(null); notify(`Đã thêm "${line.description}" vào phiếu.`) }}
        />
      )}
      {cancelling && (
        <CancelInvoiceModal
          isOpen
          invoice={cancelling.invoice}
          placeLabel={placeOf(cancelling.invoice)}
          isCancelling={cancelling.busy}
          onConfirm={confirmCancel}
          onClose={() => setCancelling(null)}
        />
      )}
    </>
  )
}
