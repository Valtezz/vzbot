#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { ZipArchive } = require('archiver');

const { createDbTemplateFile, assertNoEncryptedSecrets } = require('./scripts/create-db-template.cjs');
const { BUILTIN_SOUND_FILES } = require('./src/builtin-sounds.js');

const ROOT_DIR = __dirname;
const distDir = path.join(ROOT_DIR, 'dist');
const buildDir = path.join(distDir, 'VzBot');
const nwSdkDir = path.join(ROOT_DIR, 'nwjs-sdk-v0.121.0-win-x64');
const srcAppDir = path.join(ROOT_DIR, 'src', 'app.nw');
const srcDir = path.join(ROOT_DIR, 'src');
const launcherSourcePath = path.join(ROOT_DIR, 'tools', 'portable', 'VzBotPortable.cs');
const portableExePath = path.join(distDir, 'VzBot-Portable.exe');
const FOOTER_MAGIC = 'VZBOTSFX';

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
const appVersion = pkg.version || '0.0.0';
const buildDate = new Date().toISOString();
const buildId = `${buildDate.replace(/[-:.TZ]/g, '').slice(0, 14)}-${crypto
  .createHash('sha1')
  .update(`${appVersion}:${buildDate}`)
  .digest('hex')
  .slice(0, 8)}`;

function getGitCommit() {
  try {
    const result = spawnSync('git', ['rev-parse', 'HEAD'], {
      cwd: ROOT_DIR,
      encoding: 'utf8'
    });
    if (result.status === 0) {
      const commit = (result.stdout || '').trim();
      if (/^[a-f0-9]{40}$/i.test(commit)) return commit;
    }
  } catch (e) {
    // ignore
  }
  return '';
}

async function main() {
  console.log('🚀 Building VzBot (portable release)...');

  if (!fs.existsSync(nwSdkDir)) {
    throw new Error('NW.js SDK not found. Please download nwjs-sdk-v0.121.0-win-x64 into the project root.');
  }
  if (!fs.existsSync(launcherSourcePath)) {
    throw new Error(`SFX launcher source not found: ${launcherSourcePath}`);
  }

  // 0. Очистка dist
  console.log('📁 Preparing directories...');
  if (fs.existsSync(distDir)) {
    fs.rmSync(distDir, { recursive: true, force: true });
  }
  fs.mkdirSync(buildDir, { recursive: true });

  // 1. NW.js runtime
  console.log('📦 Copying NW.js runtime...');
  const essentialFiles = [
    'nw.exe',
    'nw.dll',
    'nw_elf.dll',
    'node.dll',
    'libEGL.dll',
    'libGLESv2.dll',
    'ffmpeg.dll',
    'd3dcompiler_47.dll',
    'dxcompiler.dll',
    'dxil.dll',
    'vulkan-1.dll',
    'vk_swiftshader.dll',
    'vk_swiftshader_icd.json',
    'icudtl.dat',
    'nw_100_percent.pak',
    'nw_200_percent.pak',
    'resources.pak',
    'v8_context_snapshot.bin'
  ];
  for (const file of essentialFiles) {
    const srcPath = path.join(nwSdkDir, file);
    if (fs.existsSync(srcPath)) {
      fs.copyFileSync(srcPath, path.join(buildDir, file));
    } else {
      console.warn(`   Warning: NW.js file not found: ${file}`);
    }
  }

  // Локали: оставляем только русскую и английскую (остальные ~130 МБ не нужны)
  const localesSrc = path.join(nwSdkDir, 'locales');
  if (fs.existsSync(localesSrc)) {
    const localesDest = path.join(buildDir, 'locales');
    fs.mkdirSync(localesDest, { recursive: true });
    for (const entry of fs.readdirSync(localesSrc, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      if (/^(ru|en-US)\./.test(entry.name)) {
        fs.copyFileSync(path.join(localesSrc, entry.name), path.join(localesDest, entry.name));
      }
    }
    console.log('   Copied locales: ru, en-US');
  }

  const swiftshaderSrc = path.join(nwSdkDir, 'swiftshader');
  if (fs.existsSync(swiftshaderSrc) && fs.readdirSync(swiftshaderSrc).length > 0) {
    fs.cpSync(swiftshaderSrc, path.join(buildDir, 'swiftshader'), { recursive: true });
    console.log('   Copied: swiftshader/');
  }

  // 2. UI-приложение (src/app.nw) без логов/отладочных скриптов
  console.log('📦 Copying application UI...');
  const skipAppFiles = new Set(['bg-script.log', 'start-nw.vbs', 'package.temp.json']);
  fs.cpSync(srcAppDir, buildDir, {
    recursive: true,
    filter: (sourcePath) => {
      const base = path.basename(sourcePath);
      if (skipAppFiles.has(base)) return false;
      if (base.endsWith('.log')) return false;
      return true;
    }
  });

  // Праздничные PNG-иконки (src/icons) добавляем в icons/ рядом с ICO для portable-сборки
  const srcIconsDir = path.join(srcDir, 'icons');
  if (fs.existsSync(srcIconsDir)) {
    const destIconsDir = path.join(buildDir, 'icons');
    fs.mkdirSync(destIconsDir, { recursive: true });
    for (const entry of fs.readdirSync(srcIconsDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.png')) continue;
      fs.copyFileSync(path.join(srcIconsDir, entry.name), path.join(destIconsDir, entry.name));
    }
  }

  // 3. Серверные файлы (без живых db.json/encryption.key/пользовательских звуков)
  console.log('📦 Copying server files...');
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (!entry.name.endsWith('.js')) continue;
    if (entry.name === 'db-template.js') continue; // нужен только на этапе сборки/тестов
    fs.copyFileSync(path.join(srcDir, entry.name), path.join(buildDir, entry.name));
  }

  const bgScriptPath = path.join(ROOT_DIR, 'bg-script.js');
  if (!fs.existsSync(bgScriptPath)) throw new Error('bg-script.js not found');
  fs.copyFileSync(bgScriptPath, path.join(buildDir, 'bg-script.js'));

  // 4. Встроенные звуки (только whitelist; пользовательские загрузки не попадают)
  console.log('📦 Copying built-in sounds...');
  const builtinSoundsDest = path.join(buildDir, 'sounds');
  fs.mkdirSync(builtinSoundsDest, { recursive: true });
  for (const soundName of BUILTIN_SOUND_FILES) {
    const soundSrc = path.join(srcDir, 'sounds', soundName);
    if (!fs.existsSync(soundSrc)) {
      console.warn(`   Warning: built-in sound not found: ${soundName}`);
      continue;
    }
    fs.copyFileSync(soundSrc, path.join(builtinSoundsDest, soundName));
  }

  // 5. Production node_modules (все транзитивные зависимости)
  console.log('📦 Copying production node_modules...');
  const prodModules = getProdTopLevelModules();
  let copiedModules = 0;
  for (const name of prodModules) {
    const srcPath = path.join(ROOT_DIR, 'node_modules', name);
    if (!fs.existsSync(srcPath)) continue;
    const destPath = path.join(buildDir, 'node_modules', name);
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.cpSync(srcPath, destPath, { recursive: true });
    copiedModules++;
  }
  console.log(`   Copied ${copiedModules} modules`);

  // 6. Шаблон чистой БД (API-ключи из whitelist + DEFAULTS)
  console.log('📐 Creating clean db.default.json template...');
  const templatePath = path.join(buildDir, 'db.default.json');
  const { template, sourceFound } = createDbTemplateFile({ outPath: templatePath });
  if (!sourceFound) {
    console.warn('   Warning: src/db.json not found — template contains empty API keys');
  }
  assertNoEncryptedSecrets(template);
  assertTemplateIsSafe(template);

  // 7. package.json для NW.js
  console.log('⚙️  Configuring package.json...');
  const packageJsonPath = path.join(buildDir, 'package.json');
  const sourcePkg = fs.existsSync(packageJsonPath)
    ? JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'))
    : {};
  const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  const releasePkg = {
    ...sourcePkg,
    name: 'vzbot',
    version: appVersion,
    main: 'splash.html',
    'bg-script': 'bg-script.js',
    nodejs: true,
    'node-remote': '<all_urls>',
    type: 'commonjs',
    window: {
      ...(sourcePkg.window || {}),
      width: 1000,
      height: 900,
      min_width: 1000,
      min_height: 900,
      position: 'center'
    },
    dependencies: rootPkg.dependencies || sourcePkg.dependencies || {},
    scripts: { start: 'node bg-script.js' }
  };
  delete releasePkg.devDependencies;
  fs.writeFileSync(packageJsonPath, JSON.stringify(releasePkg, null, 2), 'utf8');

  // 8. VzBot.exe (переименованный nw.exe)
  console.log('🔨 Creating VzBot.exe...');
  const nwExePath = path.join(buildDir, 'nw.exe');
  const vzbotExePath = path.join(buildDir, 'VzBot.exe');
  if (!fs.existsSync(nwExePath)) throw new Error('nw.exe not found in NW.js runtime');
  fs.renameSync(nwExePath, vzbotExePath);

  // 9. version.json + .last_update (коммит, из которого собрана версия)
  const gitCommit = getGitCommit();
  fs.writeFileSync(
    path.join(buildDir, 'version.json'),
    JSON.stringify(
      {
        version: appVersion,
        buildDate,
        buildId,
        gitCommit,
        architecture: 'Integrated NW.js (Server + UI in one process)',
        portable: true,
        features: [
          'YouTube Chat',
          'Twitch Chat',
          'VK Play Live',
          'OBS Control',
          'Portable SFX',
          'Auto-update from GitHub (portable)',
          'Data in %APPDATA%\\VzBot',
          'Resources in %LOCALAPPDATA%\\VzBot\\app'
        ]
      },
      null,
      2
    ),
    'utf8'
  );
  if (gitCommit) {
    fs.writeFileSync(path.join(buildDir, '.last_update'), gitCommit, 'utf8');
  }

  // 10. Финальная проверка безопасности содержимого сборки
  assertBuildIsSafe();

  // 11. Сборка SFX: C# лаунчер + ZIP-полезная нагрузка
  console.log('🧰 Building portable SFX launcher...');
  const tmpDir = path.join(distDir, '.portable-build');
  fs.mkdirSync(tmpDir, { recursive: true });

  const zipPath = path.join(tmpDir, 'payload.zip');
  const zipSize = await createZipArchive(buildDir, zipPath);
  console.log(`   ZIP payload: ${(zipSize / 1024 / 1024).toFixed(2)} MB`);

  const stubPath = path.join(tmpDir, 'VzBotPortable.exe');
  compileLauncher(stubPath, tmpDir);

  appendZipPayload(stubPath, zipPath, portableExePath);

  // Чистим временные файлы сборки SFX
  fs.rmSync(tmpDir, { recursive: true, force: true });

  console.log('\n✅ Portable build completed successfully!');
  console.log(`📁 App folder: ${buildDir} (${getFolderSize(buildDir)})`);
  console.log(`📦 Portable exe: ${portableExePath} (${getFolderSize(portableExePath)})`);
  console.log(`🏷️ Version: ${appVersion} (build ${buildId})`);
}

function getProdTopLevelModules() {
  const lockPath = path.join(ROOT_DIR, 'package-lock.json');
  if (fs.existsSync(lockPath)) {
    try {
      const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
      const packages = lock.packages || {};
      const names = new Set();
      for (const [key, info] of Object.entries(packages)) {
        const match = key.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)$/);
        if (!match) continue;
        if (info && (info.dev || info.devOptional)) continue;
        names.add(match[1]);
      }
      if (names.size > 0) return [...names].sort();
    } catch (e) {
      console.warn(`   Warning: could not parse package-lock.json: ${e.message}`);
    }
  }

  const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  return Object.keys(rootPkg.dependencies || {}).sort();
}

function createZipArchive(sourceDir, outFile) {
  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(outFile);
    const archive = new ZipArchive({ zlib: { level: 6 } });

    output.on('close', () => resolve(archive.pointer()));
    output.on('error', reject);
    archive.on('warning', (err) => {
      if (err.code === 'ENOENT') console.warn(`   Archive warning: ${err.message}`);
      else reject(err);
    });
    archive.on('error', reject);

    archive.pipe(output);
    archive.directory(sourceDir, false);
    archive.finalize();
  });
}

function findCsc() {
  const windir = process.env.WINDIR || process.env.SystemRoot || 'C:\\Windows';
  const candidates = [
    process.env.CSC_PATH,
    path.join(windir, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
    path.join(windir, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe')
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error('csc.exe (.NET Framework 4.x) not found. Set CSC_PATH environment variable.');
}

function createLauncherIcon(tmpDir) {
  const pngSource = path.join(srcAppDir, 'icon.png');
  if (!fs.existsSync(pngSource)) return null;

  const resizedPng = path.join(tmpDir, 'icon-256.png');
  const psScript = [
    'Add-Type -AssemblyName System.Drawing;',
    '$src=[System.Drawing.Image]::FromFile($env:VZBOT_ICON_SRC);',
    '$bmp=New-Object System.Drawing.Bitmap(256,256);',
    '$g=[System.Drawing.Graphics]::FromImage($bmp);',
    '$g.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic;',
    '$g.SmoothingMode=[System.Drawing.Drawing2D.SmoothingMode]::HighQuality;',
    '$g.PixelOffsetMode=[System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality;',
    '$g.DrawImage($src,0,0,256,256);',
    '$bmp.Save($env:VZBOT_ICON_OUT,[System.Drawing.Imaging.ImageFormat]::Png);',
    '$g.Dispose();$bmp.Dispose();$src.Dispose();'
  ].join(' ');
  const psResult = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', psScript],
    {
      encoding: 'utf8',
      env: { ...process.env, VZBOT_ICON_SRC: pngSource, VZBOT_ICON_OUT: resizedPng }
    }
  );
  if (psResult.status !== 0 || !fs.existsSync(resizedPng)) {
    console.warn('   Warning: could not resize icon for SFX launcher, embedding without icon');
    return null;
  }

  const png = fs.readFileSync(resizedPng);
  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(1, 4); // count
  header[6] = 0; // width 256
  header[7] = 0; // height 256
  header[8] = 0; // palette
  header[9] = 0; // reserved
  header.writeUInt16LE(1, 10); // color planes
  header.writeUInt16LE(32, 12); // bits per pixel
  header.writeUInt32LE(png.length, 14);
  header.writeUInt32LE(22, 18);

  const icoPath = path.join(tmpDir, 'VzBotPortable.ico');
  fs.writeFileSync(icoPath, Buffer.concat([header, png]));
  return icoPath;
}

function compileLauncher(stubPath, tmpDir) {
  const cscPath = findCsc();
  const csSource = fs
    .readFileSync(launcherSourcePath, 'utf8')
    .replace(/__VZBOT_VERSION__/g, appVersion.replace(/\\/g, '\\\\').replace(/"/g, '\\"'))
    .replace(/__VZBOT_BUILD_ID__/g, buildId);
  const csPath = path.join(tmpDir, 'VzBotPortable.cs');
  fs.writeFileSync(csPath, csSource, 'utf8');

  const iconPath = createLauncherIcon(tmpDir);
  const args = [
    '/nologo',
    '/target:winexe',
    '/optimize+',
    '/codepage:65001',
    `/out:${stubPath}`,
    '/r:System.dll',
    '/r:System.Core.dll',
    '/r:System.IO.Compression.dll',
    '/r:System.IO.Compression.FileSystem.dll',
    '/r:System.Drawing.dll',
    '/r:System.Windows.Forms.dll'
  ];
  if (iconPath) args.push(`/win32icon:${iconPath}`);
  args.push(csPath);

  const result = spawnSync(cscPath, args, { encoding: 'utf8' });
  if (result.status !== 0 || !fs.existsSync(stubPath)) {
    throw new Error(`Failed to compile SFX launcher:\n${result.stdout || ''}\n${result.stderr || ''}`);
  }
  console.log(`   Launcher compiled: ${(fs.statSync(stubPath).size / 1024).toFixed(1)} KB`);
}

function appendZipPayload(stubPath, zipPath, outPath) {
  const zipSize = fs.statSync(zipPath).size;
  fs.copyFileSync(stubPath, outPath);

  const outFd = fs.openSync(outPath, 'a');
  const inFd = fs.openSync(zipPath, 'r');
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    let bytesRead;
    while ((bytesRead = fs.readSync(inFd, buffer, 0, buffer.length, null)) > 0) {
      fs.writeSync(outFd, buffer, 0, bytesRead);
    }
    const footer = Buffer.alloc(16);
    footer.writeBigInt64LE(BigInt(zipSize), 0);
    footer.write(FOOTER_MAGIC, 8, 'ascii');
    fs.writeSync(outFd, footer);
  } finally {
    fs.closeSync(inFd);
    fs.closeSync(outFd);
  }
}

function assertTemplateIsSafe(template) {
  const mustBeEmpty = [
    'OBS_PASSWORD',
    'STREAMER_REFRESH_TOKEN',
    'BOT_REFRESH_TOKEN',
    'TWITCH_OAUTH',
    'TWITCH_CHANNEL',
    'TWITCH_CHANNEL_AVATAR',
    'STREAMER_CHANNEL_ID',
    'STREAMER_NAME',
    'STREAMER_AVATAR',
    'BOT_CHANNEL_ID',
    'BOT_NAME',
    'BOT_AVATAR',
    'MANUAL_VIDEO_ID',
    'VKPLAY_STREAM_KEY',
    'VKPLAY_ACCESS_TOKEN',
    'VKPLAY_REFRESH_TOKEN',
    'VKPLAY_CHANNEL_SLUG',
    'VKPLAY_CHANNEL_AVATAR',
    'LIKE_SOUND_FILE',
    'GIVEAWAY_SOUND_FILE',
    'GIVEAWAY_END_SOUND_FILE'
  ];
  for (const key of mustBeEmpty) {
    if (typeof template[key] === 'string' && template[key] !== '') {
      throw new Error(`В шаблоне БД обнаружено пользовательское значение ${key}`);
    }
  }
  const mustBeEmptyObjects = [
    'SOUND_COMMANDS',
    'MOD_SOUND_COMMANDS',
    'VIP_SOUND_COMMANDS',
    'TEXT_COMMANDS',
    'OBS_SOURCES'
  ];
  for (const key of mustBeEmptyObjects) {
    const value = template[key];
    if (value && typeof value === 'object' && Object.keys(value).length > 0) {
      throw new Error(`В шаблоне БД обнаружены пользовательские данные ${key}`);
    }
  }
  for (const key of ['LINKS', 'OBS_SCENES']) {
    if (Array.isArray(template[key]) && template[key].length > 0) {
      throw new Error(`В шаблоне БД обнаружены пользовательские данные ${key}`);
    }
  }
  if ('users' in template || 'likes' in template || 'obsSources' in template) {
    throw new Error('В шаблоне БД обнаружены пользовательские поля (users/likes/obsSources)');
  }
}

function assertBuildIsSafe() {
  const forbiddenPaths = [
    path.join(buildDir, 'db.json'),
    path.join(buildDir, 'encryption.key'),
    path.join(buildDir, 'bg-script.log'),
    path.join(buildDir, 'src', 'db.json')
  ];
  for (const forbidden of forbiddenPaths) {
    if (fs.existsSync(forbidden)) {
      throw new Error(`В сборку попал запрещённый файл: ${forbidden}`);
    }
  }
  if (!fs.existsSync(path.join(buildDir, 'db.default.json'))) {
    throw new Error('В сборке отсутствует db.default.json');
  }
  if (!fs.existsSync(path.join(buildDir, 'sounds'))) {
    throw new Error('В сборке отсутствует папка sounds/');
  }
}

function getFolderSize(targetPath) {
  try {
    const stat = fs.statSync(targetPath);
    if (stat.isFile()) return `${(stat.size / (1024 * 1024)).toFixed(2)} MB`;
  } catch (e) {
    return '0.00 MB';
  }

  let size = 0;
  function traverse(currentDir) {
    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) traverse(fullPath);
      else {
        try {
          size += fs.statSync(fullPath).size;
        } catch (e) {
          // ignore
        }
      }
    }
  }
  try {
    traverse(targetPath);
  } catch (e) {
    // ignore
  }
  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
}

main().catch((error) => {
  console.error('\n❌ Build failed:', error.message);
  if (error.stack) console.error(error.stack);
  process.exit(1);
});
