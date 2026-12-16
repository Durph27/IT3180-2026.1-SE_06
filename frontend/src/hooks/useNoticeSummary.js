import { useEffect, useState } from 'react'
import { noticeSummary } from '../api/notices'

// Reconnect with the last counts so a commit between requests or during a
// network interruption still refreshes the inbox.
function subscribe(onChange) {
  const controller = new AbortController()
  let previous
  let retry
  async function listen() {
    while (!controller.signal.aborted) {
      try {
        const counts = await noticeSummary(previous, controller.signal)
        if (controller.signal.aborted) return
        if (!counts) continue
        onChange(counts, previous)
        previous = counts
      } catch {
        if (!controller.signal.aborted) retry = setTimeout(listen, 5000)
        return
      }
    }
  }
  listen()
  return () => {
    controller.abort()
    clearTimeout(retry)
  }
}

export function useNoticeSummary(enabled) {
  const [summary, setSummary] = useState(null)
  const [arrived, setArrived] = useState(false)

  useEffect(() => {
    if (!enabled) return undefined
    return subscribe((counts, previous) => {
      if (previous && counts.unread > 0) {
        if (counts.total > previous.total) setArrived('new')
        else if (counts.revision > previous.revision || counts.unread > previous.unread) setArrived('updated')
      }
      if (!counts.unread) setArrived(false)
      setSummary(counts)
    })
  }, [enabled])

  useEffect(() => {
    if (!arrived) return undefined
    const timeout = setTimeout(() => setArrived(false), 8000)
    return () => clearTimeout(timeout)
  }, [arrived, summary?.total, summary?.revision])

  return { summary, arrived, dismiss: () => setArrived(false) }
}
