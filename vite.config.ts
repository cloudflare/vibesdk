// import { sentryVitePlugin } from '@sentry/vite-plugin';
import { defineConfig } from 'vite-plus';
import cloudflareLint from '@cloudflare/oxlint-config/vite-plus';
import react from '@vitejs/plugin-react';
import svgr from 'vite-plugin-svgr';
import path from 'path';

import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';

// https://vite.dev/config/
export default defineConfig({
	optimizeDeps: {
		exclude: ['format', 'editor.all'],
		include: ['monaco-editor/editor/editor.api'],
		force: true,
	},

	// build: {
	//     rollupOptions: {
	//       output: {
	//             advancedChunks: {
	//                 groups: [{name: 'vendor', test: /node_modules/}]
	//             }
	//         }
	//     }
	// },
	plugins: [
		react(),
		svgr(),
		cloudflare({
			configPath: 'wrangler.jsonc',
		}),
		tailwindcss(),
		// sentryVitePlugin({
		// 	org: 'cloudflare-0u',
		// 	project: 'javascript-react',
		// }),
	],

	resolve: {
		alias: [
			{ find: 'debug', replacement: 'debug/src/browser' },
			// `agents` lazily `import("mimetext")`, which resolves to mimetext's
			// node build. That build pulls in `safe-buffer` (`require("buffer")`),
			// and the resulting code-split chunk throws at Workers startup because
			// `require` is not exposed there (deploy error 10021). The browser
			// build avoids the `require("buffer")` path. Use an exact-match regex
			// so `mimetext/browser` itself is not re-aliased.
			{ find: /^mimetext$/, replacement: 'mimetext/browser' },
			// `@cloudflare/shell` bundles standard `isomorphic-git`, whose `sha.js`
			// transitive uses `safe-buffer` (`require("buffer")`). That unguarded
			// CJS require lands in a code-split chunk and throws at Workers startup
			// (deploy error 10021). Resolve it to a local ESM shim that statically
			// re-exports `node:buffer`, so the bundler links the runtime-provided
			// buffer module instead of emitting a `require()` call.
			{
				find: /^safe-buffer$/,
				replacement: path.resolve(
					__dirname,
					'./worker/polyfills/safe-buffer.ts',
				),
			},
			// Vendored `artifacts-viewer` (git subtree under packages/). Built
			// from source: map its published subpath specifiers to the vendored
			// TypeScript sources so Vite (frontend) and the Cloudflare plugin
			// (worker) compile them directly — the package's own vite-plus/pnpm
			// build is not used. More specific subpaths must precede the root.
			{
				find: 'artifacts-viewer/server/cache',
				replacement: path.resolve(
					__dirname,
					'./packages/artifacts-viewer/packages/artifacts-viewer/src/server/cache-adapters.ts',
				),
			},
			{
				find: 'artifacts-viewer/styles.css',
				replacement: path.resolve(
					__dirname,
					'./packages/artifacts-viewer/packages/artifacts-viewer/src/styles/viewer.css',
				),
			},
			{
				find: 'artifacts-viewer/client',
				replacement: path.resolve(
					__dirname,
					'./packages/artifacts-viewer/packages/artifacts-viewer/src/client/index.ts',
				),
			},
			{
				find: 'artifacts-viewer/react',
				replacement: path.resolve(
					__dirname,
					'./packages/artifacts-viewer/packages/artifacts-viewer/src/react/index.ts',
				),
			},
			{
				find: /^artifacts-viewer$/,
				replacement: path.resolve(
					__dirname,
					'./packages/artifacts-viewer/packages/artifacts-viewer/src/index.ts',
				),
			},
			{ find: '@', replacement: path.resolve(__dirname, './src') },
			{ find: 'shared', replacement: path.resolve(__dirname, './shared') },
			{ find: 'worker', replacement: path.resolve(__dirname, './worker') },
		],
	},

	// Configure for Prisma + Cloudflare Workers compatibility
	define: {
		// Ensure proper module definitions for Cloudflare Workers context
		'process.env.NODE_ENV': JSON.stringify(
			process.env.NODE_ENV || 'development',
		),
		global: 'globalThis',
		// '__filename': '""',
		// '__dirname': '""',
	},

	worker: {
		// Handle Prisma in worker context for development
		format: 'es',
	},

	server: {
		allowedHosts: true,
	},

	// Clear cache more aggressively
	cacheDir: 'node_modules/.vite',

	run: {
		tasks: {
			// `bun run build` runs this.
			'build:app': {
				command: 'vp build',
				dependsOn: ['@space-do/space#build'],
				// The deploy script builds with variables that a cached task
				// would not get.
				cache: false,
			},
		},
	},

	check: {
		// The repo has no enforced formatter.
		fmt: false,
	},

	lint: {
		extends: [cloudflareLint],
		env: cloudflareLint.env,
		ignorePatterns: [
			...cloudflareLint.ignorePatterns,
			// Same scope as before: `src` and `worker`, without tests.
			'**/*',
			'!src/**',
			'!worker/**',
			'**/*.{test,spec}.{ts,tsx}',
		],
		options: {
			...cloudflareLint.options,
			// `bun run check` runs `tsc` after lint. It covers `shared`, the vendored
			// viewer and the config, and checks shared files as both browser and
			// Worker code.
			typeCheck: false,
		},
		rules: {
			// Carried over from the previous ESLint config.
			'typescript/no-namespace': 'error',
			'typescript/no-this-alias': 'error',
			'react/only-export-components': ['warn', { allowConstantExport: true }],
			'eslint/no-unused-vars': 'off',
			'typescript/no-explicit-any': 'off',

			// `== null` checks for both null and undefined.
			'eslint/eqeqeq': ['error', 'always', { null: 'ignore' }],

			// Style only. Enabling these rewrites thousands of lines and conflicts
			// with open pull requests.
			'eslint/curly': 'off',
			'eslint/no-promise-executor-return': 'off',
			'eslint/no-useless-assignment': 'off',
			'eslint/object-shorthand': 'off',
			'import/consistent-type-specifier-style': 'off',
			'import/no-duplicates': 'off',
			'import/no-namespace': 'off',
			'quality/no-array-filter-map': 'off',
			'quality/no-conditional-empty-object-spread': 'off',
			'react/button-has-type': 'off',
			'react/no-unescaped-entities': 'off',
			'typescript/array-type': 'off',
			'typescript/consistent-type-imports': 'off',
			'typescript/no-duplicate-type-constituents': 'off',
			'typescript/no-import-type-side-effects': 'off',
			'typescript/no-unnecessary-type-assertion': 'off',
			'unicorn/catch-error-name': 'off',
			'unicorn/consistent-function-scoping': 'off',
			'unicorn/numeric-separators-style': 'off',
			'unicorn/prefer-array-some': 'off',
			'unicorn/prefer-at': 'off',
			'unicorn/prefer-dom-node-append': 'off',
			'unicorn/prefer-native-coercion-functions': 'off',
			'unicorn/prefer-node-protocol': 'off',
			'unicorn/prefer-number-properties': 'off',
			'unicorn/prefer-optional-catch-binding': 'off',
			'unicorn/prefer-set-has': 'off',
			'unicorn/prefer-single-call': 'off',
			'unicorn/prefer-string-raw': 'off',
			'unicorn/prefer-string-replace-all': 'off',
			'unicorn/prefer-string-slice': 'off',

			// Model output, tool arguments and RPC results are untyped or asserted
			// today. Typing them needs its own review.
			'@nkzw/no-instanceof': 'off',
			'quality/no-chained-type-assertions': 'off',
			'quality/no-unknown-returns': 'off',
			'quality/no-unsafe-dictionary-type': 'off',
			'typescript/no-non-null-assertion': 'off',
			'typescript/no-unsafe-argument': 'off',
			'typescript/no-unsafe-assignment': 'off',
			'typescript/no-unsafe-call': 'off',
			'typescript/no-unsafe-member-access': 'off',
			'typescript/no-unsafe-return': 'off',
			'typescript/no-unsafe-type-assertion': 'off',
			'typescript/switch-exhaustiveness-check': 'off',
			'typescript/use-unknown-in-catch-callback-variable': 'off',

			// Worth fixing, but each change affects error handling or timing.
			'eslint/preserve-caught-error': 'off',
			'oxc/no-accumulating-spread': 'off',
			'typescript/no-misused-promises': 'off',
			'typescript/unbound-method': 'off',

			// React Compiler rules. Fixing these changes render behavior.
			'react/error-boundaries': 'off',
			'react/immutability': 'off',
			'react/preserve-manual-memoization': 'off',
			'react/purity': 'off',
			'react/refs': 'off',
			'react/set-state-in-effect': 'off',
			'react/static-components': 'off',

			// False positives: RPC calls with cast types, and a request method
			// passed as a parameter.
			'typescript/await-thenable': 'off',
			'unicorn/no-invalid-fetch-options': 'off',
		},
		overrides: [
			{
				// The preset enables this in an override, so it has to be turned off
				// in one. Most findings are background work that is not awaited.
				files: ['**/*.{ts,tsx}'],
				rules: { 'typescript/no-floating-promises': 'off' },
			},
			{
				// These files intentionally export hooks, objects or variants next
				// to components.
				files: [
					'src/components/auth/**/*.{ts,tsx}',
					'src/components/ui/**/*.{ts,tsx}',
					'src/contexts/**/*.{ts,tsx}',
					'src/features/**/*.{ts,tsx}',
				],
				rules: { 'react/only-export-components': 'off' },
			},
		],
	},
});
