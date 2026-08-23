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

            string generated = BrowserTemplates.Project(project, options.OutputDirectory);
            StringAssert.Contains(generated, "<RuntimeIdentifier>browser-wasm</RuntimeIdentifier>");
            StringAssert.Contains(generated, $"<PackageReference Include=\"MSTest.TestFramework\" Version=\"{BrowserTemplates.MstestVersion}\" />");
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
