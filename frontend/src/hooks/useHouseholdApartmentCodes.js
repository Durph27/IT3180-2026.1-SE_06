import { useEffect, useState } from 'react'
import { getApartmentByIdApi } from '../api/apartments'
import { getHouseholdOccupanciesApi } from '../api/households'
import { todayInVietnam } from '../residents/validation'

/**
 * Apartment codes ({ [householdId]: 'B1-0112' }) for the few households on screen, two small
 * requests each and cached across pages. useHouseholdPlaces loads the whole building instead,
 * which is right for a resident's own household but slow for a board list.
 */
export function useHouseholdApartmentCodes(householdIds) {
  const [labels, setLabels] = useState({})
  const key = [...new Set(householdIds.filter((id) => id && !(id in labels)))].sort().join('|')

  useEffect(() => {
    if (!key) return undefined
    const controller = new AbortController()
    const { signal } = controller
    const at = todayInVietnam()
    Promise.all(key.split('|').map(async (householdId) => {
      try {
        const occupancies = await getHouseholdOccupanciesApi(householdId, at, signal)
        const codes = await Promise.all(occupancies.map((row) => getApartmentByIdApi(row.apartmentId, { signal }).then((apartment) => apartment.code)))
        return [householdId, [...new Set(codes.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi')).join(', ')]
      } catch (cause) {
        if (signal.aborted) throw cause
        return [householdId, '']
      }
    }))
      .then((entries) => { if (!signal.aborted) setLabels((current) => ({ ...current, ...Object.fromEntries(entries) })) })
      .catch(() => {})
    return () => controller.abort()
  }, [key])

  return labels
}
