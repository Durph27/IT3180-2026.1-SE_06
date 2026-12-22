import { useAuth } from '../hooks/useAuth'
import { canAccess } from '../auth/rbac'
import { STAFF_ROLES } from '../utils/billingUtils'
import PageHeader from '../components/PageHeader'
import ForbiddenView from '../components/ForbiddenView'
import VoluntaryTab from '../components/contributions/VoluntaryTab'

/** Voluntary campaigns. The maintenance fund is in step 3 of "Thu phí". */
export default function VoluntaryFundsPage({ onBack }) {
  const auth = useAuth()
  const isStaff = STAFF_ROLES.some((role) => auth.hasRole(role))
  if (auth.isLoading) return null
  if (!isStaff || !canAccess(auth, 'campaign.read')) return <ForbiddenView onBack={onBack} />

  return (
    <div className="user-management-container">
      <PageHeader title="Quỹ tự nguyện" />
      <VoluntaryTab />
    </div>
  )
}
