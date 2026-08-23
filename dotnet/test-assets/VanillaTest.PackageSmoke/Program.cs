using System;
using VanillaTest;

var test = new VanillaTestSuite();
test.Expects("packed NuGet library loads");
test.Pass();
test.Done();

TestResult result = test.Report();
if (!result.Ok || result.Total != 1 || result.FailureCount != 0)
{
    throw new InvalidOperationException("packed NuGet library returned an invalid result");
}

Console.WriteLine("vanilla-test NuGet smoke passed");
