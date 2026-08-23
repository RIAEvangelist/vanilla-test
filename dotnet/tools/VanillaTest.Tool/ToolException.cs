using System;

namespace VanillaTest.Tool;

internal sealed class ToolException(string message) : Exception(message);
