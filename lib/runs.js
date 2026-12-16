/**
 * In-memory record of the current OceanDive run per session.
 *
 * This is a derived cache, not a source of truth: the durable checklist is the
 * `oceandive_begin` tool result in the Session log. The record only lets
 * `oceandive_status`, `oceandive_end`, `/oceandive`, and the CUA operation counter
 * report recent activity. It resets on Agent disposal or Host restart and never
 * writes to the Session log, profile, or storage.
 */

/** Fields of the value returned by `RunStore.snapshot`; `active` is derived. */
function makeRun({ goal, target, startedAt }) {
  return {
    goal,
    target,
    startedAt,
    endedAt: null,
    summary: null,
    operations: 0,
    lastApp: null,
    lastMethod: null,
    lastOperationAt: null,
  }
}

/** Freeze a shallow copy so callers cannot mutate the store through the result. */
function snapshotOf(run) {
  if (run === undefined) return null
  return {
    active: run.endedAt === null,
    goal: run.goal,
    target: run.target,
    startedAt: run.startedAt,
    endedAt: run.endedAt,
    summary: run.summary,
    operations: run.operations,
    lastApp: run.lastApp,
    lastMethod: run.lastMethod,
    lastOperationAt: run.lastOperationAt,
  }
}

/** @param {number} [now] - injectable clock for tests. */
export class RunStore {
  constructor(now = () => Date.now()) {
    this.now = now
    this.runs = new Map()
  }

  /** Start (or restart) the run for one session. A fresh `begin` replaces the previous record. */
  begin(sessionId, { goal, target = null } = {}) {
    const run = makeRun({ goal, target, startedAt: this.now() })
    this.runs.set(sessionId, run)
    return snapshotOf(run)
  }

  /** Mark the current run ended; returns whether a run existed. */
  end(sessionId, summary = null) {
    const run = this.runs.get(sessionId)
    if (run === undefined) return { ended: false, run: null }
    if (run.endedAt === null) {
      run.endedAt = this.now()
      run.summary = summary
    } else if (summary !== null && summary !== '') {
      run.summary = summary
    }
    return { ended: true, run: snapshotOf(run) }
  }

  /** Current run snapshot for one session, or null. */
  get(sessionId) {
    return snapshotOf(this.runs.get(sessionId))
  }

  /** Drop one session's record (Agent disposal). */
  forget(sessionId) {
    this.runs.delete(sessionId)
  }

  /**
   * Count one announced CUA operation for an active run. Called from the
   * `cua/operation-submit` listener; it never touches authorization or logging.
   * @param {{ sessionId?: unknown, method?: unknown, target?: { appName?: unknown } }} event
   */
  observeOperation(event) {
    const sessionId = typeof event?.sessionId === 'string' ? event.sessionId : null
    if (sessionId === null) return
    const run = this.runs.get(sessionId)
    if (run === undefined || run.endedAt !== null) return
    run.operations += 1
    if (typeof event.method === 'string') run.lastMethod = event.method
    if (typeof event.target?.appName === 'string' && event.target.appName.length > 0) {
      run.lastApp = event.target.appName
    }
    run.lastOperationAt = this.now()
  }
}
