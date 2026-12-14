package main

import (
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/domainry/praxis-console/internal/domain/modulecatalog"
)

func TestRunWritesLoadableAtomicDeploymentFiles(t *testing.T) {
	directory := t.TempDir()
	assetBytes := []byte("trusted identity module")
	digest := sha256.Sum256(assetBytes)
	descriptor := struct {
		Schema string `json:"schema"`
		modulecatalog.Module
	}{
		Schema: modulecatalog.SourceDescriptorSchema,
		Module: modulecatalog.Module{
			ModuleKey: "praxis-identity", OwnerService: "praxis-identity", Version: "0.1.0", ShellContractVersion: modulecatalog.ShellContract,
			FrontendEntry:       "/praxis/modules/praxis-identity/0.1.0/praxis-identity-module.v0.1.0.js",
			ContentDigestSHA256: hex.EncodeToString(digest[:]), Integrity: "sha256-" + base64.StdEncoding.EncodeToString(digest[:]),
			Routes: []modulecatalog.Route{{Path: "/identity/workload-keys", Export: "mountPraxisIdentityModule", RequiredCapabilities: []string{"praxis_service_workload_key.read"}}},
			Navigation: []modulecatalog.Navigation{{
				Group: "identity", Key: "workload-keys", Route: "/identity/workload-keys", Icon: "key-round",
				Labels: map[string]string{"en-US": "Workload keys", "zh-CN": "工作负载密钥", "ja-JP": "ワークロードキー"}, RequiredCapabilities: []string{"praxis_service_workload_key.read"},
			}},
			APIBindings: []modulecatalog.APIBinding{{Audience: "praxis-identity", PathPrefixes: []string{"/praxis/management/"}, Methods: []string{"GET", "POST"}, BrowserSessionPath: "/api/identity/v1/auth"}},
			Locales:     []string{"en-US", "zh-CN", "ja-JP"}, MinimumConsoleVersion: "0.1.0",
		},
	}
	descriptorBytes, err := json.Marshal(descriptor)
	if err != nil {
		t.Fatal(err)
	}
	descriptorPath := filepath.Join(directory, "module.json")
	assetPath := filepath.Join(directory, "praxis-identity-module.v0.1.0.js")
	privateKeyPath := filepath.Join(directory, "catalog.key")
	publicKeyPath := filepath.Join(directory, "catalog.pub")
	outputDirectory := filepath.Join(directory, "signed-catalog")
	catalogPath := filepath.Join(outputDirectory, "catalog.json")
	signaturePath := filepath.Join(outputDirectory, "catalog.sig")
	publicKey, privateKey, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	for path, value := range map[string][]byte{
		descriptorPath: descriptorBytes,
		assetPath:      assetBytes,
		privateKeyPath: []byte(base64.RawURLEncoding.EncodeToString(privateKey)),
		publicKeyPath:  []byte(base64.RawURLEncoding.EncodeToString(publicKey)),
	} {
		if err := os.WriteFile(path, value, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	var stdout bytes.Buffer
	var stderr bytes.Buffer
	err = run([]string{
		"-revision", "release-2026-12-08",
		"-descriptor", descriptorPath,
		"-module", assetPath,
		"-private-key", privateKeyPath,
		"-trusted-public-key", publicKeyPath,
		"-out-directory", outputDirectory,
	}, &stdout, &stderr)
	if err != nil {
		t.Fatalf("run: %v stderr=%q", err, stderr.String())
	}
	if stdout.String() != "signed 1 Source Owner module(s)\n" {
		t.Fatalf("stdout=%q", stdout.String())
	}
	if _, err := modulecatalog.LoadSignedFiles(catalogPath, signaturePath, publicKeyPath); err != nil {
		t.Fatalf("load signed output: %v", err)
	}
	metadata, err := os.Stat(outputDirectory)
	if err != nil {
		t.Fatal(err)
	}
	if metadata.Mode().Perm() != 0o700 {
		t.Fatalf("output directory mode=%v", metadata.Mode().Perm())
	}
	for _, path := range []string{catalogPath, signaturePath} {
		metadata, err = os.Stat(path)
		if err != nil {
			t.Fatal(err)
		}
		if metadata.Mode().Perm() != 0o600 {
			t.Fatalf("output path=%s mode=%v", path, metadata.Mode().Perm())
		}
	}
}
