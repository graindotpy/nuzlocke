// SPDX-License-Identifier: GPL-3.0-or-later

using System.Buffers;

namespace NuzlockeApp.PkhexParser;

internal static class BoundedInput
{
    private const int BufferSize = 64 * 1024;

    public static async Task<byte[]> ReadFileAsync(
        string path,
        int maxInputBytes,
        CancellationToken cancellationToken)
    {
        FileStream stream;
        try
        {
            stream = new FileStream(
                path,
                FileMode.Open,
                FileAccess.Read,
                FileShare.Read,
                BufferSize,
                FileOptions.Asynchronous | FileOptions.SequentialScan);
        }
        catch (FileNotFoundException)
        {
            throw new InputException("input_not_found", "The save file was not found.");
        }
        catch (DirectoryNotFoundException)
        {
            throw new InputException("input_not_found", "The save file was not found.");
        }

        await using (stream)
        {
            if (stream.Length > maxInputBytes)
                throw InputException.TooLarge(maxInputBytes);

            return await ReadAsync(stream, maxInputBytes, cancellationToken);
        }
    }

    public static async Task<byte[]> ReadAsync(
        Stream stream,
        int maxInputBytes,
        CancellationToken cancellationToken)
    {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(maxInputBytes);

        using var output = new MemoryStream(capacity: Math.Min(maxInputBytes, 4 * 1024 * 1024));
        byte[] buffer = ArrayPool<byte>.Shared.Rent(BufferSize);
        try
        {
            while (true)
            {
                int remaining = maxInputBytes - checked((int)output.Length);
                int requested = Math.Min(buffer.Length, remaining + 1);
                int read = await stream.ReadAsync(buffer.AsMemory(0, requested), cancellationToken);
                if (read == 0)
                    break;

                if (read > remaining)
                    throw InputException.TooLarge(maxInputBytes);

                await output.WriteAsync(buffer.AsMemory(0, read), cancellationToken);
            }
        }
        finally
        {
            ArrayPool<byte>.Shared.Return(buffer);
        }

        if (output.Length == 0)
            throw new InputException("input_empty", "No save bytes were provided.");

        return output.ToArray();
    }
}

internal sealed class InputException(string code, string message) : Exception(message)
{
    public string Code { get; } = code;

    public static InputException TooLarge(int maxInputBytes)
        => new("input_too_large", $"The save exceeds the {maxInputBytes}-byte input limit.");
}
