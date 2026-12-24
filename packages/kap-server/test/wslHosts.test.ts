import { describe, expect, it } from 'vitest';

import {
  classifyWslFailure,
  decodeWslOutputBuffer,
  formatWslHostTarget,
  isWslHostTarget,
  parseWslHostTarget,
  parseWslListVerbose,
  wslKimiShellCommand,
} from '../src/services/hosts/wslDistros';

describe('WSL host targets', () => {
  it('recognizes wsl:// hosts case-insensitively and rejects other schemes', () => {
    expect(isWslHostTarget('wsl://Ubuntu-26.04')).toBe(true);
    expect(isWslHostTarget('  WSL://Ubuntu-26.04  ')).toBe(true);
    expect(isWslHostTarget('ssh://dev@example.test')).toBe(false);
    expect(isWslHostTarget('Ubuntu-26.04')).toBe(false);
  });

  it('parses a bare distro target', () => {
    expect(parseWslHostTarget('wsl://Ubuntu-26.04')).toEqual({ distro: 'Ubuntu-26.04' });
  });

  it('parses a distro target with a user', () => {
    expect(parseWslHostTarget('wsl://dev@Ubuntu-26.04')).toEqual({
      distro: 'Ubuntu-26.04',
      user: 'dev',
    });
  });

  it('tolerates trailing slashes', () => {
    expect(parseWslHostTarget('wsl://Ubuntu-26.04/')).toEqual({ distro: 'Ubuntu-26.04' });
    expect(parseWslHostTarget('wsl://dev@Ubuntu-26.04///')).toEqual({
      distro: 'Ubuntu-26.04',
      user: 'dev',
    });
  });

  it('rejects shell-injection strings and malformed targets', () => {
    expect(parseWslHostTarget('wsl://foo;rm -rf /')).toBeNull();
    expect(parseWslHostTarget('wsl://foo$(id)')).toBeNull();
    expect(parseWslHostTarget('wsl://')).toBeNull();
    expect(parseWslHostTarget('wsl:///')).toBeNull();
    expect(parseWslHostTarget('ssh://Ubuntu-26.04')).toBeNull();
  });

  it('rejects invalid user names', () => {
    expect(parseWslHostTarget('wsl://-bad@Ubuntu-26.04')).toBeNull();
    expect(parseWslHostTarget('wsl://bad user@Ubuntu-26.04')).toBeNull();
    expect(parseWslHostTarget('wsl://1user@Ubuntu-26.04')).toBeNull();
    expect(parseWslHostTarget('wsl://' + 'a'.repeat(33) + '@Ubuntu-26.04')).toBeNull();
  });

  it('formats targets with and without a user', () => {
    expect(formatWslHostTarget('Ubuntu-26.04')).toBe('wsl://Ubuntu-26.04');
    expect(formatWslHostTarget('Ubuntu-26.04', 'dev')).toBe('wsl://dev@Ubuntu-26.04');
    expect(formatWslHostTarget('Ubuntu-26.04', '   ')).toBe('wsl://Ubuntu-26.04');
  });
});

describe('decodeWslOutputBuffer', () => {
  it('decodes UTF-16LE output with a BOM', () => {
    const text = 'Ubuntu-26.04\r\nDebian\r\n';
    const buf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
    expect(decodeWslOutputBuffer(buf)).toBe(text);
  });

  it('decodes UTF-16LE output without a BOM when NUL high bytes dominate', () => {
    const text = 'Ubuntu-26.04';
    expect(decodeWslOutputBuffer(Buffer.from(text, 'utf16le'))).toBe(text);
  });

  it('decodes UTF-8 output', () => {
    const text = 'Ubuntu 26.04\nDebian\n';
    expect(decodeWslOutputBuffer(Buffer.from(text, 'utf8'))).toBe(text);
  });

  it('returns an empty string for an empty buffer', () => {
    expect(decodeWslOutputBuffer(Buffer.alloc(0))).toBe('');
  });
});

describe('parseWslListVerbose', () => {
  it('parses a default distro among multiple entries', () => {
    const raw = [
      '  NAME                 STATE           VERSION',
      '* Ubuntu-26.04        Running         2',
      '  Debian               Stopped         1',
    ].join('\r\n');

    expect(parseWslListVerbose(raw)).toEqual([
      { name: 'Ubuntu-26.04', state: 'Running', version: 2, isDefault: true },
      { name: 'Debian', state: 'Stopped', version: 1, isDefault: false },
    ]);
  });

  it('keeps the WSL version and state for each distro', () => {
    const raw = [
      'NAME            STATE           VERSION',
      '* Ubuntu-26.04  Running         2',
      '  legacy        Stopped         1',
    ].join('\n');

    const distros = parseWslListVerbose(raw);

    expect(distros).toHaveLength(2);
    expect(distros[0]).toMatchObject({ state: 'Running', version: 2, isDefault: true });
    expect(distros[1]).toMatchObject({ name: 'legacy', state: 'Stopped', version: 1, isDefault: false });
  });

  it('filters out docker-desktop-data and stray blank lines', () => {
    const raw = [
      'NAME                     STATE           VERSION',
      '* Ubuntu-26.04           Running         2',
      '',
      '  docker-desktop         Running         2',
      '  docker-desktop-data    Stopped         2',
      '',
    ].join('\r\n');

    expect(parseWslListVerbose(raw).map((distro) => distro.name)).toEqual([
      'Ubuntu-26.04',
      'docker-desktop',
    ]);
  });
});

describe('classifyWslFailure', () => {
  it.each([
    ['There is no distribution with the supplied name.', 1, 'host_not_found'],
    ['kimi: command not found in WSL', 127, 'executor_not_found'],
    ['Operation timed out after 15000 milliseconds', 1, 'connect_timeout'],
    ['WSL 2 requires an update to its kernel component', 1, 'host_unreachable'],
  ] as const)('classifies %j as %s', (stderr, exitCode, expected) => {
    expect(classifyWslFailure(stderr, exitCode)).toBe(expected);
  });

  it('classifies a missing executor from the exit code alone', () => {
    expect(classifyWslFailure('', 126)).toBe('executor_not_found');
    expect(classifyWslFailure('', 127)).toBe('executor_not_found');
  });
});

describe('wslKimiShellCommand', () => {
  it('single-quotes an explicit remote binary so shell metacharacters cannot escape', () => {
    const command = wslKimiShellCommand("/opt/it's/kimi", 'login');

    expect(command).toBe(`'/opt/it'\\''s/kimi' --version; '/opt/it'\\''s/kimi' login`);
  });

  it('expands ~/ binaries through $HOME', () => {
    expect(wslKimiShellCommand('~/bin/kimi', 'login')).toBe(
      `"$HOME"/'bin/kimi' --version; "$HOME"/'bin/kimi' login`,
    );
  });

  it('auto-discovers kimi when no remote binary is configured', () => {
    const command = wslKimiShellCommand(undefined, 'login');

    expect(command).toContain('command -v kimi');
    expect(command).toContain('command not found in WSL');
    expect(command.endsWith('"$KIMI_BIN" --version; "$KIMI_BIN" login')).toBe(true);
  });
});

describe('SshKapBridge WSL transport', () => {
  it('invokes wsl.exe with --exec bash -lc to prevent outer-shell variable expansion', async () => {
    const { SshKapBridge } = await import('../src/services/hosts/sshKapBridge');
    const captured = await new Promise<string[]>((resolve, reject) => {
      const bridge = new SshKapBridge(
        { host: 'wsl://Ubuntu-26.04' },
        {
          wslProgram: process.execPath,
        },
      );
      const spec = (bridge as unknown as {
        transportSpec: (subcommand: string) => { program: string; args: string[]; isWsl: boolean };
      }).transportSpec('server ensure-daemon --probe');
      try {
        resolve(spec.args);
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      } finally {
        bridge.dispose();
      }
    });

    expect(captured.slice(0, 5)).toEqual(['-d', 'Ubuntu-26.04', '--exec', 'bash', '-lc']);
    expect(captured).not.toContain('--');
    expect(captured[5]).toContain('$HOME/.kimi-code/bin/kimi');
  });
});
