import { packFiles, uploadAndExtract } from './deploy.js';
import { loadConfig } from './config.js';

export { packFiles, uploadAndExtract, loadConfig };

/**
 * 一键部署
 *
 * @param {object} [options] - 配置项，会和配置文件合并
 * @param {string} [options.host]
 * @param {number} [options.port]
 * @param {string} [options.username]
 * @param {string} [options.password]
 * @param {string} [options.privateKey]
 * @param {string} [options.remotePath]
 * @param {string|string[]} [options.localDir]
 * @param {boolean} [options.silent] - 静默模式，不输出日志
 *
 * @example
 *   import { deploy } from 'ssh-fast-deploy';
 *   await deploy();
 *
 * @example
 *   await deploy({
 *     host: '192.168.1.100',
 *     username: 'root',
 *     password: 'xxx',
 *     remotePath: '/www/wwwroot/my-site',
 *     localDir: 'dist'
 *   });
 */
export async function deploy(options = {}) {
  const { silent, ...rest } = options;
  const config = loadConfig(rest);

  const log = silent ? () => {} : console.log;

  // 本地目录列表
  const dirs = Array.isArray(config.localDir)
    ? config.localDir
    : [config.localDir];

  log('📦 打包中...');

  const zipPath = '.upload.zip';
  await packFiles(dirs, zipPath);

  log('📤 上传中...');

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

  log('✅ 部署完成');
}
