import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const PUBLIC_CONFIG_NAMES = [
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'EXPO_PUBLIC_BACKEND_URL',
];
const PRODUCTION_ENV_LAYERS = ['.env', '.env.local', '.env.production', '.env.production.local'];

function canonicalBuildRoot(cwd) {
  try {
    if (typeof cwd !== 'string' || !path.isAbsolute(cwd) || path.normalize(cwd) !== cwd) {
      throw new Error('PUBLIC_WEB_LOCAL_AGENT_ENV_UNREADABLE');
    }
    const root = fs.realpathSync(cwd);
    if (!fs.statSync(root).isDirectory()) throw new Error('PUBLIC_WEB_LOCAL_AGENT_ENV_UNREADABLE');
    return root;
  } catch {
    throw new Error('PUBLIC_WEB_LOCAL_AGENT_ENV_UNREADABLE');
  }
}

function readProductionEnvLayer(root, name) {
  if (!PRODUCTION_ENV_LAYERS.includes(name)) throw new Error('PUBLIC_WEB_LOCAL_AGENT_ENV_UNREADABLE');
  const filenameByLayer = new Map([
    ['.env', path.join(root, '.env')],
    ['.env.local', path.join(root, '.env.local')],
    ['.env.production', path.join(root, '.env.production')],
    ['.env.production.local', path.join(root, '.env.production.local')],
  ]);
  const filename = filenameByLayer.get(name);
  if (typeof filename !== 'string') throw new Error('PUBLIC_WEB_LOCAL_AGENT_ENV_UNREADABLE');
  if (path.dirname(filename) !== root || path.basename(filename) !== name || !filename.startsWith(root.endsWith(path.sep) ? root : root + path.sep)) {
    throw new Error('PUBLIC_WEB_LOCAL_AGENT_ENV_UNREADABLE');
  }
  let observed;
  let fd;
  try {
    observed = fs.lstatSync(filename);
    if (!observed.isFile() || observed.isSymbolicLink() || fs.realpathSync(filename) !== filename) {
      throw new Error('PUBLIC_WEB_LOCAL_AGENT_ENV_UNREADABLE');
    }
    fd = fs.openSync(filename, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
    const opened = fs.fstatSync(fd);
    if (!opened.isFile() || opened.dev !== observed.dev || opened.ino !== observed.ino) {
      throw new Error('PUBLIC_WEB_LOCAL_AGENT_ENV_UNREADABLE');
    }
    return parseEnv(fs.readFileSync(fd, 'utf8'));
  } catch (error) {
    if (observed === undefined && fd === undefined && error?.code === 'ENOENT') return {};
    throw new Error('PUBLIC_WEB_LOCAL_AGENT_ENV_UNREADABLE');
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { throw new Error('PUBLIC_WEB_LOCAL_AGENT_ENV_UNREADABLE'); }
    }
  }
}

function collectTextFiles(directory) {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTextFiles(fullPath));
      continue;
    }

    if (entry.isFile() && /\.(?:js|html|json|map|txt)$/i.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

// Expo's public web export must never receive development-only local-agent
// configuration. Values from every possible production dotenv layer are
// rejected conservatively, even if another layer would override them.
export function verifyNoLocalAgentPublicConfig(options = {}) {
  const cwd = options.cwd ?? process.cwd();
  const env = options.env ?? process.env;
  const forbiddenNames = [
    'EXPO_PUBLIC_CONTROL_ROOM_LOCAL_TOKEN',
    'EXPO_PUBLIC_CONTROL_ROOM_LOCAL_AGENT_URL',
  ];
  function rejectConfigured(values) {
    if (forbiddenNames.some(name => typeof values[name] === 'string' && values[name].trim() !== '')) {
      throw new Error('PUBLIC_WEB_LOCAL_AGENT_CONFIG_FORBIDDEN');
    }
  }
  rejectConfigured(env);
  const root = canonicalBuildRoot(cwd);
  let productionPublicConfig = {};
  for (const name of PRODUCTION_ENV_LAYERS) {
    const parsed = readProductionEnvLayer(root, name);
    rejectConfigured(parsed);
    if (name === '.env.production') {
      productionPublicConfig = Object.fromEntries(PUBLIC_CONFIG_NAMES.map(key => [key, parsed[key] ?? '']));
    }
  }
  return productionPublicConfig;
}

export function verifyPublicWebConfig(outputDirectory = 'dist', options = {}) {
  const cwd = options.cwd ?? process.cwd();
  const env = options.env ?? process.env;
  const distPath = path.resolve(cwd, outputDirectory);
  const productionEnv = verifyNoLocalAgentPublicConfig({ cwd, env });

  if (env.EXPO_NO_CLIENT_ENV_VARS === '1') {
    throw new Error(
      'EXPO_NO_CLIENT_ENV_VARS=1 disables Expo public-variable inlining and cannot be used for the production web build.',
    );
  }

  if (!fs.existsSync(distPath) || !fs.statSync(distPath).isDirectory()) {
    throw new Error(`Web export directory does not exist: ${distPath}`);
  }

  const requiredNames = PUBLIC_CONFIG_NAMES;

  const expected = Object.fromEntries(
    requiredNames.map((name) => [name, env[name]?.trim() || productionEnv[name]?.trim() || '']),
  );

  const unresolved = requiredNames.filter((name) => {
    const value = expected[name];
    return !value || /your-|example|placeholder/i.test(value);
  });

  if (unresolved.length > 0) {
    throw new Error(`Production public configuration is unresolved: ${unresolved.join(', ')}`);
  }

  const textFiles = collectTextFiles(distPath);
  if (textFiles.length === 0) {
    throw new Error(`No text assets were found in the web export: ${distPath}`);
  }

  const missingFromBundle = requiredNames.filter((name) => {
    const expectedValue = expected[name];
    return !textFiles.some((filePath) => fs.readFileSync(filePath, 'utf8').includes(expectedValue));
  });

  if (missingFromBundle.length > 0) {
    throw new Error(
      `Expo web export did not inline required public configuration: ${missingFromBundle.join(', ')}. `
        + 'Use direct process.env.EXPO_PUBLIC_* dot-notation references in client source.',
    );
  }

  return {
    distPath,
    verifiedNames: requiredNames,
  };
}

const isDirectExecution = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isDirectExecution) {
  try {
    if (process.argv[2] === '--preflight') {
      verifyNoLocalAgentPublicConfig();
      console.log('PUBLIC_WEB_LOCAL_AGENT_PREFLIGHT_PASSED');
    } else {
      verifyPublicWebConfig(process.argv[2] || 'dist');
      console.log('PUBLIC_WEB_CONFIG_VERIFIED');
    }
  } catch (error) {
    if (error?.message === 'PUBLIC_WEB_LOCAL_AGENT_CONFIG_FORBIDDEN') {
      console.error('PUBLIC_WEB_LOCAL_AGENT_CONFIG_FORBIDDEN');
    } else if (error?.message === 'PUBLIC_WEB_LOCAL_AGENT_ENV_UNREADABLE') {
      console.error('PUBLIC_WEB_LOCAL_AGENT_ENV_UNREADABLE');
    } else {
      console.error('PUBLIC_WEB_CONFIG_VERIFICATION_FAILED');
    }
    process.exitCode = 1;
  }
}
