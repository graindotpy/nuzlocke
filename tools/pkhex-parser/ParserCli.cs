// SPDX-License-Identifier: GPL-3.0-or-later

using System.Text.Json;

namespace NuzlockeApp.PkhexParser;

public static class ParserCli
{
    public const int Success = 0;
    public const int UsageError = 2;
    public const int InputError = 3;
    public const int UnsupportedSave = 4;
    public const int ParseError = 5;

    public const int DefaultMaxInputBytes = 64 * 1024 * 1024;

    private const string Usage = "Usage: pkhex-parser [<save-path>|-]\n" +
                                 "With no argument, or with '-', raw save bytes are read from stdin.";

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = false,
    };

    public static async Task<int> RunAsync(
        IReadOnlyList<string> args,
        Stream stdin,
        TextWriter stdout,
        TextWriter stderr,
        CancellationToken cancellationToken,
        int maxInputBytes = DefaultMaxInputBytes)
    {
        if (args.Count == 1 && args[0] is "--help" or "-h")
        {
            await stdout.WriteLineAsync(Usage);
            return Success;
        }

        if (args.Count > 1)
        {
            await WriteErrorAsync(stderr, "usage", Usage);
            return UsageError;
        }

        byte[] data;
        try
        {
            string? inputPath = args.Count == 0 || args[0] == "-" ? null : args[0];
            data = inputPath is null
                ? await BoundedInput.ReadAsync(stdin, maxInputBytes, cancellationToken)
                : await BoundedInput.ReadFileAsync(inputPath, maxInputBytes, cancellationToken);
        }
        catch (InputException ex)
        {
            await WriteErrorAsync(stderr, ex.Code, ex.Message);
            return InputError;
        }
        catch (OperationCanceledException)
        {
            await WriteErrorAsync(stderr, "input_cancelled", "Reading the save was cancelled.");
            return InputError;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException)
        {
            await WriteErrorAsync(stderr, "input_unreadable", "The save could not be read.");
            return InputError;
        }

        try
        {
            var result = SaveParser.Parse(data);
            await stdout.WriteLineAsync(JsonSerializer.Serialize(result, JsonOptions));
            return Success;
        }
        catch (UnsupportedSaveException ex)
        {
            await WriteErrorAsync(stderr, "unsupported_save", ex.Message);
            return UnsupportedSave;
        }
        catch (Exception)
        {
            await WriteErrorAsync(stderr, "parse_failed", "The recognized save could not be parsed.");
            return ParseError;
        }
    }

    private static Task WriteErrorAsync(TextWriter stderr, string code, string message)
        => stderr.WriteLineAsync(JsonSerializer.Serialize(new ParserErrorDto(code, message), JsonOptions));
}
