using System;
using System.Collections.Generic;
using System.IO;

namespace VanillaTest.Tool;

internal sealed record BrowserOptions(string Project, string OutputDirectory, string? Page)
{
    internal static BrowserOptions Parse(IReadOnlyList<string> arguments, string currentDirectory)
    {
        bool browser = false;
        string? project = null;
        string outputDirectory = "dist/vanilla-test";
        string? page = null;

        for (int index = 0; index < arguments.Count; index++)
        {
            string argument = arguments[index];
            switch (argument)
            {
                case "--browser":
                    browser = true;
                    break;
                case "--project":
                    project = Value(arguments, ref index, argument);
                    break;
                case "--out-dir":
                    outputDirectory = Value(arguments, ref index, argument);
                    break;
                case "--page":
                    page = Value(arguments, ref index, argument);
                    break;
                default:
                    throw new ToolException($"unknown option {argument}");
            }
        }

        if (!browser)
        {
            throw new ToolException("--browser is required");
        }

        string resolvedProject = project is null
            ? DefaultProject(currentDirectory)
            : Resolve(currentDirectory, project);
        if (!File.Exists(resolvedProject))
        {
            throw new ToolException($"project does not exist: {resolvedProject}");
        }

        string projectDirectory = Path.GetDirectoryName(resolvedProject)
            ?? throw new ToolException("the project path has no parent directory");
        string resolvedOutput = Resolve(projectDirectory, outputDirectory);
        string? resolvedPage = page is null ? null : Resolve(projectDirectory, page);

        if (resolvedPage is not null && !File.Exists(resolvedPage))
        {
            throw new ToolException($"page does not exist: {resolvedPage}");
        }

        return new BrowserOptions(resolvedProject, resolvedOutput, resolvedPage);
    }

    private static string DefaultProject(string currentDirectory)
    {
        string[] projects = Directory.GetFiles(currentDirectory, "*.csproj", SearchOption.TopDirectoryOnly);
        return projects.Length switch
        {
            1 => Path.GetFullPath(projects[0]),
            0 => throw new ToolException("--project is required when the current directory has no .csproj"),
            _ => throw new ToolException("--project is required when the current directory has multiple .csproj files"),
        };
    }

    private static string Resolve(string root, string path) => Path.GetFullPath(
        Path.IsPathRooted(path) ? path : Path.Combine(root, path));

    private static string Value(IReadOnlyList<string> arguments, ref int index, string option)
    {
        index++;
        if (index >= arguments.Count || string.IsNullOrWhiteSpace(arguments[index]))
        {
            throw new ToolException($"{option} requires a value");
        }

        return arguments[index];
    }
}
