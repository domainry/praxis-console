package consolemonitoring

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/domainry/domainry-monitoring-sdk/contract"
	domain "github.com/domainry/praxis-console/internal/domain/consolemonitoring"
)

func TestProviderPublishesClosedConsoleSignalsWithoutSensitiveIdentifiers(t *testing.T) {
	recorder := NewRecorder()
	now := time.Date(2026, 12, 11, 8, 0, 0, 0, time.UTC)
	for _, event := range []domain.Event{
		{Kind: domain.EventIdentityDependency, Outcome: domain.OutcomeSucceeded, ObservedAt: now},
		{Kind: domain.EventLoginShell, Outcome: domain.OutcomeSucceeded, ObservedAt: now},
		{Kind: domain.EventModuleCatalog, Outcome: domain.OutcomeSucceeded, ObservedAt: now},
		{Kind: domain.EventModuleAssetLoad, Outcome: domain.OutcomeFailed, ObservedAt: now},
		{Kind: domain.EventPageAvailability, Outcome: domain.OutcomeSucceeded, ObservedAt: now},
	} {
		if err := recorder.Record("tenant-private", "user-private", event); err != nil {
			t.Fatal(err)
		}
	}
	provider, err := NewTenantProvider(recorder, "tenant-private", now)
	if err != nil {
		t.Fatal(err)
	}
	observation, err := provider.Observe(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if observation.Status != contract.OwnerStatusDegraded || len(observation.Dependencies) != 1 || len(observation.SLOInputs) != 4 {
		t.Fatalf("observation=%+v", observation)
	}
	encoded, err := json.Marshal(observation)
	if err != nil {
		t.Fatal(err)
	}
	text := string(encoded)
	for _, forbidden := range []string{"tenant-private", "user-private", "access_token", "frontend_entry", "prompt", "error_message"} {
		if strings.Contains(text, forbidden) {
			t.Fatalf("observation leaked %q: %s", forbidden, text)
		}
	}
}

func TestProviderKeepsUnobservedSignalsUnknownInsteadOfHealthyZeroes(t *testing.T) {
	now := time.Date(2026, 12, 11, 8, 0, 0, 0, time.UTC)
	provider, err := NewTenantProvider(NewRecorder(), "tenant-a", now)
	if err != nil {
		t.Fatal(err)
	}
	observation, err := provider.Observe(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if observation.Status != contract.OwnerStatusDegraded || observation.Dependencies[0].State != contract.DependencyUnknown {
		t.Fatalf("observation=%+v", observation)
	}
	for _, input := range observation.SLOInputs {
		if input.Meta.Known || input.Total != nil || input.Good != nil || input.Bad != nil {
			t.Fatalf("unobserved SLO was synthesized: %+v", input)
		}
	}
}
