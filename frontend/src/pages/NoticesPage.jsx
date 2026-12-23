import { useEffect, useState } from 'react'
import { useAuth } from '../hooks/useAuth'
import { listNotices, markAllNoticesRead, markNoticeRead } from '../api/notices'
import { apiErrorMessage } from '../api/errors'
import ForbiddenView from '../components/ForbiddenView'
import NoticeDialog, { NoticeMeta } from '../components/NoticeDialog'
import PageHeader from '../components/PageHeader'
import Pagination from '../components/Pagination'
import { BellIcon } from '../components/Icons'

export default function NoticesPage({ history = false, summary, onBack }) {
  const { hasRole, hasPermission } = useAuth()
  const allowed = history
    ? hasRole('MANAGER') && hasPermission('notice.delivery.read')
    : hasRole('RESIDENT') && hasPermission('notice.read')
  if (!allowed) return <ForbiddenView onBack={onBack} />
  return <NoticeList history={history} summary={summary} canEdit={history && hasPermission('notice.write')} />
}

function NoticeList({ history, summary, canEdit }) {
  const [page, setPage] = useState(0)
  const [search, setSearch] = useState('')
  const [unread, setUnread] = useState(false)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [version, setVersion] = useState(0)
  const [draft, setDraft] = useState(null)
  const [opened, setOpened] = useState(null)
  const [busy, setBusy] = useState(false)
  const [readError, setReadError] = useState('')
  const refresh = () => setVersion(value => value + 1)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(async () => {
      setLoading(true)
      setError('')
      try {
        const result = await listNotices(history, { page, size: 10, q: search.trim() || undefined, unread: unread || undefined }, signal)
        if (signal.aborted) return
        if (page > 0 && page >= result.totalPages) setPage(Math.max(0, result.totalPages - 1))
        else setData(result)
      } catch (cause) {
        if (!signal.aborted) setError(apiErrorMessage(cause, 'Không tải được thông báo.'))
      } finally {
        if (!signal.aborted) setLoading(false)
      }
    }, search ? 250 : 0)
    return () => { clearTimeout(timer); controller.abort() }
  }, [history, page, search, unread, version, summary?.total, summary?.unread, summary?.revision])

  async function read(item) {
    setReadError('')
    setOpened(item)
    if (history || item.readAt) return
    try {
      await markNoticeRead(item.id, item.version)
      refresh()
    } catch (cause) {
      setReadError(apiErrorMessage(cause, 'Chưa lưu được trạng thái đã đọc. Vui lòng mở lại tin.'))
    }
  }

  async function readAll() {
    setBusy(true)
    setMessage('')
    setReadError('')
    try {
      await markAllNoticesRead(summary.revision)
      setMessage('Đã đánh dấu tất cả thông báo là đã đọc.')
      refresh()
    } catch (cause) {
      setReadError(apiErrorMessage(cause, 'Không đánh dấu được thông báo. Vui lòng thử lại.'))
    } finally {
      setBusy(false)
    }
  }

  function edit(item) {
    setOpened(null)
    setMessage('')
    setDraft(item)
  }

  function updated(result) {
    setMessage(`Đã cập nhật thông báo và báo lại cho ${result.recipientCount} tài khoản cư dân.`)
    setDraft(null)
    setSearch('')
    setPage(0)
    refresh()
  }

  return (
    <section className="flex flex-col gap-5" aria-labelledby="notices-heading">
      <PageHeader titleId="notices-heading" title={history ? 'Thông báo đã gửi' : 'Thông báo tòa nhà'}
        description={history ? 'Xem lại nội dung và số cư dân đã đọc từng thông báo.' : 'Lịch dịch vụ, sự cố và những thay đổi trong tòa nhà.'}
        actions={!history && summary?.unread > 0 && (
          <button className="btn btn-secondary min-h-11" disabled={busy} onClick={readAll}>Đánh dấu tất cả đã đọc</button>
        )}
      />
      {message && <p className="alert alert-success" role="status">{message}</p>}
      {readError && !opened && <p className="alert alert-error" role="alert">{readError}</p>}
      <div className="overflow-hidden rounded-2xl border border-solid border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 p-4 sm:px-6">
          <input type="search" aria-label="Tìm theo tiêu đề" placeholder="Tìm theo tiêu đề…" value={search} maxLength={160}
            onChange={event => { setSearch(event.target.value); setPage(0) }}
            className="min-h-11 w-full rounded-lg border border-solid border-slate-300 px-3 text-sm sm:max-w-xs" />
          {!history && (
            <button type="button" aria-pressed={unread} className={`btn min-h-11 ${unread ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => { setUnread(!unread); setPage(0) }}>
              Chưa đọc{summary && ` (${summary.unread})`}
            </button>
          )}
          <button type="button" className="btn btn-outline btn-sm ml-auto min-h-11" disabled={loading} onClick={refresh}>Làm mới</button>
        </div>
        {error ? <p className="alert alert-error m-4" role="alert">{error}</p> : !data && loading ? (
          <p className="p-8 text-center text-sm text-slate-500" role="status">Đang tải thông báo…</p>
        ) : (
          <>
            <div aria-busy={loading} className="divide-y divide-slate-100">
              {data?.content.map(item => {
                const isNew = !history && !item.readAt
                return (
                  <div key={item.id} className="flex items-center">
                    <button type="button" onClick={() => read(item)}
                      className={`flex min-w-0 flex-1 cursor-pointer flex-wrap items-center gap-3 border-0 px-4 py-5 text-left [font-family:inherit] hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--primary) sm:px-6 ${isNew ? 'bg-blue-50/60' : 'bg-white'}`}>
                      <span className="flex min-w-0 flex-1 basis-64 flex-col gap-1.5">
                        <NoticeMeta notice={item} />
                        <span className={`text-base text-slate-900 [overflow-wrap:anywhere] ${isNew ? 'font-bold' : 'font-semibold'}`}>{item.title}</span>
                        <span className="line-clamp-2 text-sm text-slate-600 [overflow-wrap:anywhere]">{item.body}</span>
                      </span>
                      {history ? (
                        <span className="text-sm text-slate-600"><strong>{item.readCount}/{item.recipientCount}</strong> đã đọc</span>
                      ) : isNew ? (
                        <span className="flex items-center gap-2 text-xs font-semibold text-blue-800"><span className="size-2 rounded-full bg-blue-600" />Chưa đọc</span>
                      ) : <span className="text-xs text-slate-500">Đã đọc</span>}
                    </button>
                    {canEdit && (
                      <button type="button" className="btn btn-secondary btn-sm mr-4 min-h-11 shrink-0 sm:mr-6"
                        aria-label={`Sửa thông báo ${item.title}`} onClick={() => edit(item)}>Sửa</button>
                    )}
                  </div>
                )
              })}
              {!data?.content.length && <div className="flex flex-col items-center gap-3 px-4 py-12 text-sm text-slate-500">
                <BellIcon size={30} />
                {search ? 'Không tìm thấy thông báo phù hợp.' : unread ? 'Bạn đã đọc tất cả thông báo.' : history ? 'Chưa gửi thông báo nào.' : 'Chưa có thông báo nào.'}
              </div>}
            </div>
            {data && <Pagination page={page} totalPages={data.totalPages} totalElements={data.totalElements}
              unit="thông báo" disabled={loading} onPageChange={setPage} />}
          </>
        )}
      </div>
      {canEdit && draft && <NoticeDialog draft={draft} onClose={() => setDraft(null)} onSent={updated} />}
      {opened && <NoticeDialog notice={opened} readError={readError} onEdit={canEdit ? edit : undefined} onClose={() => setOpened(null)} />}
    </section>
  )
}
