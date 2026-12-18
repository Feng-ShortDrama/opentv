# Rebuilding the standalone resolver

OpenTV runs the upstream yt-dlp program as a separate process. The file
`yt-dlp.json` identifies the distributed inputs **before** platform signing.
`resolver-sources.lock` lists source filenames, SHA-256 digests and origins.
The release archive includes the sources directly. No OpenTV credentials are
needed to unpack them.

Extract the tagged yt-dlp archive and start with its `.github/workflows/build.yml`.
The upstream build uses `bundle/requirements` for locked Python dependencies,
`bundle/pyinstaller.py` for packaging and `bundle/docker` for Linux builds.
Use the macOS universal2, Windows AMD64 or Linux x86_64 job as appropriate.
The Windows bootloader build recipe is in `pyinstaller-builds.tar.gz`.
OpenTV stages the resulting standalone program unmodified before signing.

For the 2026.12.12 binaries, macOS uses CPython 3.15.2 and OpenSSL 3.5.9.
Windows and Linux use CPython 3.14.11 and OpenSSL 3.5.10. The Linux cryptography
extension additionally bundles OpenSSL 4.1.1. The source collection covers
all three targets together, including alternative versions for platform builds.
It does not reproduce publisher signatures or Apple notarization.
