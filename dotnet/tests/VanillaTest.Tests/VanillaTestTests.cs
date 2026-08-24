using System;
using System.Collections.Generic;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace VanillaTest.Tests;

[TestClass]
public sealed class VanillaTestTests
{
    [TestMethod]
    public void EmptyReportIsPassingCachedAndFinal()
    {
        var test = new global::VanillaTest.VanillaTestSuite();

        TestResult first = test.Report();
        Assert.IsTrue(first.Ok);
        Assert.AreEqual(0, first.Total);
        Assert.AreEqual(0, first.FailureCount);
        Assert.AreEqual(0, first.Passed.Count);
        Assert.AreEqual(0, first.Failed.Count);
        StringAssert.Contains(first.Report, "Result : PASSED");
        Assert.AreSame(first, test.Report());

        VanillaTestException error = Throws(() => test.Expects("too late"));
        Assert.AreEqual(VanillaTestError.SuiteAlreadyReported, error.Error);
    }

    [TestMethod]
    public void LifecyclePreservesFirstDecisionsOrderAndReport()
    {
        var test = new global::VanillaTest.VanillaTestSuite();

        test.Expects("first passes");
        test.Pass();
        test.Fail();
        test.Done();

        test.Expects("second fails");
        test.Fail();
        test.Pass();
        test.Done();

        test.Expects("undecided fails");
        test.Done();

        TestResult result = test.Report();
        Assert.AreEqual(3, result.Total);
        Assert.AreEqual(2, result.FailureCount);
        Assert.IsFalse(result.Ok);
        CollectionAssert.AreEqual(
            new[] { "1) .expects first passes" },
            ToArray(result.Passed));
        CollectionAssert.AreEqual(
            new[] { "2) .expects second fails", "3) .expects undecided fails" },
            ToArray(result.Failed));
        Assert.AreEqual(
            "\n\nResult : FAILED\n\nTest Total : 3\nPassed : 1\nFailed : 2\n\nFAILED TESTS :\n2) .expects second fails\n3) .expects undecided fails\n\nPASSED TESTS :\n1) .expects first passes\n",
            result.Report);
    }

    [TestMethod]
    [TestCategory("Behavioral")]
    public void GivenWhenThenUserFlowReportsSuccessInStepOrder()
    {
        var test = new global::VanillaTest.VanillaTestSuite();
        string[] steps =
        [
            "Given a visitor opens the sign-in page",
            "When the visitor signs in with valid credentials",
            "Then the visitor reaches the dashboard",
        ];

        foreach (string step in steps)
        {
            test.Expects(step);
            test.Pass();
            test.Done();
        }

        TestResult result = test.Report();
        Assert.IsTrue(result.Ok);
        Assert.AreEqual(3, result.Total);
        Assert.AreEqual(0, result.FailureCount);
        Assert.AreEqual(0, result.Failed.Count);
        CollectionAssert.AreEqual(
            new[]
            {
                "1) .expects Given a visitor opens the sign-in page",
                "2) .expects When the visitor signs in with valid credentials",
                "3) .expects Then the visitor reaches the dashboard",
            },
            ToArray(result.Passed));
        Assert.AreEqual(
            "\n\nResult : PASSED\n\nTest Total : 3\nPassed : 3\nFailed : 0\n\nFAILED TESTS :\n\nPASSED TESTS :\n1) .expects Given a visitor opens the sign-in page\n2) .expects When the visitor signs in with valid credentials\n3) .expects Then the visitor reaches the dashboard\n",
            result.Report);
    }

    [TestMethod]
    public void InvalidTransitionsAreTypedAndDoNotAdvanceNumbering()
    {
        var test = new global::VanillaTest.VanillaTestSuite();

        Assert.AreEqual(VanillaTestError.NoActiveTest, Throws(test.Pass).Error);
        Assert.AreEqual(VanillaTestError.NoActiveTest, Throws(test.Fail).Error);
        Assert.AreEqual(VanillaTestError.NoActiveTest, Throws(test.Done).Error);

        test.Expects("unique");
        Assert.AreEqual(VanillaTestError.TestAlreadyActive, Throws(() => test.Expects("blocked")).Error);
        Assert.AreEqual(VanillaTestError.ActiveTestNotDone, Throws(() => test.Report()).Error);
        test.Pass();
        test.Done();

        Assert.AreEqual(VanillaTestError.DuplicateDescription, Throws(() => test.Expects("unique")).Error);
        test.Expects("next");
        test.Done();

        TestResult result = test.Report();
        CollectionAssert.AreEqual(new[] { "2) .expects next" }, ToArray(result.Failed));
    }

    [TestMethod]
    public void SuitesIsolateUnicodeDescriptionsAndOutcomes()
    {
        var first = new global::VanillaTest.VanillaTestSuite();
        var second = new global::VanillaTest.VanillaTestSuite();

        first.Expects("same ✓");
        first.Pass();
        first.Done();
        second.Expects("same ✓");
        second.Fail();
        second.Done();

        Assert.IsTrue(first.Report().Ok);
        TestResult result = second.Report();
        Assert.IsFalse(result.Ok);
        CollectionAssert.AreEqual(new[] { "1) .expects same ✓" }, ToArray(result.Failed));
    }

    [TestMethod]
    public void ErrorMessagesAndNullContractAreStable()
    {
        var cases = new (VanillaTestError Error, Action Action, string Message)[]
        {
            (
                VanillaTestError.SuiteAlreadyReported,
                () =>
                {
                    var test = new global::VanillaTest.VanillaTestSuite();
                    test.Report();
                    test.Expects("too late");
                },
                "this vanilla-test suite has already reported"),
            (
                VanillaTestError.TestAlreadyActive,
                () =>
                {
                    var test = new global::VanillaTest.VanillaTestSuite();
                    test.Expects("active");
                    test.Expects("blocked");
                },
                "a test is already active; call Done() first"),
            (
                VanillaTestError.DuplicateDescription,
                () =>
                {
                    var test = new global::VanillaTest.VanillaTestSuite();
                    test.Expects("same");
                    test.Pass();
                    test.Done();
                    test.Expects("same");
                },
                "test descriptions must be unique"),
            (
                VanillaTestError.NoActiveTest,
                () => new global::VanillaTest.VanillaTestSuite().Pass(),
                "there is no active test; call Expects() first"),
            (
                VanillaTestError.ActiveTestNotDone,
                () =>
                {
                    var test = new global::VanillaTest.VanillaTestSuite();
                    test.Expects("active");
                    test.Report();
                },
                "the active test is not complete; call Done() before Report()"),
        };

        foreach ((VanillaTestError expected, Action action, string message) in cases)
        {
            VanillaTestException error = Throws(action);
            Assert.AreEqual(expected, error.Error);
            Assert.AreEqual(message, error.Message);
        }

        Assert.ThrowsExactly<ArgumentOutOfRangeException>(
            () => new VanillaTestException((VanillaTestError)int.MaxValue));

        var nullTest = new global::VanillaTest.VanillaTestSuite();
        Assert.ThrowsExactly<ArgumentNullException>(() => nullTest.Expects(null!));
        nullTest.Expects("number one");
        nullTest.Pass();
        nullTest.Done();
        CollectionAssert.AreEqual(new[] { "1) .expects number one" }, ToArray(nullTest.Report().Passed));
    }

    [TestMethod]
    public void ResultCollectionsAreReadOnlySnapshots()
    {
        var test = new global::VanillaTest.VanillaTestSuite();
        test.Expects("immutable");
        test.Pass();
        test.Done();

        TestResult result = test.Report();
        var passed = (IList<string>)result.Passed;
        Assert.ThrowsExactly<NotSupportedException>(() => passed.Add("mutation"));
        CollectionAssert.AreEqual(new[] { "1) .expects immutable" }, ToArray(result.Passed));
        Assert.AreSame(result, test.Report());
    }

    private static VanillaTestException Throws(Action action)
    {
        try
        {
            action();
        }
        catch (VanillaTestException error)
        {
            return error;
        }

        throw new AssertFailedException("Expected a VanillaTestException.");
    }

    private static string[] ToArray(IReadOnlyList<string> source)
    {
        string[] result = new string[source.Count];
        for (int index = 0; index < source.Count; index++)
        {
            result[index] = source[index];
        }

        return result;
    }
}
