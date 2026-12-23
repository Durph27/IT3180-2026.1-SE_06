import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { formatMoney, monthLabel, periodMonth, toCents } from '../../utils/billingUtils'
import CollectMaintenanceModal from '../maintenance/CollectMaintenanceModal'
import MaintenanceTab from '../maintenance/MaintenanceTab'
import { CalendarIcon, PlusIcon, WalletIcon } from '../Icons'
import { SectionTitle, STEP_CARD, StepFooter, StepHeader } from './StepLayout'

const BASIS_LABEL = { EQUAL: 'chia đều mỗi căn', PER_M2: 'chia theo m²' }

/** This month's maintenance rounds, and the button that adds one to every apartment's bill. */
function ThisMonth({ period, data, can, notify }) {
  const draft = period.status === 'DRAFT'
  const funds = data.maintenanceFunds ?? []
  const rounds = (data.maintenanceRounds ?? []).filter((round) => round.periodId === period.id)
  const [fundId, setFundId] = useState(funds[0]?.id ?? '')
  const [collecting, setCollecting] = useState(false)
  const fund = funds.find((row) => row.id === fundId) ?? funds[0] ?? null
  const canCollect = draft && can.collectMaintenance && Boolean(fund)
  const month = monthLabel(periodMonth(period))

  return (
    <section className={STEP_CARD} aria-labelledby="maintenance-month-title">
      <SectionTitle id="maintenance-month-title" icon={CalendarIcon} title={`Thu bảo trì tháng ${month}`} optional={draft}>
        {canCollect && (
          <div className="flex flex-wrap items-end gap-2">
            {funds.length > 1 && (
              <div>
                <label htmlFor="maintenance-fund" className="mb-1 block text-sm font-semibold">Quỹ</label>
                <select id="maintenance-fund" className="form-control min-h-11" value={fund.id} onChange={(event) => setFundId(event.target.value)}>
                  {funds.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
                </select>
              </div>
            )}
            <button type="button" className="btn btn-primary min-h-11" onClick={() => setCollecting(true)}>
              <PlusIcon size={16} />
              <span>Thu bảo trì</span>
            </button>
          </div>
        )}
      </SectionTitle>

      {rounds.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {rounds.map((round) => (
            <li key={round.id} className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg bg-slate-50 px-4 py-3">
              <span>
                <span className="font-semibold text-slate-900">{round.description}</span>
                <span className="ml-2 text-sm text-slate-600">{(round.allocations ?? []).length} căn · {BASIS_LABEL[round.allocationBasis] ?? round.allocationBasis}</span>
              </span>
              <span className="font-semibold tabular-nums text-slate-900">{formatMoney(toCents(round.totalCost))}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 text-sm text-slate-600">
          {!draft ? `Tháng ${month} không thu bảo trì.` : funds.length === 0 ? 'Chưa có quỹ bảo trì. Tạo quỹ ở phần bên dưới.' : `Tháng ${month} chưa có khoản bảo trì nào.`}
        </p>
      )}

      {collecting && fund && (
        <CollectMaintenanceModal
          fund={fund}
          period={period}
          periods={data.periods}
          feeTypes={data.feeTypes}
          occupancies={data.occupancies}
          apartments={data.apartments}
          households={data.households}
          buildings={data.buildings}
          onClose={() => setCollecting(false)}
          onCollected={(created) => {
            setCollecting(false)
            notify(`Đã thêm "${created?.description ?? 'khoản bảo trì'}" cho ${created?.allocations?.length ?? 0} căn vào đợt thu tháng ${month}.`)
          }}
        />
      )}
    </section>
  )
}

/**
 * Step 3: the maintenance fund. What is collected this month goes on each apartment's bill; the
 * fund itself (balance, every round, expenses) is below, loaded only when opened unless there is
 * no fund yet and one has to be created first.
 */
export default function MaintenanceStep({ period, data, can, reload, notify, onStep }) {
  const [searchParams] = useSearchParams()
  const [ledgerOpen, setLedgerOpen] = useState(() => (data.maintenanceFunds ?? []).length === 0
    || searchParams.has('so-quy') || searchParams.has('quy'))
  if (!can.maintenance) {
    return (
      <>
        <StepHeader number={3} title="Phí phát sinh" />
        <p className="alert alert-info m-0">Bạn không có quyền xem quỹ bảo trì.</p>
        <StepFooter onBack={() => onStep(2)} backLabel="Phí định kỳ" onNext={() => onStep(4)} nextLabel="Tiếp tục: Điện nước" />
      </>
    )
  }

  return (
    <>
      <StepHeader number={3} title="Phí phát sinh" />
      <ThisMonth period={period} data={data} can={can} notify={notify} />

      <details className={`${STEP_CARD} group`} open={ledgerOpen} onToggle={(event) => setLedgerOpen(event.currentTarget.open)}>
        <summary className="flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-(--primary-light) text-(--primary)" aria-hidden="true"><WalletIcon size={20} /></span>
          <span className="flex-1 text-lg font-semibold text-slate-900">Quỹ bảo trì</span>
          <span className="text-sm font-semibold text-(--primary)">{ledgerOpen ? 'Thu gọn' : 'Xem số dư, các đợt thu và khoản chi'}</span>
        </summary>
        {ledgerOpen && <MaintenanceTab refreshKey={data} onChanged={reload} />}
      </details>

      <StepFooter onBack={() => onStep(2)} backLabel="Phí định kỳ" onNext={() => onStep(4)} nextLabel="Tiếp tục: Điện nước" />
    </>
  )
}
