import { describe, expect, it } from 'vitest';
import { MAX_IMAGE_DIMENSION, MAX_IMAGE_SIZE_BYTES, MAX_IMAGES_PER_MESSAGE } from '../types/image-attachment';
import { detectImage, validateImageAttachments } from './image-validation';

const toBase64 = (bytes: Uint8Array) => {
	let binary = '';
	for (let i = 0; i < bytes.length; i += 0x8000) {
		binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	}
	return btoa(binary);
};

const u32be = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const u24le = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff];
const str = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

const png = (width: number, height: number) =>
	new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...str('IHDR'), ...u32be(width), ...u32be(height), 8, 6, 0, 0, 0]);

const jpeg = (width: number, height: number) =>
	new Uint8Array([
		0xff, 0xd8,
		0xff, 0xe0, 0x00, 0x06, ...str('JFIF'),
		0xff, 0xc0, 0x00, 0x0b, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x01, 0x01, 0x11, 0x00,
		0xff, 0xd9,
	]);

const webpVp8x = (width: number, height: number) =>
	new Uint8Array([...str('RIFF'), 0, 0, 0, 0, ...str('WEBP'), ...str('VP8X'), 10, 0, 0, 0, 0, 0, 0, 0, ...u24le(width - 1), ...u24le(height - 1)]);

const attachment = (bytes: Uint8Array, overrides: Record<string, unknown> = {}) => ({
	id: 'img-1',
	filename: 'a.png',
	mimeType: 'image/png',
	base64Data: toBase64(bytes),
	...overrides,
});

describe('detectImage', () => {
	it('detects PNG, JPEG and WebP from magic bytes', () => {
		expect(detectImage(png(640, 480))).toEqual({ mimeType: 'image/png', width: 640, height: 480 });
		expect(detectImage(jpeg(800, 600))).toEqual({ mimeType: 'image/jpeg', width: 800, height: 600 });
		expect(detectImage(webpVp8x(1024, 768))).toEqual({ mimeType: 'image/webp', width: 1024, height: 768 });
	});

	it('rejects unsupported formats', () => {
		expect(detectImage(new Uint8Array([...str('GIF89a'), 1, 0, 1, 0]))).toBeNull();
		expect(detectImage(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
	});
});

describe('validateImageAttachments', () => {
	it('accepts missing images', () => {
		expect(validateImageAttachments(undefined)).toEqual({ ok: true, images: [] });
	});

	it('accepts valid images and replaces declared metadata with detected values', () => {
		const result = validateImageAttachments([
			attachment(jpeg(100, 50), { mimeType: 'image/png', size: 1, dimensions: { width: 1, height: 1 } }),
		]);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.images[0]).toMatchObject({ mimeType: 'image/jpeg', dimensions: { width: 100, height: 50 } });
		expect(result.images[0].size).toBe(jpeg(100, 50).length);
	});

	it('rejects too many images with 413', () => {
		const images = Array.from({ length: MAX_IMAGES_PER_MESSAGE + 1 }, () => attachment(png(1, 1)));
		expect(validateImageAttachments(images)).toMatchObject({ ok: false, status: 413 });
	});

	it('rejects oversized encoded payloads with 413 regardless of declared size', () => {
		const big = new Uint8Array(MAX_IMAGE_SIZE_BYTES + 3);
		big.set(png(10, 10));
		expect(validateImageAttachments([attachment(big, { size: 10 })])).toMatchObject({ ok: false, status: 413 });
	});

	it('rejects images exceeding the dimension cap with 413', () => {
		expect(validateImageAttachments([attachment(png(MAX_IMAGE_DIMENSION + 1, 10))])).toMatchObject({ ok: false, status: 413 });
		expect(validateImageAttachments([attachment(webpVp8x(10, MAX_IMAGE_DIMENSION + 1))])).toMatchObject({ ok: false, status: 413 });
	});

	it('rejects content that does not match an allowed image type with 415', () => {
		const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
		expect(validateImageAttachments([attachment(svg, { mimeType: 'image/png' })])).toMatchObject({ ok: false, status: 415 });
	});

	it('rejects malformed input with 400', () => {
		expect(validateImageAttachments('nope')).toMatchObject({ ok: false, status: 400 });
		expect(validateImageAttachments([null])).toMatchObject({ ok: false, status: 400 });
		expect(validateImageAttachments([attachment(png(1, 1), { base64Data: 'not base64!' })])).toMatchObject({ ok: false, status: 400 });
		expect(validateImageAttachments([attachment(png(1, 1), { id: '../screenshots/x' })])).toMatchObject({ ok: false, status: 400 });
		expect(validateImageAttachments([attachment(png(1, 1), { filename: '' })])).toMatchObject({ ok: false, status: 400 });
	});
});
