package modulecatalog

import (
	"bytes"
	"crypto/ed25519"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
)

const (
	SourceDescriptorSchema = "praxis-console-source-module-v1"
	maximumDescriptorBytes = 64 << 10
	maximumModuleBytes     = 16 << 20
)

type SourceArtifact struct {
	DescriptorPath string
	ModulePath     string
}

type sourceDescriptor struct {
	Schema string `json:"schema"`
	Module
}

func BuildSignedCatalog(
	revision string,
	sources []SourceArtifact,
	privateKeyPath string,
	trustedPublicKeyPath string,
) ([]byte, []byte, error) {
	if len(sources) == 0 || len(sources) > maximumModules {
		return nil, nil, errors.New("source artifact count is invalid")
	}
	modules := make([]Module, 0, len(sources))
	for index, source := range sources {
		module, err := loadSourceArtifact(source)
		if err != nil {
			return nil, nil, fmt.Errorf("source artifact %d is invalid: %w", index, err)
		}
		modules = append(modules, module)
	}
	catalog := Catalog{Schema: Schema, Revision: strings.TrimSpace(revision), ShellContract: ShellContract, Modules: modules}
	if err := catalog.Validate(); err != nil {
		return nil, nil, err
	}
	privateKey, err := readPrivateSigningKey(privateKeyPath)
	if err != nil {
		return nil, nil, err
	}
	trustedPublicKey, err := readEncodedFile(trustedPublicKeyPath, ed25519.PublicKeySize)
	if err != nil {
		return nil, nil, fmt.Errorf("read trusted module catalog public key: %w", err)
	}
	derivedPublicKey := privateKey.Public().(ed25519.PublicKey)
	if subtle.ConstantTimeCompare(derivedPublicKey, trustedPublicKey) != 1 {
		return nil, nil, errors.New("module catalog private key does not match the trusted public key")
	}
	value, err := json.MarshalIndent(catalog, "", "  ")
	if err != nil {
		return nil, nil, err
	}
	value = append(value, '\n')
	return value, ed25519.Sign(privateKey, value), nil
}

func loadSourceArtifact(source SourceArtifact) (Module, error) {
	descriptorBytes, err := readSafeFile(strings.TrimSpace(source.DescriptorPath), maximumDescriptorBytes)
	if err != nil {
		return Module{}, fmt.Errorf("read descriptor: %w", err)
	}
	if err := rejectDuplicateJSONMembers(descriptorBytes); err != nil {
		return Module{}, err
	}
	decoder := json.NewDecoder(bytes.NewReader(descriptorBytes))
	decoder.DisallowUnknownFields()
	var descriptor sourceDescriptor
	if err := decoder.Decode(&descriptor); err != nil {
		return Module{}, fmt.Errorf("decode source descriptor: %w", err)
	}
	if err := expectJSONEOF(decoder); err != nil {
		return Module{}, err
	}
	if descriptor.Schema != SourceDescriptorSchema || descriptor.Module.validate() != nil {
		return Module{}, errors.New("source descriptor contract is invalid")
	}
	moduleBytes, err := readSafeFile(strings.TrimSpace(source.ModulePath), maximumModuleBytes)
	if err != nil {
		return Module{}, fmt.Errorf("read source module: %w", err)
	}
	if filepath.Base(descriptor.FrontendEntry) != filepath.Base(source.ModulePath) {
		return Module{}, errors.New("source module filename does not match frontend entry")
	}
	digest := sha256.Sum256(moduleBytes)
	declaredDigest, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(descriptor.Integrity, "sha256-"))
	if err != nil || subtle.ConstantTimeCompare(digest[:], declaredDigest) != 1 {
		return Module{}, errors.New("source module bytes do not match descriptor integrity")
	}
	return descriptor.Module, nil
}

func readPrivateSigningKey(path string) (ed25519.PrivateKey, error) {
	value, err := readPrivateFile(strings.TrimSpace(path), 1024)
	if err != nil {
		return nil, fmt.Errorf("read module catalog private key: %w", err)
	}
	decoded, err := base64.RawURLEncoding.DecodeString(strings.TrimSpace(string(value)))
	if err != nil || len(decoded) != ed25519.PrivateKeySize {
		return nil, errors.New("module catalog private key must be an unpadded Base64URL Ed25519 private key")
	}
	return ed25519.PrivateKey(decoded), nil
}
