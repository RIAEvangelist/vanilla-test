using System;
using System.IO;
using System.Security;
using System.Text.Json;

namespace VanillaTest.Tool;

internal static class BrowserTemplates
{
    internal const string MstestVersion = "4.3.3";

    internal static string Project(string testProject, string outputDirectory)
    {
        string escapedProject = SecurityElement.Escape(testProject)
            ?? throw new ToolException("the project path could not be escaped");
        string escapedOutput = SecurityElement.Escape(outputDirectory)
            ?? throw new ToolException("the output path could not be escaped");

        return $$"""
            <Project Sdk="Microsoft.NET.Sdk">
              <PropertyGroup>
                <OutputType>Exe</OutputType>
                <TargetFramework>net10.0</TargetFramework>
                <RuntimeIdentifier>browser-wasm</RuntimeIdentifier>
                <SelfContained>true</SelfContained>
                <WasmMainJSPath>wwwroot\browser.js</WasmMainJSPath>
                <WasmBuildNative>false</WasmBuildNative>
                <PublishTrimmed>false</PublishTrimmed>
                <WasmAppDir>{{escapedOutput}}</WasmAppDir>
                <ManagePackageVersionsCentrally>false</ManagePackageVersionsCentrally>
                <Nullable>enable</Nullable>
                <ImplicitUsings>disable</ImplicitUsings>
                <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
                <AssemblyName>VanillaTest.GeneratedBrowserHost</AssemblyName>
              </PropertyGroup>

              <ItemGroup>
                <PackageReference Include="MSTest.TestFramework" Version="{{MstestVersion}}" />
                <ProjectReference Include="{{escapedProject}}" />
              </ItemGroup>

              <ItemGroup>
                <WasmExtraFilesToDeploy Include="wwwroot\index.html" />
                <WasmExtraFilesToDeploy Include="wwwroot\runtests.mjs" />
              </ItemGroup>
            </Project>
            """;
    }

    internal static string BenchmarkProject(string benchmarkProject, string outputDirectory)
    {
        string escapedProject = SecurityElement.Escape(benchmarkProject)
            ?? throw new ToolException("the benchmark project path could not be escaped");
        string escapedOutput = SecurityElement.Escape(outputDirectory)
            ?? throw new ToolException("the output path could not be escaped");

        return $$"""
            <Project Sdk="Microsoft.NET.Sdk">
              <PropertyGroup>
                <OutputType>Exe</OutputType>
                <TargetFramework>net10.0</TargetFramework>
                <RuntimeIdentifier>browser-wasm</RuntimeIdentifier>
                <SelfContained>true</SelfContained>
                <WasmMainJSPath>wwwroot\benchmark.js</WasmMainJSPath>
                <WasmBuildNative>true</WasmBuildNative>
                <RunAOTCompilation>false</RunAOTCompilation>
                <PublishTrimmed>false</PublishTrimmed>
                <AllowUnsafeBlocks>true</AllowUnsafeBlocks>
                <ValidateExecutableReferencesMatchSelfContained>false</ValidateExecutableReferencesMatchSelfContained>
                <WasmAppDir>{{escapedOutput}}</WasmAppDir>
                <Nullable>enable</Nullable>
                <ImplicitUsings>disable</ImplicitUsings>
                <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
                <AssemblyName>VanillaTest.GeneratedBrowserBenchmarkHost</AssemblyName>
              </PropertyGroup>

              <ItemGroup>
                <ProjectReference Include="{{escapedProject}}" />
              </ItemGroup>

              <ItemGroup>
                <WasmExtraFilesToDeploy Include="wwwroot\index.html" />
                <WasmExtraFilesToDeploy Include="wwwroot\runbenchmark.mjs" />
              </ItemGroup>
            </Project>
            """;
    }

    internal static string BenchmarkProgram(string assemblyName)
    {
        string literal = JsonSerializer.Serialize(assemblyName);
        return $$"""
            using System;
            using System.Reflection;
            using System.Runtime.InteropServices.JavaScript;
            using System.Runtime.Versioning;

            return 0;

            [SupportedOSPlatform("browser")]
            public static partial class VanillaTestBrowserBenchmark
            {
                private static readonly string[] Arguments = new[] { "--browser-sample" };
                private static readonly Func<int> EntryPoint = ResolveEntryPoint();

                [JSExport]
                public static int Run() => EntryPoint();

                private static Func<int> ResolveEntryPoint()
                {
                    Assembly assembly = Assembly.Load({{literal}});
                    MethodInfo entryPoint = assembly.EntryPoint
                        ?? throw new InvalidOperationException("benchmark project has no executable entry point");
                    ParameterInfo[] parameters = entryPoint.GetParameters();
                    if (parameters.Length != 1 || parameters[0].ParameterType != typeof(string[]))
                    {
                        throw new InvalidOperationException("benchmark entry point must accept string[] arguments");
                    }

                    if (entryPoint.ReturnType == typeof(int))
                    {
                        var run = (Func<string[], int>)entryPoint.CreateDelegate(typeof(Func<string[], int>));
                        return () => run(Arguments);
                    }
                    if (entryPoint.ReturnType == typeof(void))
                    {
                        var run = (Action<string[]>)entryPoint.CreateDelegate(typeof(Action<string[]>));
                        return () =>
                        {
                            run(Arguments);
                            return 0;
                        };
                    }
                    throw new InvalidOperationException("benchmark entry point must return int or void");
                }
            }
            """;
    }

    internal static string Program(string assemblyName)
    {
        string literal = JsonSerializer.Serialize(assemblyName);
        return $$"""
            using System;
            using System.Collections.Generic;
            using System.Linq;
            using System.Reflection;
            using System.Runtime.ExceptionServices;
            using System.Threading.Tasks;
            using Microsoft.VisualStudio.TestTools.UnitTesting;

            Assembly assembly = Assembly.Load({{literal}});
            MethodInfo[] tests = assembly
                .GetTypes()
                .Where(type => type.GetCustomAttribute<TestClassAttribute>() is not null)
                .SelectMany(type => type.GetMethods(BindingFlags.Instance | BindingFlags.Public))
                .Where(method => method.GetCustomAttribute<TestMethodAttribute>() is not null)
                .OrderBy(method => method.DeclaringType?.FullName, StringComparer.Ordinal)
                .ThenBy(method => method.Name, StringComparer.Ordinal)
                .ToArray();

            if (tests.Length == 0)
            {
                Console.Error.WriteLine("No parameterless MSTest test methods were discovered.");
                return 2;
            }

            int succeeded = 0;
            int failed = 0;
            int skipped = 0;
            foreach (MethodInfo method in tests)
            {
                string name = $"{method.DeclaringType?.FullName}.{method.Name}";
                if (method.GetCustomAttribute<IgnoreAttribute>() is not null
                    || method.DeclaringType?.GetCustomAttribute<IgnoreAttribute>() is not null)
                {
                    skipped++;
                    Console.WriteLine($"SKIP {name}");
                    continue;
                }

                if (method.GetParameters().Length != 0 || method.DeclaringType is null)
                {
                    failed++;
                    Console.Error.WriteLine($"FAIL {name} — browser runner supports parameterless test methods only");
                    continue;
                }

                object? instance = null;
                var errors = new List<Exception>();
                try
                {
                    instance = Activator.CreateInstance(method.DeclaringType)
                        ?? throw new InvalidOperationException($"Could not construct {method.DeclaringType.FullName}.");
                    foreach (MethodInfo initialize in LifecycleMethods(method.DeclaringType, typeof(TestInitializeAttribute), baseFirst: true))
                    {
                        await InvokeAsync(initialize, instance);
                    }

                    await InvokeAsync(method, instance);
                }
                catch (Exception error)
                {
                    errors.Add(error);
                }
                finally
                {
                    if (instance is not null)
                    {
                        foreach (MethodInfo cleanup in LifecycleMethods(method.DeclaringType, typeof(TestCleanupAttribute), baseFirst: false))
                        {
                            try
                            {
                                await InvokeAsync(cleanup, instance);
                            }
                            catch (Exception error)
                            {
                                errors.Add(error);
                            }
                        }

                        try
                        {
                            if (instance is IAsyncDisposable asyncDisposable)
                            {
                                await asyncDisposable.DisposeAsync();
                            }
                            else if (instance is IDisposable disposable)
                            {
                                disposable.Dispose();
                            }
                        }
                        catch (Exception error)
                        {
                            errors.Add(error);
                        }
                    }
                }

                if (errors.Count == 0)
                {
                    succeeded++;
                    Console.WriteLine($"PASS {name}");
                }
                else
                {
                    failed++;
                    foreach (Exception error in errors)
                    {
                        Console.Error.WriteLine($"FAIL {name} — {error.GetType().Name}: {error.Message}");
                        Console.Error.WriteLine(error.StackTrace);
                    }
                }
            }

            Console.WriteLine(failed == 0 ? "Test run summary: Passed!" : "Test run summary: Failed!");
            Console.WriteLine($"  total: {tests.Length}");
            Console.WriteLine($"  failed: {failed}");
            Console.WriteLine($"  succeeded: {succeeded}");
            Console.WriteLine($"  skipped: {skipped}");
            return failed == 0 ? 0 : 1;

            static MethodInfo[] LifecycleMethods(Type type, Type attributeType, bool baseFirst)
            {
                var hierarchy = new List<Type>();
                for (Type? current = type; current is not null; current = current.BaseType)
                {
                    hierarchy.Add(current);
                }

                if (baseFirst)
                {
                    hierarchy.Reverse();
                }

                return hierarchy
                    .SelectMany(current => current.GetMethods(
                        BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.DeclaredOnly))
                    .Where(method => method.GetCustomAttributes(attributeType, inherit: false).Length != 0)
                    .ToArray();
            }

            static async Task InvokeAsync(MethodInfo method, object instance)
            {
                object? returned;
                try
                {
                    returned = method.Invoke(instance, null);
                }
                catch (TargetInvocationException error) when (error.InnerException is not null)
                {
                    ExceptionDispatchInfo.Capture(error.InnerException).Throw();
                    throw;
                }

                if (returned is Task task)
                {
                    await task;
                }
                else if (returned is ValueTask valueTask)
                {
                    await valueTask;
                }
            }
            """;
    }

    internal static void ValidatePage(string content)
    {
        string[] required =
        {
            "data-csharp-browser-result",
            "data-csharp-browser-score",
            "data-csharp-browser-checks",
            "data-csharp-browser-target",
            "src=\"./browser.js\"",
        };

        foreach (string marker in required)
        {
            if (!content.Contains(marker, StringComparison.Ordinal))
            {
                throw new ToolException($"browser page is missing required marker: {marker}");
            }
        }
    }
}
