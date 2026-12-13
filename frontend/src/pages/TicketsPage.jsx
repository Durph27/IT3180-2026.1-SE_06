import { useLocation } from 'react-router'
import { useAuth } from '../hooks/useAuth'
import ForbiddenView from '../components/ForbiddenView'
import ResidentTickets from '../components/tickets/ResidentTickets'
import TicketManagement from '../components/tickets/TicketManagement'

/** /phan-anh: residents send and follow their household's tickets; the board (ticket.handle) handles everyone's. */
export default function TicketsPage({ onBack }) {
  const { householdIds, hasRole, hasPermission } = useAuth()
  const location = useLocation()
  if (!hasRole('RESIDENT') && hasPermission('ticket.handle') && hasPermission('ticket.read')) {
    return <TicketManagement key={location.key} initialNotice={location.state?.notice} />
  }
  const canRead = hasRole('RESIDENT') && householdIds.some((householdId) => hasPermission('ticket.read', { householdId }))
  if (!canRead) return <ForbiddenView onBack={onBack} />
  // A new location (e.g. after "Báo sai sót" in the sidebar) reloads the list and shows its notice.
  return <ResidentTickets key={location.key} initialNotice={location.state?.notice} />
}
