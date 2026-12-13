import { useEffect, useState } from 'react'
import { getAllUsersApi, getUserRolesApi } from '../api/users'
import { ticketHandlers } from '../utils/ticketValidation'

const EMPTY = { names: new Map(), handlers: [], error: '' }

/**
 * Account names for the board's ticket screens ("Gửi bởi", "Người xử lý", the timeline) and the
 * accounts a ticket can be assigned to. Without user.read the screens still work, showing generic labels.
 */
export function useTicketStaff(enabled) {
  const [state, setState] = useState({ ready: !enabled, ...EMPTY })

  useEffect(() => {
    if (!enabled) return undefined
    const controller = new AbortController()
    const { signal } = controller
    getAllUsersApi(signal)
      .then(async (users) => {
        const staff = users.filter((user) => user.status === 'ACTIVE' && !user.residentId)
        const roles = await Promise.all(staff.map((user) => getUserRolesApi(user.id, signal).catch(() => [])))
        if (signal.aborted) return
        const rolesByUser = Object.fromEntries(staff.map((user, index) => [user.id, roles[index]]))
        setState({
          ready: true,
          names: new Map(users.map((user) => [user.id, user.displayName || user.username])),
          handlers: ticketHandlers(staff, rolesByUser),
          error: '',
        })
      })
      .catch(() => {
        if (!signal.aborted) setState({ ready: true, ...EMPTY, error: 'Không tải được danh sách tài khoản; tên người xử lý có thể không hiển thị.' })
      })
    return () => controller.abort()
  }, [enabled])

  return state
}
