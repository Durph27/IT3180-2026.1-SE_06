import { useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router'
import { getAllApartmentsApi, getAllBuildingsApi } from '../../api/apartments'
import { getBillingPeriodsApi, getInvoicesApi } from '../../api/billing'
import { apiErrorMessage } from '../../api/errors'
import { getFeeCatalogApi } from '../../api/fees'
import { getAllHouseholdsApi } from '../../api/households'
import { getAllOccupanciesApi, getMaintenanceFundsApi, getMaintenanceRoundsApi } from '../../api/maintenance'
import { getAllUtilityBillsApi } from '../../api/utilities'
import { useAuth } from '../../hooks/useAuth'
import { canCreateBilling, monthLabel, periodMonth, periodStatusLabel, previousPeriod } from '../../utils/billingUtils'
import { parseStep, PERIOD_STATUS_TONE as STATUS_TONE, resumeStep, stepStates } from '../../utils/feeWorkflowUtils'
import { AlertTriangleIcon, ArrowLeftIcon, CheckCircleIcon } from '../Icons'
import StatusBadge from '../StatusBadge'
import FeeRatesStep from './FeeRatesStep'
import InvoicesStep from './InvoicesStep'
import MaintenanceStep from './MaintenanceStep'
import PeriodList from './PeriodList'
import PeriodStep from './PeriodStep'
import UtilityStep from './UtilityStep'
import WorkflowStepper from './WorkflowStepper'

const orEmpty = (allowed, load) => (allowed ? load() : Promise.resolve([]))

/**
 * "Thu phí" for staff: the list of billing periods, and for one period the five steps
 * Đợt thu → Phí định kỳ → Phí phát sinh → Điện nước → Phiếu báo phí. The period and the step live in the
 * address (?ky=KY-2026-12&buoc=3), so Back, a refresh or a shared link land on the same screen.
 */
export default function FeeWorkflow() {
  const { hasPermission } = useAuth()
  const can = useMemo(() => ({
    write: canCreateBilling(hasPermission),
    close: hasPermission('billing-period.close'),
    fees: hasPermission('fee-type.read') && hasPermission('fee-rate.read'),
    occupancies: hasPermission('occupancy.read'),
    apartments: hasPermission('apartment.read'),
    households: hasPermission('household.read'),
    buildings: hasPermission('building.read'),
    maintenance: hasPermission('maintenance-fund.read') && hasPermission('maintenance-round.read'),
    collectMaintenance: hasPermission('maintenance-round.write') && hasPermission('fee-type.write'),
    utilities: hasPermission('provider.read') && hasPermission('utility-bill.read'),
    importUtilities: hasPermission('utility-bill.write'),
    writeProviders: hasPermission('provider.write'),
    readCodes: hasPermission('subscription.read'),
    writeCodes: hasPermission('subscription.write'),
    readRemittance: hasPermission('reconciliation.read'),
    writeRemittance: hasPermission('reconciliation.write'),
    recordPayment: hasPermission('payment.record'),
    writeInvoice: hasPermission('invoice.write'),
    cancelInvoice: hasPermission('invoice.cancel') || hasPermission('invoice.write'),
  }), [hasPermission])
  const [searchParams, setSearchParams] = useSearchParams()
  const [data, setData] = useState(null)
  const [loadedRevision, setLoadedRevision] = useState(-1)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [success, setSuccess] = useState('')

  const reload = useCallback(() => setRevision((value) => value + 1), [])
  const code = searchParams.get('ky')
  const dataKey = code ?? ''
  const requestedStep = parseStep(searchParams.get('buoc'))
  const inWorkflow = Boolean(code || requestedStep)
  // The list and new-period form do not need the residence directory. Steps 3/5
  // share their heavier reference data; other steps don't request it at all.
  const needsPlaces = Boolean(code && (!requestedStep || requestedStep === 3 || requestedStep === 5))
  const needsCatalog = Boolean(code)
  const needsRounds = !inWorkflow || needsPlaces
  const needsUtilityBills = !inWorkflow || Boolean(code)
  const loadKey = `${dataKey}|${inWorkflow ? 'workflow' : 'list'}|${needsPlaces ? 'places' : 'basic'}`

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    // Bills are always loaded period by period, which the backend filters before computing
    // totals. Inside one period only its bills and the previous month's (for the comparison when
    // sending) are needed; the list needs every period's.
    const byPeriod = async (rows) => (await Promise.all(rows.map((row) => getInvoicesApi({ periodId: row.id }, signal)))).flat()
    const withInvoices = async (periods) => {
      if (!dataKey) return { periods, invoices: inWorkflow ? [] : await byPeriod(periods) }
      const target = periods.find((row) => row.code === dataKey)
      if (!target) return { periods, invoices: [] }
      const previous = previousPeriod(periods, target)
      return { periods, invoices: await byPeriod(previous ? [target, previous] : [target]) }
    }
    const periodsRequest = getBillingPeriodsApi(signal)
    const periodData = (load) => dataKey
      ? periodsRequest.then((periods) => {
        const target = periods.find((row) => row.code === dataKey)
        return target ? load({ periodId: target.id }) : []
      })
      : load({})
    Promise.all([
      periodsRequest.then(withInvoices),
      can.fees && needsCatalog ? getFeeCatalogApi({ signal }) : Promise.resolve({ feeTypes: [], ratesByFeeType: {} }),
      orEmpty(can.occupancies && needsPlaces, () => getAllOccupanciesApi(signal)),
      orEmpty(can.apartments && needsPlaces, () => getAllApartmentsApi({ signal })),
      orEmpty(can.households && needsPlaces, () => getAllHouseholdsApi(signal)),
      orEmpty(can.buildings && needsPlaces, () => getAllBuildingsApi({ signal })),
      orEmpty(can.maintenance && needsPlaces, () => getMaintenanceFundsApi(signal)),
      orEmpty(can.maintenance && needsRounds, () => getMaintenanceRoundsApi({}, signal)),
      orEmpty(can.utilities && needsUtilityBills, () => periodData((filters) => getAllUtilityBillsApi(filters, signal))),
    ]).then(([{ periods, invoices }, catalog, occupancies, apartments, households, buildings, maintenanceFunds, maintenanceRounds, utilityBills]) => {
      if (signal.aborted) return
      setData({ key: loadKey, periods, invoices, ...catalog, occupancies, apartments, households, buildings, maintenanceFunds, maintenanceRounds, utilityBills })
      setLoadedRevision(revision)
      setError('')
    }).catch((err) => {
      if (signal.aborted) return
      setLoadedRevision(revision)
      setError(apiErrorMessage(err, 'Không tải được danh sách đợt thu.'))
    })
    return () => controller.abort()
  }, [revision, dataKey, loadKey, inWorkflow, needsPlaces, needsCatalog, needsRounds, needsUtilityBills, can.fees, can.occupancies, can.apartments, can.households, can.buildings, can.maintenance, can.utilities])

  useEffect(() => {
    if (!success) return undefined
    const timer = setTimeout(() => setSuccess(''), 6000)
    return () => clearTimeout(timer)
  }, [success])

  const period = code && data ? data.periods.find((row) => row.code === code) ?? null : null

  // Each step is its own history entry, so the browser's Back goes to the previous step.
  const open = useCallback((target, step) => {
    const next = new URLSearchParams()
    if (target) next.set('ky', target.code)
    if (step) next.set('buoc', String(step))
    setSearchParams(next)
    window.scrollTo?.({ top: 0 })
  }, [setSearchParams])

  const notify = useCallback((message) => {
    setSuccess(message)
    reload()
  }, [reload])

  const banners = (
    <>
      {success && (
        <div className="alert alert-success" role="status">
          <CheckCircleIcon size={18} className="shrink-0" />
          <div>{success}</div>
        </div>
      )}
      {error && (
        <div className="alert alert-error" role="alert">
          <AlertTriangleIcon size={18} className="shrink-0" />
          <div className="flex flex-1 flex-wrap items-center justify-between gap-2">
            <span>{error}</span>
            <button type="button" className="btn btn-outline btn-sm" onClick={reload}>Tải lại</button>
          </div>
        </div>
      )}
    </>
  )

  // Opening another period (or the list) waits for its own data; a reload after a change keeps
  // the screen and says it is updating, with the actions that depend on fresh numbers disabled.
  const refreshing = loadedRevision !== revision
  if (data === null || data.key !== loadKey) {
    return (
      <div className="flex flex-col gap-6">
        {banners}
        {!error && <div className="table-card"><div className="table-loading-box"><div className="loading-spinner-ring" /><p>Đang tải đợt thu…</p></div></div>}
      </div>
    )
  }

  // A step without a period (e.g. the maintenance fund link) opens it on the newest draft, or on
  // the newest period when every month has been sent.
  if (!code && requestedStep > 1) {
    const newest = [...data.periods].sort((a, b) => b.startDate.localeCompare(a.startDate))
    const target = newest.find((row) => row.status === 'DRAFT') ?? newest[0]
    if (target) {
      const next = new URLSearchParams(searchParams)
      next.set('ky', target.code)
      return <Navigate to={`?${next}`} replace />
    }
  }

  if (!inWorkflow) {
    return (
      <div className="flex flex-col gap-6">
        {banners}
        <PeriodList data={data} canWrite={can.write} onOpen={open} onDeleted={notify} />
      </div>
    )
  }

  if (code && !period) {
    return (
      <div className="flex flex-col gap-6">
        {banners}
        <div className="table-card">
          <div className="empty-state-box">
            <p className="font-semibold text-slate-900">Không tìm thấy đợt thu {code}</p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => open(null)}>Về danh sách đợt thu</button>
          </div>
        </div>
      </div>
    )
  }

  // Without a period only step 1 exists, and only for someone who can create one.
  const step = period ? requestedStep ?? resumeStep(period, data.invoices) : 1
  const states = stepStates({ period, invoices: data.invoices, feeTypes: data.feeTypes, ratesByFeeType: data.ratesByFeeType, utilityBills: data.utilityBills, current: can.write ? step : 1 })
  const stepProps = { period, data, can, refreshing, reload, notify, setError, onStep: (number) => open(period, number), onOpenPeriod: open }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" className="btn btn-outline btn-sm" onClick={() => open(null)}>
          <ArrowLeftIcon size={14} />
          <span>Danh sách đợt thu</span>
        </button>
        <p className="m-0 flex flex-wrap items-center gap-2 text-base font-semibold text-slate-900">
          {period ? <>Đợt thu tháng {monthLabel(periodMonth(period))} <StatusBadge tone={STATUS_TONE[period.status]}>{periodStatusLabel(period.status)}</StatusBadge></> : 'Đợt thu mới'}
        </p>
      </div>

      <WorkflowStepper current={step} states={states} onSelect={(number) => open(period, number)} />
      <p role="status" className={`m-0 -mt-3 text-sm text-slate-500 ${refreshing ? '' : 'sr-only'}`}>{refreshing ? 'Đang cập nhật số liệu…' : ''}</p>

      {banners}

      <section aria-labelledby="workflow-step-title" className="flex flex-col gap-5">
        {step === 1 && <PeriodStep {...stepProps} />}
        {step === 2 && <FeeRatesStep {...stepProps} />}
        {step === 3 && <MaintenanceStep {...stepProps} />}
        {step === 4 && <UtilityStep {...stepProps} />}
        {step === 5 && <InvoicesStep {...stepProps} />}
      </section>
    </div>
  )
}
