package consolemonitoring

import (
	"errors"
	"time"
)

const ObservationWindow = 5 * time.Minute

var ErrRateLimited = errors.New("Console observation rate limit exceeded")

type EventKind string

const (
	EventIdentityDependency EventKind = "identity_dependency"
	EventLoginShell         EventKind = "login_shell"
	EventModuleCatalog      EventKind = "module_catalog"
	EventModuleAssetLoad    EventKind = "module_asset_load"
	EventPageAvailability   EventKind = "page_availability"
)

func (kind EventKind) Valid() bool {
	switch kind {
	case EventIdentityDependency, EventLoginShell, EventModuleCatalog, EventModuleAssetLoad, EventPageAvailability:
		return true
	default:
		return false
	}
}

type Outcome string

const (
	OutcomeSucceeded Outcome = "succeeded"
	OutcomeFailed    Outcome = "failed"
)

func (outcome Outcome) Valid() bool {
	return outcome == OutcomeSucceeded || outcome == OutcomeFailed
}

type Event struct {
	Kind       EventKind
	Outcome    Outcome
	ObservedAt time.Time
}

func (event Event) Valid() bool {
	return event.Kind.Valid() && event.Outcome.Valid() && !event.ObservedAt.IsZero()
}

type OutcomeFacts struct {
	Good int
	Bad  int
}

func (facts OutcomeFacts) Total() int { return facts.Good + facts.Bad }

type Facts struct {
	ObservedAt time.Time
	Outcomes   map[EventKind]OutcomeFacts
}

func (facts Facts) Outcome(kind EventKind) OutcomeFacts {
	return facts.Outcomes[kind]
}
