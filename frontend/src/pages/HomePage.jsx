import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../hooks/useAuth'
import { ROUTES } from '../routes'
import { formatDate, formatMoney, STAFF_ROLES } from '../utils/billingUtils'
import { todayInVietnam } from '../residents/validation'
import { getAllApartmentsApi } from '../api/apartments'
import { getBillingPeriodsApi, getFeeTypesApi, getInvoicesApi, getOpenInvoicesApi } from '../api/billing'
import { getAllHouseholdsApi } from '../api/households'
import { getMaintenanceFundsApi } from '../api/maintenance'
import { getAllPaymentsApi } from '../api/payments'
import { getResidenceChangesApi } from '../api/residenceChanges'
import { getAllHouseholdMembersHistoryApi, getAllOccupanciesHistoryApi, getAllResidentsApi } from '../api/residents'
import { getRolesApi, getUsersApi } from '../api/users'
import { buildResidentDirectory, summarizeResidentDirectory } from '../utils/residentDirectoryUtils'
import {
  formatHouseholdDisplayLabel,
  summarizeApartments,
  summarizeBillingOverview,
  summarizeResidentOverview,
} from '../utils/overviewUtils'
import { AccountOverview, OverviewMetric } from '../components/OverviewStats'
import './overview.css'
import DueDateAlertBanner from '../components/DueDateAlertBanner'
import {
  BillingProgressCard,
  PendingResidenceChangesCard,
  QuickActionsPanel,
  RecentPaymentsCard,
  ResidenceBreakdownCard,
  ResidentHouseholdOverview,
} from '../components/OverviewPanels'
import {
  ApartmentIcon,
  CalendarIcon,
  CheckCircleIcon,
  CreditCardIcon,
  ReceiptIcon,
  RefreshIcon,
  ShieldCheckIcon,
  UsersIcon,
  WalletIcon,
} from '../components/Icons'

function settledValue(result, fallback) {
  return result?.status === 'fulfilled' ? result.value : fallback
}

export default function HomePage() {
  const { user, roles, householdIds, hasPermission, hasRole } = useAuth()
  const [selectedHousehold, setSelectedHousehold] = useState('')
  const [refreshTick, setRefreshTick] = useState(0)
  const [loaded, setLoaded] = useState(null)

  const buildingWide = STAFF_ROLES.some(hasRole)
  const ownHousehold = !buildingWide && hasRole('RESIDENT')
  const householdId = ownHousehold
    ? (householdIds.includes(selectedHousehold) ? selectedHousehold : householdIds[0])
    : undefined
  const scope = ownHousehold ? { householdId } : undefined
  const roleName =
    roles
      .map((role) => (typeof role === 'string' ? role : role?.name || role?.code))
      .filter(Boolean)
      .join(', ') || 'Chưa có vai trò'

  const isAdminOnly = hasRole('ADMIN') && !hasRole('MANAGER') && !hasRole('ACCOUNTANT') && !hasRole('AUTHORITY')
  const isAuthorityOnly = hasRole('AUTHORITY') && !hasRole('ADMIN') && !hasRole('MANAGER') && !hasRole('ACCOUNTANT')
  const isAccountantOnly = hasRole('ACCOUNTANT') && !hasRole('ADMIN') && !hasRole('MANAGER')

  const canViewApartments = hasPermission('apartment.read', scope)
  const canViewHouseholds = hasPermission('household.read', scope)
  const canViewResidents = hasPermission('resident.read', scope)
  const canViewOccupancies = hasPermission('occupancy.read', scope)
  const canViewChanges = hasPermission('residence-change.read', scope)
  const canApproveChanges = buildingWide && hasPermission('residence-change.approve')
  const canViewBilling = hasPermission('invoice.read', scope) && hasPermission('billing-period.read', scope)
  const canGenerateInvoices = buildingWide && hasPermission('invoice.generate')
  const canViewPayments = hasPermission('payment.read', scope)
  const canRecordPayment = buildingWide && hasPermission('payment.record')
  const canViewMaintenance = buildingWide && hasPermission('maintenance-fund.read')
  const canManageUsers = buildingWide && hasPermission('user.read')
  const canReadRoles = buildingWide && hasPermission('role.read')

  const shouldLoadData = buildingWide || (ownHousehold && Boolean(householdId))
  const loadKey = `${user?.id || ''}|${buildingWide ? 'staff' : householdId || 'none'}|${refreshTick}`
  const isLoaded = loaded?.key === loadKey
  const loading = shouldLoadData && !isLoaded

  useEffect(() => {
    if (!shouldLoadData) return undefined
    const controller = new AbortController()
    const { signal } = controller

    if (buildingWide) {
      Promise.allSettled([
        canViewApartments ? getAllApartmentsApi({ signal }) : Promise.resolve([]),
        canViewHouseholds ? getAllHouseholdsApi(signal) : Promise.resolve([]),
        canViewResidents ? getAllResidentsApi(signal) : Promise.resolve([]),
        canViewOccupancies ? getAllOccupanciesHistoryApi(signal) : Promise.resolve([]),
        canViewChanges
          ? getResidenceChangesApi(
              canApproveChanges
                ? { status: 'PENDING', size: 5, sort: 'effectiveFrom,desc' }
                : { status: 'APPROVED', size: 5, sort: 'effectiveFrom,desc' },
              signal
            )
          : Promise.resolve({ content: [], totalElements: 0 }),
        canViewBilling ? getBillingPeriodsApi(signal) : Promise.resolve([]),
        canViewPayments ? getAllPaymentsApi({}, signal) : Promise.resolve([]),
        canViewMaintenance ? getMaintenanceFundsApi(signal) : Promise.resolve([]),
        isAdminOnly && canManageUsers ? getUsersApi(0, 100) : Promise.resolve({ content: [], totalElements: 0 }),
        isAdminOnly && canReadRoles ? getRolesApi() : Promise.resolve([]),
      ]).then(async (results) => {
        if (signal.aborted) return
        const apartments = settledValue(results[0], [])
        const households = settledValue(results[1], [])
        const residents = settledValue(results[2], [])
        const occupancies = settledValue(results[3], [])
        const changePage = settledValue(results[4], { content: [], totalElements: 0 })
        const periods = settledValue(results[5], [])
        const payments = settledValue(results[6], [])
        const maintenanceFunds = settledValue(results[7], [])
        const usersPage = settledValue(results[8], { content: [], totalElements: 0 })
        const systemRoles = settledValue(results[9], [])

        const currentPeriod = summarizeBillingOverview({ periods }).currentPeriod
        const [invoicesRes, memberListsRes, approvedChangesRes] = await Promise.allSettled([
          canViewBilling && currentPeriod
            ? getInvoicesApi({ periodId: currentPeriod.id }, signal)
            : Promise.resolve([]),
          canViewHouseholds && canViewResidents && (isAuthorityOnly || households.length <= 50)
            ? Promise.all(households.map((hh) => getAllHouseholdMembersHistoryApi(hh.id, signal).catch(() => [])))
            : Promise.resolve([]),
          isAuthorityOnly && canViewChanges
            ? getResidenceChangesApi({ status: 'APPROVED', size: 100, sort: 'effectiveFrom,desc' }, signal)
            : Promise.resolve({ content: [] }),
        ])

        if (signal.aborted) return

        setLoaded({
          key: loadKey,
          mode: 'staff',
          apartments,
          households,
          residents,
          occupancies,
          memberships: settledValue(memberListsRes, []).flat(),
          changePage,
          approvedChangesForDir: settledValue(approvedChangesRes, { content: [] }).content || [],
          periods,
          invoices: settledValue(invoicesRes, []),
          payments,
          maintenanceFunds,
          usersPage,
          systemRoles,
        })
      })
    } else if (householdId) {
      const canFeeType = hasPermission('fee-type.read', { householdId })
      Promise.allSettled([
        canViewHouseholds ? getAllHouseholdsApi(signal) : Promise.resolve([]),
        canViewApartments ? getAllApartmentsApi({ signal }) : Promise.resolve([]),
        canViewOccupancies ? getAllOccupanciesHistoryApi(signal) : Promise.resolve([]),
        canViewResidents ? getAllHouseholdMembersHistoryApi(householdId, signal) : Promise.resolve([]),
        canViewBilling ? getOpenInvoicesApi({ householdId }, signal) : Promise.resolve([]),
        canViewBilling ? getBillingPeriodsApi(signal) : Promise.resolve([]),
        canFeeType ? getFeeTypesApi(signal) : Promise.resolve([]),
        canViewChanges
          ? getResidenceChangesApi({ householdId, size: 5, sort: 'effectiveFrom,desc' }, signal)
          : Promise.resolve({ content: [], totalElements: 0 }),
        canViewPayments ? getAllPaymentsApi({ householdId }, signal) : Promise.resolve([]),
      ]).then((results) => {
        if (signal.aborted) return
        setLoaded({
          key: loadKey,
          mode: 'resident',
          households: settledValue(results[0], []),
          apartments: settledValue(results[1], []),
          occupancies: settledValue(results[2], []),
          members: settledValue(results[3], []),
          openInvoices: settledValue(results[4], []),
          periods: settledValue(results[5], []),
          feeTypes: settledValue(results[6], []),
          changePage: settledValue(results[7], { content: [], totalElements: 0 }),
          payments: settledValue(results[8], []),
        })
      })
    }

    return () => controller.abort()
  }, [
    shouldLoadData,
    loadKey,
    buildingWide,
    householdId,
    isAdminOnly,
    isAuthorityOnly,
    canViewApartments,
    canViewHouseholds,
    canViewResidents,
    canViewOccupancies,
    canViewChanges,
    canViewBilling,
    canApproveChanges,
    canViewPayments,
    canViewMaintenance,
    canManageUsers,
    canReadRoles,
    hasPermission,
  ])

  const apartmentSummary = useMemo(
    () => (isLoaded && loaded.mode === 'staff' ? summarizeApartments(loaded.apartments) : summarizeApartments([])),
    [isLoaded, loaded]
  )

  const residenceBreakdown = useMemo(() => {
    if (!isLoaded || loaded.mode !== 'staff' || !loaded.residents.length) {
      return { total: 0, permanent: 0, temporaryResidence: 0, temporaryAbsence: 0, movedOut: 0, unassigned: 0 }
    }
    const directory = buildResidentDirectory({
      residents: loaded.residents,
      households: loaded.households,
      memberships: loaded.memberships,
      occupancies: loaded.occupancies,
      apartments: loaded.apartments,
      residenceChanges: loaded.approvedChangesForDir,
      at: todayInVietnam(),
    })
    return summarizeResidentDirectory(directory)
  }, [isLoaded, loaded])

  const billingSummary = useMemo(() => {
    if (!isLoaded || loaded.mode !== 'staff') {
      return summarizeBillingOverview({})
    }
    return summarizeBillingOverview({
      periods: loaded.periods,
      invoices: loaded.invoices,
      payments: loaded.payments,
      maintenanceFunds: loaded.maintenanceFunds,
    })
  }, [isLoaded, loaded])

  const residentSummary = useMemo(() => {
    if (!isLoaded || loaded.mode !== 'resident') return null
    return summarizeResidentOverview({
      householdId,
      households: loaded.households,
      occupancies: loaded.occupancies,
      apartments: loaded.apartments,
      members: loaded.members,
      openInvoices: loaded.openInvoices,
      periods: loaded.periods,
      feeTypes: loaded.feeTypes,
      residenceChanges: loaded.changePage?.content || [],
      payments: loaded.payments,
    })
  }, [isLoaded, loaded, householdId])

  const adminStats = useMemo(() => {
    if (!isLoaded || loaded.mode !== 'staff') {
      return { totalUsers: 0, activeUsers: 0, lockedUsers: 0, roleCount: 0 }
    }
    const users = loaded.usersPage?.content || []
    const totalUsers = loaded.usersPage?.totalElements ?? users.length
    const activeUsers = users.filter((u) => u.status === 'ACTIVE').length
    const lockedUsers = users.filter((u) => u.status !== 'ACTIVE').length
    const roleCount = Array.isArray(loaded.systemRoles) ? loaded.systemRoles.length : 0
    return { totalUsers, activeUsers, lockedUsers, roleCount }
  }, [isLoaded, loaded])

  const quickLinks = [
    canApproveChanges && ['residenceChanges', 'Tạm trú, tạm vắng'],
    canManageUsers && isAdminOnly && ['users', 'Quản lý tài khoản'],
    hasPermission('audit.read') && ['auditLogs', 'Nhật ký kiểm toán'],
    canViewResidents && canViewHouseholds && buildingWide &&
      ['residents', isAuthorityOnly ? 'Rà soát lưu trú & Xuất Excel' : 'Nhân khẩu & Lưu trú'],
    canViewBilling && ['billing', ownHousehold ? 'Khoản thu của hộ' : 'Thu phí'],
    canViewPayments && ['payments', ownHousehold ? 'Lịch sử nộp tiền' : 'Sổ thu tiền'],
    buildingWide && (hasPermission('report.revenue') || hasPermission('report.debts') || hasPermission('report.contributions')) &&
      ['reports', 'Báo cáo tài chính'],
    canViewMaintenance && ['adhocFees', 'Quỹ & đóng góp'],
    canViewApartments && buildingWide && ['apartments', 'Hồ sơ căn hộ'],
    canViewChanges && !canApproveChanges && ['residenceChanges', 'Tạm trú, tạm vắng'],
    ownHousehold && householdId && canViewHouseholds && ['family', 'Hộ gia đình'],
    canManageUsers && !isAdminOnly && ['users', 'Quản lý tài khoản'],
  ].filter(Boolean).map(([key, title]) => ({ key, title, to: ROUTES[key] }))

  const openHouseholdCount = isLoaded && loaded.mode === 'staff'
    ? loaded.households.filter((h) => !h.closedAt).length
    : 0
  const residentTotalCount = isLoaded && loaded.mode === 'staff' ? loaded.residents.length : 0
  const pendingChangeTotal = isLoaded ? loaded.changePage?.totalElements || 0 : 0

  return (
    <div className="overview">
      <header className="overview-heading">
        <div className="min-w-0">
          <h1>Xin chào, {user?.displayName || user?.username || 'Bạn'}!</h1>
          <p>{isAdminOnly ? 'Quản trị hệ thống' : `${roleName} · ${ownHousehold ? 'Hộ gia đình của bạn' : 'Toàn chung cư'}`}</p>
        </div>
        <div className="flex min-w-0 items-center gap-3">
          {ownHousehold && householdId && (
            <>
              <label htmlFor="dashboard-household" className="sr-only">Hộ gia đình đang xem</label>
              <select
                id="dashboard-household"
                className="form-control"
                value={householdId}
                onChange={(event) => setSelectedHousehold(event.target.value)}
              >
                {householdIds.map((id) => (
                  <option key={id} value={id}>
                    {isLoaded && loaded.mode === 'resident'
                      ? formatHouseholdDisplayLabel(id, loaded.households, loaded.occupancies, loaded.apartments)
                      : `Hộ ${id}`}
                  </option>
                ))}
              </select>
            </>
          )}
          {shouldLoadData && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setRefreshTick((v) => v + 1)}
              disabled={loading}
            >
              <RefreshIcon size={16} />
              <span>Làm mới</span>
            </button>
          )}
        </div>
      </header>

      {ownHousehold && householdIds.length === 0 && (
        <p className="alert alert-info" role="status">
          Tài khoản chưa được liên kết với hộ gia đình. Liên hệ Ban quản trị để cập nhật thông tin.
        </p>
      )}

      {ownHousehold && residentSummary?.dueAlerts?.length > 0 && (
        <DueDateAlertBanner alerts={residentSummary.dueAlerts} />
      )}

      {/* Role-targeted KPI Strip */}
      {buildingWide && isAdminOnly && (
        <section className="overview-metrics" aria-label="Chỉ số quản trị hệ thống">
          <OverviewMetric label="Tổng tài khoản" value={loading ? '…' : adminStats.totalUsers} icon={UsersIcon} />
          <OverviewMetric label="Đang hoạt động" value={loading ? '…' : adminStats.activeUsers} icon={CheckCircleIcon} tone="success" />
          <OverviewMetric
            label="Bị khóa / Vô hiệu"
            value={loading ? '…' : adminStats.lockedUsers}
            icon={ShieldCheckIcon}
            tone={adminStats.lockedUsers > 0 ? 'warning' : 'default'}
          />
          <OverviewMetric label="Vai trò hệ thống" value={loading ? '…' : adminStats.roleCount || 5} icon={ShieldCheckIcon} />
        </section>
      )}

      {buildingWide && isAuthorityOnly && (
        <section className="overview-metrics" aria-label="Chỉ số cư trú">
          <OverviewMetric label="Tổng nhân khẩu" value={loading ? '…' : residentTotalCount} icon={UsersIcon} />
          <OverviewMetric label="Đang thường trú" value={loading ? '…' : residenceBreakdown.permanent} icon={CheckCircleIcon} tone="success" />
          <OverviewMetric label="Đang tạm trú" value={loading ? '…' : residenceBreakdown.temporaryResidence} icon={CalendarIcon} />
          <OverviewMetric
            label="Tạm vắng / Chuyển đi"
            value={loading ? '…' : residenceBreakdown.temporaryAbsence + residenceBreakdown.movedOut}
            icon={ApartmentIcon}
            tone={residenceBreakdown.temporaryAbsence > 0 ? 'warning' : 'default'}
          />
        </section>
      )}

      {buildingWide && isAccountantOnly && (
        <section className="overview-metrics" aria-label="Chỉ số tài chính kế toán">
          <OverviewMetric
            label={billingSummary.currentPeriod ? `Phải thu (${billingSummary.currentPeriod.code})` : 'Tổng phải thu'}
            value={loading ? '…' : formatMoney(billingSummary.reconciliation.totalInvoiceAmount)}
            icon={ReceiptIcon}
          />
          <OverviewMetric
            label="Đã thu kỳ hiện tại"
            value={loading ? '…' : formatMoney(billingSummary.reconciliation.totalPaid)}
            icon={CreditCardIcon}
            tone="success"
          />
          <OverviewMetric
            label="Công nợ còn lại"
            value={loading ? '…' : formatMoney(billingSummary.reconciliation.totalOutstanding)}
            icon={CalendarIcon}
            tone={billingSummary.reconciliation.totalOutstanding > 0n ? 'warning' : 'default'}
          />
          <OverviewMetric
            label="Số dư Quỹ bảo trì"
            value={loading ? '…' : formatMoney(billingSummary.maintenanceSummary.totalBalance)}
            icon={WalletIcon}
          />
        </section>
      )}

      {buildingWide && !isAuthorityOnly && !isAccountantOnly && !isAdminOnly && (
        <section className="overview-metrics" aria-label="Chỉ số điều hành chung cư">
          <OverviewMetric
            label="Căn hộ có cư trú"
            value={loading ? '…' : `${apartmentSummary.occupied}/${apartmentSummary.total}`}
            icon={ApartmentIcon}
          />
          <OverviewMetric
            label="Nhân khẩu / Hộ mở"
            value={loading ? '…' : `${residentTotalCount} / ${openHouseholdCount}`}
            icon={UsersIcon}
          />
          <OverviewMetric
            label="Đơn cư trú chờ duyệt"
            value={loading ? '…' : pendingChangeTotal}
            icon={CalendarIcon}
            tone={pendingChangeTotal > 0 ? 'warning' : 'default'}
          />
          <OverviewMetric
            label={billingSummary.currentPeriod ? `Đã thu (${billingSummary.currentPeriod.code})` : 'Đã thu kỳ này'}
            value={loading ? '…' : `${billingSummary.collectionPercent}%`}
            icon={ReceiptIcon}
            tone={billingSummary.collectionPercent >= 100 ? 'success' : 'default'}
          />
        </section>
      )}

      {ownHousehold && householdId && (
        <section className="overview-metrics" aria-label="Chỉ số hộ gia đình">
          <OverviewMetric
            label="Cần thanh toán"
            value={loading ? '…' : formatMoney(residentSummary?.totalOutstanding || 0n)}
            icon={ReceiptIcon}
            tone={(residentSummary?.totalOutstanding || 0n) > 0n ? 'warning' : 'success'}
          />
          <OverviewMetric
            label="Hạn nộp gần nhất"
            value={
              loading
                ? '…'
                : residentSummary?.earliestDuePeriod
                  ? formatDate(residentSummary.earliestDuePeriod.period.dueDate)
                  : 'Đã hoàn thành'
            }
            icon={CalendarIcon}
          />
          <OverviewMetric
            label="Thành viên hộ"
            value={loading ? '…' : residentSummary?.activeMemberCount || 0}
            icon={UsersIcon}
          />
          <OverviewMetric
            label="Đơn biến động chờ duyệt"
            value={loading ? '…' : residentSummary?.pendingChangeCount || 0}
            icon={CheckCircleIcon}
          />
        </section>
      )}

      {/* Primary Two-Column Operational Workspace */}
      <div className="overview-content">
        <div className="flex min-w-0 flex-col gap-5">
          {buildingWide && isAdminOnly && (
            <AccountOverview stats={adminStats} loading={loading} />
          )}

          {buildingWide && isAuthorityOnly && (
            <>
              <ResidenceBreakdownCard
                summary={residenceBreakdown}
                apartmentSummary={apartmentSummary}
                loading={loading}
              />
              {canViewChanges && (
                <PendingResidenceChangesCard
                  changes={isLoaded ? loaded.changePage?.content || [] : []}
                  totalCount={pendingChangeTotal}
                  mode="approved"
                  loading={loading}
                />
              )}
            </>
          )}

          {buildingWide && !isAuthorityOnly && !isAdminOnly && (
            <>
              {canViewBilling && (
                <BillingProgressCard
                  billingSummary={billingSummary}
                  loading={loading}
                  canGenerate={canGenerateInvoices}
                  canRecordPayment={canRecordPayment}
                />
              )}
              {canApproveChanges && (
                <PendingResidenceChangesCard
                  changes={isLoaded ? loaded.changePage?.content || [] : []}
                  totalCount={pendingChangeTotal}
                  mode="pending"
                  loading={loading}
                />
              )}
              {canViewPayments && (
                <RecentPaymentsCard
                  paymentSummary={billingSummary.paymentSummary}
                  maintenanceSummary={billingSummary.maintenanceSummary}
                  showMaintenance={canViewMaintenance}
                  loading={loading}
                />
              )}
            </>
          )}

          {ownHousehold && householdId && (
            <>
              <ResidentHouseholdOverview
                residentSummary={residentSummary}
                loading={loading}
                canReadInvoices={canViewBilling}
              />
              {canViewChanges && (
                <PendingResidenceChangesCard
                  changes={residentSummary?.recentChanges || []}
                  totalCount={residentSummary?.pendingChangeCount || 0}
                  mode="household"
                  loading={loading}
                />
              )}
            </>
          )}
        </div>

        <QuickActionsPanel links={quickLinks} />
      </div>
    </div>
  )
}
