using System;
using System.Diagnostics;
using System.Globalization;

namespace VanillaTest.Benchmarks;

internal static class Program
{
    private static int Main(string[] args)
    {
        int cases = ParsePositive(args, 0, 100_000, "cases");
        int measuredSamples = ParsePositive(args, 1, 5, "samples");

        Console.WriteLine($"Vanilla Test C# native lifecycle benchmark: {cases:N0} cases, one warmup, {measuredSamples} measured samples");
        Run(cases);

        double[] samples = new double[measuredSamples];
        for (int index = 0; index < measuredSamples; index++)
        {
            samples[index] = Run(cases);
            Console.WriteLine($"sample {index + 1}: {samples[index]:F3} ms");
        }

        double[] sorted = (double[])samples.Clone();
        Array.Sort(sorted);
        double median = sorted[sorted.Length / 2];
        double throughput = cases / (median / 1000d);
        Console.WriteLine($"median: {median:F3} ms");
        Console.WriteLine($"throughput: {throughput:N0} cases/s");
        return 0;
    }

    private static double Run(int cases)
    {
        long started = Stopwatch.GetTimestamp();
        var test = new global::VanillaTest.VanillaTestSuite();
        for (int index = 0; index < cases; index++)
        {
            test.Expects(string.Concat("benchmark case ", index.ToString(CultureInfo.InvariantCulture)));
            test.Pass();
            test.Done();
        }

        long stopped = Stopwatch.GetTimestamp();
        TestResult result = test.Report();
        if (!result.Ok || result.Total != cases || result.FailureCount != 0)
        {
            throw new InvalidOperationException("benchmark result validation failed");
        }

        return Stopwatch.GetElapsedTime(started, stopped).TotalMilliseconds;
    }

    private static int ParsePositive(string[] args, int index, int fallback, string name)
    {
        if (index >= args.Length)
        {
            return fallback;
        }

        if (!int.TryParse(args[index], NumberStyles.None, CultureInfo.InvariantCulture, out int value) || value <= 0)
        {
            Console.Error.WriteLine($"{name} must be a positive integer");
            Environment.Exit(2);
        }

        return value;
    }
}
