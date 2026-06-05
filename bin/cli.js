#!/usr/bin/env node

import { Command } from 'commander';
import path from 'path';
import fs from 'fs-extra';
import { deploy } from '../src/index.js';
import { generateRcTemplate } from '../src/config.js';

const program = new Command();

program
  .name('ssh-deploy')
  .description('一键打包本地文件并通过SSH部署到远程服务器')
  .version('1.0.0')
  .option('-h, --host <host>', 'SSH 服务器地址')
  .option('-P, --port <port>', 'SSH 端口', '22')
  .option('-u, --user <username>', 'SSH 用户名')
  .option('-p, --pass <password>', 'SSH 密码')
  .option('-k, --key <path>', 'SSH 私钥路径')
  .option('-r, --remote-path <path>', '远程目标目录')
  .option('-l, --local-dir <dirs>', '本地目录，多个用逗号分隔', 'dist')
  .action(async (opts) => {
    try {
      await deploy({
        host: opts.host,
        port: Number(opts.port),
        username: opts.user,
        password: opts.pass,
        privateKey: opts.key,
        remotePath: opts.remotePath,
        localDir: opts.localDir,
      });
    } catch (err) {
      console.error(`\n❌ ${err.message}`);
      process.exit(1);
    }
  });

program
  .command('init')
  .description('生成 .deployrc.json 配置文件')
  .action(() => {
    const cwd = process.cwd();
    const rcPath = path.join(cwd, '.deployrc.json');

    if (fs.existsSync(rcPath)) {
      console.log('⚠️  .deployrc.json 已存在，如需覆盖请先删除');
      process.exit(0);
    }

    fs.writeFileSync(rcPath, JSON.stringify(generateRcTemplate(), null, 2));
    console.log(`✅ 已生成 ${rcPath}\n请编辑后执行 sfp 部署`);
  });

program.parse();
