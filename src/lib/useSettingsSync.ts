import { useEffect } from 'react'
import type { JellyfinApi } from './api'
import {
  applySettings,
  currentSettings,
  readLastSynced,
  subscribe,
  writeLastSynced,
  type Settings,
} from './settings'
import {
  decodeSettings,
  encodeSettings,
  reconcile,
  SYNC_CLIENT,
  SYNC_PREFERENCES_ID,
  syncedPartChanged,
} from './settingsSync'

/**
 * How long to sit on a change before sending it.
 *
 * Long enough that dragging the subtitle size slider from 100 to 200 is one
 * request rather than twenty, short enough that picking up another device
 * straight afterwards finds the new value.
 */
const PUSH_DELAY_MS = 1500

/**
 * Keeps the travelling half of the settings in step with the server.
 *
 * Pulls once when the account is known, then pushes changes. Everything about
 * *which* settings travel, and what happens when the two disagree, is in
 * `settingsSync.ts` where it can be tested; this is the part that needs a
 * network and a clock.
 *
 * Failure is silent by design. Settings that do not sync are a small
 * disappointment; an error toast over a working app because a preferences
 * write 404'd on an old server is worse, and there is nothing the viewer could
 * do about it.
 */
export function useSettingsSync(api: JellyfinApi | null | undefined, userId: string | undefined) {
  useEffect(() => {
    if (!api || !userId) return
    let cancelled = false
    let unsubscribe: (() => void) | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let saving = false
    let lastPushed: Settings | null = null

    const schedule = () => {
      clearTimeout(timer)
      if (cancelled || saving) return
      if (lastPushed && !syncedPartChanged(lastPushed, currentSettings())) return
      timer = setTimeout(save, PUSH_DELAY_MS)
    }

    // Only one read/modify/write at a time. Recheck the latest intent after
    // each acknowledgement, including a return to the pre-save value.
    const save = async () => {
      saving = true
      const snapshot = currentSettings()
      try {
        const existing = await api.displayPreferences(SYNC_PREFERENCES_ID, SYNC_CLIENT)
        if (cancelled || !existing) return
        await api.saveDisplayPreferences(SYNC_PREFERENCES_ID, SYNC_CLIENT, {
          ...existing,
          Id: SYNC_PREFERENCES_ID,
          Client: SYNC_CLIENT,
          CustomPrefs: { ...(existing.CustomPrefs ?? {}), ...encodeSettings(snapshot) },
        })
        if (cancelled) return
        lastPushed = snapshot
        writeLastSynced(snapshot)
      } catch {
        // Keep unsaved edits local until another change or a new sync session.
      } finally {
        saving = false
        if (!cancelled && syncedPartChanged(snapshot, currentSettings())) schedule()
      }
    }

    const pull = async () => {
      const prefs = await api.displayPreferences(SYNC_PREFERENCES_ID, SYNC_CLIENT)
      if (cancelled || !prefs) return

      const { settings: next, push } = reconcile({
        local: currentSettings(),
        remote: decodeSettings(prefs.CustomPrefs ?? null),
        lastSynced: readLastSynced(),
      })
      if (next !== currentSettings()) applySettings(next)
      lastPushed = push ? null : next
      if (!push) writeLastSynced(next)
      unsubscribe = subscribe(schedule)
      schedule()
    }

    void pull().catch(() => {})
    return () => {
      cancelled = true
      unsubscribe?.()
      clearTimeout(timer)
    }
  }, [api, userId])
}
