// SPDX-License-Identifier: GPL-3.0-or-later

namespace NuzlockeApp.PkhexParser.Tests;

using Xunit;

public sealed class BoundedInputTests
{
    [Fact]
    public async Task ReadAsync_PreservesBinaryBytes()
    {
        byte[] expected = [0x00, 0xFF, 0x1A, 0x0A, 0x80];
        using var stream = new MemoryStream(expected);

        byte[] actual = await BoundedInput.ReadAsync(stream, expected.Length, CancellationToken.None);

        Assert.Equal(expected, actual);
    }

    [Fact]
    public async Task ReadAsync_RejectsInputOverLimit()
    {
        using var stream = new MemoryStream(new byte[9]);

        var error = await Assert.ThrowsAsync<InputException>(
            () => BoundedInput.ReadAsync(stream, 8, CancellationToken.None));

        Assert.Equal("input_too_large", error.Code);
    }

    [Fact]
    public async Task ReadAsync_RejectsEmptyInput()
    {
        using var stream = new MemoryStream();

        var error = await Assert.ThrowsAsync<InputException>(
            () => BoundedInput.ReadAsync(stream, 8, CancellationToken.None));

        Assert.Equal("input_empty", error.Code);
    }
}
