package consolemonitoring

import (
	"context"
	"errors"
	"time"

	"github.com/domainry/domainry-monitoring-sdk/contract"
	"github.com/domainry/domainry-monitoring-sdk/modulehost"
	domain "github.com/domainry/praxis-console/internal/domain/consolemonitoring"
)

const (
	ownerKey      = "console"
	windowSeconds = int64(domain.ObservationWindow / time.Second)
)

var descriptor = contract.SealOwnerDescriptor(contract.OwnerDescriptor{
	Owner: ownerKey, Module: "praxis_console", Service: "praxis_console", Topology: "module", FreshnessSeconds: 30,
	CapacityKeys: []string{}, QueueKeys: []string{},
	DependencyKeys: []string{"console.identity"},
	SLOKeys: []string{
		"console.login_shell", "console.module_asset_load", "console.module_catalog", "console.page_availability",
	},
})

type Provider struct {
	facts domain.Facts
}

func NewTenantProvider(recorder *Recorder, tenantID string, observedAt time.Time) (*Provider, error) {
	if recorder == nil || tenantID == "" || observedAt.IsZero() {
		return nil, errors.New("Console monitoring provider configuration is invalid")
	}
	return newProvider(recorder.Snapshot(tenantID, observedAt))
}

func NewInstallationProvider(recorder *Recorder, observedAt time.Time) (*Provider, error) {
	if recorder == nil || observedAt.IsZero() {
		return nil, errors.New("Console monitoring provider configuration is invalid")
	}
	return newProvider(recorder.InstallationSnapshot(observedAt))
}

func (recorder *Recorder) TenantProvider(tenantID string, observedAt time.Time) (modulehost.Provider, error) {
	return NewTenantProvider(recorder, tenantID, observedAt)
}

func (recorder *Recorder) InstallationProvider(observedAt time.Time) (modulehost.Provider, error) {
	return NewInstallationProvider(recorder, observedAt)
}

func newProvider(facts domain.Facts) (*Provider, error) {
	if facts.ObservedAt.IsZero() {
		return nil, errors.New("Console monitoring facts are invalid")
	}
	return &Provider{facts: facts}, nil
}

func (*Provider) Descriptor() contract.OwnerDescriptor { return descriptor }

func (provider *Provider) Observe(context.Context) (contract.OwnerObservation, error) {
	if provider == nil || provider.facts.ObservedAt.IsZero() {
		return contract.OwnerObservation{}, errors.New("Console monitoring provider is unavailable")
	}
	facts := provider.facts
	observation := contract.OwnerObservation{
		Descriptor: descriptor, ObservedAt: facts.ObservedAt,
		Capacities: []contract.CapacityObservation{}, Queues: []contract.QueueObservation{},
		Dependencies: []contract.DependencyObservation{identityDependency(facts)},
		SLOInputs: []contract.SLOInput{
			slo("console.login_shell", facts.Outcome(domain.EventLoginShell), facts.ObservedAt),
			slo("console.module_asset_load", facts.Outcome(domain.EventModuleAssetLoad), facts.ObservedAt),
			slo("console.module_catalog", facts.Outcome(domain.EventModuleCatalog), facts.ObservedAt),
			slo("console.page_availability", facts.Outcome(domain.EventPageAvailability), facts.ObservedAt),
		},
		Controls: []contract.ControlDescriptor{},
	}
	observation.Status = ownerStatus(observation)
	observation = observation.Normalize()
	if err := observation.Validate(); err != nil {
		return contract.OwnerObservation{}, err
	}
	return observation, nil
}

func identityDependency(facts domain.Facts) contract.DependencyObservation {
	value := contract.DependencyObservation{Key: "console.identity", Owner: ownerKey, Kind: "identity", Required: true}
	outcomes := facts.Outcome(domain.EventIdentityDependency)
	if outcomes.Total() == 0 {
		value.Meta = contract.UnknownMeta("console_browser_observations", "events", "identity_not_observed")
		value.State = contract.DependencyUnknown
		return value
	}
	value.Meta = contract.AvailableMeta(facts.ObservedAt, "console_browser_observations", "events", windowSeconds)
	value.ErrorRatio = contract.Number(float64(outcomes.Bad) / float64(outcomes.Total()))
	switch {
	case outcomes.Bad == 0:
		value.State = contract.DependencyAvailable
	case outcomes.Good == 0:
		value.State = contract.DependencyUnavailable
	default:
		value.State = contract.DependencyDegraded
	}
	return value
}

func slo(key string, outcomes domain.OutcomeFacts, observedAt time.Time) contract.SLOInput {
	if outcomes.Total() == 0 {
		return contract.SLOInput{Key: key, Owner: ownerKey, Meta: contract.UnknownMeta("console_browser_observations", "events", "outcome_not_observed")}
	}
	return contract.SLOInput{
		Key: key, Owner: ownerKey,
		Meta:      contract.AvailableMeta(observedAt, "console_browser_observations", "events", windowSeconds),
		Objective: contract.Number(.99), Total: contract.Number(float64(outcomes.Total())),
		Good: contract.Number(float64(outcomes.Good)), Bad: contract.Number(float64(outcomes.Bad)),
	}
}

func ownerStatus(observation contract.OwnerObservation) contract.OwnerStatus {
	status := contract.OwnerStatusHealthy
	for _, dependency := range observation.Dependencies {
		if dependency.Required && dependency.State == contract.DependencyUnavailable {
			return contract.OwnerStatusUnavailable
		}
		if dependency.Required && dependency.State == contract.DependencyUnknown || dependency.State == contract.DependencyDegraded {
			status = contract.OwnerStatusDegraded
		}
	}
	for _, input := range observation.SLOInputs {
		if input.Bad != nil && *input.Bad > 0 {
			status = contract.OwnerStatusDegraded
		}
	}
	return status
}
