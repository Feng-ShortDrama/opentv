# Desktop security and release checks

## Credentials

The Electron main process uses asynchronous safeStorage after readiness. Only the managed sidecar has the child-process channel. The renderer receives masked provider status. A locked OS store, Linux basic_text, an IPC failure or a failed encryption round trip stops credential writes. Unlock the OS keychain or install a supported Linux secret service and retry. The previous file survives failed migration.

On the first provider read or settings write, the desktop replaces stored API keys with encrypted values bound to environment, provider ID, kind and URL. Standalone Node and stdio MCP cannot decrypt them. Use environment keys or a separate OPENTV_CONFIG_PATH for those processes. They preserve desktop ciphertext on unrelated settings changes. Standalone keys remain protected by file permissions. OpenTV uses private directories and atomic files with POSIX modes 0700 and 0600 or Windows SID ACLs. A pre-existing directory selected by a custom path keeps its permissions.

A production desktop imports the active Vela profile once into ~/.opentv/prod/desktop-account/config.json. Candidate sessions migrate their own private config in place. Logout leaves a signed-out marker to prevent silent reimport. Changes to shared accounts after import require a separate desktop logout and login. OpenTV leaves the external CLI and shared Open Design files untouched. Their owners must handle encryption and removal of any older plaintext. Revoking a shared token may still invalidate it in other apps.

Vela 0.1.14 needs a file for login and logout. Each command uses a private handoff directory. OpenTV encrypts the login result, deletes the directory on completion and removes abandoned handoffs on the next initialization of that account directory. Forced termination can leave a temporary plaintext file until cleanup. Identity and balance refresh use authenticated API calls without writing decrypted profiles. A fileless connector handoff is a follow-up for Vela.

## Renderer and package

The built SPA response pins the inline theme bootstrap with SHA-256. JSON bootstrap data remains inert. Inline styles support React layout. The UI origin gets sanitized clipboard writes and fullscreen. Embedded windows and devices are denied. Only listed destinations open in the system browser.

The afterPack hook flips five fuses and verifies the result before running the sidecar smoke. The candidate workflow compares the final ASAR header hash with the macOS plist and Windows PE resource. Linux has no equivalent embedded digest. Disabling the Node CLI inspector leaves Chromium CDP available. Packaged smoke uses loopback CDP on an ephemeral port. Native menu assertions run in the desktop update suite. Cookie encryption stays at its previous setting pending a profile migration test.

## Signed package checklist

1. On an approved test Mac and Windows account, install the candidate. Run the existing signature checks and run `node desktop/scripts/security.cjs "<app bundle or installed OpenTV.exe>"` from the checkout with locked desktop dependencies. Confirm the bundled sidecar, legacy Mac helper and stdio MCP start without system Node.
2. Use disposable credentials in the test profile. Upgrade a profile with a legacy API key and Vela profile, inspect only the field names and permissions, restart, test the provider, refresh the account and log out. Check the Windows folder and file with icacls. On Mac check Keychain behavior when locked. Verify no plaintext fallback or repeated silent sign-in.
3. Test theme restoration, both menu languages, copy, template previews, fullscreen, a canvas and MP4 export. Confirm blocked foreign redirects, camera, microphone, clipboard read and unlisted popups in both sessions.
4. On disposable copies only, modify the ASAR header. The verifier must reject both copies. Confirm the OS or Electron rejects launch and that the original still starts.

## Phase two proposal

Move server/index.mjs to utilityProcess.fork and replace process.send and shutdown messages with parentPort messaging. Verify environment selection, parent death, graceful stop, restart, FFmpeg, Photon WASM and native dependencies on all three platforms. Keep the credential channel private. Migrate managed stdio launchers, including legacy helper paths, to a supported system Node or a separately signed minimal runtime without inherited Apple permissions. Test upgrade and rollback with existing agent configurations before disabling RunAsNode and requiring its disabled state in CI. Place an authenticated manifest of critical app-server entry points and chunks inside the sealed ASAR and verify it before startup, especially on Windows. The current extraResources tree is outside ASAR coverage.
