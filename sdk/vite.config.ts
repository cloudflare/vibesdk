import { defineConfig } from 'vite-plus';

export default defineConfig({
	pack: {
		entry: ['src/index.ts'],
		platform: 'browser',
		fixedExtension: false,
		tsconfig: './tsconfig.protocol.json',
		dts: true,
		// The SDK has no runtime dependencies. The types it re-exports from the
		// Worker use drizzle-orm and zod, so their types are bundled.
		deps: { onlyBundle: ['drizzle-orm', 'zod'] },
	},
});
