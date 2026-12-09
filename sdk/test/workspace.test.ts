import { describe, expect, it } from 'bun:test';

import { WorkspaceStore } from '../src/workspace';

const minimalState = (files: Record<string, string>) => ({
	generatedFilesMap: Object.fromEntries(
		Object.entries(files).map(([filePath, fileContents]) => [filePath, { filePath, fileContents }]),
	),
} as any);

describe('WorkspaceStore', () => {
	it('applies agent_connected state snapshot', () => {
		const ws = new WorkspaceStore();
		ws.applyWsMessage({ type: 'agent_connected', state: minimalState({ 'a.txt': 'hi' }), templateDetails: {} } as any);
		expect(ws.read('a.txt')).toBe('hi');
	});

	it('applies cf_agent_state snapshot as reset', () => {
		const ws = new WorkspaceStore();
		ws.applyWsMessage({ type: 'cf_agent_state', state: minimalState({ 'a.txt': 'hi' }) } as any);
		ws.applyWsMessage({ type: 'cf_agent_state', state: minimalState({ 'b.txt': 'yo' }) } as any);
		expect(ws.read('a.txt')).toBe(null);
		expect(ws.read('b.txt')).toBe('yo');
	});

	it('applies file_generated upsert', () => {
		const ws = new WorkspaceStore();
		ws.applyWsMessage({ type: 'cf_agent_state', state: minimalState({}) } as any);
		ws.applyWsMessage({ type: 'file_generated', file: { filePath: 'src/x.ts', fileContents: '1' } } as any);
		expect(ws.read('src/x.ts')).toBe('1');
	});

	it('applies file_deleted and emits delete', () => {
		const ws = new WorkspaceStore();
		const changes: Array<{ type: string; path?: string }> = [];
		ws.onChange((c) => changes.push(c));
		ws.applyWsMessage({ type: 'file_generated', file: { filePath: 'src/gone.ts', fileContents: 'bye' } } as any);
		ws.applyWsMessage({ type: 'file_deleted', filePath: 'src/gone.ts' } as any);
		expect(ws.read('src/gone.ts')).toBe(null);
		expect(ws.paths()).toEqual([]);
		expect(changes.some((c) => c.type === 'delete' && c.path === 'src/gone.ts')).toBe(true);
	});
});

describe('WorkspaceStore.diff', () => {
	it('returns net changes in path order across upserts, deletes and a restored file', () => {
		const ws = new WorkspaceStore();
		ws.applyStateSnapshot(minimalState({ z: 'old', a: 'remove', keep: '', revert: 'start' }));
		const baseline = Object.freeze(ws.snapshot());
		ws.applyFileDelete('a');
		ws.applyFileUpsert({ filePath: 'z', fileContents: '' });
		ws.applyFileUpsert({ filePath: 'b', fileContents: '' });
		ws.applyFileUpsert({ filePath: 'revert', fileContents: 'changed' });
		ws.applyFileUpsert({ filePath: 'revert', fileContents: 'start' });
		expect(ws.diff(baseline)).toEqual([
			{ type: 'deleted', path: 'a', before: 'remove' },
			{ type: 'added', path: 'b', after: '' },
			{ type: 'modified', path: 'z', before: 'old', after: '' },
		]);
		expect(baseline.z).toBe('old');
		expect(ws.diff(ws.snapshot())).toEqual([]);
	});

	it('treats object property names as ordinary paths across a full workspace reset', () => {
		const ws = new WorkspaceStore();
		ws.applyFileUpsert({ filePath: '__proto__', fileContents: 'original' });
		const baseline = ws.snapshot();
		expect(Object.hasOwn(baseline, '__proto__')).toBe(true);
		ws.applyStateSnapshot(minimalState({ constructor: 'added' }));
		expect(ws.diff(baseline)).toEqual([
			{ type: 'deleted', path: '__proto__', before: 'original' },
			{ type: 'added', path: 'constructor', after: 'added' },
		]);
	});
});
