package modulecatalog

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestLoadSignedFilesVerifiesDeploymentCatalog(t *testing.T) {
	catalogPath, signaturePath, publicKeyPath := writeSignedTestCatalog(t, validTestCatalog())
	catalog, err := LoadSignedFiles(catalogPath, signaturePath, publicKeyPath)
	if err != nil {
		t.Fatal(err)
	}
	if len(catalog.Modules) != 1 || catalog.Modules[0].ModuleKey != "praxis-identity" {
		t.Fatalf("catalog=%+v", catalog)
	}
}

func TestLoadSignedFilesRejectsTamperingAndUnsafeFiles(t *testing.T) {
	t.Run("tampered catalog", func(t *testing.T) {
		catalogPath, signaturePath, publicKeyPath := writeSignedTestCatalog(t, validTestCatalog())
		value, err := os.ReadFile(catalogPath)
		if err != nil {
			t.Fatal(err)
		}
		value[len(value)-2] ^= 1
		if err := os.WriteFile(catalogPath, value, 0o600); err != nil {
			t.Fatal(err)
		}
		if _, err := LoadSignedFiles(catalogPath, signaturePath, publicKeyPath); err == nil {
			t.Fatal("tampered catalog accepted")
		}
	})

	t.Run("duplicate JSON member", func(t *testing.T) {
		catalog := validTestCatalog()
		value, err := json.Marshal(catalog)
		if err != nil {
			t.Fatal(err)
		}
		value = append([]byte(`{"schema":"praxis-console-module-catalog-v1",`), value[1:]...)
		catalogPath, signaturePath, publicKeyPath := writeSignedBytes(t, value)
		if _, err := LoadSignedFiles(catalogPath, signaturePath, publicKeyPath); err == nil {
			t.Fatal("duplicate JSON member accepted")
		}
	})

	t.Run("symlink", func(t *testing.T) {
		catalogPath, signaturePath, publicKeyPath := writeSignedTestCatalog(t, validTestCatalog())
		link := filepath.Join(t.TempDir(), "catalog-link.json")
		if err := os.Symlink(catalogPath, link); err != nil {
			t.Fatal(err)
		}
		if _, err := LoadSignedFiles(link, signaturePath, publicKeyPath); err == nil {
			t.Fatal("symlinked catalog accepted")
		}
	})

	t.Run("group writable", func(t *testing.T) {
		catalogPath, signaturePath, publicKeyPath := writeSignedTestCatalog(t, validTestCatalog())
		if err := os.Chmod(catalogPath, 0o620); err != nil {
			t.Fatal(err)
		}
		if _, err := LoadSignedFiles(catalogPath, signaturePath, publicKeyPath); err == nil {
			t.Fatal("group-writable catalog accepted")
		}
	})
}

func TestLoadFromEnvironmentFailsClosedOnPartialTrustConfiguration(t *testing.T) {
	t.Setenv(catalogFileEnvironment, "/tmp/catalog.json")
	t.Setenv(signatureFileEnvironment, "")
	t.Setenv(publicKeyFileEnvironment, "")
	if _, err := LoadFromEnvironment(); err == nil {
		t.Fatal("partial trust configuration accepted")
	}
}

func writeSignedTestCatalog(t *testing.T, catalog Catalog) (string, string, string) {
	t.Helper()
	value, err := json.Marshal(catalog)
	if err != nil {
		t.Fatal(err)
	}
	return writeSignedBytes(t, value)
}

func writeSignedBytes(t *testing.T, value []byte) (string, string, string) {
	t.Helper()
	publicKey, privateKey, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	directory := t.TempDir()
	catalogPath := filepath.Join(directory, "catalog.json")
	signaturePath := filepath.Join(directory, "catalog.sig")
	publicKeyPath := filepath.Join(directory, "catalog.pub")
	for path, content := range map[string][]byte{
		catalogPath:   value,
		signaturePath: []byte(base64.RawURLEncoding.EncodeToString(ed25519.Sign(privateKey, value))),
		publicKeyPath: []byte(base64.RawURLEncoding.EncodeToString(publicKey)),
	} {
		if err := os.WriteFile(path, content, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return catalogPath, signaturePath, publicKeyPath
}
