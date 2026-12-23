import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useUtilityContext } from '../../hooks/useUtilityContext'
import { serviceTypeLabel } from '../../utils/utilityUtils'
import ProviderFormModal from '../utilities/ProviderFormModal'
import SubscriptionsTab from '../utilities/SubscriptionsTab'
import UtilityBillsTab from '../utilities/UtilityBillsTab'
import { CheckCircleIcon, KeyIcon, PlusIcon, ZapIcon } from '../Icons'
import { SectionTitle, STEP_CARD, StepFooter, StepHeader } from './StepLayout'

/**
 * Providers and their customer codes, rarely touched: new codes are linked while importing a file,
 * and a household moving out ends its codes by itself. Opens on its own when there is no provider.
 */
function ProviderSetup({ context, provider, can, onChanged, onAdded, startOpen }) {
  const [open, setOpen] = useState(startOpen)
  const [adding, setAdding] = useState(false)
  return (
    <details className={STEP_CARD} open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-(--primary-light) text-(--primary)" aria-hidden="true"><KeyIcon size={20} /></span>
        <span className="flex-1 text-lg font-semibold text-slate-900">Nhà cung cấp và mã khách hàng</span>
        <span className="text-sm font-semibold text-(--primary)">{open ? 'Thu gọn' : 'Xem'}</span>
      </summary>
      {open && (
        <div className="flex flex-col gap-4">
          {can.writeProviders && (
            <div className="flex justify-end">
              <button type="button" className="btn btn-secondary min-h-11" onClick={() => setAdding(true)}>
                <PlusIcon size={16} />
                <span>Thêm nhà cung cấp</span>
              </button>
            </div>
          )}
          {provider
            ? <SubscriptionsTab provider={provider} context={context} canWrite={can.writeCodes} onSaved={onChanged} />
            : <p className="m-0 text-sm text-slate-600">Chưa có nhà cung cấp nào.</p>}
        </div>
      )}
      {adding && (
        <ProviderFormModal providers={context.providers} onClose={() => setAdding(false)}
          onSaved={(saved) => { setAdding(false); onAdded(saved) }} />
      )}
    </details>
  )
}

/** Step 4: utility bills imported into this period, one provider at a time. Optional. */
export default function UtilityStep({ period, can, reload, onStep }) {
  const draft = period.status === 'DRAFT'
  const [searchParams] = useSearchParams()
  const { context, loading, error, reload: reloadContext } = useUtilityContext(can.utilities)
  const [providerId, setProviderId] = useState('')
  const [notice, setNotice] = useState('')
  const providers = context?.providers ?? []
  const provider = providers.find((row) => row.id === providerId) ?? providers[0] ?? null
  const codesChanged = (message) => { if (typeof message === 'string') setNotice(message); reloadContext() }

  return (
    <>
      <StepHeader number={4} title="Điện nước" />
      {notice && (
        <div className="alert alert-success" role="status">
          <CheckCircleIcon size={18} className="shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {!can.utilities ? (
        <p className="alert alert-info m-0">Bạn không có quyền xem hóa đơn điện nước.</p>
      ) : loading ? (
        <p role="status" className="m-0 text-sm text-slate-600">Đang tải nhà cung cấp…</p>
      ) : error ? (
        <p className="alert alert-error m-0" role="alert">
          {error} <button type="button" className="btn btn-outline btn-sm" onClick={reloadContext}>Thử lại</button>
        </p>
      ) : (
        <>
          <section className={STEP_CARD} aria-labelledby="utility-step-title">
            <SectionTitle id="utility-step-title" icon={ZapIcon} title="Hóa đơn điện nước" optional={draft}>
              {providers.length > 1 && (
                <div>
                  <label htmlFor="utility-provider-step" className="mb-1 block text-sm font-semibold">Nhà cung cấp</label>
                  <select id="utility-provider-step" className="form-control min-h-11" value={provider.id} onChange={(event) => setProviderId(event.target.value)}>
                    {providers.map((row) => <option key={row.id} value={row.id}>{row.name} ({serviceTypeLabel(row.serviceType)})</option>)}
                  </select>
                </div>
              )}
            </SectionTitle>
            {!provider ? (
              <p className="m-0 text-sm text-slate-600">Chưa có nhà cung cấp nào. Thêm ở phần bên dưới.</p>
            ) : (
              <div className="grid gap-4">
                {providers.length === 1 && <p className="m-0 text-sm text-slate-700">{provider.name} ({serviceTypeLabel(provider.serviceType)})</p>}
                <UtilityBillsTab
                  key={`${provider.id}|${period.id}`}
                  provider={provider}
                  period={period}
                  context={context}
                  canWrite={draft && can.importUtilities}
                  onChanged={reload}
                  onCodesChanged={reloadContext}
                />
              </div>
            )}
          </section>

          {(can.readCodes || can.writeProviders) && (
            <ProviderSetup context={context} provider={provider} can={can} onChanged={codesChanged}
              startOpen={providers.length === 0 || searchParams.has('ma-kh')}
              onAdded={(saved) => { setProviderId(saved.id); codesChanged(`Đã thêm nhà cung cấp ${saved.name}.`) }} />
          )}
        </>
      )}
      <StepFooter onBack={() => onStep(3)} backLabel="Phí phát sinh" onNext={() => onStep(5)} nextLabel="Tiếp tục: Phiếu báo phí" />
    </>
  )
}
