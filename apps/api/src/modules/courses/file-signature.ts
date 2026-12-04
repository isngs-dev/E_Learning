import type { FileExtension } from '@elearning/contracts';

/** Reads bytes [start, end] inclusive from the stored object. */
export type RangeReader = (start: number, end: number) => Promise<Buffer>;

export type SignatureResult = { ok: true } | { ok: false; reason: string };

const HEAD_BYTES = 4096;
const ZIP_TAIL_BYTES = 65_557; // largest possible end-of-central-directory record + comment
const MAX_CENTRAL_DIRECTORY = 8 * 1_048_576;

const OFFICE_PART: Partial<Record<FileExtension, string>> = {
  docx: 'word/',
  pptx: 'ppt/',
  xlsx: 'xl/',
};

const reject = (reason: string): SignatureResult => ({ ok: false, reason });

/**
 * Checks that a file's content matches its extension (Security.md §5). Reads only
 * the first few KB, plus the ZIP directory for Office files, so large videos are cheap.
 */
export async function checkSignature(
  ext: FileExtension,
  size: number,
  read: RangeReader,
): Promise<SignatureResult> {
  const head = await read(0, Math.min(size, HEAD_BYTES) - 1);
  const mismatch = reject(`The file content is not a valid .${ext} file.`);

  switch (ext) {
    case 'pdf':
      // The header may follow a little leading junk (PDF 1.7, §7.5.2).
      return head.subarray(0, 1024).includes('%PDF-') ? { ok: true } : mismatch;
    case 'mp4':
      return head.length >= 12 && head.toString('latin1', 4, 8) === 'ftyp'
        ? { ok: true }
        : mismatch;
    case 'webm':
      return head.readUInt32BE(0) === 0x1a45dfa3 && head.includes('webm') ? { ok: true } : mismatch;
    case 'docx':
    case 'pptx':
    case 'xlsx': {
      if (head.readUInt32LE(0) !== 0x04034b50) return mismatch;
      const names = await zipEntryNames(size, read);
      if (names === null) return mismatch;
      const part = OFFICE_PART[ext] ?? '';
      if (!names.includes('[Content_Types].xml') || !names.some((n) => n.startsWith(part))) {
        return mismatch;
      }
      if (names.some((n) => n.toLowerCase().endsWith('vbaproject.bin'))) {
        return reject('Files containing macros are not allowed.');
      }
      return { ok: true };
    }
  }
}

/** Entry names from a ZIP central directory, or null when it is not a readable ZIP. */
export async function zipEntryNames(size: number, read: RangeReader): Promise<string[] | null> {
  const tailStart = Math.max(0, size - ZIP_TAIL_BYTES);
  const tail = await read(tailStart, size - 1);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = tail.readUInt16LE(eocd + 10);
  const cdSize = tail.readUInt32LE(eocd + 12);
  const cdOffset = tail.readUInt32LE(eocd + 16);
  // ZIP64 markers or a directory outside the file: not a file we accept.
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) return null;
  if (cdSize === 0 || cdSize > MAX_CENTRAL_DIRECTORY || cdOffset + cdSize > size) return null;

  const directory = await read(cdOffset, cdOffset + cdSize - 1);
  const names: string[] = [];
  let at = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > directory.length || directory.readUInt32LE(at) !== 0x02014b50) return null;
    const nameLength = directory.readUInt16LE(at + 28);
    const extraLength = directory.readUInt16LE(at + 30);
    const commentLength = directory.readUInt16LE(at + 32);
    names.push(directory.toString('utf8', at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extraLength + commentLength;
  }
  return names;
}
