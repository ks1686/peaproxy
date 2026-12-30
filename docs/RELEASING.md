# Releasing PeaProxy

The main copy is `https://gitlab.peapod.fyi/ks1686/peaproxy`, and GitHub is its mirror. Never push
to GitHub directly: a commit made only there stops the mirror.

Push the release commit and its signed `v*` tag ([the release key](#the-release-key)) to GitLab in one command, `git push origin main vX.Y.Z`,
and the mirror copies both to GitHub. GitLab limits how often it mirrors, so a tag pushed right after its
commit can stay behind. If it has not reached GitHub after a few minutes, use **Update now** under
Settings > Repository > Mirroring repositories. The `release` workflow first runs the
whole `ci` workflow as its `ci` job (the test matrix on Linux, macOS and
Windows, the race job with `goreleaser check`, and the UI smoke test). The
`goreleaser` job `needs: ci`, so nothing is built or published unless all of
it passes. GoReleaser then builds linux/darwin/windows × amd64/arm64,
publishes GitHub Release archives, and on stable tags pushes the Homebrew cask
to `ks1686/homebrew-tap` when `HOMEBREW_TAP_GITHUB_TOKEN` is set. The same tag
also publishes a Scoop manifest to `ks1686/scoop-bucket`
(`SCOOP_BUCKET_GITHUB_TOKEN`). Each publisher skips itself when its secret is
empty, so a release never breaks over a missing token. The AUR package
`peaproxy-bin` follows from the machine that makes the release.

```bash
peapod-key check                          # stop here if this fails
peapod-key tag vX.Y.Z -m "PeaProxy X.Y.Z"
git push origin main vX.Y.Z
# when the release workflow on GitHub is done; not for a prerelease:
peapod-key run scripts/aur/publish.sh X.Y.Z
```

## The release key

One SSH key, "pea pod", signs the tags and pushes the AUR package, from whichever
machine makes the release. Its fingerprint is
`SHA256:78K5dvVmhPBb34YnPipfV3UjYeoDJzWWQIF+vDkcqXk`. The private half is never a
file or a CI secret: an SSH agent holds it, and `RELEASE_AGENT` is the socket of
that agent. The maintainer's `peapod-key` command finds the agent and tests a real
signature. Without that command, set `RELEASE_AGENT` by hand, and sign with `SSH_AUTH_SOCK="$RELEASE_AGENT"`,
`gpg.format=ssh`, `user.signingkey=~/.ssh/peapod_release.pub` and
`Pea Pod <k.smires101@peapod.fyi>`; GitLab shows only that address as verified.
Tags up to `v3.4.0` are older than this key and stay as they are.

## macOS Developer ID + notarization

Darwin GitHub Release archives (and therefore Homebrew cask payloads) are
signed with **Developer ID Application** and notarized via App Store Connect
(GoReleaser → anchore/quill on `ubuntu-latest`). Bare CLI tools do not get a
stapled ticket the way a `.app`/`.dmg` does; Gatekeeper checks the notarization
ticket online. That is the same pattern as `ks1686/genv`.

Identity (do not substitute Apple Development):

```
Developer ID Application: KARIM SMIRES (7R2VPW8GH4)
```

Team ID: `7R2VPW8GH4`. The **Apple Development** identity is local-only and
must never be used for GitHub Releases or Homebrew.

Without the secrets below, GoReleaser skips `notarize.macos` and ships unsigned
Darwin binaries (previous behavior). GitHub Releases and the Homebrew tap
update still run.

### GitHub Actions secrets (`ks1686/peaproxy`)

Never commit `.p8`, `.p12`, or passphrases. Add these as **`release`
environment** secrets (same names as genv; paste values locally, do not
invent them). The `release` environment only deploys from `v*` tags, so
non-tag runs cannot read them:

| Secret | Contents |
| --- | --- |
| `MACOS_SIGN_P12` | base64 of the Developer ID Application `.p12` (export of `developer-id-application.p12`) |
| `MACOS_SIGN_PASSWORD` | password that opens the `.p12` (Keychain service `developer-id-p12` if that is how it is stored) |
| `MACOS_NOTARY_KEY` | base64 of the App Store Connect API `.p8` (`AuthKey_<KEY_ID>.p8`) |
| `MACOS_NOTARY_KEY_ID` | App Store Connect API Key ID |
| `MACOS_NOTARY_ISSUER_ID` | App Store Connect Issuer UUID |

Already required for the package publishers (repository secrets):

| Secret | Contents |
| --- | --- |
| `HOMEBREW_TAP_GITHUB_TOKEN` | fine-grained PAT with Contents: read+write on `ks1686/homebrew-tap` |
| `SCOOP_BUCKET_GITHUB_TOKEN` | fine-grained PAT with Contents: read+write on `ks1686/scoop-bucket` |

GoReleaser’s notarize step maps to the usual ASC API fields
(`APPLE_API_KEY_ID` / `APPLE_API_ISSUER_ID` / `APPLE_API_KEY_PATH` or a
base64 `.p8`): use the `MACOS_NOTARY_*` names above, not those aliases.

Helper (does not print secret values; `--env release` targets the environment):

```bash
# Password from Keychain (or omit the variable to be prompted, input hidden):
MACOS_P12_PASSWORD="$(security find-generic-password -w -s <item>)" \
./scripts/set-macos-signing-secrets.sh \
  --p12 /path/to/developer-id-application.p12 \
  --p8 /path/to/AuthKey_XXXXXXXXXX.p8 \
  --key-id XXXXXXXXXX \
  --issuer-id 00000000-0000-0000-0000-000000000000 \
  --env release
```

### Verify a Darwin artifact after the next release

```bash
codesign -dv --verbose=4 ./peaproxy
# Expect: Authority=Developer ID Application: KARIM SMIRES (7R2VPW8GH4)
#         TeamIdentifier=7R2VPW8GH4

# Bare CLI tools often report "does not seem to be an app" from spctl -a;
# that is normal. Prefer exec assessment / successful launch under quarantine:
spctl -a -t exec -vv ./peaproxy
./peaproxy --version
```

Local `go install` / `go run` builds are unsigned. Only tagged Release /
Homebrew darwin artifacts go through Developer ID + notary.

### Shared signing credentials

The Apple Developer ID Application certificate, App Store Connect API key, and
notarytool setup on Karim's Mac are shared with umbilical
([ks1686/umbilical](https://github.com/ks1686/umbilical), see
[docs/RELEASE.md](https://github.com/ks1686/umbilical/blob/main/docs/RELEASE.md))
and the other app (genv). Rotating, revoking or moving them can break the
other apps' signing, so test a signed build of genv, PeaProxy and umbilical
before any such change.

In this repo, Darwin signing and notarization run in CI: the tagged Release
workflow runs GoReleaser (anchore/quill on `ubuntu-latest`) using the
`MACOS_*` GitHub Actions secrets, which `scripts/set-macos-signing-secrets.sh`
uploads from the local `.p12` and `.p8`. If you rotate the certificate or API
key, re-upload these secrets here and update the other apps too. Keep the raw
key files out of the repo and out of any other CI.

## Scoop (`ks1686/scoop-bucket`)

GoReleaser's `scoops` block writes `peaproxy.json` to the root of
`ks1686/scoop-bucket` on stable tags. Both Windows zips land under
`architecture` (`64bit` + `arm64`) with their own sha256, so an arm64 machine
installs natively instead of falling back to x64 emulation. No `persist` is
declared: config lives in `%AppData%\peaproxy`, outside the Scoop app dir, so
`scoop uninstall` cannot take your accounts or secrets with it.

The bucket repo already exists; GoReleaser does not create it and the release
workflow's `GITHUB_TOKEN` cannot push to another repository. One-time:

1. Add `SCOOP_BUCKET_GITHUB_TOKEN` to `ks1686/peaproxy` → Settings → Secrets
   and variables → Actions: a fine-grained PAT with **Contents: read+write** on
   `ks1686/scoop-bucket` only. Do not reuse the Homebrew token unless it is
   also granted on that repo, and never paste a `gh` OAuth token (`gho_…`).

   ```bash
   gh secret set SCOOP_BUCKET_GITHUB_TOKEN < /path/to/token.txt
   ```

2. Leave `scoops.directory` unset so the manifest stays at the bucket root
   (`scoop install peaproxy` cannot find it otherwise). Do not add the
   `scoop-bucket` GitHub topic — that lists the bucket on scoop.sh.

With the secret missing, GoReleaser logs `skip_upload is set` and the rest of
the release still publishes.

## AUR (`peaproxy-bin`)

`scripts/aur/publish.sh` fills the version and the checksums of the GitHub
release into `scripts/aur/peaproxy-bin/` (`PKGBUILD` and `SRCINFO`) and pushes
both to `ssh://aur@aur.archlinux.org/peaproxy-bin.git` with the release key. The
package installs `peaproxy` to `/usr/bin/peaproxy` and carries
`provides=('peaproxy')` / `conflicts=('peaproxy')`, so it can never sit next to
a source build. Config stays in `~/.config/peaproxy`, the same path a Homebrew
or `go install` build uses.

```bash
peapod-key run scripts/aur/publish.sh X.Y.Z --dry-run   # everything except the push
peapod-key run scripts/aur/publish.sh X.Y.Z
```

- It needs the GitHub release to exist, and refuses prereleases and older versions.
- The AUR often drops connections. The script tries five times, over IPv4 only,
  and can be run again: a package that is already up to date is left alone.
- The AUR's host key is pinned in `scripts/aur/known_hosts`. Compare a new one
  with the fingerprints on <https://aur.archlinux.org/> before changing it.
- A change to `PKGBUILD` usually needs the same change in `SRCINFO`; on Arch,
  `makepkg --printsrcinfo` shows what it should be.

Verify from an Arch machine once the next stable tag lands:

```bash
paru -Sy genv-bin          # sanity: the known-good AUR path
paru -Sy peaproxy-bin
peaproxy --version         # expect the tag, not dev
```

## Dry-run packaging

```bash
goreleaser check
goreleaser release --clean --snapshot
```

Artifacts land in `./dist/`. Nothing is published. Snapshot skips notarization
unless `MACOS_SIGN_P12` is set in the environment.

Inspect the generated package metadata without publishing anything:

```bash
goreleaser check
goreleaser release --clean --snapshot --skip=publish
cat dist/scoop/peaproxy.json        # 64bit + arm64, hashes from checksums.txt
```
