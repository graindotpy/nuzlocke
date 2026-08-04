// SPDX-License-Identifier: GPL-3.0-or-later

using PKHeX.Core;
using System.Buffers.Binary;
using System.Text.Json;
using Xunit;

namespace NuzlockeApp.PkhexParser.Tests;

public sealed class ParserCliTests
{
    [Fact]
    public async Task RunAsync_WritesMachineReadableErrorToStderrOnly()
    {
        using var input = new MemoryStream([1, 2, 3]);
        using var stdout = new StringWriter();
        using var stderr = new StringWriter();

        int exitCode = await ParserCli.RunAsync(
            [], input, stdout, stderr, CancellationToken.None);

        Assert.Equal(ParserCli.UnsupportedSave, exitCode);
        Assert.Equal(string.Empty, stdout.ToString());
        using var error = JsonDocument.Parse(stderr.ToString());
        Assert.Equal("unsupported_save", error.RootElement.GetProperty("code").GetString());
    }

    [Fact]
    public async Task RunAsync_EmitsTheVersionOneStdinContract()
    {
        var save = new SAV7SM
        {
            Version = GameVersion.MN,
            Language = (int)LanguageID.English,
            OT = "CliTest",
        };
        var pokemon = new PK7
        {
            Species = 25,
            Nickname = "Pika",
            IsNicknamed = true,
            Nature = Nature.Jolly,
            Version = GameVersion.MN,
            Language = (int)LanguageID.English,
            MetLocation = 10,
            PID = 0x12345678,
            EncryptionConstant = 0x87654321,
            ID32 = 0xAABBCCDD,
            OriginalTrainerName = "CliTest",
        };
        pokemon.CurrentLevel = 10;
        pokemon.RefreshChecksum();
        save.SetPartySlotAtIndex(pokemon, 0);
        BinaryPrimitives.WriteUInt32LittleEndian(save.Data[^0x1F0..], 0x42454546);

        using var input = new MemoryStream(save.Write().ToArray());
        using var stdout = new StringWriter();
        using var stderr = new StringWriter();

        int exitCode = await ParserCli.RunAsync(
            ["-"], input, stdout, stderr, CancellationToken.None);

        Assert.Equal(ParserCli.Success, exitCode);
        Assert.Equal(string.Empty, stderr.ToString());
        using var output = JsonDocument.Parse(stdout.ToString());
        Assert.Equal(1, output.RootElement.GetProperty("schemaVersion").GetInt32());
        var entity = output.RootElement.GetProperty("party")[0];
        Assert.Equal(0, entity.GetProperty("slot").GetInt32());
        Assert.Equal("12345678", entity.GetProperty("personalityValue").GetString());
        Assert.False(entity.TryGetProperty("slotIndex", out _));
        Assert.False(entity.TryGetProperty("identity", out _));
    }
}
