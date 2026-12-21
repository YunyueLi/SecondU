import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { codexCommand } from './codex-runtime.mjs';
import { MULTIMODAL_REQUEST_LIMIT } from './attachment-input.mjs';

const MAX_MESSAGE_BYTES = MULTIMODAL_REQUEST_LIMIT;

export function runtimeError(message, code = 'CODEX_RUNTIME_ERROR') {
  return Object.assign(new Error(message), { code });
}

export function cancelledError() {
  return Object.assign(new Error('任务已取消。已发出中断请求，未完成的操作不会被标记为成功。'), {
    name: 'AbortError',
    code: 'CANCELLED',
  });
}

export function redact(value, secret) {
  const text = String(value ?? '');
  return (Array.isArray(secret) ? secret : [secret])
    .filter(Boolean)
    .reduce((result, item) => result.split(item).join('[已隐藏凭据]'), text);
}

export function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  // A subprocess can fail before its caller reaches the next await.
  promise.catch(() => {});
  return { promise, resolve, reject };
}

/** Newline-delimited app-server RPC. No shell, HTTP bridge, or automatic retries. */
export class AppServerTransport extends EventEmitter {
  constructor({
    command = codexCommand(),
    args = [],
    cwd,
    env,
    spawnImpl = spawn,
    requestTimeoutMs = 20_000,
    secret = '',
  } = {}) {
    super();
    this.pending = new Map();
    this.nextId = 1;
    this.buffer = '';
    this.stderr = '';
    this.secret = secret;
    this.requestTimeoutMs = requestTimeoutMs;
    this.closed = false;
    this.exited = deferred();
    this.group = process.platform !== 'win32' && spawnImpl === spawn;
    this.child = spawnImpl(command, ['app-server', '--listen', 'stdio://', ...args], {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: this.group,
      windowsHide: true,
    });
    this.child.stdout.setEncoding('utf8');
    this.child.stderr.setEncoding('utf8');
    this.child.stdout.on('data', chunk => this.read(chunk));
    this.child.stderr.on('data', chunk => {
      this.stderr = redact((this.stderr + chunk).slice(-8192), this.secret);
    });
    this.child.stdin.on('error', error => this.fail(runtimeError(redact(error.message, secret))));
    this.child.once('error', error =>
      this.fail(
        runtimeError(
          error.code === 'ENOENT'
            ? '未找到 Codex 运行时，请在本机安装 Codex CLI。'
            : redact(error.message, secret),
          error.code === 'ENOENT' ? 'CODEX_UNAVAILABLE' : 'CODEX_PROCESS_ERROR',
        ),
      ),
    );
    this.child.once('close', (code, signal) => {
      this.exited.resolve();
      const suffix = this.stderr.trim() ? `\n${this.stderr.trim().slice(-2000)}` : '';
      this.fail(
        runtimeError(
          `Codex 进程已退出（${signal || (code ?? '未知状态')}）。${suffix}`,
          'CODEX_PROCESS_EXITED',
        ),
      );
    });
  }

  read(chunk) {
    if (this.closed) return;
    this.buffer += chunk;
    if (Buffer.byteLength(this.buffer) > MAX_MESSAGE_BYTES) {
      this.fail(runtimeError('Codex 返回的数据超过本机消息大小限制。', 'CODEX_PROTOCOL_ERROR'));
      this.kill('SIGTERM');
      return;
    }
    let newline;
    while ((newline = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.slice(0, newline);
      this.buffer = this.buffer.slice(newline + 1);
      if (!line.trim()) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        this.fail(runtimeError('Codex 返回了无效的协议消息。', 'CODEX_PROTOCOL_ERROR'));
        this.kill('SIGTERM');
        return;
      }
      if (!message || typeof message !== 'object' || Array.isArray(message)) {
        this.fail(runtimeError('Codex 返回了无效的协议消息。', 'CODEX_PROTOCOL_ERROR'));
        this.kill('SIGTERM');
        return;
      }
      if (message.method) {
        this.emit(Object.hasOwn(message, 'id') ? 'request' : 'notification', message);
      } else if (Object.hasOwn(message, 'id')) {
        const pending = this.pending.get(message.id);
        if (!pending) continue;
        clearTimeout(pending.timer);
        this.pending.delete(message.id);
        if (message.error)
          pending.reject(
            runtimeError(redact(message.error.message, this.secret), 'CODEX_RPC_ERROR'),
          );
        else pending.resolve(message.result);
      }
    }
  }

  write(message) {
    if (this.closed) throw runtimeError('Codex 连接已关闭。', 'CODEX_CONNECTION_CLOSED');
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  request(method, params = {}, timeoutMs = this.requestTimeoutMs) {
    if (this.closed)
      return Promise.reject(runtimeError('Codex 连接已关闭。', 'CODEX_CONNECTION_CLOSED'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(runtimeError(`Codex 请求超时：${method}。未自动重试。`, 'CODEX_TIMEOUT'));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.write({ id, method, params });
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  notify(method, params) {
    this.write({ method, ...(params === undefined ? {} : { params }) });
  }
  respond(id, result) {
    this.write({ id, result });
  }
  rejectRequest(id, message) {
    this.write({ id, error: { code: -32601, message } });
  }

  fail(error) {
    if (this.closed) return;
    this.closed = true;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
    this.emit('failure', error);
  }

  kill(signal) {
    try {
      if (this.group && this.child.pid) process.kill(-this.child.pid, signal);
      else this.child.kill(signal);
    } catch (error) {
      if (error.code !== 'ESRCH' && error.code !== 'EPERM') throw error;
    }
  }

  async close(graceMs = 1000) {
    this.fail(runtimeError('Codex 连接已关闭。', 'CODEX_CONNECTION_CLOSED'));
    this.child.stdin.end();
    this.kill('SIGTERM');
    let timer;
    await Promise.race([
      this.exited.promise,
      new Promise(resolve => {
        timer = setTimeout(resolve, graceMs);
      }),
    ]);
    clearTimeout(timer);
    // Kill the process group too: a terminal child may outlive app-server.
    this.kill('SIGKILL');
  }
}
