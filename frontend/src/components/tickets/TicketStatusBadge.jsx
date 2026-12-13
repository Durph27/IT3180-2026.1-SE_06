import StatusBadge from '../StatusBadge'
import { statusInfo } from '../../utils/ticketValidation'

export default function TicketStatusBadge({ status }) {
  const info = statusInfo(status)
  return <StatusBadge tone={info.tone}>{info.label}</StatusBadge>
}
