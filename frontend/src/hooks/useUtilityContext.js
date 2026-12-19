import { useCallback, useEffect, useMemo, useState } from 'react'
import { apiErrorMessage } from '../api/errors'
import { getAllApartmentsApi } from '../api/apartments'
import { getBillingPeriodsApi } from '../api/billing'
import { getAllHouseholdsApi } from '../api/households'
import { getAllOccupanciesApi, getAllProvidersApi, getAllSubscriptionsApi } from '../api/utilities'

/**
 * Providers, customer codes and the apartments they belong to, loaded once for the "Thu hộ" page
 * and for step 3 of "Thu phí". `context` is null while loading or after an error; it carries
 * `placeOf(subscription)`, e.g. "Căn B1-0102 · HK-001".
 */
export function useUtilityContext(enabled = true) {
  const [revision, setRevision] = useState(0)
  const [data, setData] = useState({ revision: -1, error: '' })
  const loading = enabled && data.revision !== revision

  useEffect(() => {
    if (!enabled) return undefined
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
  }, [enabled, revision])

  const reload = useCallback(() => setRevision((value) => value + 1), [])

  const context = useMemo(() => {
    if (!enabled || loading || data.error) return null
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
  }, [data, enabled, loading])

  return { context, loading, error: data.error, reload }
}
