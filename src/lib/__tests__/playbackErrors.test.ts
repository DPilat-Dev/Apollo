import { describe, expect, it } from 'vitest'
import {
  BURN_IN_DEADLINE_MS,
  HAVE_FUTURE_DATA,
  MAX_RECOVERIES,
  RECOVERY_WINDOW_MS,
  STALL_DEADLINE_MS,
  STARTUP_DEADLINE_MS,
  advanceWatchdog,
  assessRecovery,
  freshWatchdog,
  playbackErrorMessage,
  watchdogVerdict,
  type ProgressSample,
  type RecoveryAttempt,
} from '../playbackErrors'

/**
 * Three ways the player used to spin for ever.
 *
 * A spinner is a promise that something is still happening. When the server
 * has already said no, when hls.js is retrying a stream that will never come
 * back, or when nothing has arrived in two minutes, the promise is false and
 * the viewer is left watching it rather than being told. Each of these is the
 * rule that turns one of those into a sentence on the screen.
 */

describe('playbackErrorMessage', () => {
  it('says who refused when the server will not allow this', () => {
    const message = playbackErrorMessage('NotAllowed')
    expect(message).toMatch(/not allow/i)
    // Naming the account is the difference between "broken" and "ask the
    // owner": this one is a permission, and no amount of retrying fixes it.
    expect(message).toMatch(/account|permission/i)
  })

  it('says a stream could not be built, not that the file is broken', () => {
    // NoCompatibleStream is the server failing to find a form this client can
    // take. The file plays fine elsewhere, so blaming it misdirects the fix.
    expect(playbackErrorMessage('NoCompatibleStream')).toMatch(/could not|cannot/i)
    expect(playbackErrorMessage('NoCompatibleStream')).toMatch(/play.*this browser|this browser/i)
  })

  it('says to wait when the server is rate limiting, because retrying is right', () => {
    const message = playbackErrorMessage('RateLimitExceeded')
    expect(message).toMatch(/too many|limit/i)
    expect(message).toMatch(/again|wait|moment/i)
  })

  it('still says something for a code it has never heard of', () => {
    // Jellyfin may add codes. An unknown one is still a refusal, and silence
    // here would put the spinner back.
    expect(playbackErrorMessage('SomethingNewInJellyfin13')).toBeTruthy()
    expect(playbackErrorMessage('SomethingNewInJellyfin13')).toMatch(/SomethingNewInJellyfin13/)
  })

  it('says nothing when the server reported no error at all', () => {
    // The ordinary case. A message here would fail every successful play.
    expect(playbackErrorMessage(undefined)).toBeNull()
    expect(playbackErrorMessage(null)).toBeNull()
    expect(playbackErrorMessage('')).toBeNull()
  })
})

describe('assessRecovery', () => {
  const at = (ms: number, kind: RecoveryAttempt['kind'] = 'network'): RecoveryAttempt => ({
    at: ms,
    kind,
  })

  it('recovers from the first network error rather than giving up on one blip', () => {
    const verdict = assessRecovery([], at(1000))
    expect(verdict.action).toBe('recover')
    expect(verdict.message).toBeNull()
  })

  it('keeps recovering up to the budget', () => {
    const history = [at(0), at(1000)]
    expect(assessRecovery(history, at(2000)).action).toBe('recover')
  })

  it('gives up once the budget is spent inside the window', () => {
    // Three recoveries in a minute is not a blip, it is a stream that is not
    // coming back. Retrying a fourth time is how the spinner became forever.
    const history = [at(0), at(1000), at(2000)]
    const verdict = assessRecovery(history, at(3000))
    expect(verdict.action).toBe('giveUp')
    expect(verdict.message).toBeTruthy()
  })

  it('spends the budget per window, so a long watch is not slowly condemned', () => {
    // Three stumbles across two hours is an ordinary evening on wifi. Only
    // attempts close enough together to be the same failure count.
    const history = [at(0), at(1000), at(2000)]
    const verdict = assessRecovery(history, at(2000 + RECOVERY_WINDOW_MS + 1))
    expect(verdict.action).toBe('recover')
  })

  it('counts exactly MAX_RECOVERIES before stopping', () => {
    const history = Array.from({ length: MAX_RECOVERIES - 1 }, (_, i) => at(i * 10))
    expect(assessRecovery(history, at(1000)).action).toBe('recover')
    expect(assessRecovery([...history, at(1000)], at(1100)).action).toBe('giveUp')
  })

  it('blames the connection to the server when the network kept failing', () => {
    const history = [at(0), at(1), at(2)]
    const message = assessRecovery(history, at(3)).message ?? ''
    expect(message).toMatch(/server/i)
    // Not "this file is broken": the file is fine, the delivery stopped.
    expect(message).not.toMatch(/corrupt/i)
  })

  it('blames the stream itself when decoding kept failing', () => {
    const kind = 'media' as const
    const history = [at(0, kind), at(1, kind), at(2, kind)]
    const message = assessRecovery(history, at(3, kind)).message ?? ''
    expect(message).toMatch(/decod|format/i)
  })

  it('gives up immediately on an error it has no recovery for', () => {
    // hls.js only offers a way back from network and media faults. Anything
    // else looping was never recovery, just a retry that could not work.
    const verdict = assessRecovery([], at(0, 'other'))
    expect(verdict.action).toBe('giveUp')
    expect(verdict.message).toBeTruthy()
  })

  it('does not let unrelated kinds pool into one budget', () => {
    // Two media faults and a network blip is not three of anything.
    const history = [at(0, 'media'), at(1, 'media')]
    expect(assessRecovery(history, at(2, 'network')).action).toBe('recover')
  })
})

describe('watchdogVerdict', () => {
  const ctx = (over: Partial<Parameters<typeof watchdogVerdict>[0]> = {}) => ({
    waitingForMs: 0,
    beforeFirstFrame: true,
    burningInSubtitles: false,
    ...over,
  })

  it('says nothing while the wait is still an ordinary one', () => {
    expect(watchdogVerdict(ctx({ waitingForMs: 3_000 })).failed).toBe(false)
    expect(watchdogVerdict(ctx({ waitingForMs: 3_000 })).message).toBeNull()
  })

  it('gives up when nothing has started after the startup deadline', () => {
    const verdict = watchdogVerdict(ctx({ waitingForMs: STARTUP_DEADLINE_MS + 1 }))
    expect(verdict.failed).toBe(true)
    expect(verdict.message).toMatch(/start|respond/i)
  })

  it('waits far longer when the server is painting subtitles into the picture', () => {
    /*
      The one wait in this player that is legitimately minutes long. Timing it
      out on the startup deadline would break the PGS path that `playerLoading`
      exists to explain — a working feature reported as a crash.
    */
    const burning = ctx({
      waitingForMs: STARTUP_DEADLINE_MS + 1,
      burningInSubtitles: true,
    })
    expect(watchdogVerdict(burning).failed).toBe(false)

    const tooLong = ctx({
      waitingForMs: BURN_IN_DEADLINE_MS + 1,
      burningInSubtitles: true,
    })
    expect(watchdogVerdict(tooLong).failed).toBe(true)
    expect(watchdogVerdict(tooLong).message).toMatch(/subtitle/i)
  })

  it('calls a frozen picture sooner than a stream that never opened', () => {
    /*
      Measured against the real server: pausing a transcode for ninety seconds
      ends the session, and resuming then leaves the element claiming to play
      with a clock that never moves. The viewer is looking at a frozen frame
      from the moment they press play, so the deadline is the whole of their
      wait — where the startup deadline is spent on a black screen that at
      least might still be loading.

      It can be this short because it is not the first line of defence:
      `adaptiveQuality` has already acted on a five-second stall and on three
      inside a minute. Anything still frozen after this has outlived the
      quality ladder's attempt to save it.
    */
    expect(STALL_DEADLINE_MS).toBeLessThan(STARTUP_DEADLINE_MS)
    // Long enough that an ordinary rebuffer is never mistaken for a death.
    expect(STALL_DEADLINE_MS).toBeGreaterThanOrEqual(30_000)
  })

  it('allows a burn-in longer than it allows a plain start', () => {
    // The relationship, not the numbers: whatever they are tuned to, re-encoding
    // a whole file must never be given less room than opening one.
    expect(BURN_IN_DEADLINE_MS).toBeGreaterThan(STARTUP_DEADLINE_MS)
  })

  it('gives up on a mid-episode freeze that never recovers', () => {
    const verdict = watchdogVerdict(
      ctx({ waitingForMs: STALL_DEADLINE_MS + 1, beforeFirstFrame: false }),
    )
    expect(verdict.failed).toBe(true)
    expect(verdict.message).toMatch(/stopped|stall|buffer/i)
  })

  it('does not confuse a frozen episode with one that never opened', () => {
    // Different causes and different things to try, so they must not share a
    // sentence: one is the file never arriving, the other is it stopping.
    const never = watchdogVerdict(ctx({ waitingForMs: 10 * 60_000, beforeFirstFrame: true }))
    const froze = watchdogVerdict(ctx({ waitingForMs: 10 * 60_000, beforeFirstFrame: false }))
    expect(never.message).not.toBe(froze.message)
  })

  it('holds its verdict exactly at the deadline, not before', () => {
    // An off-by-one here cuts a stream off a millisecond early for ever.
    expect(watchdogVerdict(ctx({ waitingForMs: STARTUP_DEADLINE_MS })).failed).toBe(false)
    expect(watchdogVerdict(ctx({ waitingForMs: STARTUP_DEADLINE_MS + 1 })).failed).toBe(true)
  })
})

describe('advanceWatchdog', () => {
  const sample = (over: Partial<ProgressSample> = {}): ProgressSample => ({
    currentTime: 0,
    paused: false,
    readyState: 0,
    burningInSubtitles: false,
    ...over,
  })

  /** Runs the machine forward in `stepMs` ticks and returns where it ended. */
  const run = (s: ProgressSample, forMs: number, stepMs = 2_000) => {
    let state = freshWatchdog(0)
    let last = { state, verdict: { failed: false, message: null as string | null } }
    for (let now = stepMs; now <= forMs; now += stepMs) {
      last = advanceWatchdog(state, s, now)
      state = last.state
    }
    return last
  }

  it('does not fail a stream that is playing', () => {
    let state = freshWatchdog(0)
    for (let i = 1; i <= 100; i++) {
      // A clock that advances is the definition of fine, however long it runs.
      const out = advanceWatchdog(state, sample({ currentTime: i, readyState: 4 }), i * 2_000)
      state = out.state
      expect(out.verdict.failed).toBe(false)
    }
  })

  it('fails a stream that never produces a first frame', () => {
    expect(run(sample(), STARTUP_DEADLINE_MS + 5_000).verdict.failed).toBe(true)
  })

  it('does not fail while the viewer has it paused', () => {
    /*
      Pausing for half an hour is not a fault. The clock stops for exactly the
      same reason a stuck stream's does, so without this the longest break
      anyone takes becomes an error waiting for them.
    */
    const paused = sample({ paused: true, currentTime: 42, readyState: 4 })
    let state = freshWatchdog(0)
    state.everPlayed = true
    for (let now = 2_000; now <= 30 * 60_000; now += 2_000) {
      const out = advanceWatchdog(state, paused, now)
      state = out.state
      expect(out.verdict.failed).toBe(false)
    }
  })

  it('still fails a stream that never started, even though it reads as paused', () => {
    /*
      The hung-manifest case, and the reason `paused` cannot be trusted on its
      own. hls.js only calls play() once the manifest parses, so a manifest
      that never answers leaves the element paused for ever — indistinguishable
      from a viewer's pause except that nothing has played and there is no data.
    */
    const hung = sample({ paused: true, currentTime: 0, readyState: 0 })
    expect(run(hung, STARTUP_DEADLINE_MS + 5_000).verdict.failed).toBe(true)
  })

  it('leaves a paused-but-ready first frame alone', () => {
    // Autoplay refused by the browser. There is a frame on screen and a play
    // button under it; nothing is broken and nothing should say so.
    const blocked = sample({ paused: true, currentTime: 0, readyState: HAVE_FUTURE_DATA })
    expect(run(blocked, STARTUP_DEADLINE_MS + 5_000).verdict.failed).toBe(false)
  })

  it('fails a picture that froze mid-episode and never came back', () => {
    let state = freshWatchdog(0)
    // Ten minutes in, playing happily.
    state = advanceWatchdog(state, sample({ currentTime: 600, readyState: 4 }), 2_000).state
    expect(state.everPlayed).toBe(true)

    // And then the clock stops while it still claims to be playing.
    let verdict = { failed: false, message: null as string | null }
    for (let now = 4_000; now <= STALL_DEADLINE_MS + 10_000; now += 2_000) {
      const out = advanceWatchdog(state, sample({ currentTime: 600, readyState: 1 }), now)
      state = out.state
      verdict = out.verdict
    }
    expect(verdict.failed).toBe(true)
    expect(verdict.message).toMatch(/stopped/i)
  })

  it('forgives a stall that recovers before the deadline', () => {
    let state = freshWatchdog(0)
    state = advanceWatchdog(state, sample({ currentTime: 10, readyState: 4 }), 2_000).state
    // Frozen for a while — unpleasant, not fatal.
    for (let now = 4_000; now <= 30_000; now += 2_000) {
      state = advanceWatchdog(state, sample({ currentTime: 10, readyState: 1 }), now).state
    }
    // Then it moves again, and the clock must start over rather than carry
    // the stall forward into the next one.
    const out = advanceWatchdog(state, sample({ currentTime: 11, readyState: 4 }), 32_000)
    expect(out.verdict.failed).toBe(false)
    expect(out.state.waitingSince).toBe(32_000)
  })

  it('gives a burn-in the long deadline through the whole machine', () => {
    const burning = sample({ burningInSubtitles: true })
    expect(run(burning, STARTUP_DEADLINE_MS + 5_000).verdict.failed).toBe(false)
    expect(run(burning, BURN_IN_DEADLINE_MS + 5_000).verdict.failed).toBe(true)
  })

  it('starts over for a new stream', () => {
    // A retry, or a track change, is a fresh chance — not a continuation of
    // the wait that just failed.
    const state = freshWatchdog(1_000)
    expect(state.everPlayed).toBe(false)
    expect(state.waitingSince).toBe(1_000)
  })
})
