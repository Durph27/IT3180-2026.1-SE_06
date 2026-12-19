import { useState } from 'react'
import { Link } from 'react-router'
import { useUtilityContext } from '../../hooks/useUtilityContext'
import { ROUTES } from '../../routes'
import { formatMoney, monthLabel, periodMonth, toCents } from '../../utils/billingUtils'
import { serviceTypeLabel } from '../../utils/utilityUtils'
import CollectMaintenanceModal from '../maintenance/CollectMaintenanceModal'
import UtilityBillsTab from '../utilities/UtilityBillsTab'
import { PlusIcon, WalletIcon, ZapIcon } from '../Icons'
import { StepFooter, StepHeader } from './StepLayout'

const BASIS_LABEL = { EQUAL: 'chia đều mỗi căn', PER_M2: 'chia theo m²' }
const CARD = 'flex flex-col gap-4 rounded-xl border border-solid border-slate-200 bg-white p-5 shadow-sm'

function SectionTitle({ id, icon: Icon, title, optional = true, children }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-(--primary-light) text-(--primary)" aria-hidden="true"><Icon size={20} /></span>
        <div>
          <h3 id={id} className="m-0 text-lg font-semibold text-slate-900">{title}</h3>
          {optional && <p className="m-0 text-sm text-slate-500">Không bắt buộc</p>}
        </div>
      </div>
      {children}
    </div>
  )
}

/** Maintenance rounds billed with this period, and the button that adds one. */
function MaintenanceSection({ period, data, can, notify }) {
  const draft = period.status === 'DRAFT'
  const funds = data.maintenanceFunds ?? []
  const rounds = (data.maintenanceRounds ?? []).filter((round) => round.periodId === period.id)
  const [fundId, setFundId] = useState(funds[0]?.id ?? '')
  const [collecting, setCollecting] = useState(false)
  const fund = funds.find((row) => row.id === fundId) ?? funds[0] ?? null
  const canCollect = draft && can.collectMaintenance && Boolean(fund)
  const month = monthLabel(periodMonth(period))

  return (
    <section className={CARD} aria-labelledby="extras-maintenance-title">
      <SectionTitle id="extras-maintenance-title" icon={WalletIcon} title="Phí bảo trì">
        {canCollect && (
          <div className="flex flex-wrap items-end gap-2">
            {funds.length > 1 && (
              <div>
                <label htmlFor="extras-fund" className="mb-1 block text-sm font-semibold">Quỹ</label>
                <select id="extras-fund" className="form-control min-h-11" value={fund.id} onChange={(event) => setFundId(event.target.value)}>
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
          {draft ? `Tháng ${month} chưa có khoản bảo trì nào.` : `Tháng ${month} không thu bảo trì.`}
          {draft && can.collectMaintenance && funds.length === 0 && (
            <> Cần tạo quỹ ở trang <Link to={`${ROUTES.adhocFees}?tab=bao-tri`} className="font-semibold underline">Quỹ &amp; đóng góp</Link> trước.</>
          )}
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

/** Utility bills imported into this period, one provider at a time. */
function UtilitySection({ period, can, reload }) {
  const { context, loading, error, reload: reloadContext } = useUtilityContext()
  const [providerId, setProviderId] = useState('')
  const providers = context?.providers ?? []
  const provider = providers.find((row) => row.id === providerId) ?? providers[0] ?? null

  return (
    <section className={CARD} aria-labelledby="extras-utility-title">
      <SectionTitle id="extras-utility-title" icon={ZapIcon} title="Hóa đơn điện nước">
        {providers.length > 1 && (
          <div>
            <label htmlFor="extras-provider" className="mb-1 block text-sm font-semibold">Nhà cung cấp</label>
            <select id="extras-provider" className="form-control min-h-11" value={provider.id} onChange={(event) => setProviderId(event.target.value)}>
              {providers.map((row) => <option key={row.id} value={row.id}>{row.name} ({serviceTypeLabel(row.serviceType)})</option>)}
            </select>
          </div>
        )}
      </SectionTitle>

      {loading ? (
        <p role="status" className="m-0 text-sm text-slate-600">Đang tải nhà cung cấp…</p>
      ) : error ? (
        <p className="alert alert-error m-0" role="alert">
          {error} <button type="button" className="btn btn-outline btn-sm" onClick={reloadContext}>Thử lại</button>
        </p>
      ) : !provider ? (
        <p className="m-0 text-sm text-slate-600">
          Chưa có nhà cung cấp nào. Thêm ở trang <Link to={ROUTES.utilities} className="font-semibold underline">Thu hộ</Link>.
        </p>
      ) : (
        <div className="grid gap-4">
          {providers.length === 1 && <p className="m-0 text-sm text-slate-700">{provider.name} ({serviceTypeLabel(provider.serviceType)})</p>}
          <UtilityBillsTab
            key={`${provider.id}|${period.id}`}
            provider={provider}
            period={period}
            context={context}
            canWrite={can.importUtilities}
            onChanged={reload}
          />
        </div>
      )}
    </section>
  )
}

/**
 * Step 3: money added to this month's bills on top of the price list. Both parts are optional;
 * whatever is added here shows up on each apartment's bill in step 4.
 */
export default function ExtrasStep({ period, data, can, reload, notify, onStep }) {
  const draft = period.status === 'DRAFT'
  return (
    <>
      <StepHeader number={3} title="Khoản phát sinh" />

      {can.maintenance && <MaintenanceSection period={period} data={data} can={can} notify={notify} />}
      {can.utilities && <UtilitySection period={period} can={{ ...can, importUtilities: draft && can.importUtilities }} reload={reload} />}
      {!can.maintenance && !can.utilities && <p className="alert alert-info m-0">Bạn không có quyền xem các khoản phát sinh.</p>}

      <StepFooter onBack={() => onStep(2)} backLabel="Phí định kỳ" onNext={() => onStep(4)} nextLabel="Tiếp tục: Phiếu báo phí" />
    </>
  )
}
