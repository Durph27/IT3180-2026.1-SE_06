import { api } from './client'

/** Every vehicle the caller may see, across all pages; residents only receive their household's. */
export async function getAllVehiclesApi(params = {}, signal) {
  const rows = []
  let page = 0
  let totalPages = 1
  do {
    const { data } = await api.get('/vehicles', { params: { sort: 'plateNo,asc', ...params, page, size: 100 }, signal })
    rows.push(...(data.content ?? []))
    totalPages = data.totalPages ?? 1
    page += 1
  } while (page < totalPages)
  return rows
}

export async function createVehicleApi({ householdId, plateNo, vehicleType, registeredFrom, registeredTo = null }) {
  const response = await api.post('/vehicles', { householdId, plateNo, vehicleType, registeredFrom, registeredTo })
  return response.data
}

/** PATCH: only the fields given change; registeredTo null means the vehicle is parked again. */
export async function updateVehicleApi(id, changes) {
  const response = await api.patch(`/vehicles/${id}`, changes)
  return response.data
}
