import { readFile, stat } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';

async function readAllBytes(value) {
  if (value === null || value === undefined) return new Uint8Array(0);
  if (typeof value === 'string') return new TextEncoder().encode(value);
  if (value instanceof Uint8Array) return new Uint8Array(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  if (typeof value.arrayBuffer === 'function') {
    return new Uint8Array(await value.arrayBuffer());
  }
  if (typeof value.getReader === 'function') {
    const reader = value.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      if (chunk) {
        chunks.push(chunk);
        total += chunk.byteLength;
      }
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    return merged;
  }
  throw new TypeError('Unsupported R2 body value');
}

function bytesToStream(bytes) {
  return new ReadableStream({
    start(controller) {
      if (bytes.byteLength > 0) {
        controller.enqueue(bytes);
      }
      controller.close();
    },
  });
}

export function createLocalD1(dbPath = ':memory:') {
  const sqlite = new DatabaseSync(dbPath);
  sqlite.exec('PRAGMA journal_mode = WAL;');

  class LocalPreparedStatement {
    constructor(sql, params = []) {
      this.sql = sql;
      this.params = params;
    }

    bind(...args) {
      for (const arg of args) {
        if (arg === undefined) {
          throw new TypeError('D1_TYPE_ERROR: Type undefined is not supported');
        }
      }
      return new LocalPreparedStatement(this.sql, args);
    }

    async first(colName) {
      const stmt = sqlite.prepare(this.sql);
      const row = stmt.get(...this.params);
      if (!row) return null;
      const plain = { ...row };
      if (colName) return plain[colName] ?? null;
      return plain;
    }

    async all() {
      const stmt = sqlite.prepare(this.sql);
      const rows = stmt.all(...this.params).map((r) => ({ ...r }));
      return { results: rows, success: true, meta: {} };
    }

    async run() {
      const stmt = sqlite.prepare(this.sql);
      const info = stmt.run(...this.params);
      return {
        results: [],
        success: true,
        meta: {
          changes: Number(info.changes ?? 0),
          last_row_id: Number(info.lastInsertRowid ?? 0),
        },
      };
    }

    async raw() {
      const stmt = sqlite.prepare(this.sql);
      const rows = stmt.all(...this.params).map((r) => Object.values(r));
      return rows;
    }
  }

  return {
    prepare(sql) {
      return new LocalPreparedStatement(sql);
    },
    async batch(statements) {
      const out = [];
      sqlite.exec('BEGIN');
      try {
        for (const s of statements) {
          out.push(await s.all());
        }
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
    async exec(sql) {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
    close() {
      sqlite.close();
    },
  };
}

export function createLocalR2() {
  const objects = new Map();
  const multiparts = new Map();

  function makeMultipartHandle(key, uploadId) {
    return {
      key,
      uploadId,
      async uploadPart(partNumber, value) {
        const entry = multiparts.get(uploadId);
        if (!entry || entry.key !== key) {
          throw new Error('Multipart upload not found');
        }
        const data = await readAllBytes(value);
        const etag = `"part-${partNumber}-${data.byteLength}"`;
        entry.parts.set(partNumber, { etag, data });
        return { partNumber, etag };
      },
      async complete(uploadedParts) {
        const entry = multiparts.get(uploadId);
        if (!entry || entry.key !== key) {
          throw new Error('Multipart upload not found');
        }
        const ordered = [...uploadedParts].sort((a, b) => a.partNumber - b.partNumber);
        const chunks = [];
        let total = 0;
        for (const p of ordered) {
          const part = entry.parts.get(p.partNumber);
          if (!part) throw new Error(`Missing part ${p.partNumber}`);
          chunks.push(part.data);
          total += part.data.byteLength;
        }
        const merged = new Uint8Array(total);
        let offset = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          offset += c.byteLength;
        }
        objects.set(key, {
          data: merged,
          httpMetadata: entry.httpMetadata,
          uploaded: new Date(),
        });
        multiparts.delete(uploadId);
        return { key, size: merged.byteLength };
      },
      async abort() {
        multiparts.delete(uploadId);
      },
    };
  }

  return {
    _objects: objects,
    async put(key, value, options = {}) {
      const data = await readAllBytes(value);
      objects.set(key, {
        data,
        httpMetadata: options.httpMetadata || {},
        uploaded: new Date(),
      });
      return { key, size: data.byteLength };
    },
    async get(key, options = {}) {
      const item = objects.get(key);
      if (!item) return null;

      const totalSize = item.data.byteLength;
      if (options.range) {
        let offset = 0;
        let length = totalSize;
        if ('suffix' in options.range && options.range.suffix !== undefined) {
          length = Math.min(options.range.suffix, totalSize);
          offset = Math.max(0, totalSize - length);
        } else {
          offset = options.range.offset ?? 0;
          length =
            options.range.length !== undefined
              ? Math.min(options.range.length, Math.max(0, totalSize - offset))
              : Math.max(0, totalSize - offset);
        }
        const slice = item.data.subarray(offset, offset + length);
        return {
          key,
          size: totalSize,
          httpMetadata: item.httpMetadata,
          range: { offset, length: slice.byteLength },
          body: bytesToStream(slice),
        };
      }

      return {
        key,
        size: totalSize,
        httpMetadata: item.httpMetadata,
        body: bytesToStream(item.data),
      };
    },
    async delete(keys) {
      const arr = Array.isArray(keys) ? keys : [keys];
      for (const k of arr) {
        objects.delete(k);
      }
    },
    async createMultipartUpload(key, options = {}) {
      const uploadId = crypto.randomUUID();
      multiparts.set(uploadId, {
        key,
        httpMetadata: options.httpMetadata || {},
        parts: new Map(),
      });
      return makeMultipartHandle(key, uploadId);
    },
    resumeMultipartUpload(key, uploadId) {
      return makeMultipartHandle(key, uploadId);
    },
  };
}

const MIME_BY_EXT = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
};

export function createLocalAssets(clientDistDir) {
  return {
    async fetch(request) {
      const url = new URL(request.url);
      let reqPath = decodeURIComponent(url.pathname);
      if (reqPath === '/') reqPath = '/index.html';

      const candidate = path.resolve(clientDistDir, `.${reqPath}`);
      if (!candidate.startsWith(path.resolve(clientDistDir))) {
        return new Response('Forbidden', { status: 403 });
      }

      let filePath = candidate;
      try {
        const info = await stat(filePath);
        if (info.isDirectory()) {
          filePath = path.join(filePath, 'index.html');
        }
      } catch {
        filePath = path.join(clientDistDir, 'index.html');
      }

      const content = await readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      return new Response(content, {
        status: 200,
        headers: {
          'Content-Type': MIME_BY_EXT[ext] || 'application/octet-stream',
        },
      });
    },
  };
}

export async function loadCompiledWorker(rootDir, outFilePath) {
  await build({
    entryPoints: [path.join(rootDir, 'src/worker/index.ts')],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    mainFields: ['module', 'main'],
    target: 'es2022',
    outfile: outFilePath,
  });
  const mod = await import(`${pathToFileURL(outFilePath).href}?t=${Date.now()}`);
  return mod.default;
}
