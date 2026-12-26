package version

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

// This fork's releases carry upstream's version and a count of their own, and
// only such a tag starts the release workflow.
func TestVersionAndReleaseTrigger(t *testing.T) {
	if !regexp.MustCompile(`^\d+\.\d+\.\d+-strubio\.\d+$`).MatchString(Version) {
		t.Errorf("Version = %q, want <upstream version>-strubio.<N>", Version)
	}

	b, err := os.ReadFile("../.github/workflows/release.yml")
	if err != nil {
		t.Fatal(err)
	}
	_, on, _ := strings.Cut(string(b), "\non:\n")
	on, _, _ = strings.Cut(on, "\njobs:")
	tags := regexp.MustCompile(`(?m)^    tags:\n((?:      - .*\n)+)`).FindStringSubmatch(on)
	if tags == nil || strings.TrimSpace(tags[1]) != `- "v*-strubio.*"` {
		t.Errorf("release.yml starts on %q, want only v*-strubio.*", tags)
	}
	if strings.Contains(on, "branches:") {
		t.Error("release.yml starts on a branch push")
	}
}
