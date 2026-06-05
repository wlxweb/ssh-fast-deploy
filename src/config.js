import fs from 'fs-extra';
import path from 'path';

// ============================================================
//  默认配置
// ============================================================

const DEFAULTS = {
  port: 22,
  localDir: 'dist',
  remotePath: '',
  backup: false,
};

// ============================================================
//  配置加载优先级:
//  CLI 参数 > .deployrc.json > package.json#deploy > 环境变量 > 默认值
// ============================================================

/**
 * 从 package.json 读取 deploy 字段
 */
function loadFromPackageJson(cwd) {
  const pkgPath = path.join(cwd, 'package.json');
  if (!fs.existsSync(pkgPath)) return {};
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    return pkg.deploy || {};
  } catch {
    return {};
  }
}

/**
 * 移除 JSON 中的注释（// 行注释 + 块注释）
 *
 * 逐字符解析，正确处理字符串内的 // 和 /*
 * 示例：{ "key": "http://..." } 中的 // 不会被误删
 */
export function stripJsonComments(raw) {
  const output = [];
  let inString = false;
  let inLineComment = false;
  let inBlockComment = false;
  let prev = '';

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];

    // 块注释结束 */
    if (inBlockComment) {
      if (ch === '/' && prev === '*') {
        inBlockComment = false;
        prev = '';
        continue;
      }
      prev = ch;
      continue;
    }

    // 行注释中，换行结束
    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        output.push(ch);
      }
      continue;
    }

    // 字符串内，转义处理
    if (inString) {
      output.push(ch);
      if (ch === '"' && prev !== '\\') {
        inString = false;
      }
      prev = ch;
      continue;
    }

    // 进入字符串
    if (ch === '"') {
      inString = true;
      output.push(ch);
      prev = ch;
      continue;
    }

    // 块注释开始 /*
    if (ch === '*' && prev === '/') {
      inBlockComment = true;
      output.pop(); // 去掉之前输出的 /
      prev = '';
      continue;
    }

    // 行注释开始 //
    if (ch === '/' && prev === '/') {
      inLineComment = true;
      output.pop(); // 去掉之前输出的 /
      prev = '';
      continue;
    }

    output.push(ch);
    prev = ch;
  }

  return output.join('');
}

/**
 * 从 .deployrc.json 读取（支持 // 行注释）
 */
function loadFromRcFile(cwd) {
  const rcPath = path.join(cwd, '.deployrc.json');
  if (!fs.existsSync(rcPath)) return {};
  try {
    const raw = fs.readFileSync(rcPath, 'utf-8');
    return JSON.parse(stripJsonComments(raw));
  } catch {
    return {};
  }
}

/**
 * 从环境变量读取
 */
function loadFromEnv() {
  const env = process.env;
  const config = {};
  if (env.SSH_HOST) config.host = env.SSH_HOST;
  if (env.SSH_PORT) config.port = Number(env.SSH_PORT);
  if (env.SSH_USER) config.username = env.SSH_USER;
  if (env.SSH_PASSWORD) config.password = env.SSH_PASSWORD;
  if (env.SSH_KEY_PATH) config.privateKey = env.SSH_KEY_PATH;
  if (env.DEPLOY_REMOTE_PATH) config.remotePath = env.DEPLOY_REMOTE_PATH;
  if (env.DEPLOY_LOCAL_DIR) {
    config.localDir = env.DEPLOY_LOCAL_DIR.split(',').map((s) => s.trim());
  }
  return config;
}

/**
 * 加载最终配置
 * @param {object} cliOptions - CLI 传入的参数
 * @param {string} [cwd]      - 项目根目录
 */
export function loadConfig(cliOptions = {}, cwd = process.cwd()) {
  const env = loadFromEnv();
  const pkg = loadFromPackageJson(cwd);
  const rc = loadFromRcFile(cwd);

  // 合并 (后面的覆盖前面的)
  const merged = { ...DEFAULTS, ...env, ...pkg, ...rc, ...cliOptions };

  // localDir 统一转数组
  if (typeof merged.localDir === 'string') {
    merged.localDir = merged.localDir.split(',').map((s) => s.trim()).filter(Boolean);
  }
  if (!Array.isArray(merged.localDir) || merged.localDir.length === 0) {
    merged.localDir = ['dist'];
  }

  // 校验必填
  const required = ['host', 'username', 'remotePath'];
  const missing = required.filter((k) => !merged[k]);
  if (missing.length > 0) {
    throw new Error(
      `缺少必要配置: ${missing.join(', ')}\n` +
        `方式1: 创建 .deployrc.json 配置文件\n` +
        `方式2: 运行 sfp init 交互式生成\n` +
        `方式3: 通过 CLI 参数传入 (--host --user --remote-path)\n` +
        `方式4: 设置环境变量 (SSH_HOST SSH_USER DEPLOY_REMOTE_PATH)`,
    );
  }

  // 认证方式校验 (密码 or 私钥)
  if (!merged.password && !merged.privateKey) {
    throw new Error('缺少认证方式: 请提供 password 或 privateKey');
  }

  return merged;
}

/**
 * 生成 .deployrc.json 模板内容
 */
export function generateRcTemplate() {
  return {
    host: 'your-server.com',
    port: 22,
    username: 'root',
    privateKey: '~/.ssh/id_rsa',
    remotePath: '/www/wwwroot/your-site',
    localDir: 'dist',
    backup: false,
  };
}
