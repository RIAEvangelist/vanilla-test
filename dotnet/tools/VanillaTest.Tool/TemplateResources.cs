using System.IO;
using System.Reflection;

namespace VanillaTest.Tool;

internal static class TemplateResources
{
    internal static string Read(string name)
    {
        using Stream stream = typeof(TemplateResources).Assembly.GetManifestResourceStream(name)
            ?? throw new ToolException($"embedded browser resource is missing: {name}");
        using StreamReader reader = new(stream);
        return reader.ReadToEnd();
    }
}
