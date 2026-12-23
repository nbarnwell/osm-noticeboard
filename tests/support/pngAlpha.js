import fs from 'node:fs';
import zlib from 'node:zlib';

const SIGNATURE_LENGTH = 8;
const BYTES_PER_PIXEL = 4;

// The size and opacity of an 8-bit RGBA PNG, the format of all the logos
export function readAlpha(file) {
    const png = fs.readFileSync(file);
    const chunks = [];
    for (let at = SIGNATURE_LENGTH; at < png.length;) {
        const length = png.readUInt32BE(at);
        chunks.push({ type: png.toString('latin1', at + 4, at + 8), data: png.subarray(at + 8, at + 8 + length) });
        at += length + 12;
    }

    const header = chunks.find(({ type }) => type === 'IHDR').data;
    const width = header.readUInt32BE(0);
    const height = header.readUInt32BE(4);
    if (header[8] !== 8 || header[9] !== 6 || header[12] !== 0) {
        throw new Error(`${file} must be a non-interlaced PNG with 8-bit RGBA colour`);
    }

    const raw = zlib.inflateSync(Buffer.concat(chunks.filter(({ type }) => type === 'IDAT').map(({ data }) => data)));
    const stride = width * BYTES_PER_PIXEL;
    const pixels = Buffer.alloc(stride * height);

    // Each row starts with a byte saying how its values were predicted from their neighbours
    for (let y = 0; y < height; y++) {
        const rowStart = y * (stride + 1);
        const filter = raw[rowStart];
        for (let x = 0; x < stride; x++) {
            const left = x >= BYTES_PER_PIXEL ? pixels[y * stride + x - BYTES_PER_PIXEL] : 0;
            const up = y > 0 ? pixels[(y - 1) * stride + x] : 0;
            const upLeft = x >= BYTES_PER_PIXEL && y > 0 ? pixels[(y - 1) * stride + x - BYTES_PER_PIXEL] : 0;
            const predicted = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][filter];
            pixels[y * stride + x] = raw[rowStart + 1 + x] + predicted;   // wraps at 256
        }
    }

    return { width, height, alphaAt: (x, y) => pixels[y * stride + x * BYTES_PER_PIXEL + 3] };
}

function paeth(left, up, upLeft) {
    const estimate = left + up - upLeft;
    const [a, b, c] = [left, up, upLeft].map(value => Math.abs(estimate - value));
    if (a <= b && a <= c) return left;
    return b <= c ? up : upLeft;
}
