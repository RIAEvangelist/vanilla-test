namespace VanillaTest;

/// <summary>Identifies an invalid Vanilla Test lifecycle transition.</summary>
public enum VanillaTestError
{
    /// <summary>A reported suite cannot start another test.</summary>
    SuiteAlreadyReported,

    /// <summary>Only one test can be active at a time.</summary>
    TestAlreadyActive,

    /// <summary>Descriptions are exact, case-sensitive, and unique within one suite.</summary>
    DuplicateDescription,

    /// <summary>A decision or completion was requested without an active test.</summary>
    NoActiveTest,

    /// <summary>The active test must be completed before reporting.</summary>
    ActiveTestNotDone,
}
