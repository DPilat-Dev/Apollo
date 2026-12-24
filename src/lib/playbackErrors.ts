/**
 * When to stop spinning and say what went wrong.
 *
 * A spinner is a promise that something is still happening. The player used to
 * make that promise in three situations where it was false, and then keep
 * making it: the server had already refused, hls.js was retrying a stream that
 * was never coming back, or nothing had arrived at all and nothing ever would.
 * None of the three could produce an error, so none of them ever stopped.
 *
 * The rules live here rather than in the player because each is a judgement
 * about evidence — how many failures are too many, how long is too long — and
 * those are the parts worth being able to read and test on their own. The
 * player keeps the wiring: listening, timing, and putting the sentence up.
 */

/* ────────────────────────────── the server said no ───────────────────────── */

/**
 * Jellyfin answers `/PlaybackInfo` with a `200` and an `ErrorCode` when it will
 * not serve something, and `MediaSources` may still be populated alongside it.
 * Reading only the sources — which is what the player did — means building a
 * URL out of a refusal and waiting on a stream that was never going to start.
 *
 * Each message says who has to do something about it, because that is the part
 * that decides whether Retry is worth pressing.
 */
export function playbackErrorMessage(code: string | null | undefined): string | null {
  if (!code) return null

  switch (code) {
    case 'NotAllowed':
      return 'The server would not allow this to play. Your account may not have permission for this item.'
    case 'NoCompatibleStream':
      return 'The server could not produce a stream this browser can play. It may be missing a transcoder for this file.'
    case 'RateLimitExceeded':
      return 'The server is handling too many streams right now. Try again in a moment.'
    default:
      /*
        Jellyfin can add codes, and a release that adds one must not put the
        endless spinner back. The raw code goes in deliberately: it is the only
        thing that will match the server log when someone goes looking.
      */
      return `The server refused to play this (${code}).`
  }
}

/* ──────────────────────────── hls.js, retrying for ever ──────────────────── */

/** How long failures stay in the budget. Outside it they are not the same fault. */
export const RECOVERY_WINDOW_MS = 60_000

/** Recoveries allowed inside one window before the stream is called lost. */
export const MAX_RECOVERIES = 3

/**
 * What hls.js hit. `network` and `media` are the two it offers a way back
 * from — `startLoad()` and `recoverMediaError()`; everything else has no
 * recovery, so attempting one was only ever a retry that could not work.
 */
export type HlsFailureKind = 'network' | 'media' | 'other'

export interface RecoveryAttempt {
  /** When it happened, in epoch milliseconds. */
  at: number
  kind: HlsFailureKind
}

export interface RecoveryVerdict {
  action: 'recover' | 'giveUp'
  /** What to put on the screen, or null while there is still hope. */
  message: string | null
}

/**
 * The attempts of the same kind still close enough to this one to be the same
 * failure rather than a separate evening's worth of bad luck.
 */
export function recentRecoveries(
  history: readonly RecoveryAttempt[],
  attempt: RecoveryAttempt,
): RecoveryAttempt[] {
  return history.filter(
    (a) => a.kind === attempt.kind && attempt.at - a.at <= RECOVERY_WINDOW_MS && a.at <= attempt.at,
  )
}

export function assessRecovery(
  history: readonly RecoveryAttempt[],
  attempt: RecoveryAttempt,
): RecoveryVerdict {
  if (attempt.kind === 'other') {
    return {
      action: 'giveUp',
      message: 'Playback failed. The server may not be able to transcode this file.',
    }
  }

  /*
    Kinds are counted apart. Two decode faults and one dropped connection is
    not three of anything, and pooling them would condemn a stream on the
    strength of unrelated problems.
  */
  if (recentRecoveries(history, attempt).length < MAX_RECOVERIES) {
    return { action: 'recover', message: null }
  }

  return {
    action: 'giveUp',
    message:
      attempt.kind === 'network'
        ? 'Lost contact with the server while playing this. It may have stopped transcoding — the server log will say.'
        : 'This stream could not be decoded. The format may be one this browser cannot play.',
  }
}

/* ─────────────────────────────── nothing arrived ─────────────────────────── */

/**
 * How long an ordinary stream gets to produce its first frame.
 *
 * Generous on purpose: this is a home server that may be starting a transcode
 * from cold. It is a deadline for "nothing is coming", not a performance
 * target.
 */
export const STARTUP_DEADLINE_MS = 60_000

/**
 * And how long a burn-in gets.
 *
 * Painting an image subtitle track into the picture re-encodes the whole file,
 * which `playerLoading.ts` already exists to explain because it runs to tens
 * of seconds. Holding it to the ordinary deadline would turn a working feature
 * into a reported crash, so it is given minutes.
 */
export const BURN_IN_DEADLINE_MS = 180_000

/**
 * How long a picture that was playing may stay frozen before it is lost.
 *
 * Shorter than the startup deadline, because the viewer is spending all of it
 * staring at a frame that will not move — where a slow start is at least a
 * black screen that might still be loading. Measured against a real server,
 * pausing a transcode for ninety seconds ends the session, and resuming then
 * leaves the element claiming to play with a clock that never advances; this
 * is how long that takes to admit.
 *
 * It can be this short because it is not the first thing to act. By now
 * `adaptiveQuality` has already responded to a five-second stall, and to
 * three inside a minute, by stepping the quality down. A picture still frozen
 * after this has outlived that.
 */
export const STALL_DEADLINE_MS = 45_000

/** `HTMLMediaElement.HAVE_FUTURE_DATA` — enough buffered to play on. */
export const HAVE_FUTURE_DATA = 3

export interface WatchdogContext {
  /** How long the player has been waiting with nothing to show for it. */
  waitingForMs: number
  /** Nothing has played yet on this stream, as opposed to it having frozen. */
  beforeFirstFrame: boolean
  /** The server is re-encoding the video to paint subtitles into it. */
  burningInSubtitles: boolean
}

export interface WatchdogVerdict {
  failed: boolean
  message: string | null
}

/** The deadline that applies, which depends on what is being waited for. */
export function deadlineFor(ctx: WatchdogContext): number {
  if (!ctx.beforeFirstFrame) return STALL_DEADLINE_MS
  return ctx.burningInSubtitles ? BURN_IN_DEADLINE_MS : STARTUP_DEADLINE_MS
}

export function watchdogVerdict(ctx: WatchdogContext): WatchdogVerdict {
  // Strictly past the deadline: at it exactly, the stream still has the moment
  // it was promised.
  if (ctx.waitingForMs <= deadlineFor(ctx)) return { failed: false, message: null }

  if (!ctx.beforeFirstFrame) {
    return {
      failed: true,
      message: 'Playback stopped and did not recover. The stream may have ended at the server.',
    }
  }

  if (ctx.burningInSubtitles) {
    return {
      failed: true,
      message:
        'The server is still re-encoding this with the subtitles burned in, and has been for minutes. Try a text subtitle track, or none.',
    }
  }

  return {
    failed: true,
    message: 'This did not start playing. The server accepted the request but sent no video.',
  }
}

/* ───────────────────────── watching for the absence of events ────────────── */

/** What the <video> looks like right now, as much of it as the rule needs. */
export interface ProgressSample {
  /** The media clock, in seconds. The only unambiguous sign of life. */
  currentTime: number
  paused: boolean
  /** `HTMLMediaElement.readyState`. */
  readyState: number
  /** The server is re-encoding the video to paint subtitles into it. */
  burningInSubtitles: boolean
}

export interface WatchdogState {
  /** The clock reading at the last tick, to compare the next one against. */
  lastTime: number
  /** When the current wait began. */
  waitingSince: number
  /** Whether anything has played on this stream at all. */
  everPlayed: boolean
}

export function freshWatchdog(now: number): WatchdogState {
  return { lastTime: -1, waitingSince: now, everPlayed: false }
}

/**
 * Whether the player is waiting on something, as opposed to idle by choice.
 *
 * Two cases look identical to a stopped clock and are not faults:
 *
 * - A viewer's pause. It stops the clock for exactly the reason a dead stream
 *   does, so without this the longest break anyone takes becomes an error
 *   waiting for them when they come back.
 * - A first frame the browser refused to autoplay. There is a picture on
 *   screen and a play button under it; nothing is broken.
 *
 * What `paused` cannot settle on its own is a stream that never started: with
 * hls.js, `play()` is only called once the manifest parses, so a manifest that
 * never answers leaves the element paused for ever. That is why having data is
 * the test before the first frame, and the viewer's intent only after it.
 */
export function isWaiting(sample: ProgressSample, state: WatchdogState): boolean {
  if (state.everPlayed) return !sample.paused
  return sample.readyState < HAVE_FUTURE_DATA
}

/**
 * One tick. Returns the state to keep and what, if anything, to say.
 *
 * A state machine rather than a timestamp in the component because every
 * interesting part is in the transitions — what counts as progress, what
 * resets the clock, when a pause is innocent — and those are worth reading in
 * one place and testing without a browser.
 */
export function advanceWatchdog(
  state: WatchdogState,
  sample: ProgressSample,
  now: number,
): { state: WatchdogState; verdict: WatchdogVerdict } {
  const ok = { failed: false, message: null } as WatchdogVerdict

  // The clock moved. Nothing else is as good a sign, and nothing else is
  // needed: a stream that is advancing is not a stream that is stuck.
  if (sample.currentTime !== state.lastTime) {
    return {
      state: {
        lastTime: sample.currentTime,
        waitingSince: now,
        everPlayed: state.everPlayed || sample.currentTime > 0,
      },
      verdict: ok,
    }
  }

  if (!isWaiting(sample, state)) {
    // Idle on purpose. Hold the clock at now so the wait is measured from
    // when it resumes, not from when it stopped.
    return { state: { ...state, waitingSince: now }, verdict: ok }
  }

  return {
    state,
    verdict: watchdogVerdict({
      waitingForMs: now - state.waitingSince,
      beforeFirstFrame: !state.everPlayed,
      burningInSubtitles: sample.burningInSubtitles,
    }),
  }
}
