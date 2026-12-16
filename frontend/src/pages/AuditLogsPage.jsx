import { useEffect, useState } from 'react'
import { getAuditLog, getAuditLogs } from '../api/auditLogs'
import { apiErrorMessage } from '../api/errors'
import { useAuth } from '../hooks/useAuth'
import { useModalDialog } from '../hooks/useModalDialog'
import ForbiddenView from '../components/ForbiddenView'
import PermissionGate from '../components/PermissionGate'
import PageHeader from '../components/PageHeader'
import Pagination from '../components/Pagination'
import { ChevronDownIcon, RefreshIcon, SearchIcon, XIcon } from '../components/Icons'
import {
  auditActions, auditChanges, auditEntities, auditQuery, auditTime, emptyFilters, legacyEntities, shortId,
} from '../utils/auditLogs'
import './AuditLogsPage.css'

const initialQuery = { page: 0, size: 20, sort: 'occurredAt,desc' }

function useAuditRead(read, key) {
  const [response, setResponse] = useState(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    read(key, signal).then(
      (data) => { if (!signal.aborted) setResponse({ key, attempt, data }) },
      (error) => { if (!signal.aborted) setResponse({ key, attempt, error }) },
    )
    return () => controller.abort()
  }, [read, key, attempt])
  const current = response?.key === key && response.attempt === attempt
  return { ...(current ? response : {}), retry: () => setAttempt((n) => n + 1) }
}

function Filters({ values, onChange, error, onApply, onReset }) {
  function input(name) {
    return { name, value: values[name], onChange: (e) => onChange({ ...values, [name]: e.target.value }) }
  }
  const options = (entries) => Object.entries(entries).map(([key, label]) => (
    <option key={key} value={key}>{label} ({key})</option>
  ))
  const extraCount = ['actorId', 'entityId', 'from', 'to'].filter((key) => values[key]).length
  return (
    <form className="audit-filters" onSubmit={onApply} aria-label="Tra cứu nhật ký">
      <div className="audit-fields">
        <label>Mã yêu cầu
          <input {...input('requestId')} maxLength={80} placeholder="Nhập mã yêu cầu" />
        </label>
        <label>Thao tác
          <select {...input('action')}><option value="">Tất cả thao tác</option>{options(auditActions)}</select>
        </label>
        <label>Đối tượng
          <select {...input('entityType')}>
            <option value="">Tất cả đối tượng</option>
            <optgroup label="Bản ghi dữ liệu">{options(auditEntities)}</optgroup>
            <optgroup label="Yêu cầu trước đây">{options(legacyEntities)}</optgroup>
          </select>
        </label>
        <button type="submit" className="btn btn-primary"><SearchIcon size={17} />Tra cứu</button>
      </div>
      <div className="audit-more">
        <details>
          <summary>Bộ lọc nâng cao{extraCount > 0 && ' (' + extraCount + ')'} <ChevronDownIcon size={16} /></summary>
          <div className="audit-fields">
            <label>Mã người thực hiện<input {...input('actorId')} placeholder="UUID tài khoản" /></label>
            <label>Mã đối tượng<input {...input('entityId')} placeholder="UUID đối tượng" /></label>
            <label>Từ ngày<input {...input('from')} type="date" max="9999-12-31" /></label>
            <label>Đến hết ngày<input {...input('to')} type="date" max="9999-12-31" /></label>
          </div>
        </details>
        <button className="audit-link" type="button" onClick={onReset}>Xóa bộ lọc</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    </form>
  )
}

function EventAction({ action }) {
  const label = Object.hasOwn(auditActions, action) ? auditActions[action] : action
  return <span className="audit-action" data-action={action}>{label}</span>
}

function entityName(type) {
  if (Object.hasOwn(auditEntities, type)) return auditEntities[type]
  return Object.hasOwn(legacyEntities, type) ? legacyEntities[type] : type
}

function Actor({ id, full = false }) {
  const { user } = useAuth()
  if (!id) return 'Hệ thống'
  if (id === user.id && !full) return 'Bạn'
  return <span title={id}>{id === user.id && 'Bạn · '}{full ? id : shortId(id)}</span>
}

function EventTime({ value }) {
  const { time, date } = auditTime(value)
  return <time dateTime={value}><strong>{time}</strong> <span>{date}</span></time>
}

function EventTable({ rows, open, related }) {
  return (
    <table className="audit-table" aria-label="Các sự kiện kiểm toán">
      <thead><tr>
        <th>Thời gian</th><th>Người thực hiện</th><th>Thao tác</th>
        <th>Đối tượng</th><th>Mã yêu cầu</th><th><span className="sr-only">Xem chi tiết</span></th>
      </tr></thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            <td><EventTime value={row.occurredAt} /></td>
            <td><span className="audit-mobile">Người thực hiện · </span><Actor id={row.actorId} /></td>
            <td><EventAction action={row.action} /><small>{row.action}</small></td>
            <td>{entityName(row.entityType)}<small title={row.entityId}>{shortId(row.entityId)}</small></td>
            <td>
              <span className="audit-mobile">Yêu cầu · </span>
              <button type="button" className="audit-link" title={'Lọc theo yêu cầu ' + row.requestId}
                onClick={() => related(row.requestId)}>{shortId(row.requestId)}</button>
            </td>
            <td><button type="button" className="audit-link" onClick={() => open(row.id)}
              aria-label={'Chi tiết ' + entityName(row.entityType) + ' ' + shortId(row.id)}>Chi tiết</button></td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function EventComparison({ event }) {
  const changes = auditChanges(event)
  const legacy = !event.beforeData && (event.afterData?.request != null || event.afterData?.result != null)
  return (
    <section className="audit-comparison" aria-labelledby="audit-comparison-title">
      <h3 id="audit-comparison-title">{legacy ? 'Yêu cầu và kết quả' : 'Dữ liệu trước và sau'}</h3>
      {changes.length ? (
        <table>
          <thead><tr><th>Trường</th>{!legacy && <th>Trước</th>}<th>{legacy ? 'Giá trị' : 'Sau'}</th></tr></thead>
          <tbody>
            {changes.map(({ name, before, after }) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                {!legacy && <td className={before && before !== after ? 'audit-old' : ''}>{before ?? '—'}</td>}
                <td className={!legacy && after && before !== after ? 'audit-new' : ''}>{after ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p>Không có trường dữ liệu nào có thể hiển thị cho sự kiện này.</p>}
      {legacy && <p>Nhật ký cũ không lưu trạng thái trước khi thay đổi.</p>}
      <p>Thông tin cá nhân, số tiền và dữ liệu xác thực được ẩn.</p>
    </section>
  )
}

function Failure({ error, retry }) {
  return (
    <div className="audit-state" role="alert">
      <p>{apiErrorMessage(error, 'Không thể tải nhật ký. Vui lòng kiểm tra kết nối.')}</p>
      <button className="btn btn-secondary btn-sm" onClick={retry}>Thử lại</button>
    </div>
  )
}

function EventDialog({ id, close, related }) {
  const dialog = useModalDialog(close)
  const { data: event, error, retry } = useAuditRead(getAuditLog, id)
  return (
    <dialog className="audit-dialog" ref={dialog} aria-labelledby="audit-event-title">
      <header>
        <h2 id="audit-event-title">Chi tiết sự kiện</h2>
        <button type="button" className="audit-link" aria-label="Đóng" onClick={close}><XIcon /></button>
      </header>
      {error ? <Failure error={error} retry={retry} /> : !event ? (
        <p className="audit-state" role="status">Đang tải chi tiết…</p>
      ) : (
        <>
          <div className="audit-detail">
            <div className="flex flex-wrap items-center gap-2">
              <EventAction action={event.action} />
              <strong>{entityName(event.entityType)}</strong>
              <span className="text-slate-600">({event.action} · {event.entityType})</span>
            </div>
            <dl>
              <dt>Thời gian</dt><dd><EventTime value={event.occurredAt} /> (UTC+7)</dd>
              <dt>Người thực hiện</dt><dd><Actor id={event.actorId} full /></dd>
              <dt>Mã đối tượng</dt><dd>{event.entityId}</dd>
              <dt>Mã yêu cầu</dt><dd>{event.requestId}</dd>
              <dt>Mã sự kiện</dt><dd>{event.id}</dd>
            </dl>
            <EventComparison event={event} />
          </div>
          <footer>
            <button type="button" className="btn btn-secondary" onClick={close}>Đóng</button>
            <button type="button" className="btn btn-primary" onClick={() => related(event.requestId)}>Xem cùng yêu cầu</button>
          </footer>
        </>
      )}
    </dialog>
  )
}

function AuditWorkspace({ onBack }) {
  const [filters, setFilters] = useState(emptyFilters)
  const [invalid, setInvalid] = useState('')
  const [query, setQuery] = useState(initialQuery)
  const [previous, setPrevious] = useState(null)
  const [selected, setSelected] = useState(null)
  const { data, error, retry } = useAuditRead(getAuditLogs, query)

  function apply(e) {
    e.preventDefault()
    const result = auditQuery(filters)
    setInvalid(result.error || '')
    if (result.error) return
    setPrevious(null)
    setQuery({ page: 0, size: query.size, sort: query.sort, ...result.params })
  }

  function reset() {
    setInvalid('')
    setPrevious(null)
    setFilters(emptyFilters)
    setQuery({ ...initialQuery, size: query.size, sort: query.sort })
  }

  function related(requestId) {
    setSelected(null)
    setInvalid('')
    if (!previous) setPrevious({ filters, query })
    setFilters({ ...emptyFilters, requestId })
    setQuery({ page: 0, size: query.size, sort: query.sort, requestId })
  }

  function restore() {
    setQuery(previous.query)
    setFilters(previous.filters)
    setInvalid('')
    setPrevious(null)
  }

  if (error?.response?.status === 403) return <ForbiddenView onBack={onBack} />
  return (
    <section className="audit-page" aria-labelledby="audit-title">
      <PageHeader title="Nhật ký kiểm toán" titleId="audit-title"
        description="Tra cứu lịch sử thay đổi dữ liệu theo giờ Việt Nam (UTC+7)."
        actions={<button type="button" className="btn btn-secondary" disabled={!data && !error} onClick={retry}>
          <RefreshIcon size={16} />Làm mới
        </button>} />
      <div className="audit-panel">
        <Filters values={filters} onChange={setFilters} error={invalid} onApply={apply} onReset={reset} />
        {previous && <div className="audit-group">
          <strong>Các sự kiện cùng yêu cầu</strong>
          <button type="button" className="audit-link" onClick={restore}>Quay lại danh sách</button>
        </div>}
        <div className="audit-toolbar">
          <h2>Sự kiện{data && <span> ({data.totalElements.toLocaleString('vi-VN')})</span>}</h2>
          <label>Hiển thị
            <select value={query.size} onChange={(e) => setQuery({ ...query, size: Number(e.target.value), page: 0 })}>
              {[10, 20, 50, 100].map((n) => <option key={n}>{n}</option>)}
            </select>
          </label>
          <select aria-label="Sắp xếp theo thời gian" value={query.sort}
            onChange={(e) => setQuery({ ...query, sort: e.target.value, page: 0 })}>
            <option value="occurredAt,desc">Mới nhất trước</option>
            <option value="occurredAt,asc">Cũ nhất trước</option>
          </select>
        </div>
        {error ? <Failure error={error} retry={retry} /> : !data ? (
          <p className="audit-state" role="status">Đang tải nhật ký…</p>
        ) : data.content.length ? (
          <EventTable rows={data.content} open={setSelected} related={related} />
        ) : (
          <div className="audit-state" role="status">
            <p>Không tìm thấy sự kiện phù hợp.</p>
            <button type="button" className="audit-link" onClick={reset}>Xem tất cả sự kiện</button>
          </div>
        )}
        {data && <Pagination page={data.page} totalPages={data.totalPages} totalElements={data.totalElements}
          unit="sự kiện" onPageChange={(page) => setQuery({ ...query, page })} />}
      </div>
      {selected && <EventDialog id={selected} close={() => setSelected(null)} related={related} />}
    </section>
  )
}

export default function AuditLogsPage({ onBack }) {
  return (
    <PermissionGate permission="audit.read" fallback={<ForbiddenView onBack={onBack} />}>
      <AuditWorkspace onBack={onBack} />
    </PermissionGate>
  )
}
