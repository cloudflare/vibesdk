import { describe, expect, it } from 'vitest';
import { LoopDetector } from './loopDetection';

describe('LoopDetector.detectTextRepetition', () => {
	// no character here occurs only once, so single characters can't reveal the period
	const links = '<li><a href="/home">home</a></li>\n<li><a href="/help">help</a></li>\n';

	it('detects a repeated block in which every character occurs more than once', () => {
		expect(new LoopDetector().detectTextRepetition('<ul>\n' + links.repeat(5))).toBe(true);
	});

	it('detects a repeated block with characters outside ASCII', () => {
		const block = links.replaceAll('home', '\uffe5\uffe6').replaceAll('help', '\uffe6\uffe5');
		expect(new LoopDetector().detectTextRepetition(block.repeat(5))).toBe(true);
	});

	it('accepts a block that is not repeated', () => {
		expect(new LoopDetector().detectTextRepetition('<ul>\n' + links + '</ul>\n')).toBe(false);
	});
});
