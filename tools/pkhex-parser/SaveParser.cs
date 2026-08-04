// SPDX-License-Identifier: GPL-3.0-or-later

using System.Security.Cryptography;
using PKHeX.Core;

namespace NuzlockeApp.PkhexParser;

public static class SaveParser
{
    public const int SchemaVersion = 1;
    private const string VirtualSavePath = "upload.sav";

    public static ParserResultDto Parse(byte[] data)
    {
        ArgumentNullException.ThrowIfNull(data);
        var source = CreateSource(data);

        SaveFile? save;
        try
        {
            // A fixed virtual path lets extension-aware PKHeX handlers participate without
            // trusting or leaking a caller-supplied filename. The bytes remain in memory.
            save = SaveUtil.GetSaveFile(data.AsMemory(), VirtualSavePath);
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or IndexOutOfRangeException)
        {
            throw new UnsupportedSaveException();
        }

        if (save is null)
            throw new UnsupportedSaveException();

        return Project(save, source);
    }

    internal static ParserResultDto Project(SaveFile save, ReadOnlySpan<byte> source)
        => Project(save, CreateSource(source));

    private static ParserResultDto Project(SaveFile save, SourceDto source)
    {
        ArgumentNullException.ThrowIfNull(save);

        // The import contract deliberately emits stable English display names; numeric IDs remain authoritative.
        GameInfo.CurrentLanguage = GameLanguage.DefaultLanguage;
        GameInfo.Strings = GameInfo.GetStrings(GameLanguage.DefaultLanguage);

        var warnings = new List<string>();
        bool checksumsValid = SafeGet(() => save.ChecksumsValid, false);
        if (!checksumsValid)
            warnings.Add("The save reported invalid checksums; imported data may be incomplete or corrupt.");

        var party = ReadParty(save);
        var boxes = ReadBoxes(save);

        if (save.Generation <= 2)
            warnings.Add("Generation I/II save formats do not reliably retain encounter locations.");

        if (party.Any(p => !p.HasOriginalMetLocation) || boxes.Any(b => b.Pokemon.Any(p => !p.HasOriginalMetLocation)))
            warnings.Add("One or more Pokémon no longer retain their original met location after transfer.");

        int languageId = save.Language;
        var saveDto = new SaveDto(
            save.Generation,
            (int)save.Version,
            GameInfo.GetVersionName(save.Version),
            save.GetType().Name,
            save.OT,
            languageId,
            GetLanguageName(languageId),
            checksumsValid);

        return new ParserResultDto(
            SchemaVersion,
            source,
            saveDto,
            party,
            boxes,
            warnings);
    }

    private static SourceDto CreateSource(ReadOnlySpan<byte> source)
        => new(source.Length, Convert.ToHexString(SHA256.HashData(source)).ToLowerInvariant());

    private static IReadOnlyList<PokemonDto> ReadParty(SaveFile save)
    {
        if (!save.HasParty)
            return [];

        var result = new List<PokemonDto>(save.PartyCount);
        var party = save.PartyData;
        for (int slot = 0; slot < party.Count; slot++)
        {
            var pokemon = party[slot];
            if (pokemon.Species != 0)
                result.Add(ProjectPokemon(pokemon, slot));
        }

        return result;
    }

    private static IReadOnlyList<BoxDto> ReadBoxes(SaveFile save)
    {
        if (!save.HasBox || save.BoxCount == 0)
            return [];

        var result = new List<BoxDto>();
        var boxNames = BoxUtil.GetBoxNames(save);

        for (int box = 0; box < save.BoxCount; box++)
        {
            var pokemon = new List<PokemonDto>();
            var slots = save.GetBoxData(box);
            for (int slot = 0; slot < slots.Length; slot++)
            {
                var entity = slots[slot];
                if (entity.Species != 0)
                    pokemon.Add(ProjectPokemon(entity, slot));
            }

            if (pokemon.Count != 0)
                result.Add(new BoxDto(box, boxNames[box], pokemon));
        }

        return result;
    }

    private static PokemonDto ProjectPokemon(PKM pokemon, int slotIndex)
    {
        int natureId = (int)pokemon.Nature;
        GameVersion originVersion = pokemon.Version;

        return new PokemonDto(
            slotIndex,
            pokemon.Species,
            GetString(GameInfo.Strings.specieslist, pokemon.Species, $"Species {pokemon.Species}"),
            pokemon.Form,
            GetFormName(pokemon),
            pokemon.Nickname,
            pokemon.IsNicknamed,
            natureId,
            GetString(GameInfo.Strings.natures, natureId, pokemon.Nature.ToString()),
            pokemon.IsShiny,
            pokemon.IsEgg,
            SafeGet(() => pokemon.CurrentLevel, (byte)0),
            pokemon.MetLocation,
            GetLocationName(pokemon, isEggLocation: false),
            pokemon.EggLocation,
            GetLocationName(pokemon, isEggLocation: true),
            pokemon.HasOriginalMetLocation,
            pokemon.Generation,
            (int)originVersion,
            GameInfo.GetVersionName(originVersion),
            pokemon.Format,
            pokemon.OriginalTrainerName,
            pokemon.PID.ToString("X8"),
            pokemon.EncryptionConstant.ToString("X8"),
            pokemon.ID32.ToString("X8"),
            SafeGet(() => pokemon.ChecksumValid, false));
    }

    private static string GetFormName(PKM pokemon)
        => SafeGet(
            () => FormConverter.GetStringFromForm(
                pokemon.Species,
                pokemon.Form,
                GameInfo.Strings,
                GameInfo.GenderSymbolASCII,
                pokemon.Context),
            string.Empty);

    private static string GetLocationName(PKM pokemon, bool isEggLocation)
    {
        ushort location = isEggLocation ? pokemon.EggLocation : pokemon.MetLocation;
        return SafeGet(
            () => GameInfo.GetLocationName(
                isEggLocation,
                location,
                pokemon.Format,
                pokemon.Generation,
                pokemon.Version),
            string.Empty);
    }

    private static string GetLanguageName(int languageId)
    {
        string fallback = Enum.IsDefined(typeof(LanguageID), (byte)languageId)
            ? ((LanguageID)languageId).ToString()
            : $"Language {languageId}";
        return GetString(GameInfo.Strings.languageNames, languageId, fallback);
    }

    private static string GetString(IReadOnlyList<string> values, int index, string fallback)
        => (uint)index < (uint)values.Count && !string.IsNullOrWhiteSpace(values[index])
            ? values[index]
            : fallback;

    private static T SafeGet<T>(Func<T> getter, T fallback)
    {
        try
        {
            return getter();
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or IndexOutOfRangeException)
        {
            return fallback;
        }
    }
}

public sealed class UnsupportedSaveException() : Exception(
    "The input is not a PKHeX-supported save, is encrypted, or is from a newer unsupported game revision.");
