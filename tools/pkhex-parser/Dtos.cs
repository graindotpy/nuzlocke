// SPDX-License-Identifier: GPL-3.0-or-later

namespace NuzlockeApp.PkhexParser;

public sealed record ParserResultDto(
    int SchemaVersion,
    SourceDto Source,
    SaveDto Save,
    IReadOnlyList<PokemonDto> Party,
    IReadOnlyList<BoxDto> Boxes,
    IReadOnlyList<string> Warnings);

public sealed record SourceDto(
    int SizeBytes,
    string Sha256);

public sealed record SaveDto(
    byte Generation,
    int VersionId,
    string VersionName,
    string SaveType,
    string TrainerName,
    int LanguageId,
    string LanguageName,
    bool ChecksumsValid);

public sealed record BoxDto(
    int Index,
    string Name,
    IReadOnlyList<PokemonDto> Pokemon);

public sealed record PokemonDto(
    int Slot,
    ushort SpeciesId,
    string SpeciesName,
    byte FormId,
    string FormName,
    string Nickname,
    bool IsNicknamed,
    int NatureId,
    string NatureName,
    bool IsShiny,
    bool IsEgg,
    byte CurrentLevel,
    ushort MetLocationId,
    string MetLocationName,
    ushort EggLocationId,
    string EggLocationName,
    bool HasOriginalMetLocation,
    byte OriginGeneration,
    int OriginVersionId,
    string OriginVersionName,
    byte FormatGeneration,
    string OriginalTrainerName,
    string PersonalityValue,
    string EncryptionConstant,
    string TrainerId,
    bool ChecksumValid);

public sealed record ParserErrorDto(
    string Code,
    string Message);
