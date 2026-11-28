import { inflateRawSync } from 'node:zlib';
import { ValidationError } from '../../platform/errors.js';

export interface ZipEntry {
  path: string;
  size: number;
}

interface CentralRecord extends ZipEntry {
  method: number;
  flags: number;
  compressedSize: number;
  localOffset: number;
}

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;

export class ZipArchiveReader {
  constructor(private maxEntries = 500) {}

  list(archive: Uint8Array): ZipEntry[] {
    return this.records(archive)
      .filter((r) => !r.path.endsWith('/'))
      .map(({ path, size }) => ({ path, size }));
  }

  readText(archive: Uint8Array, path: string, maxBytes: number): string {
    const rec = this.records(archive).find((r) => r.path === path);
    if (!rec) throw new ValidationError(`Archive entry not found: ${path}`);
    if (rec.flags & 0x1) throw new ValidationError('Encrypted archives are not supported');
    if (rec.size > maxBytes) throw new ValidationError(`Archive entry ${path} is too large`);
    const buf = Buffer.from(archive.buffer, archive.byteOffset, archive.byteLength);
    if (buf.readUInt32LE(rec.localOffset) !== LOC_SIG) throw new ValidationError('Corrupt zip archive');
    const nameLen = buf.readUInt16LE(rec.localOffset + 26);
    const extraLen = buf.readUInt16LE(rec.localOffset + 28);
    const start = rec.localOffset + 30 + nameLen + extraLen;
    const data = buf.subarray(start, start + rec.compressedSize);
    let out: Buffer;
    if (rec.method === 0) out = data;
    else if (rec.method === 8) {
      try {
        out = inflateRawSync(data, { maxOutputLength: maxBytes });
      } catch {
        throw new ValidationError(`Could not decompress ${path}`);
      }
    } else throw new ValidationError(`Unsupported compression method ${rec.method}`);
    return out.toString('utf8');
  }

  private records(archive: Uint8Array): CentralRecord[] {
    const buf = Buffer.from(archive.buffer, archive.byteOffset, archive.byteLength);
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i -= 1) {
      if (buf.readUInt32LE(i) === EOCD_SIG) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new ValidationError('Not a zip archive');
    const count = buf.readUInt16LE(eocd + 10);
    const cdOffset = buf.readUInt32LE(eocd + 16);
    if (count === 0xffff || cdOffset === 0xffffffff) throw new ValidationError('ZIP64 archives are not supported');
    if (count > this.maxEntries) throw new ValidationError('Archive has too many entries');
    const out: CentralRecord[] = [];
    let p = cdOffset;
    for (let n = 0; n < count; n += 1) {
      if (p + 46 > buf.length || buf.readUInt32LE(p) !== CEN_SIG) throw new ValidationError('Corrupt zip archive');
      const flags = buf.readUInt16LE(p + 8);
      const method = buf.readUInt16LE(p + 10);
      const compressedSize = buf.readUInt32LE(p + 20);
      const size = buf.readUInt32LE(p + 24);
      const nameLen = buf.readUInt16LE(p + 28);
      const extraLen = buf.readUInt16LE(p + 30);
      const commentLen = buf.readUInt16LE(p + 32);
      const localOffset = buf.readUInt32LE(p + 42);
      const path = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
      if (localOffset + 30 > buf.length) throw new ValidationError('Corrupt zip archive');
      out.push({ path, size, method, flags, compressedSize, localOffset });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return out;
  }
}
