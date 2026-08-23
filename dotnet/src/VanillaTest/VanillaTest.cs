using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.Globalization;
using System.Text;

namespace VanillaTest;

/// <summary>
/// A single-use, sequential test suite using the Expects, Pass or Fail, Done, and Report lifecycle.
/// </summary>
public sealed class VanillaTestSuite
{
    private readonly HashSet<string> descriptions = new(StringComparer.Ordinal);
    private readonly List<Case> passed = [];
    private readonly List<Case> failed = [];
    private ActiveCase? active;
    private TestResult? result;

    /// <summary>Starts one uniquely described test.</summary>
    /// <param name="description">The exact, case-sensitive test description.</param>
    /// <exception cref="ArgumentNullException"><paramref name="description"/> is <see langword="null"/>.</exception>
    /// <exception cref="VanillaTestException">The suite is reported, another test is active, or the description is duplicated.</exception>
    public void Expects(string description)
    {
        ArgumentNullException.ThrowIfNull(description);

        if (result is not null)
        {
            throw new VanillaTestException(VanillaTestError.SuiteAlreadyReported);
        }

        if (active is not null)
        {
            throw new VanillaTestException(VanillaTestError.TestAlreadyActive);
        }

        if (!descriptions.Add(description))
        {
            throw new VanillaTestException(VanillaTestError.DuplicateDescription);
        }

        active = new ActiveCase(
            new Case(passed.Count + failed.Count + 1, description));
    }

    /// <summary>Records the active test as passed. The first decision wins.</summary>
    /// <exception cref="VanillaTestException">No test is active.</exception>
    public void Pass() => Decide(Decision.Passed);

    /// <summary>Records the active test as failed. The first decision wins.</summary>
    /// <exception cref="VanillaTestException">No test is active.</exception>
    public void Fail() => Decide(Decision.Failed);

    /// <summary>Completes the active test, failing it when no decision was recorded.</summary>
    /// <exception cref="VanillaTestException">No test is active.</exception>
    public void Done()
    {
        ActiveCase completed = active
            ?? throw new VanillaTestException(VanillaTestError.NoActiveTest);
        active = null;

        if ((completed.Decision ?? Decision.Failed) == Decision.Passed)
        {
            passed.Add(completed.Case);
        }
        else
        {
            failed.Add(completed.Case);
        }
    }

    /// <summary>Seals the suite and returns the same immutable result thereafter.</summary>
    /// <returns>The cached immutable suite result.</returns>
    /// <exception cref="VanillaTestException">A test is still active.</exception>
    public TestResult Report()
    {
        if (result is not null)
        {
            return result;
        }

        if (active is not null)
        {
            throw new VanillaTestException(VanillaTestError.ActiveTestNotDone);
        }

        descriptions.Clear();
        ReadOnlyCollection<string> renderedPassed = RenderCases(passed);
        ReadOnlyCollection<string> renderedFailed = RenderCases(failed);
        passed.Clear();
        failed.Clear();

        result = new TestResult(
            renderedPassed,
            renderedFailed,
            RenderReport(renderedPassed, renderedFailed));
        return result;
    }

    private static ReadOnlyCollection<string> RenderCases(List<Case> cases)
    {
        string[] rendered = new string[cases.Count];
        for (int index = 0; index < cases.Count; index++)
        {
            Case item = cases[index];
            rendered[index] = string.Concat(
                item.Number.ToString(CultureInfo.InvariantCulture),
                ") .expects ",
                item.Description);
        }

        return Array.AsReadOnly(rendered);
    }

    private static string RenderReport(
        IReadOnlyCollection<string> renderedPassed,
        IReadOnlyCollection<string> renderedFailed)
    {
        StringBuilder report = new();
        report.Append("\n\nResult : ")
            .Append(renderedFailed.Count == 0 ? "PASSED" : "FAILED")
            .Append("\n\nTest Total : ")
            .Append((renderedPassed.Count + renderedFailed.Count).ToString(CultureInfo.InvariantCulture))
            .Append("\nPassed : ")
            .Append(renderedPassed.Count.ToString(CultureInfo.InvariantCulture))
            .Append("\nFailed : ")
            .Append(renderedFailed.Count.ToString(CultureInfo.InvariantCulture))
            .Append("\n\nFAILED TESTS :\n");

        foreach (string test in renderedFailed)
        {
            report.Append(test).Append('\n');
        }

        report.Append("\nPASSED TESTS :\n");
        foreach (string test in renderedPassed)
        {
            report.Append(test).Append('\n');
        }

        return report.ToString();
    }

    private void Decide(Decision decision)
    {
        ActiveCase current = active
            ?? throw new VanillaTestException(VanillaTestError.NoActiveTest);
        current.Decision ??= decision;
    }

    private enum Decision
    {
        Passed,
        Failed,
    }

    private sealed class Case(int number, string description)
    {
        internal int Number { get; } = number;

        internal string Description { get; } = description;
    }

    private sealed class ActiveCase(Case testCase)
    {
        internal Case Case { get; } = testCase;

        internal Decision? Decision { get; set; }
    }
}
