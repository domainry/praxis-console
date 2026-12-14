package main

import (
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/domainry/domainry-runtime/pkg/coderuntime"
	"github.com/domainry/domainry-runtime/pkg/runtimehost"
	"github.com/domainry/praxis-console/internal/composition"
)

var version = "development"

func main() {
	if len(os.Args) == 3 && os.Args[1] == "--healthcheck" {
		if err := runHealthcheck(os.Args[2]); err != nil {
			os.Exit(1)
		}
		os.Exit(0)
	}
	installDefaults()
	arguments := os.Args[1:]
	if len(arguments) == 0 || (arguments[0] != "check" && arguments[0] != "-h" && arguments[0] != "--help" && arguments[0] != coderuntime.WorkerArgument) {
		if err := validateDatabaseEnvironment(); err != nil {
			_, _ = fmt.Fprintln(os.Stderr, "praxis-console failed:", err)
			os.Exit(1)
		}
		if err := requireFrontendBundle(); err != nil {
			_, _ = fmt.Fprintln(os.Stderr, "praxis-console failed:", err)
			os.Exit(1)
		}
	}
	options, err := composition.Options(version)
	if err != nil {
		_, _ = fmt.Fprintln(os.Stderr, "praxis-console failed:", err)
		os.Exit(1)
	}
	os.Exit(runtimehost.RunCommand(arguments, os.Stdout, os.Stderr, options))
}

func requireFrontendBundle() error {
	executable, err := os.Executable()
	if err != nil {
		return fmt.Errorf("locate the packaged Console executable: %w", err)
	}
	archive := filepath.Join(filepath.Dir(executable), "..", "frontend", "source-owned-app.tar")
	info, err := os.Stat(archive)
	if err != nil {
		return fmt.Errorf("load the Console frontend package: %w", err)
	}
	if !info.Mode().IsRegular() || info.Size() == 0 {
		return fmt.Errorf("the Console frontend package must be a nonempty file")
	}
	return nil
}

func validateDatabaseEnvironment() error {
	if strings.TrimSpace(os.Getenv("DATABASE_DRIVER")) != "postgres" {
		return fmt.Errorf("DATABASE_DRIVER must be postgres")
	}
	if strings.TrimSpace(os.Getenv("APP_DB_PATH")) != "" || strings.TrimSpace(os.Getenv("DATABASE_URL")) != "" {
		return fmt.Errorf("APP_DB_PATH and DATABASE_URL are unsupported; configure DATABASE_DSN")
	}
	if strings.TrimSpace(os.Getenv("DATABASE_DSN")) == "" {
		return fmt.Errorf("DATABASE_DSN is required for PostgreSQL")
	}
	return nil
}

func installDefaults() {
	defaults := map[string]string{
		"PORT":            "31800",
		"HTTP_BIND_HOST":  "127.0.0.1",
		"DATABASE_DRIVER": "postgres",
		"APP_LOCALE":      "zh-CN",
	}
	if environment := strings.ToLower(strings.TrimSpace(os.Getenv("APP_ENV"))); environment != "production" && environment != "prod" {
		defaults["AUDIT_EXPORT_TOKEN_KEY"] = "praxis-console-local-audit-export-key-2026"
		defaults["IDENTITY_ENDPOINT"] = "http://127.0.0.1:8081"
		defaults["IDENTITY_ISSUER"] = "http://localhost:8081"
		defaults["IDENTITY_AUDIENCE"] = "praxis-console"
		defaults["EXTERNAL_IDENTITY_INSTALLATION_TENANT_ID"] = "tenant-default"
		defaults["IDENTITY_BROWSER_APPLICATION_CREDENTIAL"] = "praxis-console-local-browser-credential-2026"
		defaults["IDENTITY_BROWSER_RETURN_URLS"] = "http://127.0.0.1:31800/auth/callback,http://localhost:31800/auth/callback"
	}
	for name, value := range defaults {
		if strings.TrimSpace(os.Getenv(name)) == "" {
			_ = os.Setenv(name, value)
		}
	}
}

func runHealthcheck(target string) error {
	parsed, err := url.Parse(target)
	if err != nil || parsed.Scheme != "http" || parsed.Opaque != "" || parsed.User != nil {
		return errors.New("invalid healthcheck url")
	}
	switch parsed.Hostname() {
	case "127.0.0.1", "localhost":
	default:
		return errors.New("healthcheck host must be loopback")
	}
	client := &http.Client{
		Timeout: 2 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	response, err := client.Get(parsed.String())
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK && response.StatusCode != http.StatusNoContent {
		return fmt.Errorf("unexpected healthcheck status: %d", response.StatusCode)
	}
	return nil
}
