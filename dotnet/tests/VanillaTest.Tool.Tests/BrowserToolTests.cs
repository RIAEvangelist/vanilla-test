using System;
using System.IO;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace VanillaTest.Tool.Tests;

[TestClass]
public sealed class BrowserToolTests
{
    [TestMethod]
    public void BrowserDefaultsNeedNoProjectConfiguration()
    {
        WithProject((directory, project) =>
        {
            BrowserOptions options = BrowserOptions.Parse(new[] { "--browser" }, directory);
            Assert.AreEqual(project, options.Project);
            Assert.AreEqual(Path.Combine(directory, "dist", "vanilla-test"), options.OutputDirectory);
            Assert.IsNull(options.Page);
            Assert.IsFalse(options.Benchmark);
        });
    }

    [TestMethod]
    public void ExplicitPathsResolveFromTheSelectedProject()
    {
        WithProject((directory, project) =>
        {
            string page = Path.Combine(directory, "browser.html");
            File.WriteAllText(page, "<p>page</p>");
            BrowserOptions options = BrowserOptions.Parse(
                new[] { "--browser", "--project", project, "--out-dir", "artifacts/browser", "--page", "browser.html" },
                Path.GetTempPath());

            Assert.AreEqual(project, options.Project);
            Assert.AreEqual(Path.Combine(directory, "artifacts", "browser"), options.OutputDirectory);
            Assert.AreEqual(page, options.Page);
            Assert.IsFalse(options.Benchmark);

            string generated = BrowserTemplates.Project(project, options.OutputDirectory);
            StringAssert.Contains(generated, "<RuntimeIdentifier>browser-wasm</RuntimeIdentifier>");
            StringAssert.Contains(generated, $"<PackageReference Include=\"MSTest.TestFramework\" Version=\"{BrowserTemplates.MstestVersion}\" />");
        });
    }

    [TestMethod]
    public void BenchmarkModeUsesAnExecutableProjectAndDedicatedOutput()
    {
        WithProject((directory, project) =>
        {
            BrowserOptions options = BrowserOptions.Parse(
                new[] { "--browser", "--bench", "--project", project },
                Path.GetTempPath());

            Assert.AreEqual(project, options.Project);
            Assert.AreEqual(Path.Combine(directory, "dist", "vanilla-test-benchmark"), options.OutputDirectory);
            Assert.IsNull(options.Page);
            Assert.IsTrue(options.Benchmark);

            string generatedProject = BrowserTemplates.BenchmarkProject(project, options.OutputDirectory);
            StringAssert.Contains(generatedProject, "<RuntimeIdentifier>browser-wasm</RuntimeIdentifier>");
            StringAssert.Contains(generatedProject, "<WasmMainJSPath>wwwroot\\benchmark.js</WasmMainJSPath>");
            StringAssert.Contains(generatedProject, "<AllowUnsafeBlocks>true</AllowUnsafeBlocks>");

            string generatedProgram = BrowserTemplates.BenchmarkProgram("Sample.Benchmarks");
            StringAssert.Contains(generatedProgram, "[JSExport]");
            StringAssert.Contains(generatedProgram, "--browser-sample");
            StringAssert.Contains(generatedProgram, "Assembly.Load(\"Sample.Benchmarks\")");
            StringAssert.Contains(generatedProgram, "CreateDelegate");
            Assert.IsFalse(generatedProgram.Contains("EntryPoint.Invoke", StringComparison.Ordinal));

            ToolException pageConflict = Assert.ThrowsExactly<ToolException>(
                () => BrowserOptions.Parse(
                    new[] { "--browser", "--bench", "--project", project, "--page", "runner.html" },
                    directory));
            Assert.AreEqual("--page cannot be used with --bench", pageConflict.Message);
        });
    }

    [TestMethod]
    public void BrowserFlagAndCompatiblePageHooksAreExplicit()
    {
        WithProject((directory, _) =>
        {
            ToolException missingBrowser = Assert.ThrowsExactly<ToolException>(
                () => BrowserOptions.Parse(Array.Empty<string>(), directory));
            Assert.AreEqual("--browser is required", missingBrowser.Message);

            const string compatible = "data-csharp-browser-result data-csharp-browser-score data-csharp-browser-checks data-csharp-browser-target src=\"./browser.js\"";
            BrowserTemplates.ValidatePage(compatible);
            ToolException incompatible = Assert.ThrowsExactly<ToolException>(
                () => BrowserTemplates.ValidatePage("<h1>missing hooks</h1>"));
            StringAssert.Contains(incompatible.Message, "required marker");
        });
    }

    private static void WithProject(Action<string, string> test)
    {
        string directory = Path.Combine(Path.GetTempPath(), $"vanilla-test-tool-{Guid.NewGuid():N}");
        Directory.CreateDirectory(directory);
        string project = Path.Combine(directory, "Sample.Tests.csproj");
        File.WriteAllText(project, "<Project Sdk=\"Microsoft.NET.Sdk\" />");
        try
        {
            test(directory, project);
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }
}
