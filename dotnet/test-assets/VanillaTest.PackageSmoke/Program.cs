using System;
using System.IO;
using VanillaTest;

string stepsPath = Environment.GetEnvironmentVariable("VANILLA_TEST_LIFECYCLE_STEPS")
    ?? throw new InvalidOperationException("VANILLA_TEST_LIFECYCLE_STEPS is required");
string[] steps = File.ReadAllLines(stepsPath);
if (steps.Length != 3)
{
    throw new InvalidOperationException("release lifecycle must contain exactly three steps");
}

var test = new VanillaTestSuite();
foreach (string step in steps)
{
    test.Expects(step);
    test.Pass();
    test.Done();
}

TestResult result = test.Report();
if (!result.Ok || result.Total != steps.Length || result.FailureCount != 0 || result.Failed.Count != 0)
{
    throw new InvalidOperationException("exact C# package failed the shared release lifecycle");
}

for (int index = 0; index < steps.Length; index++)
{
    string expected = $"{index + 1}) .expects {steps[index]}";
    if (result.Passed[index] != expected)
    {
        throw new InvalidOperationException("exact C# package changed release lifecycle ordering");
    }
}

Console.WriteLine("vanilla-test exact C# package lifecycle passed");
