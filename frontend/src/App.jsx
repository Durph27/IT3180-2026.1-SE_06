import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router'
import { AuthProvider } from './context/AuthProvider'
import { useAuth } from './hooks/useAuth'
import { useHasUnpaidBills } from './hooks/useHasUnpaidBills'
import Navbar from './components/Navbar'
import Topbar from './components/Topbar'
import LoginForm from './components/LoginForm'
import RegisterForm from './components/RegisterForm'
import ChangePasswordModal from './components/ChangePasswordModal'
import ErrorBoundary from './components/ErrorBoundary'
import { useNoticeSummary } from './hooks/useNoticeSummary'
import RoleGuard from './components/RoleGuard'
import ForbiddenView from './components/ForbiddenView'
import NotFoundView from './components/NotFoundView'
import { ROLE_PERMISSIONS } from './auth/rbac'
import { MAINTENANCE_PAGE, ROUTES } from './routes'
import { STAFF_ROLES } from './utils/billingUtils'
import './App.css'

// Load each feature only when its route is opened; keep the workspace shell available.
const UserManagement = lazy(() => import('./components/UserManagement'))
const ApartmentManagement = lazy(() => import('./components/ApartmentManagement'))
const ResidentManagement = lazy(() => import('./components/ResidentManagement'))
const ResidenceChangeManagement = lazy(() => import('./components/ResidenceChangeManagement'))
const VehicleManagement = lazy(() => import('./components/vehicles/VehicleManagement'))
const HomePage = lazy(() => import('./pages/HomePage'))
const AuditLogsPage = lazy(() => import('./pages/AuditLogsPage'))
const FamilyPage = lazy(() => import('./pages/FamilyPage'))
const BillingPage = lazy(() => import('./pages/BillingPage'))
const PaymentPage = lazy(() => import('./pages/PaymentPage'))
const ReportsPage = lazy(() => import('./pages/ReportsPage'))
const VoluntaryFundsPage = lazy(() => import('./pages/VoluntaryFundsPage'))
const NoticesPage = lazy(() => import('./pages/NoticesPage'))
const TicketsPage = lazy(() => import('./pages/TicketsPage'))

const APP_TITLE = 'BlueMoon — Quản lý thu phí'
const PAGE_TITLES = {
  [ROUTES.overview]: 'Tổng quan',
  [ROUTES.apartments]: 'Căn hộ',
  [ROUTES.residents]: 'Nhân khẩu',
  [ROUTES.billing]: 'Thu phí',
  [ROUTES.payments]: 'Sổ thu tiền',
  [ROUTES.reports]: 'Báo cáo tài chính',
  [ROUTES.family]: 'Hộ gia đình',
  [ROUTES.residenceChanges]: 'Tạm trú, tạm vắng',
  [ROUTES.vehicles]: 'Phương tiện',
  [ROUTES.voluntaryFunds]: 'Quỹ tự nguyện',
  [ROUTES.users]: 'Quản lý tài khoản',
  [ROUTES.notices]: 'Thông báo',
  [ROUTES.sentNotices]: 'Thông báo đã gửi',
  [ROUTES.auditLogs]: 'Nhật ký kiểm toán',
  [ROUTES.tickets]: 'Phản ánh',
}

// The old funds pages: the maintenance fund (and /quy-bao-tri?quy=…) is now in step 3 of
// "Thu phí", voluntary campaigns on "Quỹ tự nguyện".
function LegacyFundsRedirect({ maintenance = false }) {
  const { search } = useLocation()
  const params = new URLSearchParams(search)
  if (!maintenance && params.get('tab') !== 'bao-tri') return <Navigate to={ROUTES.voluntaryFunds} replace />
  const fund = params.get('quy')
  return <Navigate to={`${MAINTENANCE_PAGE}${fund ? `&quy=${encodeURIComponent(fund)}` : ''}`} replace />
}

function AppContent() {
  const { user, isAuthenticated, isLoading, logout } = useAuth()
  const [signedOut, setSignedOut] = useState(false)
  if (isAuthenticated && signedOut) setSignedOut(false)
  const signOut = () => {
    setSignedOut(true)
    logout()
  }

  if (isLoading) {
    return (
      <div className="app-loading-screen">
        <div className="loading-spinner-ring" />
        <h3>Đang mở phiên làm việc…</h3>
        <p>Vui lòng chờ trong khi kiểm tra tài khoản.</p>
      </div>
    )
  }

  if (!isAuthenticated) return <div className="login-page-bg"><PublicRoutes rememberPage={!signedOut} /></div>

  return <Workspace key={user.id} onLogout={signOut} />
}

// A deliberate logout must not send the next person who signs in to the previous user's page.
function PublicRoutes({ rememberPage }) {
  const location = useLocation()
  const navigate = useNavigate()
  return (
    <Routes>
      <Route path={ROUTES.login} element={<LoginForm onRegister={() => navigate(ROUTES.register, { state: location.state })} />} />
      <Route path={ROUTES.register} element={<RegisterForm onBackToLogin={() => navigate(ROUTES.login, { state: location.state })} />} />
      <Route path="*" element={<Navigate to={ROUTES.login} replace state={rememberPage ? { from: location } : null} />} />
    </Routes>
  )
}

function ReturnAfterLogin() {
  const location = useLocation()
  return <Navigate to={location.state?.from ?? ROUTES.overview} replace />
}

function Workspace({ onLogout }) {
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false)
  const [latestSentId, setLatestSentId] = useState('sent')
  const [isNavOpen, setIsNavOpen] = useState(false)
  const menuButtonRef = useRef(null)
  const hasUnpaidBills = useHasUnpaidBills()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const pageKey = pathname.replace(/\/+$/, '').toLowerCase()
  const { hasRole, hasPermission } = useAuth()
  const notices = useNoticeSummary(hasRole('RESIDENT') && hasPermission('notice.read'))
  // Residents call the bills page "Khoản thu"; for staff it is "Thu phí".
  const isStaff = STAFF_ROLES.some((role) => hasRole(role))
  const residentBilling = pageKey === ROUTES.billing && !isStaff
  const title = residentBilling ? 'Khoản thu' : PAGE_TITLES[pageKey] ?? 'Không tìm thấy trang'
  const goToOverview = () => navigate(ROUTES.overview)
  const closeNav = useCallback(() => {
    setIsNavOpen(false)
    menuButtonRef.current?.focus()
  }, [])

  useEffect(() => {
    document.title = `${title} · BlueMoon`
    return () => { document.title = APP_TITLE }
  }, [title])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  useEffect(() => {
    if (!isNavOpen) return undefined
    const onKeyDown = (event) => {
      if (event.key === 'Escape') closeNav()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [isNavOpen, closeNav])

  return (
    <div className="flex min-h-screen">
      <a className="skip-link" href="#main-content">Đến nội dung chính</a>
      <Navbar onNavigate={() => setIsNavOpen(false)} isOpen={isNavOpen} onClose={closeNav} hasUnpaidBills={hasUnpaidBills} />

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          notices={notices}
          onNoticeSent={setLatestSentId}
          title={title}
          isMenuOpen={isNavOpen}
          menuButtonRef={menuButtonRef}
          onOpenMenu={() => setIsNavOpen(true)}
          onOpenChangePassword={() => setIsChangePasswordOpen(true)}
          onLogout={onLogout}
        />

        <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-[1400px] flex-1 px-4 pt-6 pb-16 sm:px-6 lg:px-8">
          <RoleGuard roles={Object.keys(ROLE_PERMISSIONS)} fallback={<ForbiddenView onBack={goToOverview} />}>
            <Suspense fallback={<div className="table-loading-box" role="status"><div className="loading-spinner-ring" /><p>Đang mở trang…</p></div>}>
              <Routes>
                <Route path="/" element={<Navigate to={ROUTES.overview} replace />} />
                <Route path={ROUTES.login} element={<ReturnAfterLogin />} />
                <Route path={ROUTES.register} element={<ReturnAfterLogin />} />
                <Route path={ROUTES.overview} element={<HomePage />} />
                <Route path={ROUTES.apartments} element={<ApartmentManagement />} />
                {/* Old addresses of the price list; it is step 2 of "Thu phí" now. */}
                <Route path={ROUTES.fees} element={<Navigate to={ROUTES.billing} replace />} />
                <Route path={ROUTES.fixedFees} element={<Navigate to={ROUTES.billing} replace />} />
                <Route path={ROUTES.users} element={<UserManagement onBack={goToOverview} />} />
                <Route path={ROUTES.auditLogs} element={<AuditLogsPage onBack={goToOverview} />} />
                <Route path={ROUTES.residents} element={hasRole('RESIDENT') && !isStaff ? <Navigate to={ROUTES.family} replace /> : <ResidentManagement />} />
                <Route path={ROUTES.family} element={<FamilyPage onBack={goToOverview} />} />
                <Route path={ROUTES.residenceChanges} element={<ResidenceChangeManagement onBack={goToOverview} />} />
                <Route path={ROUTES.vehicles} element={<VehicleManagement onBack={goToOverview} />} />
                <Route path={ROUTES.notices} element={<NoticesPage key="inbox" summary={notices.summary} onBack={goToOverview} />} />
                <Route path={ROUTES.sentNotices} element={<NoticesPage key={latestSentId} history onBack={goToOverview} />} />
                <Route path={ROUTES.tickets} element={<TicketsPage onBack={goToOverview} />} />
                <Route path={ROUTES.billing} element={<BillingPage onBack={goToOverview} />} />
                <Route path={ROUTES.payments} element={<PaymentPage onBack={goToOverview} />} />
                <Route path={ROUTES.reports} element={<ReportsPage onBack={goToOverview} />} />
                <Route path={ROUTES.voluntaryFunds} element={<VoluntaryFundsPage onBack={goToOverview} />} />
                <Route path={ROUTES.adhocFees} element={<LegacyFundsRedirect />} />
                {/* "Thu hộ" is part of "Thu phí": bills and customer codes in step 4, transfers in step 5. */}
                <Route path={ROUTES.utilities} element={<Navigate to={`${ROUTES.billing}?buoc=4&ma-kh=1`} replace />} />
                <Route path={ROUTES.maintenanceFunds} element={<LegacyFundsRedirect maintenance />} />
                {/* Earlier names of the fee pages. */}
                <Route path="/phi-co-dinh" element={<Navigate to={ROUTES.billing} replace />} />
                <Route path="/phi-dot-xuat" element={<LegacyFundsRedirect />} />
                <Route path="/phi-phat-sinh" element={<LegacyFundsRedirect />} />
                <Route path="*" element={<NotFoundView />} />
              </Routes>
            </Suspense>
          </RoleGuard>
        </main>
      </div>

      <ChangePasswordModal
        isOpen={isChangePasswordOpen}
        onClose={() => setIsChangePasswordOpen(false)}
      />
    </div>
  )
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <AppContent />
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  )
}
