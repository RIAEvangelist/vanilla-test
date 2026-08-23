using System;
using System.Diagnostics;
using System.Globalization;

namespace VanillaTest.Benchmarks;

internal static class Program
{
    private const int Cases = 1_000_000;
    private const int BatchSize = 1_000;
    private const int Suites = Cases / BatchSize;
    private const int MeasuredSamples = 5;
    private const uint Offset = 17;
    private const uint Mask = 0x5a5a5a5a;
    private const uint ChecksumSeed = 2_166_136_261;
    private const uint ChecksumPrime = 16_777_619;
    private const uint ExpectedChecksum = 1_910_647_429;

    private static int Main(string[] args)
    {
        if (args.Length == 1 && args[0] == "--browser-sample")
        {
            RunPipeline();
            return 0;
        }

        if (args.Length != 0)
        {
            Console.Error.WriteLine("usage: VanillaTest.Benchmarks [--browser-sample]");
            return 2;
        }

        Console.WriteLine($"Vanilla Test C# lifecycle benchmark: {Cases:N0} cases, {Suites:N0} suites, one warmup, {MeasuredSamples} measured samples");
        RunPipeline();

        double[] samples = new double[MeasuredSamples];
        for (int index = 0; index < MeasuredSamples; index++)
        {
            long started = Stopwatch.GetTimestamp();
            RunPipeline();
            long stopped = Stopwatch.GetTimestamp();
            samples[index] = Stopwatch.GetElapsedTime(started, stopped).TotalMilliseconds;
            Console.WriteLine($"sample_{index + 1}_ms={samples[index]:F3}");
        }

        double[] sorted = (double[])samples.Clone();
        Array.Sort(sorted);
        double median = sorted[sorted.Length / 2];
        double throughput = Cases / (median / 1000d);
        Console.WriteLine($"cases={Cases}");
        Console.WriteLine($"suites={Suites}");
        Console.WriteLine($"samples={MeasuredSamples}");
        Console.WriteLine($"median_ms={median:F3}");
        Console.WriteLine($"median_cases_per_second={throughput:F0}");
        return 0;
    }

    private static void RunPipeline()
    {
        uint checksum = ChecksumSeed;
        int executed = 0;
        long reportCharacters = 0;

        for (int suite = 0; suite < Suites; suite++)
        {
            int offset = suite * BatchSize;
            int end = offset + BatchSize;
            var test = new global::VanillaTest.VanillaTestSuite();

            for (int index = offset; index < end; index++)
            {
                test.Expects(string.Concat("case ", index.ToString(CultureInfo.InvariantCulture)));

                uint actual = unchecked((uint)index + Offset) ^ Mask;
                uint expected = unchecked((uint)index + 17) ^ 0x5a5a5a5a;
                if (actual != expected)
                {
                    throw new InvalidOperationException("benchmark arithmetic validation failed");
                }

                checksum = unchecked((checksum ^ actual) * ChecksumPrime);
                executed++;
                test.Pass();
                test.Done();
            }

            TestResult result = test.Report();
            reportCharacters += result.Report.Length;
            if (!result.Ok || result.Total != BatchSize || result.FailureCount != 0)
            {
                throw new InvalidOperationException("benchmark suite validation failed");
            }
        }

        if (executed != Cases || checksum != ExpectedChecksum || reportCharacters <= 0)
        {
            throw new InvalidOperationException("benchmark aggregate validation failed");
        }
    }
}
