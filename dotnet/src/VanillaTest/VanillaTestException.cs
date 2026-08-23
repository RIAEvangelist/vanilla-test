using System;

namespace VanillaTest;

/// <summary>An invalid lifecycle transition that leaves the suite unchanged.</summary>
public sealed class VanillaTestException : InvalidOperationException
{
    /// <summary>Creates an exception for a known lifecycle error.</summary>
    /// <param name="error">The stable lifecycle error code.</param>
    /// <exception cref="ArgumentOutOfRangeException"><paramref name="error"/> is not defined.</exception>
    public VanillaTestException(VanillaTestError error)
        : base(MessageFor(error))
    {
        Error = error;
    }

    /// <summary>Gets the stable error code for the rejected transition.</summary>
    public VanillaTestError Error { get; }

    private static string MessageFor(VanillaTestError error) => error switch
    {
        VanillaTestError.SuiteAlreadyReported => "this vanilla-test suite has already reported",
        VanillaTestError.TestAlreadyActive => "a test is already active; call Done() first",
        VanillaTestError.DuplicateDescription => "test descriptions must be unique",
        VanillaTestError.NoActiveTest => "there is no active test; call Expects() first",
        VanillaTestError.ActiveTestNotDone => "the active test is not complete; call Done() before Report()",
        _ => throw new ArgumentOutOfRangeException(nameof(error), error, "Unknown Vanilla Test error."),
    };
}
