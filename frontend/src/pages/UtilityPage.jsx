import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useAuth } from '../hooks/useAuth'
import { apiErrorMessage } from '../api/errors'
import { getAllProvidersApi, getAllOccupanciesApi, getAllSubscriptionsApi } from '../api/utilities'
import { getBillingPeriodsApi } from '../api/billing'
import { getAllHouseholdsApi } from '../api/households'
import { getAllApartmentsApi } from '../api/apartments'
import { periodMonthLabel, periodStatusLabel } from '../utils/billingUtils'
import { serviceTypeLabel } from '../utils/utilityUtils'
import PageHeader from '../components/PageHeader'
import ForbiddenView from '../components/ForbiddenView'
import FilterBar, { FilterField } from '../components/FilterBar'
import UtilityBillsTab from '../components/utilities/UtilityBillsTab'
import ReconciliationTab from '../components/utilities/ReconciliationTab'
import SubscriptionsTab from '../components/utilities/SubscriptionsTab'
import ProviderFormModal from '../components/utilities/ProviderFormModal'
import { AlertTriangleIcon, CheckCircleIcon, PlusIcon } from '../components/Icons'

const CONTROL = 'form-control block min-h-11 w-full'
const TABS = Object.freeze([
  { id: 'hoa-don', label: 'Hóa đơn', permission: 'utility-bill.read' },
  { id: 'doi-soat', label: 'Đối soát', permission: 'reconciliation.read' },
  { id: 'ma-khach-hang', label: 'Mã khách hàng', permission: 'subscription.read' },
])

/** Điện, nước, Internet collected on behalf of providers: import bills, settle with providers (UC-44 … UC-46). */
export default function UtilityPage({ onBack }) {
  const { isLoading, hasPermission } = useAuth()
  if (isLoading) return null
  const tabs = TABS.filter((tab) => hasPermission(tab.permission))
  // Household-scoped grants (a resident's utility-bill.read) do not open this building-wide page.
  if (tabs.length === 0 || !hasPermission('provider.read')) return <ForbiddenView onBack={onBack} />
  return <UtilityWorkspace tabs={tabs} hasPermission={hasPermission} />
}

function UtilityWorkspace({ tabs, hasPermission }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const [revision, setRevision] = useState(0)
  const [data, setData] = useState({ revision: -1, error: '' })
  const [notice, setNotice] = useState('')
  const [addingProvider, setAddingProvider] = useState(false)
  const loading = data.revision !== revision

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    Promise.all([
      getAllProvidersApi(signal),
      getBillingPeriodsApi(signal),
      getAllSubscriptionsApi({}, signal),
      getAllOccupanciesApi(signal),
      getAllApartmentsApi({ signal }),
      getAllHouseholdsApi(signal),
    ])
      .then(([providers, periods, subscriptions, occupancies, apartments, households]) => {
        if (signal.aborted) return
        periods.sort((a, b) => b.startDate.localeCompare(a.startDate))
        providers.sort((a, b) => a.name.localeCompare(b.name, 'vi'))
        setData({ revision, error: '', providers, periods, subscriptions, occupancies, apartments, households })
      })
      .catch((err) => {
        if (!signal.aborted) setData({ revision, error: apiErrorMessage(err, 'Không tải được dữ liệu thu hộ.') })
      })
    return () => controller.abort()
  }, [revision])

  const reload = useCallback(() => setRevision((value) => value + 1), [])

  // "Căn B1-0102 · HK-001" for a customer code, through the occupancy it was registered on.
  const context = useMemo(() => {
    if (loading || data.error) return null
    const apartments = new Map(data.apartments.map((row) => [row.id, row]))
    const households = new Map(data.households.map((row) => [row.id, row]))
    const occupancies = new Map(data.occupancies.map((row) => [row.id, row]))
    const placeOfOccupancy = (occupancyId) => {
      const occupancy = occupancies.get(occupancyId)
      if (!occupancy) return '—'
      const apartment = apartments.get(occupancy.apartmentId)?.code
      const household = households.get(occupancy.householdId)?.code
      return [apartment && `Căn ${apartment}`, household].filter(Boolean).join(' · ') || '—'
    }
    const subscriptions = new Map(data.subscriptions.map((row) => [row.id, row]))
    return {
      ...data,
      subscriptionById: subscriptions,
      placeOfOccupancy,
      placeOf: (subscription) => placeOfOccupancy(subscription?.occupancyId),
    }
  }, [data, loading])

  const active = tabs.find((tab) => tab.id === searchParams.get('tab'))?.id ?? tabs[0].id
  const providers = context?.providers ?? []
  const periods = context?.periods ?? []
  const provider = providers.find((row) => row.id === searchParams.get('ncc')) ?? providers[0] ?? null
  const usablePeriods = active === 'doi-soat' ? periods.filter((row) => row.status !== 'DRAFT') : periods
  const period = usablePeriods.find((row) => row.id === searchParams.get('ky')) ?? usablePeriods[0] ?? null

  const setParam = (key, value) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    setSearchParams(next, { replace: key !== 'tab' })
    setNotice('')
  }

  const done = (message) => {
    setNotice(message)
    reload()
  }

  return (
    <div className="user-management-container">
      <PageHeader
        title="Thu hộ"
        description="Tiền điện, nước, Internet thu hộ nhà cung cấp: nhập hóa đơn vào đợt thu, rồi đối soát số đã thu và đã chuyển."
        actions={hasPermission('provider.write') && (
          <button type="button" className="btn btn-secondary min-h-11" onClick={() => { setNotice(''); setAddingProvider(true) }} disabled={loading || Boolean(data.error)}>
            <PlusIcon size={16} />
            <span>Thêm nhà cung cấp</span>
          </button>
        )}
      />

      {notice && (
        <div className="alert alert-success" role="status">
          <CheckCircleIcon size={18} className="shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {loading ? (
        <div className="table-card"><div className="table-loading-box"><div className="loading-spinner-ring" /><p>Đang tải dữ liệu thu hộ…</p></div></div>
      ) : data.error ? (
        <div className="table-card">
          <div className="empty-state-box" role="alert">
            <AlertTriangleIcon size={32} className="text-red-600" />
            <p>{data.error}</p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={reload}>Thử lại</button>
          </div>
        </div>
      ) : providers.length === 0 ? (
        <div className="table-card">
          <div className="empty-state-box">
            <p className="font-semibold text-slate-900">Chưa có nhà cung cấp nào</p>
            <p>{hasPermission('provider.write') ? 'Thêm nhà cung cấp điện, nước hoặc Internet để bắt đầu nhập hóa đơn.' : 'Kế toán chưa thêm nhà cung cấp nào.'}</p>
          </div>
        </div>
      ) : (
        <>
          {tabs.length > 1 && (
            <div className="filter-buttons-group w-fit max-w-full flex-wrap" role="tablist" aria-label="Thu hộ">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`utility-tab-${tab.id}`}
                  aria-selected={active === tab.id}
                  aria-controls={`utility-panel-${tab.id}`}
                  className={`filter-btn ${active === tab.id ? 'active' : ''}`}
                  onClick={() => setParam('tab', tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          <FilterBar>
            <FilterField id="utility-provider" label="Nhà cung cấp">
              <select id="utility-provider" className={CONTROL} value={provider?.id ?? ''} onChange={(event) => setParam('ncc', event.target.value)}>
                {providers.map((row) => <option key={row.id} value={row.id}>{row.name} ({serviceTypeLabel(row.serviceType)})</option>)}
              </select>
            </FilterField>
            {active !== 'ma-khach-hang' && (
              <FilterField id="utility-period" label="Đợt thu">
                <select id="utility-period" className={CONTROL} value={period?.id ?? ''} onChange={(event) => setParam('ky', event.target.value)} disabled={usablePeriods.length === 0}>
                  {usablePeriods.length === 0 && <option value="">{active === 'doi-soat' ? 'Chưa có đợt thu đã gửi cư dân' : 'Chưa có đợt thu'}</option>}
                  {usablePeriods.map((row) => <option key={row.id} value={row.id}>{periodMonthLabel(row)} · {periodStatusLabel(row.status)}</option>)}
                </select>
              </FilterField>
            )}
          </FilterBar>

          <div role="tabpanel" id={`utility-panel-${active}`} aria-labelledby={`utility-tab-${active}`} className="grid gap-6">
            {active === 'hoa-don' && (
              <UtilityBillsTab key={`${provider.id}|${period?.id}`} provider={provider} period={period} context={context} canWrite={hasPermission('utility-bill.write')} />
            )}
            {active === 'doi-soat' && (
              <ReconciliationTab
                key={`${provider.id}|${period?.id}`}
                provider={provider}
                period={period}
                context={context}
                canWrite={hasPermission('reconciliation.write')}
                canConfirm={hasPermission('reconciliation.confirm')}
              />
            )}
            {active === 'ma-khach-hang' && (
              <SubscriptionsTab provider={provider} context={context} canWrite={hasPermission('subscription.write')} onSaved={done} />
            )}
          </div>
        </>
      )}

      {addingProvider && (
        <ProviderFormModal
          providers={providers}
          onClose={() => setAddingProvider(false)}
          onSaved={(saved) => {
            setParam('ncc', saved.id)
            done(`Đã thêm nhà cung cấp ${saved.name}.`)
          }}
        />
      )}
    </div>
  )
}
