package modulecatalog

import (
	"bytes"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
)

const (
	catalogFileEnvironment   = "PRAXIS_CONSOLE_MODULE_CATALOG_FILE"
	signatureFileEnvironment = "PRAXIS_CONSOLE_MODULE_CATALOG_SIGNATURE_FILE"
	publicKeyFileEnvironment = "PRAXIS_CONSOLE_MODULE_CATALOG_PUBLIC_KEY_FILE"
	maximumCatalogBytes      = 256 << 10
)

func LoadFromEnvironment() (Catalog, error) {
	paths := []string{
		strings.TrimSpace(os.Getenv(catalogFileEnvironment)),
		strings.TrimSpace(os.Getenv(signatureFileEnvironment)),
		strings.TrimSpace(os.Getenv(publicKeyFileEnvironment)),
	}
	configured := 0
	for _, path := range paths {
		if path != "" {
			configured++
		}
	}
	if configured == 0 {
		return Empty(), nil
	}
	if configured != len(paths) {
		return Catalog{}, errors.New("module catalog trust configuration is incomplete")
	}
	return LoadSignedFiles(paths[0], paths[1], paths[2])
}

func LoadSignedFiles(catalogPath, signaturePath, publicKeyPath string) (Catalog, error) {
	catalogBytes, err := readSafeFile(catalogPath, maximumCatalogBytes)
	if err != nil {
		return Catalog{}, fmt.Errorf("read module catalog: %w", err)
	}
	signatureBytes, err := readEncodedFile(signaturePath, ed25519.SignatureSize)
	if err != nil {
		return Catalog{}, fmt.Errorf("read module catalog signature: %w", err)
	}
	publicKeyBytes, err := readEncodedFile(publicKeyPath, ed25519.PublicKeySize)
	if err != nil {
		return Catalog{}, fmt.Errorf("read module catalog public key: %w", err)
	}
	if !ed25519.Verify(ed25519.PublicKey(publicKeyBytes), catalogBytes, signatureBytes) {
		return Catalog{}, errors.New("module catalog signature is invalid")
	}
	catalog, err := decodeCatalog(catalogBytes)
	if err != nil {
		return Catalog{}, err
	}
	if err := catalog.Validate(); err != nil {
		return Catalog{}, err
	}
	return catalog, nil
}

func readEncodedFile(path string, expectedSize int) ([]byte, error) {
	value, err := readSafeFile(path, 1024)
	if err != nil {
		return nil, err
	}
	decoded, err := base64.RawURLEncoding.DecodeString(strings.TrimSpace(string(value)))
	if err != nil || len(decoded) != expectedSize {
		return nil, errors.New("file does not contain the expected unpadded Base64URL value")
	}
	return decoded, nil
}

func readSafeFile(path string, maximum int64) ([]byte, error) {
	return readSafeFileWithMode(path, maximum, false)
}

func readPrivateFile(path string, maximum int64) ([]byte, error) {
	return readSafeFileWithMode(path, maximum, true)
}

func readSafeFileWithMode(path string, maximum int64, private bool) ([]byte, error) {
	if path == "" {
		return nil, errors.New("file path is empty")
	}
	metadata, err := os.Lstat(path)
	if err != nil {
		return nil, err
	}
	if metadata.Mode()&os.ModeSymlink != 0 || !metadata.Mode().IsRegular() || metadata.Mode().Perm()&0o022 != 0 {
		return nil, errors.New("file must be regular, non-symlinked, and not group/world writable")
	}
	if private && metadata.Mode().Perm()&0o077 != 0 {
		return nil, errors.New("private file must not be accessible by group or other users")
	}
	file, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	openedMetadata, err := file.Stat()
	if err != nil || !os.SameFile(metadata, openedMetadata) {
		return nil, errors.New("file changed while opening")
	}
	value, err := io.ReadAll(io.LimitReader(file, maximum+1))
	if err != nil {
		return nil, err
	}
	if int64(len(value)) > maximum {
		return nil, errors.New("file exceeds size limit")
	}
	return value, nil
}

func decodeCatalog(value []byte) (Catalog, error) {
	if err := rejectDuplicateJSONMembers(value); err != nil {
		return Catalog{}, err
	}
	decoder := json.NewDecoder(bytes.NewReader(value))
	decoder.DisallowUnknownFields()
	var catalog Catalog
	if err := decoder.Decode(&catalog); err != nil {
		return Catalog{}, fmt.Errorf("decode module catalog: %w", err)
	}
	if err := expectJSONEOF(decoder); err != nil {
		return Catalog{}, err
	}
	return catalog, nil
}

func rejectDuplicateJSONMembers(value []byte) error {
	decoder := json.NewDecoder(bytes.NewReader(value))
	if err := consumeJSONValue(decoder); err != nil {
		return fmt.Errorf("decode module catalog: %w", err)
	}
	return expectJSONEOF(decoder)
}

func consumeJSONValue(decoder *json.Decoder) error {
	token, err := decoder.Token()
	if err != nil {
		return err
	}
	delimiter, isDelimiter := token.(json.Delim)
	if !isDelimiter {
		return nil
	}
	switch delimiter {
	case '{':
		members := map[string]struct{}{}
		for decoder.More() {
			nameToken, err := decoder.Token()
			if err != nil {
				return err
			}
			name, ok := nameToken.(string)
			if !ok {
				return errors.New("JSON object member name is invalid")
			}
			if _, exists := members[name]; exists {
				return errors.New("JSON object contains duplicate member")
			}
			members[name] = struct{}{}
			if err := consumeJSONValue(decoder); err != nil {
				return err
			}
		}
		closing, err := decoder.Token()
		if err != nil || closing != json.Delim('}') {
			return errors.New("JSON object is not closed")
		}
	case '[':
		for decoder.More() {
			if err := consumeJSONValue(decoder); err != nil {
				return err
			}
		}
		closing, err := decoder.Token()
		if err != nil || closing != json.Delim(']') {
			return errors.New("JSON array is not closed")
		}
	default:
		return errors.New("JSON delimiter is invalid")
	}
	return nil
}

func expectJSONEOF(decoder *json.Decoder) error {
	if _, err := decoder.Token(); !errors.Is(err, io.EOF) {
		if err == nil {
			return errors.New("module catalog contains trailing JSON")
		}
		return err
	}
	return nil
}
