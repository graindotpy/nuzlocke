// SPDX-License-Identifier: GPL-3.0-or-later

using PKHeX.Core;
using System.Buffers.Binary;
using System.Security.Cryptography;
using Xunit;

namespace NuzlockeApp.PkhexParser.Tests;

public sealed class SaveParserTests
{
    [Fact]
    public void Parse_RejectsUnknownData()
    {
        Assert.Throws<UnsupportedSaveException>(() => SaveParser.Parse(new byte[123]));
    }

    [Fact]
    public void Project_PreservesPartyOrderAndSparseBoxSlots()
    {
        var save = new SAV7SM
        {
            Version = GameVersion.MN,
            Language = (int)LanguageID.English,
            OT = "Nuzlocke",
        };

        save.SetPartySlotAtIndex(CreatePokemon(25, "Sparky", 0x11111111, 10), 0);
        save.SetPartySlotAtIndex(CreatePokemon(133, "Scout", 0x22222222, 12), 1);
        save.SetBoxSlotAtIndex(CreatePokemon(1, "Seed", 0x33333333, 14), 2, 7);

        var result = SaveParser.Project(save, [1, 2, 3]);

        Assert.Equal(1, result.SchemaVersion);
        Assert.Equal("Nuzlocke", result.Save.TrainerName);
        Assert.Collection(
            result.Party,
            pokemon => Assert.Equal((0, (ushort)25, "Sparky"), (pokemon.Slot, pokemon.SpeciesId, pokemon.Nickname)),
            pokemon => Assert.Equal((1, (ushort)133, "Scout"), (pokemon.Slot, pokemon.SpeciesId, pokemon.Nickname)));

        var box = Assert.Single(result.Boxes);
        Assert.Equal(2, box.Index);
        var boxed = Assert.Single(box.Pokemon);
        Assert.Equal(7, boxed.Slot);
        Assert.Equal((ushort)1, boxed.SpeciesId);
        Assert.Equal("33333333", boxed.PersonalityValue);
    }

    [Fact]
    public void Parse_RecognizesACompletePkhexSaveFromBytes()
    {
        var save = new SAV7SM
        {
            Version = GameVersion.MN,
            Language = (int)LanguageID.English,
            OT = "ByteTest",
        };
        save.SetPartySlotAtIndex(CreatePokemon(7, "Shell", 0xABCDEF01, 6), 0);
        BinaryPrimitives.WriteUInt32LittleEndian(save.Data[^0x1F0..], 0x42454546);

        byte[] bytes = save.Write().ToArray();
        string expectedHash = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
        var result = SaveParser.Parse(bytes);

        Assert.Equal(7, result.Save.Generation);
        Assert.Equal("ByteTest", result.Save.TrainerName);
        Assert.Equal(bytes.Length, result.Source.SizeBytes);
        Assert.Equal(expectedHash, result.Source.Sha256);
        var pokemon = Assert.Single(result.Party);
        Assert.Equal((ushort)7, pokemon.SpeciesId);
        Assert.Equal("ABCDEF01", pokemon.PersonalityValue);
    }

    private static PK7 CreatePokemon(ushort species, string nickname, uint pid, ushort metLocation)
    {
        var pokemon = new PK7
        {
            Species = species,
            Nickname = nickname,
            IsNicknamed = true,
            Nature = Nature.Jolly,
            Version = GameVersion.MN,
            Language = (int)LanguageID.English,
            MetLocation = metLocation,
            PID = pid,
            EncryptionConstant = pid + 1,
            ID32 = 0x12345678,
            OriginalTrainerName = "Nuzlocke",
        };
        pokemon.CurrentLevel = 12;
        pokemon.RefreshChecksum();
        return pokemon;
    }
}
