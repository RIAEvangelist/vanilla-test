using System;
using System.Diagnostics;
using System.IO;
using System.Text.Json;
using System.Threading.Tasks;

namespace VanillaTest.Tool;

internal sealed record ProjectProperties(string AssemblyName, string TargetFramework, string OutputType)
{
    internal static async Task<ProjectProperties> ReadAsync(string project)
    {
        ProcessStartInfo start = new(DotNetExecutable(), new[]
        {
            "msbuild",
            project,
            "-nologo",
            "-getProperty:AssemblyName",
            "-getProperty:TargetFramework",
            "-getProperty:OutputType",
        })
        {
            WorkingDirectory = Path.GetDirectoryName(project),
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
        };

        using Process process = Process.Start(start)
            ?? throw new ToolException("could not start dotnet msbuild");
        Task<string> outputTask = process.StandardOutput.ReadToEndAsync();
        Task<string> errorTask = process.StandardError.ReadToEndAsync();
        await process.WaitForExitAsync().ConfigureAwait(false);
        string output = await outputTask.ConfigureAwait(false);
        string standardError = await errorTask.ConfigureAwait(false);

        if (process.ExitCode != 0)
        {
            throw new ToolException($"dotnet msbuild could not inspect the test project (exit {process.ExitCode}): {standardError.Trim()}");
        }

        try
        {
            using JsonDocument document = JsonDocument.Parse(output);
            JsonElement properties = document.RootElement.GetProperty("Properties");
            string assemblyName = properties.GetProperty("AssemblyName").GetString() ?? string.Empty;
            string targetFramework = properties.GetProperty("TargetFramework").GetString() ?? string.Empty;
            string outputType = properties.GetProperty("OutputType").GetString() ?? string.Empty;
            if (string.IsNullOrWhiteSpace(assemblyName))
            {
                throw new ToolException("the test project has no AssemblyName");
            }

            if (string.IsNullOrWhiteSpace(targetFramework))
            {
                throw new ToolException("the test project must declare one TargetFramework");
            }

            return new ProjectProperties(assemblyName, targetFramework, outputType);
        }
        catch (JsonException jsonError)
        {
            throw new ToolException($"dotnet msbuild returned invalid project metadata: {jsonError.Message}");
        }
    }

    internal static string DotNetExecutable() =>
        Environment.GetEnvironmentVariable("DOTNET_HOST_PATH") ?? "dotnet";
}
