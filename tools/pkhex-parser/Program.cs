// SPDX-License-Identifier: GPL-3.0-or-later

using System.Text;
using NuzlockeApp.PkhexParser;

Console.OutputEncoding = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false);

return await ParserCli.RunAsync(
    args,
    Console.OpenStandardInput(),
    Console.Out,
    Console.Error,
    CancellationToken.None);
