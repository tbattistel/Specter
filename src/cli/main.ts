import { parseArgs, type ParseArgsConfig } from 'node:util';
import { VERSION, buildCommit } from '../version.js';
import { COMMANDS, type CommandContext } from './commands.js';
import { EXIT, UsageError, type Io } from './io.js';

export { EXIT, type Io } from './io.js';
export { VERSION } from '../version.js';

const defaultIo: Io = {
  out: (l) => process.stdout.write(l + '\n'),
  err: (l) => process.stderr.write(l + '\n'),
};

const GLOBAL_OPTIONS = {
  json: { type: 'boolean' },
  root: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
} as const satisfies ParseArgsConfig['options'];

function help(): string {
  const width = Math.max(...Object.values(COMMANDS).map((c) => c.usage.length));
  const lines = Object.values(COMMANDS).map((c) => `  ${c.usage.padEnd(width)}  ${c.summary}`);
  return `specter ${VERSION}: Cursor-style planning for any coding agent

Usage: specter <command> [options]

Commands:
${lines.join('\n')}

Options:
  --json          Print machine-readable JSON
  --root <dir>    Repo root (default: nearest folder with .plans or .git)
  -v, --version   Print the version and build commit
  -h, --help      Print help

Exit codes: 0 ok, 1 failed, 2 usage error, 3 timed out (run the command again)`;
}

/** Run the CLI with the given arguments (without "node" and the script path). */
export async function main(argv: string[], io: Io = defaultIo): Promise<number> {
  const [first, ...rest] = argv;
  if (first === '-v' || first === '--version') {
    const commit = buildCommit();
    io.out(
      rest.includes('--json')
        ? JSON.stringify({ version: VERSION, commit })
        : `specter ${VERSION} (${commit})`,
    );
    return EXIT.OK;
  }
  if (!first || first === '-h' || first === '--help' || first === 'help') {
    io.out(help());
    return first ? EXIT.OK : EXIT.USAGE;
  }
  const command = COMMANDS[first];
  if (!command) {
    io.err(`specter: unknown command "${first}". Run "specter --help" for usage.`);
    return EXIT.USAGE;
  }

  let parsed;
  try {
    parsed = parseArgs({
      args: rest,
      allowPositionals: true,
      options: { ...GLOBAL_OPTIONS, ...command.options },
    });
  } catch (e) {
    io.err(`specter ${first}: ${(e as Error).message}`);
    io.err(`Usage: specter ${command.usage}`);
    return EXIT.USAGE;
  }
  if (parsed.values.help) {
    io.out(`Usage: specter ${command.usage}\n\n${command.summary}`);
    return EXIT.OK;
  }

  const ctx: CommandContext = {
    io,
    json: !!parsed.values.json,
    rootArg: parsed.values.root as string | undefined,
    values: parsed.values as Record<string, unknown>,
    positionals: parsed.positionals,
  };
  try {
    return await command.run(ctx);
  } catch (e) {
    if (e instanceof UsageError) {
      io.err(`specter ${first}: ${e.message}`);
      io.err(`Usage: specter ${command.usage}`);
      return EXIT.USAGE;
    }
    const message = (e as Error).message;
    if (ctx.json) io.out(JSON.stringify({ ok: false, error: message }));
    io.err(`specter ${first}: ${message}`);
    return EXIT.FAILED;
  }
}
