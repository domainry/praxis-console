package modulecatalog

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

const (
	Schema          = "praxis-console-module-catalog-v1"
	ShellContract   = "praxis-console-shell-v1"
	ConsoleVersion  = "1.0.0"
	maximumModules  = 64
	maximumRoutes   = 32
	maximumBindings = 16
)

var (
	keyPattern          = regexp.MustCompile(`^[a-z][a-z0-9-]{1,63}$`)
	versionPattern      = regexp.MustCompile(`^[0-9]+\.[0-9]+\.[0-9]+$`)
	revisionPattern     = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$`)
	capabilityPattern   = regexp.MustCompile(`^[a-z][a-z0-9_.:-]{0,127}$`)
	exportPattern       = regexp.MustCompile(`^[A-Za-z_$][A-Za-z0-9_$]{0,127}$`)
	navigationGroups    = map[string]struct{}{"identity": {}, "resources": {}, "development": {}, "security": {}, "overview": {}}
	navigationIcons     = map[string]struct{}{"key-round": {}, "cpu": {}, "receipt-text": {}, "shield-check": {}, "activity": {}, "server": {}, "network": {}, "users": {}, "bot": {}, "fingerprint": {}, "lock-keyhole": {}, "laptop-key": {}, "workflow": {}, "boxes": {}, "search": {}}
	reservedShellRoutes = map[string]struct{}{"/overview": {}}
)

type Catalog struct {
	Schema        string   `json:"schema"`
	Revision      string   `json:"revision"`
	ShellContract string   `json:"shell_contract"`
	Modules       []Module `json:"modules"`
}

type Module struct {
	ModuleKey             string       `json:"module_key"`
	OwnerService          string       `json:"owner_service"`
	Version               string       `json:"version"`
	ShellContractVersion  string       `json:"shell_contract_version"`
	FrontendEntry         string       `json:"frontend_entry"`
	ContentDigestSHA256   string       `json:"content_digest_sha256"`
	Integrity             string       `json:"integrity"`
	Routes                []Route      `json:"routes"`
	Navigation            []Navigation `json:"navigation"`
	APIBindings           []APIBinding `json:"api_bindings"`
	Locales               []string     `json:"locales"`
	MinimumConsoleVersion string       `json:"minimum_console_version"`
}

type Route struct {
	Path                 string   `json:"path"`
	Export               string   `json:"export"`
	RequiredCapabilities []string `json:"required_capabilities"`
}

type Navigation struct {
	Group                string            `json:"group"`
	Key                  string            `json:"key"`
	Route                string            `json:"route"`
	Icon                 string            `json:"icon"`
	Labels               map[string]string `json:"labels"`
	RequiredCapabilities []string          `json:"required_capabilities"`
}

type APIBinding struct {
	Audience           string   `json:"audience"`
	PathPrefixes       []string `json:"path_prefixes"`
	Methods            []string `json:"methods"`
	BrowserSessionPath string   `json:"browser_session_path"`
}

func Empty() Catalog {
	return Catalog{Schema: Schema, Revision: "modules-disabled", ShellContract: ShellContract, Modules: []Module{}}
}

func (catalog Catalog) Validate() error {
	if !catalog.hasValidHeader() || !catalog.withinModuleLimit() {
		return errors.New("module catalog header is invalid")
	}
	moduleKeys := make(map[string]struct{}, len(catalog.Modules))
	routePaths := make(map[string]struct{})
	navigationKeys := make(map[string]struct{})
	for index, module := range catalog.Modules {
		if err := module.validate(); err != nil {
			return fmt.Errorf("module %d is invalid: %w", index, err)
		}
		if _, exists := moduleKeys[module.ModuleKey]; exists {
			return errors.New("module catalog contains duplicate module key")
		}
		moduleKeys[module.ModuleKey] = struct{}{}
		for _, route := range module.Routes {
			if _, exists := routePaths[route.Path]; exists {
				return errors.New("module catalog contains duplicate route")
			}
			routePaths[route.Path] = struct{}{}
		}
		for _, navigation := range module.Navigation {
			if _, exists := navigationKeys[navigation.Key]; exists {
				return errors.New("module catalog contains duplicate navigation key")
			}
			navigationKeys[navigation.Key] = struct{}{}
		}
	}
	return nil
}

func (catalog Catalog) hasValidHeader() bool {
	return catalog.Schema == Schema && catalog.ShellContract == ShellContract && revisionPattern.MatchString(catalog.Revision)
}

func (catalog Catalog) withinModuleLimit() bool {
	return len(catalog.Modules) <= maximumModules
}

func (module Module) validate() error {
	if !module.hasValidIdentity() || !module.supportsConsoleContract() || !module.hasValidCollectionCounts() || !module.hasValidArtifact() {
		return errors.New("module identity or artifact pin is invalid")
	}
	routes := make(map[string]Route, len(module.Routes))
	for _, route := range module.Routes {
		if !route.valid() {
			return errors.New("module route is invalid")
		}
		if _, reserved := reservedShellRoutes[route.Path]; reserved {
			return errors.New("module route conflicts with a reserved shell route")
		}
		if _, exists := routes[route.Path]; exists {
			return errors.New("module contains duplicate route")
		}
		routes[route.Path] = route
	}
	for _, navigation := range module.Navigation {
		if _, exists := navigationGroups[navigation.Group]; !exists {
			return errors.New("module navigation group is invalid")
		}
		if _, exists := navigationIcons[navigation.Icon]; !exists {
			return errors.New("module navigation icon is invalid")
		}
		if !navigation.valid() {
			return errors.New("module navigation is invalid")
		}
		route, exists := routes[navigation.Route]
		if !exists {
			return errors.New("module navigation references an unknown route")
		}
		if !slices.Equal(navigation.RequiredCapabilities, route.RequiredCapabilities) {
			return errors.New("module navigation capability does not match its route")
		}
	}
	audiences := make(map[string]struct{}, len(module.APIBindings))
	for _, binding := range module.APIBindings {
		if !binding.hasValidScope() || !binding.hasValidTransport() {
			return errors.New("module API binding is invalid")
		}
		if _, exists := audiences[binding.Audience]; exists {
			return errors.New("module contains duplicate API audience")
		}
		audiences[binding.Audience] = struct{}{}
		for _, prefix := range binding.PathPrefixes {
			if !routePath(prefix).validPathPrefix() || binding.prefixOverlapsSession(prefix) {
				return errors.New("module API path prefix is invalid")
			}
		}
	}
	if !exactLocales(module.Locales) {
		return errors.New("module locales are invalid")
	}
	return nil
}

func (module Module) hasValidIdentity() bool {
	return keyPattern.MatchString(module.ModuleKey) && keyPattern.MatchString(module.OwnerService) && versionPattern.MatchString(module.Version)
}

func (module Module) supportsConsoleContract() bool {
	return module.ShellContractVersion == ShellContract && versionPattern.MatchString(module.MinimumConsoleVersion) && compareVersions(module.MinimumConsoleVersion, ConsoleVersion) <= 0
}

func (module Module) hasValidCollectionCounts() bool {
	return module.hasValidRouteCount() && module.hasValidNavigationCount() && module.hasValidBindingCount()
}

func (module Module) hasValidRouteCount() bool {
	return len(module.Routes) > 0 && len(module.Routes) <= maximumRoutes
}

func (module Module) hasValidNavigationCount() bool {
	return len(module.Navigation) > 0 && len(module.Navigation) <= maximumRoutes
}

func (module Module) hasValidBindingCount() bool {
	return len(module.APIBindings) > 0 && len(module.APIBindings) <= maximumBindings
}

func (module Module) hasValidArtifact() bool {
	return routePath(module.FrontendEntry).validEntry(module.ModuleKey, module.Version) &&
		digestPin{hex: module.ContentDigestSHA256, integrity: module.Integrity}.valid()
}

func (route Route) valid() bool {
	return routePath(route.Path).valid() && exportPattern.MatchString(route.Export) && validCapabilities(route.RequiredCapabilities)
}

func (navigation Navigation) valid() bool {
	return keyPattern.MatchString(navigation.Key) && validCapabilities(navigation.RequiredCapabilities) && validLabels(navigation.Labels)
}

func (binding APIBinding) hasValidScope() bool {
	return keyPattern.MatchString(binding.Audience) && len(binding.PathPrefixes) > 0 && len(binding.PathPrefixes) <= maximumBindings
}

func (binding APIBinding) hasValidTransport() bool {
	return validMethods(binding.Methods) && routePath(binding.BrowserSessionPath).validBrowserSessionPath()
}

func (binding APIBinding) prefixOverlapsSession(prefix string) bool {
	return strings.HasPrefix(binding.BrowserSessionPath+"/", prefix) || strings.HasPrefix(prefix, binding.BrowserSessionPath+"/")
}

type routePath string

func (value routePath) hasValidLength() bool {
	return len(value) >= 2 && len(value) <= 512
}

func (value routePath) hasSingleLeadingSlash() bool {
	return strings.HasPrefix(string(value), "/") && !strings.HasPrefix(string(value), "//")
}

func (value routePath) hasSafeCharacters() bool {
	return !strings.Contains(string(value), "..") && !strings.ContainsAny(string(value), "?#\\\x00\r\n")
}

func (value routePath) valid() bool {
	return value.hasValidLength() && value.hasSingleLeadingSlash() && value.hasSafeCharacters()
}

func (value routePath) validEntry(moduleKey, version string) bool {
	return value.valid() && strings.HasSuffix(string(value), ".js") && strings.HasPrefix(string(value), "/praxis/modules/"+moduleKey+"/"+version+"/")
}

func (value routePath) validPathPrefix() bool {
	return value.valid() && strings.HasSuffix(string(value), "/")
}

func (value routePath) validBrowserSessionPath() bool {
	return value.valid() && strings.HasPrefix(string(value), "/api/") && !strings.HasSuffix(string(value), "/") && !strings.Contains(string(value), "%")
}

type digestPin struct {
	hex       string
	integrity string
}

func (pin digestPin) hasCanonicalLowerHex() bool {
	return strings.ToLower(pin.hex) == pin.hex
}

func (pin digestPin) matchesIntegrity() bool {
	digest, err := hex.DecodeString(pin.hex)
	return err == nil && len(digest) == sha256.Size && pin.integrity == "sha256-"+base64.StdEncoding.EncodeToString(digest)
}

func (pin digestPin) valid() bool {
	return pin.hasCanonicalLowerHex() && pin.matchesIntegrity()
}

type localizedLabel string

func (label localizedLabel) hasValidLength() bool {
	length := len([]rune(string(label)))
	return length >= 1 && length <= 80
}

func (label localizedLabel) hasSafeText() bool {
	return strings.TrimSpace(string(label)) == string(label) && !strings.ContainsAny(string(label), "<>&\x00\r\n")
}

func (label localizedLabel) valid() bool {
	return label.hasValidLength() && label.hasSafeText()
}

func validMethods(values []string) bool {
	if len(values) == 0 || len(values) > 8 {
		return false
	}
	allowed := map[string]struct{}{"GET": {}, "POST": {}, "PUT": {}, "PATCH": {}, "DELETE": {}}
	seen := make(map[string]struct{}, len(values))
	for _, value := range values {
		if _, exists := allowed[value]; !exists {
			return false
		}
		if _, exists := seen[value]; exists {
			return false
		}
		seen[value] = struct{}{}
	}
	return true
}

func validCapabilities(values []string) bool {
	if values == nil || len(values) > 64 {
		return false
	}
	seen := make(map[string]struct{}, len(values))
	for _, value := range values {
		if !capabilityPattern.MatchString(value) {
			return false
		}
		if _, exists := seen[value]; exists {
			return false
		}
		seen[value] = struct{}{}
	}
	return true
}

func validLabels(values map[string]string) bool {
	if len(values) != 3 {
		return false
	}
	for _, locale := range []string{"en-US", "zh-CN", "ja-JP"} {
		value, exists := values[locale]
		if !exists || !localizedLabel(value).valid() {
			return false
		}
	}
	return true
}

func exactLocales(values []string) bool {
	if len(values) != 3 {
		return false
	}
	expected := map[string]struct{}{"en-US": {}, "zh-CN": {}, "ja-JP": {}}
	for _, value := range values {
		if _, exists := expected[value]; !exists {
			return false
		}
		delete(expected, value)
	}
	return len(expected) == 0
}

func compareVersions(left, right string) int {
	leftParts := strings.Split(left, ".")
	rightParts := strings.Split(right, ".")
	for index := range 3 {
		leftValue, _ := strconv.ParseUint(leftParts[index], 10, 64)
		rightValue, _ := strconv.ParseUint(rightParts[index], 10, 64)
		if leftValue < rightValue {
			return -1
		}
		if leftValue > rightValue {
			return 1
		}
	}
	return 0
}
