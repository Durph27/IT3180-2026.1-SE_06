import { api } from './client'
import { fetchResidenceList } from './residenceLists.js'

export async function getApartmentsApi({
  page = 0,
  size = 20,
  buildingId = null,
  status = null,
  code = null,
  sort = null,
} = {}, { signal } = {}) {
  const params = { page, size }
  if (buildingId) params.buildingId = buildingId
  if (status && status !== 'ALL') params.status = status
  if (code && code.trim()) params.code = code.trim()
  if (sort) params.sort = sort
  const response = await api.get('/apartments', { params, signal })
  return response.data
}

export function getAllApartmentsApi({ signal } = {}) {
  return fetchResidenceList('/apartments', { sort: 'code,asc' }, signal)
}

export async function getApartmentByIdApi(id, { signal } = {}) {
  const response = await api.get(`/apartments/${id}`, { signal })
  return response.data
}

export async function createApartmentApi({ buildingId, code, floorNo, areaM2 }) {
  const response = await api.post('/apartments', { buildingId, code, floorNo, areaM2 })
  return response.data
}

export async function updateApartmentApi(id, { code, floorNo, areaM2 }) {
  const payload = {}
  if (code !== undefined) payload.code = code
  if (floorNo !== undefined) payload.floorNo = floorNo
  if (areaM2 !== undefined) payload.areaM2 = areaM2
  const response = await api.patch(`/apartments/${id}`, payload)
  return response.data
}

export async function getBuildingsApi(page = 0, size = 100, { signal } = {}) {
  const response = await api.get('/buildings', { params: { page, size, sort: 'code,asc' }, signal })
  return response.data
}

export function getAllBuildingsApi({ signal } = {}) {
  return fetchResidenceList('/buildings', { sort: 'code,asc' }, signal)
}

export async function createBuildingApi({ code, name, address }) {
  const response = await api.post('/buildings', {
    code: code.trim(),
    name: name.trim(),
    address: address.trim(),
  })
  return response.data
}

export async function getBuildingByIdApi(id, { signal } = {}) {
  const response = await api.get(`/buildings/${id}`, { signal })
  return response.data
}
