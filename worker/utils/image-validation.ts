import {
	type ImageAttachment,
	type SupportedImageMimeType,
	MAX_IMAGE_DIMENSION,
	MAX_IMAGE_SIZE_BYTES,
	MAX_IMAGES_PER_MESSAGE,
	SUPPORTED_IMAGE_MIME_TYPES,
} from '../types/image-attachment';
import { base64ToUint8Array } from './images';

const MAX_ENCODED_IMAGE_LENGTH = Math.ceil(MAX_IMAGE_SIZE_BYTES / 3) * 4;
const MAX_FILENAME_LENGTH = 255;
const IMAGE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;

export type ImageValidationResult =
	| { ok: true; images: ImageAttachment[] }
	| { ok: false; status: 400 | 413 | 415; message: string };

interface DetectedImage {
	mimeType: SupportedImageMimeType;
	width: number;
	height: number;
}

const fail = (status: 400 | 413 | 415, message: string): ImageValidationResult => ({ ok: false, status, message });

const readUint16BE = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const readUint32BE = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const readUint24LE = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
const ascii = (b: Uint8Array, o: number, len: number) => String.fromCharCode(...b.subarray(o, o + len));

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function detectPng(b: Uint8Array): DetectedImage | null {
	if (b.length < 24 || !PNG_SIGNATURE.every((v, i) => b[i] === v) || ascii(b, 12, 4) !== 'IHDR') return null;
	return { mimeType: 'image/png', width: readUint32BE(b, 16), height: readUint32BE(b, 20) };
}

function isJpegSofMarker(marker: number): boolean {
	return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}

function detectJpeg(b: Uint8Array): DetectedImage | null {
	if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return null;
	let offset = 2;
	while (offset + 4 <= b.length) {
		if (b[offset] !== 0xff) return null;
		const marker = b[offset + 1];
		if (marker === 0xff) {
			offset++;
			continue;
		}
		if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
			offset += 2;
			continue;
		}
		if (marker === 0xd9 || marker === 0xda) return null;
		const segmentLength = readUint16BE(b, offset + 2);
		if (segmentLength < 2) return null;
		if (isJpegSofMarker(marker)) {
			if (offset + 9 > b.length) return null;
			return { mimeType: 'image/jpeg', height: readUint16BE(b, offset + 5), width: readUint16BE(b, offset + 7) };
		}
		offset += 2 + segmentLength;
	}
	return null;
}

function detectWebp(b: Uint8Array): DetectedImage | null {
	if (b.length < 30 || ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 4) !== 'WEBP') return null;
	switch (ascii(b, 12, 4)) {
		case 'VP8 ':
			if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
			return {
				mimeType: 'image/webp',
				width: (b[26] | (b[27] << 8)) & 0x3fff,
				height: (b[28] | (b[29] << 8)) & 0x3fff,
			};
		case 'VP8L': {
			if (b[20] !== 0x2f) return null;
			const bits = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0;
			return { mimeType: 'image/webp', width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
		}
		case 'VP8X':
			return { mimeType: 'image/webp', width: readUint24LE(b, 24) + 1, height: readUint24LE(b, 27) + 1 };
		default:
			return null;
	}
}

/**
 * Identifies the image format from its decoded bytes (ignoring any declared
 * MIME type) and reads the pixel dimensions from the header.
 */
export function detectImage(bytes: Uint8Array): DetectedImage | null {
	const detected = detectPng(bytes) ?? detectJpeg(bytes) ?? detectWebp(bytes);
	return detected && SUPPORTED_IMAGE_MIME_TYPES.includes(detected.mimeType) ? detected : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateImage(raw: unknown, index: number): ImageAttachment | ImageValidationResult {
	const label = `Image ${index + 1}`;
	if (!isRecord(raw)) return fail(400, `${label} is not a valid image attachment`);

	const { id, filename, base64Data } = raw;
	if (typeof id !== 'string' || !IMAGE_ID_PATTERN.test(id)) return fail(400, `${label} has an invalid id`);
	if (typeof filename !== 'string' || filename.length === 0 || filename.length > MAX_FILENAME_LENGTH) {
		return fail(400, `${label} has an invalid filename`);
	}
	if (typeof base64Data !== 'string' || base64Data.length === 0) return fail(400, `${label} is missing image data`);
	if (base64Data.length > MAX_ENCODED_IMAGE_LENGTH) {
		return fail(413, `${label} exceeds the maximum size of ${MAX_IMAGE_SIZE_BYTES / (1024 * 1024)}MB`);
	}
	if (base64Data.length % 4 !== 0 || !BASE64_PATTERN.test(base64Data)) return fail(400, `${label} is not valid base64`);

	const bytes = base64ToUint8Array(base64Data);
	if (bytes.length > MAX_IMAGE_SIZE_BYTES) {
		return fail(413, `${label} exceeds the maximum size of ${MAX_IMAGE_SIZE_BYTES / (1024 * 1024)}MB`);
	}

	const detected = detectImage(bytes);
	if (!detected) {
		const supported = SUPPORTED_IMAGE_MIME_TYPES.map((t) => t.replace('image/', '').toUpperCase()).join(', ');
		return fail(415, `${label} is not a supported image. Only ${supported} are allowed`);
	}
	if (detected.width === 0 || detected.height === 0) return fail(400, `${label} has invalid dimensions`);
	if (detected.width > MAX_IMAGE_DIMENSION || detected.height > MAX_IMAGE_DIMENSION) {
		return fail(413, `${label} exceeds the maximum dimensions of ${MAX_IMAGE_DIMENSION}x${MAX_IMAGE_DIMENSION} pixels`);
	}

	return {
		id,
		filename,
		base64Data,
		mimeType: detected.mimeType,
		size: bytes.length,
		dimensions: { width: detected.width, height: detected.height },
	};
}

/**
 * Server-side validation for user-supplied image attachments. Enforces the
 * per-message count, encoded and decoded size, content-sniffed MIME allowlist,
 * and pixel dimension caps. Client-declared `mimeType`, `size` and
 * `dimensions` are ignored and replaced with values derived from the bytes.
 */
export function validateImageAttachments(images: unknown): ImageValidationResult {
	if (images === undefined || images === null) return { ok: true, images: [] };
	if (!Array.isArray(images)) return fail(400, '"images" must be an array');
	if (images.length > MAX_IMAGES_PER_MESSAGE) {
		return fail(413, `Maximum ${MAX_IMAGES_PER_MESSAGE} images allowed per message. Received ${images.length} images.`);
	}

	const validated: ImageAttachment[] = [];
	for (const [index, raw] of images.entries()) {
		const result = validateImage(raw, index);
		if ('ok' in result) return result;
		validated.push(result);
	}
	return { ok: true, images: validated };
}
