package modulecatalog

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	domaincatalog "github.com/domainry/praxis-console/internal/domain/modulecatalog"
)

func TestModuleCatalogResponseIsReadOnlyAndHardened(t *testing.T) {
	handler := NewHandler(domaincatalog.Empty())
	request := httptest.NewRequest(http.MethodGet, "/api/console/modules", nil)
	response := httptest.NewRecorder()
	handler.ServeCatalog(response, request)
	if response.Code != http.StatusOK || response.Header().Get("Cache-Control") != "no-store" ||
		response.Header().Get("X-Content-Type-Options") != "nosniff" || response.Header().Get("Referrer-Policy") != "no-referrer" ||
		response.Header().Get("Content-Security-Policy") != "default-src 'none'; frame-ancestors 'none'; base-uri 'none'" ||
		response.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("status=%d headers=%v", response.Code, response.Header())
	}
	var catalog domaincatalog.Catalog
	if err := json.Unmarshal(response.Body.Bytes(), &catalog); err != nil {
		t.Fatal(err)
	}
	if catalog.Schema != domaincatalog.Schema || catalog.Modules == nil || len(catalog.Modules) != 0 {
		t.Fatalf("catalog=%+v", catalog)
	}
}

func TestModuleCatalogRejectsQueryInput(t *testing.T) {
	handler := NewHandler(domaincatalog.Empty())
	request := httptest.NewRequest(http.MethodGet, "/api/console/modules?entry=https://evil.example/module.js", nil)
	response := httptest.NewRecorder()
	handler.ServeCatalog(response, request)
	if response.Code != http.StatusBadRequest {
		t.Fatalf("status=%d body=%q", response.Code, response.Body.String())
	}
}
