using System.Collections.Generic;
using System.Collections.ObjectModel;

namespace VanillaTest;

/// <summary>An immutable summary produced by <see cref="VanillaTestSuite.Report"/>.</summary>
public sealed class TestResult
{
    internal TestResult(
        ReadOnlyCollection<string> passed,
        ReadOnlyCollection<string> failed,
        string report)
    {
        Passed = passed;
        Failed = failed;
        Total = passed.Count + failed.Count;
        FailureCount = failed.Count;
        Ok = FailureCount == 0;
        Report = report;
    }

    /// <summary>Gets numbered descriptions that passed, in test order.</summary>
    public IReadOnlyList<string> Passed { get; }

    /// <summary>Gets numbered descriptions that failed, in test order.</summary>
    public IReadOnlyList<string> Failed { get; }

    /// <summary>Gets the number of completed tests.</summary>
    public int Total { get; }

    /// <summary>Gets the number of failed tests.</summary>
    public int FailureCount { get; }

    /// <summary>Gets a value indicating whether every completed test passed.</summary>
    public bool Ok { get; }

    /// <summary>Gets the plain-text report.</summary>
    public string Report { get; }
}
