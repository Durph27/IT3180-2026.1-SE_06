import { api } from './client.js'

/** The SQL-paginated residence endpoints accept up to 500 rows. Keep full list
 * consumers compatible with the preceding backend during rolling deployment. */
export async function fetchResidenceList(path, params = {}, signal) {
  const rows = []
  let size = 500
  let page = 0
  let totalPages
  do {
    let data
    try {
      const response = await api.get(path, { params: { ...params, page, size }, signal })
      data = response.data
    } catch (error) {
      if (page !== 0 || size !== 500 || error.response?.status !== 400
          || error.response?.data?.message !== 'size ngoài giới hạn.') throw error
      size = 100
      continue
    }
    rows.push(...(data.content ?? []))
    totalPages = data.totalPages ?? 1
    page += 1
  } while (totalPages === undefined || page < totalPages)
  return rows
}
