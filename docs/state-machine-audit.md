# Runtime state-machine audit

This audit records the main stateful lifecycles found in the Mushroom browser runtime and the explicit transition model introduced in this refactor.

## What was implicit

| Area | Previously encoded as | Risk |
|---|---|---|
| Live data sweep | `sweepLock` plus `state.sweeping` | Two sources of truth could drift; an early return or exception could leave the UI locked or report the wrong status. |
| Arena fighter lifecycle | `koState = null / "launched" / "slain" / "gone"` | A missing value meant active, and arbitrary string assignments could skip lifecycle steps. |
| Arena clash | `activeClash` presence plus `koTriggered` | Whether a clash was approaching, had landed its KO, or was settling was hidden in a boolean and object presence. |
| Arena / WebGL scene loops | Separate `disposed`, visibility, document-hidden, and connection flags | The runnable state was derived from several flags in multiple callbacks; teardown and resume rules were duplicated. |
| Radio playback | A status string was assigned directly from media events and promise callbacks | Asynchronous media events could overwrite status without a defined transition policy. |
| Radio resources | `seedLoaded/seedLoading`, `atlasLoading`, and `liveBusy` | Independent flags could disagree and some failed resources could not retry. |
| Modal visibility | DOM `hidden` and `is-open` classes | Delayed animation callbacks could add an open class after a close operation. |
| Contender eligibility | `alive` boolean plus elimination metadata | Active membership and elimination history were separate mutable facts. |

## Explicit models added

The transition graphs live in `assets/js/state-machines.js`; the pure `transitionState` helper rejects invalid events without mutating the current state.

### Application boot

`snapshot-loading --SNAPSHOT_READY--> cache-loading --READY--> ready`

Boot readiness is no longer represented by two booleans. The snapshot-ready milestone and the fully initialized cache/runtime milestone are distinct states.

### Async resources

Resources use `idle`, `loading`, `ready`, `degraded`, and `error`. A resource can enter loading from idle or a terminal state, but duplicate starts while loading are rejected. Board series, the observatory live panel, bulk-live data, and per-window archive packs now use this model. Window packs own their individual status; one window's request no longer toggles a global loading flag for every window.

### WebAssembly initialization

`idle --START--> loading --SUCCESS--> ready`

`loading --FAILURE--> fallback --START--> loading` supports retries while retaining the JS fallback. The public `ready` and `loading` values are derived from the single phase, not independently mutated booleans.

### Refresh sweep

`idle --START--> running --FINISH--> idle`

There can be only one automatic or manual sweep at a time. The document-visibility guard runs before START, and the FINISH transition is in `finally`, so an early hidden-page return cannot strand the scheduler in running state.

### Fighter combat lifecycle

`active --RING_OUT--> ring-out --REMOVE--> removed`

`active --SLAY--> slain --REMOVE--> removed`

`ring-out/slain --REENTER--> active` is reserved for a fighter being brought back into a new clash presentation. This combat state is not used to decide arena membership: Observatory/session data still determines whether a contender belongs in the Top 10.

### Clash lifecycle

`idle --START--> approach --IMPACT--> resolving --FINISH--> idle`

An approach may also be cancelled. The phase, rather than a `koTriggered` boolean, controls the approach lock and UI label. A new clash is rejected while another is active.

### Visibility and disposal

Arena and Three.js loops use the same lifecycle vocabulary:

- `running`: frame loop may be scheduled.
- `offscreen`: pause because the container is outside the viewport.
- `background`: pause because the document is hidden.
- `disposed`: terminal state; no resume is allowed.

The observer and document events send explicit SHOW, OFFSCREEN, HIDE, and DISPOSE events. A visibility resume resets timing accumulators before scheduling frames.

### Radio playback

`idle`, `connecting`, `playing`, `paused`, and `error` are retained as display states, but all changes now pass through the playback transition graph. Media events and promise failures no longer write the status field directly.

### Radio resources

The radio seed, atlas, and live worldwide search use the shared resource lifecycle. Failed or degraded resources can retry; duplicate starts while loading are rejected. Live search always reaches a terminal status in `finally`.

### Modal visibility

The inspector drawer and command palette each use `closed <-> open`. Their public `isOpen` checks read the explicit state, and delayed animation callbacks verify that the modal is still open before applying CSS classes or moving focus.

### Contender eligibility

`active --ELIMINATE--> eliminated` is now the deterministic engine's explicit domain transition. Clash elimination and live pulse removals use this transition. The legacy `alive` property remains as a read-only derived getter for consumers that still read it; it is no longer the state source and direct writes are removed. This status controls data eligibility, while the separate visual fighter lifecycle controls KO animation.

## Remaining audit queue

The major boolean/nullable lifecycle flags in the browser runtime have explicit states and guarded transitions. Two follow-up hardening areas remain:

1. **Async request identity and stale responses:** resource states prevent duplicate concurrent loads per resource, but do not yet attach generation IDs or cancellation tokens. Where a user can change the requested window, query, or station while an earlier request is still in flight, a late response may still need to be ignored.
2. **Secondary view/UI lifecycles:** some smaller panels and visual controls still use direct DOM visibility or local booleans. They should only receive additional state machines where there are meaningful asynchronous transitions, races, or invariants—not merely to replace every UI boolean with an enum.

The transition-graph convention is now applied to refresh sweeps, application boot, async resources, WASM startup/fallback, radio playback and radio data loads, contender eligibility, fighter combat, clash phases, modal visibility, arena visibility, and Three.js scene visibility.
