/**
 * ssh-fast-deploy 测试脚本
 *
 * 用法: node test/run.js
 * 用法: node test/run.js --ssh       (同步测试真实 SSH 连接)
 */

import fs from 'fs-extra';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadConfig, stripJsonComments } from '../src/config.js';
import { packFiles } from '../src/deploy.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMP = path.join(__dirname, 'temp');
fs.ensureDirSync(TEMP);

let passed = 0;
let failed = 0;

// ---- 工具 ----

function pass(msg) { passed++; console.log(`  ✅ ${msg}`); }
function fail(msg, err) { failed++; console.log(`  ❌ ${msg}`); if (err) console.log(`     ${err.message || err}`); }

function header(title) { console.log(`\n${'='.repeat(50)}\n  ${title}\n${'='.repeat(50)}`); }

function cleanup() { fs.removeSync(TEMP); }

// ---- 造测试数据 ----

function setupTestDir() {
  fs.ensureDirSync(path.join(TEMP, 'a/nested'));
  fs.ensureDirSync(path.join(TEMP, 'b'));
  fs.writeFileSync(path.join(TEMP, 'a/index.html'), '<h1>Hello</h1>');
  fs.writeFileSync(path.join(TEMP, 'a/nested/style.css'), 'body{color:red}');
  fs.writeFileSync(path.join(TEMP, 'b/app.js'), 'console.log(1)');
}

// ---- Test 1: stripJsonComments (config 内部函数不可导出，手动模拟) ----

header('1. JSON 注释解析 (字符串内 // 和 /* */ 不受影响)');

const cases = [
  {
    desc: '行尾注释',
    input: `{\n  "host": "1.2.3.4", // 服务器地址\n  "port": 22           // 端口\n}`,
    expected: { host: '1.2.3.4', port: 22 },
  },
  {
    desc: '字符串内含 // 不被误删',
    input: `{\n  "password": "abc//123"  // 行尾注释\n}`,
    expected: { password: 'abc//123' },
  },
  {
    desc: '字符串内含 http:// 不被破坏',
    input: `{\n  "url": "http://example.com/api" // 地址\n}`,
    expected: { url: 'http://example.com/api' },
  },
  {
    desc: '块注释 /* */',
    input: `{\n  /* 这是块注释 */\n  "name": "test"\n}`,
    expected: { name: 'test' },
  },
  {
    desc: '整行注释',
    input: `{\n  // 这行全是注释\n  "name": "test"\n}`,
    expected: { name: 'test' },
  },
  {
    desc: '字符串内含 /* 不触发块注释',
    input: `{\n  "hint": "/* not a comment */"\n}`,
    expected: { hint: '/* not a comment */' },
  },
];

for (const [i, c] of cases.entries()) {
  try {
    const parsed = JSON.parse(stripJsonComments(c.input));
    const ok = JSON.stringify(parsed) === JSON.stringify(c.expected);
    if (ok) pass(`用例${i + 1} (${c.desc}): 正常解析`);
    else fail(`用例${i + 1}: 结果不匹配`, { message: `got ${JSON.stringify(parsed)}` });
  } catch (e) {
    fail(`用例${i + 1}: 解析失败`, e);
  }
}

// ---- Test 2: loadConfig (使用临时 .deployrc.json) ----

header('2. 配置加载 (loadConfig)');

const rcPath = path.join(TEMP, '.deployrc.json');
const pkgPath = path.join(TEMP, 'package.json');

fs.writeFileSync(rcPath, `{
  "host": "test.server.com",  // 注释
  "username": "deployer",
  "password": "secret123",
  "remotePath": "/www/test-site",
  "port": 2222
}`);

fs.writeFileSync(pkgPath, JSON.stringify({
  name: 'test-project',
  deploy: {
    host: 'from-pkg.com',
    username: 'pkg-user',
    remotePath: '/www/pkg-site',
  },
}));

try {
  const config = loadConfig({}, TEMP);
  // .deployrc 优先级高于 package.json
  if (config.host === 'test.server.com') pass('host 来自 .deployrc (注释正常剥离)');
  else fail('host 应来自 .deployrc', { message: `got "${config.host}"` });

  if (config.port === 2222) pass('port 来自 .deployrc');
  else fail('port 应=2222', { message: `got ${config.port}` });

  if (config.localDir.length > 0) pass('localDir 自动转数组');
  else fail('localDir 应转为数组');
} catch (e) {
  fail('配置加载异常', e);
}

// 测试缺失必填字段
try {
  loadConfig({ host: 'x', username: 'x', remotePath: 'x', password: 'x', port: 99 }, TEMP);
  // 手动传入全部必填 + 密码 → 不报错
  pass('手动传参绕过配置文件检查');
  // BUT .deployrc.json 仍会被合并，host 会被覆盖...
  // 实际 cliOptions 优先级最高，所以 host 保持 'x'
} catch (e) {
  fail('手动传参应不报错', e);
}

// 测试环境变量
try {
  process.env.SSH_HOST = 'env-server.com';
  process.env.SSH_USER = 'envuser';
  process.env.SSH_PASSWORD = 'envpass';
  process.env.DEPLOY_REMOTE_PATH = '/www/env';
  process.env.DEPLOY_LOCAL_DIR = 'env-dist';

  const envConfig = loadConfig({}, TEMP);
  // env 优先级低于 rc，所以 host 仍为 test.server.com
  // 但 env 被 merge 进去了：DEFAULTS < env < pkg < rc
  // 所以 env 的值被 rc 覆盖了，除非 rc 里没有那个字段
  if (envConfig.port === 2222) pass('rc 覆盖 env 的 port');
  else fail('port 被 env 覆盖了(不对)');

  process.env.SSH_HOST = '';
  process.env.SSH_PASSWORD = '';
  process.env.SSH_USER = '';
  process.env.DEPLOY_REMOTE_PATH = '';
  process.env.DEPLOY_LOCAL_DIR = '';
} catch (e) {
  fail('环境变量加载异常', e);
}

// 测试缺少认证
try {
  loadConfig({ host: 'x', username: 'x', remotePath: 'x' }, path.join(TEMP, 'empty'));
  fail('缺少认证应报错');
} catch (e) {
  pass('缺少 password/privateKey 正确报错');
}

// ---- Test 3: packFiles ----

header('3. 打包 (packFiles)');

setupTestDir();

try {
  const zipPath = path.join(TEMP, 'test.zip');
  fs.removeSync(zipPath);

  // packFiles 的 dirs 相对于 cwd，这里指定 TEMP 为工作目录
  const result = await packFiles(['a', 'b'], zipPath, TEMP);

  const exists = fs.existsSync(zipPath);
  const stats = exists ? fs.statSync(zipPath) : null;

  if (exists && stats.size > 0) pass(`打包成功 (${(stats.size / 1024).toFixed(1)} KB)`);
  else fail('打包文件为空或不存在');

  // 清理
  fs.removeSync(zipPath);
} catch (e) {
  fail('打包异常', e);
}

// 测试目录不存在
try {
  await packFiles(['no-such-dir'], path.join(TEMP, 'err.zip'), TEMP);
  fail('不存在的目录应报错');
} catch (e) {
  pass('不存在的目录正确报错');
}

// ---- Test 4 (可选): SSH 连接 ----

const testSSH = process.argv.includes('--ssh');

if (testSSH) {
  header('4. SSH 连接测试 (需要有效配置)');

  try {
    const config = loadConfig({});
    const { uploadAndExtract } = await import('../src/deploy.js');

    // 先打包
    setupTestDir();
    const zipPath = path.join(TEMP, 'ssh-test.zip');
    await packFiles(['a', 'b'], zipPath, TEMP);

    console.log('  ⏳ 连接 SSH 并上传...');
    await uploadAndExtract(
      {
        host: config.host,
        port: config.port,
        username: config.username,
        password: config.password,
        privateKey: config.privateKey,
      },
      zipPath,
      config.remotePath,
    );
    pass('SSH 上传解压成功');
    fs.removeSync(zipPath);
  } catch (e) {
    fail('SSH 连接失败', e);
  }
} else {
  console.log('\n  ⏭  跳过 SSH 连接测试 (加 --ssh 参数启用)');
}

// ---- 收尾 ----

cleanup();

header('结果');
console.log(`  ✅ 通过: ${passed}`);
console.log(`  ❌ 失败: ${failed}`);
console.log(failed === 0 ? '\n  🎉 全部通过！\n' : '\n  ⚠️  有测试失败，请检查。\n');

process.exit(failed > 0 ? 1 : 0);
