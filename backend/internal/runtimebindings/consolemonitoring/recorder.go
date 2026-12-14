package consolemonitoring

import (
	"crypto/sha256"
	"errors"
	"sync"
	"time"

	domain "github.com/domainry/praxis-console/internal/domain/consolemonitoring"
)

const (
	maximumTenants            = 1024
	maximumEventsPerTenant    = 4096
	maximumEventsPerPrincipal = 120
	principalRateWindow       = time.Minute
)

var ErrRateLimited = domain.ErrRateLimited

type storedEvent struct {
	event           domain.Event
	principalDigest [sha256.Size]byte
}

type tenantEvents struct {
	events   []storedEvent
	lastSeen time.Time
}

type Recorder struct {
	mu      sync.Mutex
	tenants map[[sha256.Size]byte]*tenantEvents
}

func NewRecorder() *Recorder {
	return &Recorder{tenants: make(map[[sha256.Size]byte]*tenantEvents)}
}

func (recorder *Recorder) Record(tenantID, principalID string, event domain.Event) error {
	if recorder == nil || tenantID == "" || principalID == "" || !event.Valid() {
		return errors.New("Console observation event is invalid")
	}
	tenantDigest := digest("praxis-console-monitoring-tenant-v1", tenantID)
	principalDigest := digest("praxis-console-monitoring-principal-v1", tenantID+"\x00"+principalID)
	cutoff := event.ObservedAt.Add(-principalRateWindow)

	recorder.mu.Lock()
	defer recorder.mu.Unlock()
	bucket := recorder.tenants[tenantDigest]
	if bucket == nil {
		if len(recorder.tenants) >= maximumTenants {
			recorder.evictOldestTenant()
		}
		bucket = &tenantEvents{}
		recorder.tenants[tenantDigest] = bucket
	}
	principalEvents := 0
	for index := len(bucket.events) - 1; index >= 0; index-- {
		current := bucket.events[index]
		if !current.event.ObservedAt.Before(cutoff) && current.principalDigest == principalDigest {
			principalEvents++
		}
	}
	if principalEvents >= maximumEventsPerPrincipal {
		return ErrRateLimited
	}
	if len(bucket.events) == maximumEventsPerTenant {
		copy(bucket.events, bucket.events[1:])
		bucket.events = bucket.events[:maximumEventsPerTenant-1]
	}
	bucket.events = append(bucket.events, storedEvent{event: event, principalDigest: principalDigest})
	bucket.lastSeen = event.ObservedAt
	return nil
}

func (recorder *Recorder) Snapshot(tenantID string, observedAt time.Time) domain.Facts {
	facts := domain.Facts{ObservedAt: observedAt.UTC(), Outcomes: make(map[domain.EventKind]domain.OutcomeFacts)}
	if recorder == nil || tenantID == "" || observedAt.IsZero() {
		return facts
	}
	tenantDigest := digest("praxis-console-monitoring-tenant-v1", tenantID)
	cutoff := observedAt.Add(-domain.ObservationWindow)
	recorder.mu.Lock()
	defer recorder.mu.Unlock()
	bucket := recorder.tenants[tenantDigest]
	if bucket == nil {
		return facts
	}
	for _, current := range bucket.events {
		if current.event.ObservedAt.Before(cutoff) || current.event.ObservedAt.After(observedAt) {
			continue
		}
		outcome := facts.Outcomes[current.event.Kind]
		if current.event.Outcome == domain.OutcomeSucceeded {
			outcome.Good++
		} else {
			outcome.Bad++
		}
		facts.Outcomes[current.event.Kind] = outcome
	}
	return facts
}

func (recorder *Recorder) InstallationSnapshot(observedAt time.Time) domain.Facts {
	facts := domain.Facts{ObservedAt: observedAt.UTC(), Outcomes: make(map[domain.EventKind]domain.OutcomeFacts)}
	if recorder == nil || observedAt.IsZero() {
		return facts
	}
	cutoff := observedAt.Add(-domain.ObservationWindow)
	recorder.mu.Lock()
	defer recorder.mu.Unlock()
	for _, bucket := range recorder.tenants {
		for _, current := range bucket.events {
			if current.event.ObservedAt.Before(cutoff) || current.event.ObservedAt.After(observedAt) {
				continue
			}
			outcome := facts.Outcomes[current.event.Kind]
			if current.event.Outcome == domain.OutcomeSucceeded {
				outcome.Good++
			} else {
				outcome.Bad++
			}
			facts.Outcomes[current.event.Kind] = outcome
		}
	}
	return facts
}

func (recorder *Recorder) evictOldestTenant() {
	var oldestDigest [sha256.Size]byte
	var oldestTime time.Time
	first := true
	for tenantDigest, bucket := range recorder.tenants {
		if first || bucket.lastSeen.Before(oldestTime) {
			oldestDigest, oldestTime, first = tenantDigest, bucket.lastSeen, false
		}
	}
	if !first {
		delete(recorder.tenants, oldestDigest)
	}
}

func digest(domainSeparator, value string) [sha256.Size]byte {
	hash := sha256.New()
	_, _ = hash.Write([]byte(domainSeparator))
	_, _ = hash.Write([]byte{0})
	_, _ = hash.Write([]byte(value))
	var result [sha256.Size]byte
	copy(result[:], hash.Sum(nil))
	return result
}
