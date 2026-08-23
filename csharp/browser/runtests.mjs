import { dotnet } from './_framework/dotnet.js';

const applicationArguments = process.argv.length > 2
    ? process.argv.slice(2)
    : ['--output', 'Detailed'];
const { runMain } = await dotnet
    .withApplicationArguments(...applicationArguments)
    .create();
const exitCode = await runMain();
process.exitCode = exitCode;
