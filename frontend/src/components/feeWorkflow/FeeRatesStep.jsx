import { formatDay, monthLabel, periodMonth } from '../../utils/billingUtils'
import { feesWithoutPriceAt } from '../../utils/feeWorkflowUtils'
import FeeTableTab from '../billing/FeeTableTab'
import { AlertTriangleIcon } from '../Icons'
import { StepFooter, StepHeader } from './StepLayout'

/**
 * Step 2: the price list as it stands on the period's snapshot date, which is exactly what the
 * bills will charge. A change made here applies from that date, so it reaches this month's bills.
 */
export default function FeeRatesStep({ period, data, can, reload, onStep }) {
  const draft = period.status === 'DRAFT'
  const month = monthLabel(periodMonth(period))
  const missing = draft ? feesWithoutPriceAt(data, period.snapshotDate) : []

  return (
    <>
      <StepHeader number={2} title="Xem lại phí định kỳ">
        {draft
          ? <>Giá tại ngày chốt {formatDay(period.snapshotDate)}.</>
          : <>Giá đã dùng cho tháng {month}.</>}
      </StepHeader>

      {missing.length > 0 && (
        <p className="m-0 flex gap-2 rounded-lg border border-solid border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
          <AlertTriangleIcon size={16} className="mt-0.5 shrink-0" />
          <span>{missing.map((fee) => fee.name).join(', ')} chưa có giá.</span>
        </p>
      )}

      {can.fees
        ? <FeeTableTab at={period.snapshotDate} readOnly={!draft} onChanged={reload} />
        : <p className="alert alert-info m-0">Bạn không có quyền xem bảng phí.</p>}

      <StepFooter
        onBack={() => onStep(1)}
        backLabel="Đợt thu"
        onNext={() => onStep(3)}
        nextLabel={draft ? 'Giá đã đúng, tiếp tục' : 'Tiếp tục: Khoản phát sinh'}
      />
    </>
  )
}
