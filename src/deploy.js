import fs from 'fs-extra';
import archiver from 'archiver';
import { Client } from 'ssh2';

// ============================================================
//  打包
// ============================================================

/**
 * 将目录列表打包为 zip
 * @param {string[]} dirs    - 要打包的目录（相对于 cwd）
 * @param {string}   outPath - 输出 zip 路径
 * @param {string}   cwd     - 工作目录，默认 process.cwd()
 */
export async function packFiles(dirs, outPath, cwd = process.cwd()) {
  // 1. 校验目录
  for (const dir of dirs) {
    const full = `${cwd}/${dir}`;
    if (!fs.existsSync(full)) {
      throw new Error(`目录不存在: ${full}\n请先执行构建（如 npm run build）`);
    }
  }

  // 2. 清旧文件
  fs.removeSync(outPath);

  // 3. 打包
  const archive = archiver('zip', { zlib: { level: 9 } });
  const output = fs.createWriteStream(outPath);

  archive.pipe(output);

  for (const dir of dirs) {
    archive.directory(`${cwd}/${dir}`, false);
  }

  return new Promise((resolve, reject) => {
    output.on('close', () => resolve(outPath));
    archive.on('error', reject);
    archive.finalize();
  });
}

// ============================================================
//  SSH
// ============================================================

/**
 * 建立 SSH 连接
 */
function connectSSH(config) {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    conn.once('ready', () => resolve(conn));
    conn.once('error', reject);
    conn.connect({
      host: config.host,
      port: config.port || 22,
      username: config.username,
      ...(config.privateKey
        ? { privateKey: fs.readFileSync(config.privateKey, 'utf-8') }
        : { password: config.password }),
    });
  });
}

/**
 * SFTP 上传
 */
function sftpPut(conn, localPath, remotePath) {
  return new Promise((resolve, reject) => {
    conn.sftp((err, sftp) => {
      if (err) return reject(err);
      sftp.fastPut(localPath, remotePath, (err2) => {
        if (err2) return reject(err2);
        resolve();
      });
    });
  });
}

/**
 * 远程执行命令
 */
function execRemote(conn, command) {
  return new Promise((resolve, reject) => {
    conn.exec(command, (err, stream) => {
      if (err) return reject(err);
      let stdout = '';
      let stderr = '';
      stream.on('data', (d) => (stdout += d.toString()));
      stream.stderr.on('data', (d) => (stderr += d.toString()));
      stream.on('close', (code) => {
        if (code !== 0) {
          reject(new Error(`远程命令失败(code=${code}): ${command}\n${stderr || stdout}`));
        } else {
          resolve(stdout);
        }
      });
    });
  });
}

// ============================================================
//  部署主流程
// ============================================================

/**
 * 将本地 zip 上传到远程服务器并解压
 * @param {{ host, port, username, password, privateKey }} sshConf
 * @param {string} localFile
 * @param {string} remoteDir
 */
export async function uploadAndExtract(sshConf, localFile, remoteDir) {
  const fileName = localFile.split('/').pop();
  const remoteZip = `${remoteDir.replace(/\/$/, '')}/${fileName}`;

  let conn;
  try {
    conn = await connectSSH(sshConf);

    // 上传
    await sftpPut(conn, localFile, remoteZip);

    // 远程解压 & 删除 zip
    await execRemote(
      conn,
      `cd ${remoteDir} && unzip -o ${fileName} -d ${remoteDir} && rm -f ${fileName}`,
    );

    return true;
  } finally {
    if (conn) conn.end();
  }
}
