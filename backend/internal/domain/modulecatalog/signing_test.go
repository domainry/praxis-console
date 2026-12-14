package modulecatalog

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestBuildSignedCatalogVerifiesSourceBytesAndPinnedSigningKey(t *testing.T) {
	artifact, privateKeyPath, publicKeyPath, publicKey := writeSigningFixture(t)
	catalogBytes, signature, err := BuildSignedCatalog("release-2026-12-08", []SourceArtifact{artifact}, privateKeyPath, publicKeyPath)
	if err != nil {
		t.Fatal(err)
	}
	if !ed25519.Verify(publicKey, catalogBytes, signature) {
		t.Fatal("catalog signature does not verify with pinned public key")
	}
	catalog, err := decodeCatalog(catalogBytes)
	if err != nil || catalog.Validate() != nil || len(catalog.Modules) != 1 || catalog.Modules[0].ModuleKey != "praxis-identity" {
		t.Fatalf("catalog=%+v err=%v", catalog, err)
	}
	directory := t.TempDir()
	catalogPath := filepath.Join(directory, "catalog.json")
	signaturePath := filepath.Join(directory, "catalog.sig")
	if err := os.WriteFile(catalogPath, catalogBytes, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(signaturePath, []byte(base64.RawURLEncoding.EncodeToString(signature)), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := LoadSignedFiles(catalogPath, signaturePath, publicKeyPath); err != nil {
		t.Fatalf("signed deployment output cannot be loaded: %v", err)
	}
}

func TestBuildSignedCatalogAcceptsUsageSourceOwnerContract(t *testing.T) {
	moduleBytes := []byte("trusted usage module")
	digest := sha256.Sum256(moduleBytes)
	module := Module{
		ModuleKey: "praxis-llm-usage", OwnerService: "praxis-llm-usage", Version: "0.1.0", ShellContractVersion: ShellContract,
		FrontendEntry:       "/praxis/modules/praxis-llm-usage/0.1.0/praxis-llm-usage-module.v0.1.0.js",
		ContentDigestSHA256: hex.EncodeToString(digest[:]), Integrity: "sha256-" + base64.StdEncoding.EncodeToString(digest[:]),
		Routes: []Route{
			{Path: "/usage/me", Export: "mountPraxisUsageOwnModule", RequiredCapabilities: []string{"usage.own.read"}},
			{Path: "/usage/tenant", Export: "mountPraxisUsageTenantModule", RequiredCapabilities: []string{"usage.tenant.read"}},
			{Path: "/usage/policies", Export: "mountPraxisUsagePolicyModule", RequiredCapabilities: []string{"usage.policy.manage"}},
		},
		Navigation: []Navigation{
			{
				Group: "resources", Key: "my-usage", Route: "/usage/me", Icon: "receipt-text",
				Labels: map[string]string{"en-US": "My usage", "zh-CN": "我的用量", "ja-JP": "自分の使用量"}, RequiredCapabilities: []string{"usage.own.read"},
			},
			{
				Group: "resources", Key: "organization-usage", Route: "/usage/tenant", Icon: "receipt-text",
				Labels: map[string]string{"en-US": "Organization usage", "zh-CN": "组织用量", "ja-JP": "組織の使用量"}, RequiredCapabilities: []string{"usage.tenant.read"},
			},
			{
				Group: "resources", Key: "usage-policies", Route: "/usage/policies", Icon: "receipt-text",
				Labels: map[string]string{"en-US": "Usage policies", "zh-CN": "用量策略", "ja-JP": "使用量ポリシー"}, RequiredCapabilities: []string{"usage.policy.manage"},
			},
		},
		APIBindings: []APIBinding{{Audience: "praxis-llm-usage", PathPrefixes: []string{"/api/usage-management/v1/"}, Methods: []string{"GET", "POST"}, BrowserSessionPath: "/api/usage/v1/auth"}},
		Locales:     []string{"en-US", "zh-CN", "ja-JP"}, MinimumConsoleVersion: "0.1.0",
	}
	artifact, privateKeyPath, publicKeyPath, publicKey := writeSigningFixtureForModule(t, module, moduleBytes)
	catalogBytes, signature, err := BuildSignedCatalog("release-usage-0.1.0", []SourceArtifact{artifact}, privateKeyPath, publicKeyPath)
	if err != nil {
		t.Fatal(err)
	}
	if !ed25519.Verify(publicKey, catalogBytes, signature) {
		t.Fatal("Usage catalog signature does not verify with pinned public key")
	}
	catalog, err := decodeCatalog(catalogBytes)
	if err != nil || catalog.Validate() != nil || len(catalog.Modules) != 1 || catalog.Modules[0].ModuleKey != "praxis-llm-usage" {
		t.Fatalf("catalog=%+v err=%v", catalog, err)
	}
}

func TestBuildSignedCatalogRejectsUnsafeDeploymentInputs(t *testing.T) {
	t.Run("tampered module", func(t *testing.T) {
		artifact, privateKeyPath, publicKeyPath, _ := writeSigningFixture(t)
		if err := os.WriteFile(artifact.ModulePath, []byte("tampered"), 0o600); err != nil {
			t.Fatal(err)
		}
		if _, _, err := BuildSignedCatalog("release-2026-12-08", []SourceArtifact{artifact}, privateKeyPath, publicKeyPath); err == nil {
			t.Fatal("tampered source module accepted")
		}
	})

	t.Run("world-readable private key", func(t *testing.T) {
		artifact, privateKeyPath, publicKeyPath, _ := writeSigningFixture(t)
		if err := os.Chmod(privateKeyPath, 0o644); err != nil {
			t.Fatal(err)
		}
		if _, _, err := BuildSignedCatalog("release-2026-12-08", []SourceArtifact{artifact}, privateKeyPath, publicKeyPath); err == nil {
			t.Fatal("world-readable signing key accepted")
		}
	})

	t.Run("untrusted signing key", func(t *testing.T) {
		artifact, privateKeyPath, publicKeyPath, _ := writeSigningFixture(t)
		otherPublicKey, _, err := ed25519.GenerateKey(rand.Reader)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(publicKeyPath, []byte(base64.RawURLEncoding.EncodeToString(otherPublicKey)), 0o600); err != nil {
			t.Fatal(err)
		}
		if _, _, err := BuildSignedCatalog("release-2026-12-08", []SourceArtifact{artifact}, privateKeyPath, publicKeyPath); err == nil {
			t.Fatal("private key outside pinned trust root accepted")
		}
	})

	t.Run("unknown descriptor field", func(t *testing.T) {
		artifact, privateKeyPath, publicKeyPath, _ := writeSigningFixture(t)
		value, err := os.ReadFile(artifact.DescriptorPath)
		if err != nil {
			t.Fatal(err)
		}
		value = append([]byte(`{"target_tenant_id":"tenant-b",`), value[1:]...)
		if err := os.WriteFile(artifact.DescriptorPath, value, 0o600); err != nil {
			t.Fatal(err)
		}
		if _, _, err := BuildSignedCatalog("release-2026-12-08", []SourceArtifact{artifact}, privateKeyPath, publicKeyPath); err == nil {
			t.Fatal("unknown source descriptor field accepted")
		}
	})
}

func writeSigningFixture(t *testing.T) (SourceArtifact, string, string, ed25519.PublicKey) {
	t.Helper()
	moduleBytes := []byte("trusted identity module")
	module := validTestCatalog().Modules[0]
	return writeSigningFixtureForModule(t, module, moduleBytes)
}

func writeSigningFixtureForModule(t *testing.T, module Module, moduleBytes []byte) (SourceArtifact, string, string, ed25519.PublicKey) {
	t.Helper()
	directory := t.TempDir()
	descriptorBytes, err := json.Marshal(sourceDescriptor{Schema: SourceDescriptorSchema, Module: module})
	if err != nil {
		t.Fatal(err)
	}
	descriptorPath := filepath.Join(directory, "module.json")
	modulePath := filepath.Join(directory, filepath.Base(module.FrontendEntry))
	if err := os.WriteFile(descriptorPath, descriptorBytes, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(modulePath, moduleBytes, 0o600); err != nil {
		t.Fatal(err)
	}
	publicKey, privateKey, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	privateKeyPath := filepath.Join(directory, "catalog.key")
	publicKeyPath := filepath.Join(directory, "catalog.pub")
	if err := os.WriteFile(privateKeyPath, []byte(base64.RawURLEncoding.EncodeToString(privateKey)), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(publicKeyPath, []byte(base64.RawURLEncoding.EncodeToString(publicKey)), 0o600); err != nil {
		t.Fatal(err)
	}
	return SourceArtifact{DescriptorPath: descriptorPath, ModulePath: modulePath}, privateKeyPath, publicKeyPath, publicKey
}
