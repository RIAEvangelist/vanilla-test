using System;
using System.Reflection;
using System.Threading.Tasks;

namespace VanillaTest.Tool;

internal static class Program
{
    private const string Usage = """
        dotnet vanilla-test --browser [--project PATH] [--out-dir PATH] [--page PATH]

        Compile an existing MSTest project into a deployable .NET browser WebAssembly AppBundle.
        The generated host executes parameterless MSTest methods from the existing assembly.

        Options:
          --browser        Required explicit browser build mode.
          --project PATH   MSTest project; defaults to the only .csproj in the current directory.
          --out-dir PATH   Output directory relative to the project; default: dist/vanilla-test.
          --page PATH      Compatible HTML page to deploy instead of the built-in runner.
          --help, -h       Show this help.
          --version, -V    Print the tool version.
        """;

    private static async Task<int> Main(string[] args)
    {
        if (Array.Exists(args, argument => argument is "--help" or "-h"))
        {
            Console.WriteLine(Usage);
            return 0;
        }

        if (Array.Exists(args, argument => argument is "--version" or "-V"))
        {
            string version = typeof(Program).Assembly
                .GetCustomAttribute<AssemblyInformationalVersionAttribute>()?
                .InformationalVersion ?? "2.1.0";
            Console.WriteLine(version);
            return 0;
        }

        try
        {
            BrowserOptions options = BrowserOptions.Parse(args, Environment.CurrentDirectory);
            await BrowserBuilder.BuildAsync(options).ConfigureAwait(false);
            return 0;
        }
        catch (ToolException error)
        {
            Console.Error.WriteLine($"dotnet vanilla-test: {error.Message}\n\n{Usage}");
            return 2;
        }
    }
}
