const { spawnSync } = require('node:child_process');

const targets = {
  linux: ['--linux', 'deb', 'AppImage'],
  win32: ['--win', 'nsis'],
  darwin: ['--mac']
};

const target = targets[process.platform];

if (!target || !['x64', 'arm64'].includes(process.arch)) {
  console.error(`Unsupported platform: ${process.platform}-${process.arch}`);
  process.exit(1);
}

function run(script, args = []) {
  const result = spawnSync(process.execPath, [script, ...args], {
    stdio: 'inherit'
  });

  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

console.log(`Building EasyMedia for ${process.platform}-${process.arch}`);

run(require.resolve('./increment-build.js'));

run(require.resolve('electron-builder/cli.js'), [
  ...target,
  `--${process.arch}`,
  '--publish', 'never'
]);

console.log('\nBuild complete!');
