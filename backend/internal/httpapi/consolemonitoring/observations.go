package consolemonitoring

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/domainry/domainry-foundation/httpresponse"
	identitysdk "github.com/domainry/domainry-identity-sdk"
	monitoringdomain "github.com/domainry/praxis-console/internal/domain/consolemonitoring"
)

const observationContractVersion = "praxis-console-observation-event-v1"

type ObservationRecorder interface {
	Record(tenantID, principalID string, event monitoringdomain.Event) error
}

type ObservationHandler struct {
	recorder ObservationRecorder
	now      func() time.Time
}

func NewObservationHandler(recorder ObservationRecorder) *ObservationHandler {
	if recorder == nil {
		panic("Console monitoring recorder is required")
	}
	return &ObservationHandler{recorder: recorder, now: func() time.Time { return time.Now().UTC() }}
}

type observationRequest struct {
	ContractVersion string                     `json:"contract_version"`
	Kind            monitoringdomain.EventKind `json:"kind"`
	Outcome         monitoringdomain.Outcome   `json:"outcome"`
}

func (handler *ObservationHandler) RecordObservation(response http.ResponseWriter, request *http.Request) {
	setObservationHeaders(response.Header())
	identity, ok := identitysdk.RequestIdentityFromContext(request.Context())
	if !ok || !identity.Principal.Known || identity.Principal.TenantID == "" || identity.Principal.UserID == "" ||
		identity.Principal.User.UserID != identity.Principal.UserID || identity.Principal.Workload != nil {
		writeObservationError(response, request, http.StatusUnauthorized, "console.observation_identity_required", "请先登录")
		return
	}
	if !validObservationRequest(request) {
		writeObservationError(response, request, http.StatusBadRequest, "console.observation_request_invalid", "请求内容无效")
		return
	}
	request.Body = http.MaxBytesReader(response, request.Body, 512)
	decoder := json.NewDecoder(request.Body)
	decoder.DisallowUnknownFields()
	var input observationRequest
	if err := decoder.Decode(&input); err != nil {
		writeObservationError(response, request, http.StatusBadRequest, "console.observation_request_invalid", "请求内容无效")
		return
	}
	var trailing any
	if err := decoder.Decode(&trailing); !errors.Is(err, io.EOF) {
		writeObservationError(response, request, http.StatusBadRequest, "console.observation_request_invalid", "请求内容无效")
		return
	}
	if input.ContractVersion != observationContractVersion || !input.Kind.Valid() || !input.Outcome.Valid() {
		writeObservationError(response, request, http.StatusBadRequest, "console.observation_request_invalid", "请求内容无效")
		return
	}
	err := handler.recorder.Record(identity.Principal.TenantID, identity.Principal.UserID, monitoringdomain.Event{
		Kind: input.Kind, Outcome: input.Outcome, ObservedAt: handler.now().UTC(),
	})
	if errors.Is(err, monitoringdomain.ErrRateLimited) {
		writeObservationError(response, request, http.StatusTooManyRequests, "console.observation_rate_limited", "操作过于频繁，请稍后重试")
		return
	}
	if err != nil {
		writeObservationError(response, request, http.StatusServiceUnavailable, "console.observation_unavailable", "依赖服务暂时不可用")
		return
	}
	response.WriteHeader(http.StatusNoContent)
}

func writeObservationError(response http.ResponseWriter, request *http.Request, status int, code, message string) {
	httpresponse.WriteError(response, request, httpresponse.Failure{
		Status:  status,
		Code:    code,
		Message: message,
	})
}

func validObservationRequest(request *http.Request) bool {
	if request == nil || request.URL == nil || request.URL.RawQuery != "" || request.URL.RawPath != "" ||
		request.ContentLength <= 0 || request.ContentLength > 512 || len(request.TransferEncoding) != 0 ||
		!exactMediaType(request.Header.Values("Content-Type"), "application/json") ||
		len(request.Header.Values("Content-Encoding")) != 0 || len(request.Header.Values("Cookie")) != 0 {
		return false
	}
	for _, name := range []string{
		"X-Tenant-ID", "X-Domainry-Tenant-ID", "X-Praxis-Tenant-ID", "X-User-ID", "X-Domainry-User-ID",
		"X-Principal-ID", "X-Authorization-Revision", "Forwarded", "X-Forwarded-For", "X-Forwarded-Host", "X-Forwarded-Proto",
		"DPoP", "Idempotency-Key",
	} {
		if len(request.Header.Values(name)) != 0 {
			return false
		}
	}
	return sameOrigin(request)
}

func exactMediaType(values []string, expected string) bool {
	return len(values) == 1 && strings.EqualFold(strings.TrimSpace(values[0]), expected)
}

func sameOrigin(request *http.Request) bool {
	values := request.Header.Values("Origin")
	if len(values) == 0 {
		return true
	}
	if len(values) != 1 {
		return false
	}
	origin, err := url.Parse(strings.TrimSpace(values[0]))
	return err == nil && (origin.Scheme == "http" || origin.Scheme == "https") && origin.User == nil && origin.Host == request.Host && origin.Path == "" && origin.RawQuery == "" && origin.Fragment == ""
}

func setObservationHeaders(header http.Header) {
	header.Set("Cache-Control", "no-store")
	header.Set("Content-Security-Policy", "default-src 'none'; base-uri 'none'; frame-ancestors 'none'")
	header.Set("Referrer-Policy", "no-referrer")
	header.Set("X-Content-Type-Options", "nosniff")
}
