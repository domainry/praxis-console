package consolemonitoring

import (
	"testing"
	"time"

	domain "github.com/domainry/praxis-console/internal/domain/consolemonitoring"
)

func TestRecorderKeepsTenantFactsIndependentAndWindowBounded(t *testing.T) {
	recorder := NewRecorder()
	now := time.Date(2026, 12, 11, 8, 0, 0, 0, time.UTC)
	record := func(tenant, principal string, kind domain.EventKind, outcome domain.Outcome, observedAt time.Time) {
		t.Helper()
		if err := recorder.Record(tenant, principal, domain.Event{Kind: kind, Outcome: outcome, ObservedAt: observedAt}); err != nil {
			t.Fatal(err)
		}
	}
	record("tenant-a-private", "user-a-secret", domain.EventModuleCatalog, domain.OutcomeSucceeded, now.Add(-time.Minute))
	record("tenant-a-private", "user-a-secret", domain.EventModuleCatalog, domain.OutcomeFailed, now.Add(-domain.ObservationWindow-time.Second))
	record("tenant-b-private", "user-b-secret", domain.EventModuleCatalog, domain.OutcomeFailed, now.Add(-time.Minute))
	record("tenant-a-private", "user-a-secret", domain.EventModuleCatalog, domain.OutcomeFailed, now.Add(time.Second))

	facts := recorder.Snapshot("tenant-a-private", now).Outcome(domain.EventModuleCatalog)
	if facts.Good != 1 || facts.Bad != 0 {
		t.Fatalf("tenant-a facts=%+v", facts)
	}
	other := recorder.Snapshot("tenant-b-private", now).Outcome(domain.EventModuleCatalog)
	if other.Good != 0 || other.Bad != 1 {
		t.Fatalf("tenant-b facts=%+v", other)
	}
	installation := recorder.InstallationSnapshot(now).Outcome(domain.EventModuleCatalog)
	if installation.Good != 1 || installation.Bad != 1 {
		t.Fatalf("installation facts=%+v", installation)
	}
}

func TestRecorderLimitsOnePrincipalWithoutEvictingAnotherTenant(t *testing.T) {
	recorder := NewRecorder()
	now := time.Date(2026, 12, 11, 8, 0, 0, 0, time.UTC)
	for index := 0; index < maximumEventsPerPrincipal; index++ {
		if err := recorder.Record("tenant-a", "noisy-user", domain.Event{Kind: domain.EventPageAvailability, Outcome: domain.OutcomeSucceeded, ObservedAt: now}); err != nil {
			t.Fatal(err)
		}
	}
	if err := recorder.Record("tenant-a", "noisy-user", domain.Event{Kind: domain.EventPageAvailability, Outcome: domain.OutcomeSucceeded, ObservedAt: now}); err != ErrRateLimited {
		t.Fatalf("rate limit error=%v", err)
	}
	if err := recorder.Record("tenant-b", "other-user", domain.Event{Kind: domain.EventPageAvailability, Outcome: domain.OutcomeSucceeded, ObservedAt: now}); err != nil {
		t.Fatal(err)
	}
	if facts := recorder.Snapshot("tenant-b", now).Outcome(domain.EventPageAvailability); facts.Good != 1 {
		t.Fatalf("tenant-b facts=%+v", facts)
	}
}
