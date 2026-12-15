import { DEFAULT_MCP_URL } from '../shared/ports.ts';
import { checkHttpMcpEndpoint, checkStdioMcpTransport } from '../server/mcp/doctor.ts';
import { setupMcpHost, SUPPORTED_MCP_HOSTS } from '../server/mcp/hosts.ts';

function printHelp(): void {
  console.log(
    [
      'Usage: npm run setup -- --host <HOST> [options]',
      '',
      `Dedicated host adapters: ${SUPPORTED_MCP_HOSTS.join(', ')} (aliases: claude-code, antigravity)`,
      'Any other lowercase agent name (e.g. windsurf, cline, workbuddy) writes the managed launcher',
      'and returns agentRegistration JSON without altering unknown host files.',
      '',
      'Options:',
      '  --host <name>          Target Agent host (default: codex)',
      '  --transport <mode>     stdio (default, stable managed launcher) or http',
      `  --endpoint <url>       HTTP MCP URL when --transport http (default: ${DEFAULT_MCP_URL})`,
      '  --home <dir>           OpenTV managed launcher/state directory (default: ~/.opentv)',
      '  --projects-dir <dir>   OpenTV projects root directory (default: ~/OpenTVProjects)',
      '  --config-file <path>   Override target host config file path',
      '  --skills-dir <dir>     Override Skills install directory',
      '  --no-skills            Skip copying OpenTV built-in SKILL.md files',
      '  --use-cli              Prefer host CLI (e.g. `codex mcp add`) over direct file update',
      '  --no-check             Skip post-setup real MCP handshake probe',
      '  --dry-run              Preview planned changes without writing files',
      '  --force                Overwrite an existing non-owned `opentv` MCP entry',
      '  -h, --help             Show this help message',
    ].join('\n'),
  );
}

function parseArgs(argv: string[]) {
  const opts: {
    host: string;
    transport: 'stdio' | 'http';
    endpoint?: string;
    home?: string;
    projectsDir?: string;
    configFile?: string;
    skillsDirectory?: string;
    installSkills: boolean;
    useCli: boolean;
    check: boolean;
    dryRun: boolean;
    force: boolean;
    help: boolean;
  } = {
    host: 'codex',
    transport: 'stdio',
    installSkills: true,
    useCli: false,
    check: true,
    dryRun: false,
    force: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      const value = argv[++i];
      if (!value || value.startsWith('-')) {
        throw new Error(`Missing value for ${arg}`);
      }
      return value;
    };
    switch (arg) {
      case '-h':
      case '--help':
        opts.help = true;
        break;
      case '--host':
        opts.host = next();
        break;
      case '--transport': {
        const val = next();
        if (val !== 'stdio' && val !== 'http') {
          throw new Error(`Invalid --transport "${val}". Expected "stdio" or "http".`);
        }
        opts.transport = val;
        break;
      }
      case '--endpoint':
        opts.endpoint = next();
        break;
      case '--home':
        opts.home = next();
        break;
      case '--projects-dir':
        opts.projectsDir = next();
        break;
      case '--config-file':
        opts.configFile = next();
        break;
      case '--skills-dir':
        opts.skillsDirectory = next();
        break;
      case '--no-skills':
        opts.installSkills = false;
        break;
      case '--use-cli':
        opts.useCli = true;
        break;
      case '--no-check':
        opts.check = false;
        break;
      case '--dry-run':
        opts.dryRun = true;
        break;
      case '--force':
        opts.force = true;
        break;
      default:
        throw new Error(`Unknown option: ${arg}`);
    }
  }
  return opts;
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  const setup = await setupMcpHost({
    host: opts.host,
    transport: opts.transport,
    endpoint: opts.endpoint,
    home: opts.home,
    projectsDir: opts.projectsDir,
    configFile: opts.configFile,
    skillsDirectory: opts.skillsDirectory,
    installSkills: opts.installSkills,
    useCli: opts.useCli,
    dryRun: opts.dryRun,
    force: opts.force,
  });

  let check = null;
  if (opts.check && !opts.dryRun) {
    check =
      setup.transport === 'http'
        ? await checkHttpMcpEndpoint(setup.endpoint)
        : await checkStdioMcpTransport(setup.transportConfig as any);
  }

  console.log(JSON.stringify({ setup, check }, null, 2));
  if (check && !check.ok) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[opentv setup] ${message}`);
  process.exit(1);
});
