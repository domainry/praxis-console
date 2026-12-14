package main

import (
	"encoding/base64"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/domainry/praxis-console/internal/domain/modulecatalog"
)

type repeatedFlag []string

func (values *repeatedFlag) String() string { return strings.Join(*values, ",") }
func (values *repeatedFlag) Set(value string) error {
	value = strings.TrimSpace(value)
	if value == "" {
		return errors.New("path is empty")
	}
	*values = append(*values, value)
	return nil
}

func main() {
	if err := run(os.Args[1:], os.Stdout, os.Stderr); err != nil {
		_, _ = fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(arguments []string, stdout io.Writer, stderr io.Writer) error {
	flags := flag.NewFlagSet("module-catalog-sign", flag.ContinueOnError)
	flags.SetOutput(stderr)
	var descriptors repeatedFlag
	var modules repeatedFlag
	flags.Var(&descriptors, "descriptor", "Source Owner module descriptor path; repeat once per module")
	flags.Var(&modules, "module", "Source Owner JavaScript module path; repeat in descriptor order")
	revision := flags.String("revision", "", "immutable deployment catalog revision")
	privateKey := flags.String("private-key", "", "unpadded Base64URL Ed25519 private key file")
	trustedPublicKey := flags.String("trusted-public-key", "", "pinned unpadded Base64URL Ed25519 public key file")
	outDirectory := flags.String("out-directory", "", "new staging directory for catalog.json and catalog.sig")
	if err := flags.Parse(arguments); err != nil {
		return err
	}
	if flags.NArg() != 0 || len(descriptors) == 0 || len(descriptors) != len(modules) ||
		strings.TrimSpace(*revision) == "" || strings.TrimSpace(*privateKey) == "" || strings.TrimSpace(*trustedPublicKey) == "" ||
		strings.TrimSpace(*outDirectory) == "" {
		return errors.New("revision, matching repeated descriptor/module paths, both key paths, and a new output directory are required")
	}
	sources := make([]modulecatalog.SourceArtifact, len(descriptors))
	for index := range descriptors {
		sources[index] = modulecatalog.SourceArtifact{DescriptorPath: descriptors[index], ModulePath: modules[index]}
	}
	catalog, signature, err := modulecatalog.BuildSignedCatalog(*revision, sources, *privateKey, *trustedPublicKey)
	if err != nil {
		return err
	}
	encodedSignature := append([]byte(base64.RawURLEncoding.EncodeToString(signature)), '\n')
	if err := writeOutputDirectory(*outDirectory, catalog, encodedSignature, *trustedPublicKey); err != nil {
		return err
	}
	_, err = fmt.Fprintf(stdout, "signed %d Source Owner module(s)\n", len(sources))
	return err
}

func writeOutputDirectory(directory string, catalog, signature []byte, trustedPublicKeyPath string) (result error) {
	directory = filepath.Clean(strings.TrimSpace(directory))
	if directory == "." || directory == string(filepath.Separator) {
		return errors.New("output directory is unsafe")
	}
	if err := os.Mkdir(directory, 0o700); err != nil {
		return fmt.Errorf("create new module catalog staging directory: %w", err)
	}
	complete := false
	defer func() {
		if !complete {
			_ = os.RemoveAll(directory)
		}
	}()
	catalogPath := filepath.Join(directory, "catalog.json")
	signaturePath := filepath.Join(directory, "catalog.sig")
	if err := writeAtomic(catalogPath, catalog); err != nil {
		return fmt.Errorf("write module catalog: %w", err)
	}
	if err := writeAtomic(signaturePath, signature); err != nil {
		return fmt.Errorf("write module catalog signature: %w", err)
	}
	if _, err := modulecatalog.LoadSignedFiles(catalogPath, signaturePath, trustedPublicKeyPath); err != nil {
		return fmt.Errorf("verify staged module catalog: %w", err)
	}
	directoryHandle, err := os.Open(directory)
	if err != nil {
		return err
	}
	if err := directoryHandle.Sync(); err != nil {
		_ = directoryHandle.Close()
		return err
	}
	if err := directoryHandle.Close(); err != nil {
		return err
	}
	complete = true
	return nil
}

func writeAtomic(path string, value []byte) error {
	path = strings.TrimSpace(path)
	directory := filepath.Dir(path)
	temporary, err := os.CreateTemp(directory, ".module-catalog-*")
	if err != nil {
		return err
	}
	temporaryPath := temporary.Name()
	defer os.Remove(temporaryPath)
	if err := temporary.Chmod(0o600); err != nil {
		_ = temporary.Close()
		return err
	}
	if _, err := temporary.Write(value); err != nil {
		_ = temporary.Close()
		return err
	}
	if err := temporary.Sync(); err != nil {
		_ = temporary.Close()
		return err
	}
	if err := temporary.Close(); err != nil {
		return err
	}
	return os.Rename(temporaryPath, path)
}
