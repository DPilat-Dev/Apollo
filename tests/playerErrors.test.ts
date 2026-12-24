import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'

/**
 * Rules about how the player has to stop waiting.
 *
 * The judgements live in `playbackErrors.ts` and have unit tests. What those
 * cannot see is whether anything calls them, and that is where this whole
 * class of bug lives: every path below was a spinner that spun for ever
 * precisely because the code that would have ended it did not exist or was
 * never reached.
 *
 * - An hls.js fatal error recovered unconditionally — `startLoad()` on every
 *   network fault, `recoverMediaError()` on every media fault, no counter. A
 *   transcode that had died looped between the two until the viewer left.
 * - Nothing had a deadline. A manifest that never answered, or a freeze that
 *   never thawed, produced no event at all, and an absent event cannot be
 *   handled.
 * - The watchdog not knowing about a burn-in would time out the one wait in
 *   this player that is legitimately minutes long, turning a working feature
 *   into a reported crash.
 *
 * None of those break a unit test, and all of them are visible in the source.
 * Same approach as `playerQuality` and `authGate`: a rule enforced by reading
 * the file, in a suite that mounts nothing.
 */
const SRC = path.resolve(import.meta.dirname, '../src')

/** Block and line comments removed, so prose about a rule is not read as code. */
const withoutComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

const code = (file: string) => withoutComments(readFileSync(path.join(SRC, file), 'utf8'))

const PLAYER = 'routes/Player.tsx'
const PLAYBACK = 'lib/playback.ts'

describe('hls.js recovery is bounded', () => {
  it('asks the rule whether to recover rather than always recovering', () => {
    expect(code(PLAYER)).toMatch(/assessRecovery\(/)
  })

  it('never calls a recovery without having asked first', () => {
    /*
      The actual bug. Both of these are hls.js's two ways back, and both used
      to run on every fatal error with nothing counting them. Each may appear
      only inside the branch the verdict opens.
    */
    const source = code(PLAYER)
    const recoveries = source.match(/startLoad\(\)|recoverMediaError\(\)/g) ?? []
    expect(recoveries.length).toBeGreaterThan(0)
    // One guarded block, holding both calls, is the only shape that passes.
    expect(source).toMatch(/action === 'recover'[\s\S]{0,400}recoverMediaError\(\)/)
  })

  it('puts the given-up message on the screen', () => {
    expect(code(PLAYER)).toMatch(/assessRecovery[\s\S]{0,600}setError\(/)
  })

  it('keeps the attempt history across renders', () => {
    // State would re-render the player on every blip and, worse, be stale
    // inside the hls callback that reads it.
    expect(code(PLAYER)).toMatch(/recoveriesRef\s*=\s*useRef/)
  })

  it('forgets the history when the stream changes', () => {
    // A new stream has not failed yet. Carrying a spent budget into it would
    // condemn the retry the viewer just asked for.
    expect(code(PLAYER)).toMatch(/recoveriesRef\.current = \[\]/)
  })
})

describe('a wait that never ends becomes an error', () => {
  it('asks the watchdog for a verdict', () => {
    expect(code(PLAYER)).toMatch(/advanceWatchdog\(/)
  })

  it('carries the watchdog state between ticks', () => {
    // Whether anything has played yet decides both the deadline and the
    // message. Rebuilt each tick it would always read as a stream that never
    // started, and would never reach a deadline at all.
    expect(code(PLAYER)).toMatch(/watchdogRef\s*=\s*useRef/)
    expect(code(PLAYER)).toMatch(/watchdogRef\.current = /)
  })

  it('starts the watchdog over for each new stream', () => {
    expect(code(PLAYER)).toMatch(/freshWatchdog\(/)
  })

  it('tells it when the server is burning in subtitles', () => {
    // Without this the PGS path — minutes of legitimate re-encoding, which
    // `playerLoading` exists to explain — is cut off as a failure.
    expect(code(PLAYER)).toMatch(/burningInSubtitles:\s*burnedSubIndex != null/)
  })

  it('reports the verdict as an error', () => {
    expect(code(PLAYER)).toMatch(/advanceWatchdog[\s\S]{0,400}setError\(/)
  })

  it('runs on a timer rather than hoping for an event', () => {
    /*
      The whole point. These failures are defined by the absence of events, so
      the check cannot be hung off one — it has to be something that fires
      while nothing else does.
    */
    expect(code(PLAYER)).toMatch(/setInterval\([\s\S]{0,900}advanceWatchdog/)
  })

  it('stops waiting once there is nothing to wait for', () => {
    // A timer left running past a successful start would eventually fail a
    // stream that is playing perfectly well.
    expect(code(PLAYER)).toMatch(/clearInterval/)
  })
})

describe('a refusal from the server is read as one', () => {
  it('checks the error code before choosing a source', () => {
    /*
      Order matters: with a code *and* no sources, checking sources first
      reports "no playable media source", which describes a symptom and sends
      whoever reads it looking in the wrong place.
    */
    const source = code(PLAYBACK)
    const refusalAt = source.indexOf('playbackErrorMessage')
    const sourceAt = source.indexOf('info.MediaSources?.[0]')
    expect(refusalAt).toBeGreaterThan(-1)
    expect(sourceAt).toBeGreaterThan(-1)
    expect(refusalAt).toBeLessThan(sourceAt)
  })

  it('throws it, so the query surfaces it like any other failure', () => {
    // The player already has an alert panel with Retry wired to query errors.
    // Throwing reuses all of it; returning a null plan would need new UI.
    expect(code(PLAYBACK)).toMatch(/if \(refusal\) throw new Error\(refusal\)/)
  })
})
