# PKHeX save parser worker

This isolated .NET 10 worker reads a PKHeX-supported Pokémon save and emits a
small JSON document for the nuzlocke.app importer. It does not edit the save.
Raw stdin is parsed directly from memory; no temporary save file is created.
PKHeX receives only the fixed virtual filename `upload.sav`, allowing its
extension-aware handlers to run without trusting or exposing an upload name.

## Build and test

```sh
dotnet restore tools/pkhex-parser/PkhexParser.csproj --locked-mode
dotnet build tools/pkhex-parser/PkhexParser.csproj -c Release --no-restore
dotnet test tools/pkhex-parser/PkhexParser.Tests/PkhexParser.Tests.csproj -c Release
```

The worker targets .NET 10 and pins the current official `PKHeX.Core` 26.7.7
package with an exact version and lock file, so dependency updates are intentional.

## CLI contract

```text
pkhex-parser [<save-path>|-]
```

- No argument or `-`: read raw binary bytes from stdin.
- One path: read that save file.
- `--help` or `-h`: print usage.
- Input is capped at 64 MiB and empty input is rejected.
- Successful JSON is written to stdout as one line. Diagnostics are written to
  stderr as one-line `{ "code": ..., "message": ... }` JSON, never to stdout.

Exit codes are `0` success, `2` invalid usage, `3` input/read failure, `4`
unrecognized or unsupported save, and `5` unexpected parsing failure.

Examples:

```sh
dotnet run --project tools/pkhex-parser/PkhexParser.csproj -- game.sav
cat game.sav | dotnet run --project tools/pkhex-parser/PkhexParser.csproj -- -
```

For a Linux deployment, a self-contained worker can be created with:

```sh
dotnet publish tools/pkhex-parser/PkhexParser.csproj -c Release \
  -r linux-x64 --self-contained true
```

Or build the pinned .NET 10 container (the context must be this directory):

```sh
docker build -t nuzlocke-pkhex-parser tools/pkhex-parser
docker run --rm -i nuzlocke-pkhex-parser < game.sav
```

The container build restores in locked mode and runs the worker tests before
publishing the runtime image.

## Output schema (version 1)

The root object contains:

- `schemaVersion`: currently `1`.
- `source`: byte length and SHA-256 of the uploaded save.
- `save`: detected generation/version, PKHeX save type, trainer/language, and
  save-checksum status.
- `party`: current nonempty party slots in party order.
- `boxes`: only boxes containing Pokémon; each Pokémon retains its zero-based
  `slot` and each box retains its zero-based `index`.
- `warnings`: limitations detected while projecting the data.

Each Pokémon includes numeric and English display values for species, form,
nature, and met/egg location; nickname, shiny/egg state, level, origin game,
format generation, original trainer, and checksum status. The top-level
`personalityValue`, `encryptionConstant`, and `trainerId` fields are uppercase
eight-digit hexadecimal values for deterministic identity matching. Use numeric
IDs for route mapping; names are display/fallback data. Slot and box indexes are
deliberately zero-based.

Met-location names are resolved with PKHeX.Core using the Pokémon's origin game
and format. Generation I has no caught-location field, Gold/Silver do not retain
one, and transferred Pokémon may have overwritten locations. Those cases are
reported but cannot be reconstructed from the save alone. Released Pokémon,
missed encounters, and tracker-specific death state also cannot be inferred.

Official games supported by the pinned PKHeX.Core release are in scope. ROM
hacks, encrypted console saves, emulator containers unknown to PKHeX, and game
revisions newer than the pin may be rejected or require custom handling.

## License

See [NOTICE.md](NOTICE.md) and [LICENSE](LICENSE). This directory is
GPL-3.0-or-later because the executable links to GPL-licensed PKHeX.Core.
