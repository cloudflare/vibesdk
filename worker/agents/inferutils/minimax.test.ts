import { env } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getByokModels, getPlatformAvailableModels } from '../../api/controllers/modelConfig/byokHelper';
import { AIModels, AI_MODEL_CONFIG, credentialsToRuntimeOverrides } from './config.types';
import { getConfigurationForModel, infer } from './core';

vi.mock('../../config', () => ({
    getUserConfigurableSettings: async () => ({ security: { rateLimit: {} } }),
}));
vi.mock('../../services/rate-limit/usageChecker', () => ({ hasCloudflareConfigured: async () => false }));
vi.mock('../../services/rate-limit/rateLimits', () => ({
    RateLimitService: { enforceLLMCallsRateLimit: async () => {} },
}));

const key = 'test-minimax-provider-key';
const credentials = credentialsToRuntimeOverrides({ providers: { minimax: { apiKey: key } } });
const model = AI_MODEL_CONFIG[AIModels.MINIMAX_M4];

afterEach(() => vi.unstubAllGlobals());

describe('MiniMax direct inference', () => {
    it('lists M4 for platform and BYOK credentials', () => {
        expect(getPlatformAvailableModels({ ...env, MINIMAX_API_KEY: key })).toContain(AIModels.MINIMAX_M4);
        expect(getByokModels([{ provider: 'minimax', hasValidKey: true }]).minimax).toContain(AIModels.MINIMAX_M4);
    });

    it('requires a provider credential even when a gateway token is available', async () => {
        const bindings = { ...env, MINIMAX_API_KEY: undefined, CLOUDFLARE_AI_GATEWAY_TOKEN: 'gateway-token' };
        await expect(getConfigurationForModel(model, bindings, 'user')).rejects.toThrow('MiniMax API key');
        await expect(getConfigurationForModel(model, { ...bindings, MINIMAX_API_KEY: key }, 'user')).resolves.toEqual({
            apiKey: key, baseURL: 'https://api.minimax.io/v1',
        });
    });

    it('uses the native model ID, provider budget and assistant reasoning on the wire', async () => {
        const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
            const request = new Request(input, init);
            expect(request.url).toBe('https://api.minimax.io/v1/chat/completions');
            expect(request.headers.get('Authorization')).toBe('Bearer ' + key);
            expect(request.headers.has('cf-aig-metadata')).toBe(false);
            const body = await request.json() as Record<string, unknown>;
            expect(body).toMatchObject({
                model: 'MiniMax-M4', reasoning_effort: 'low', max_tokens: 640,
                messages: [expect.objectContaining({ reasoning_content: 'provider trace' }), { role: 'user', content: 'Next' }],
            });
            expect(body).not.toHaveProperty('max_completion_tokens');
            return Response.json({ choices: [{ message: { role: 'assistant', content: 'ok', reasoning_content: 'next trace' } }] });
        });
        vi.stubGlobal('fetch', fetch);
        const onAssistantMessage = vi.fn();
        const response = await infer({
            env, metadata: { userId: 'user', agentId: 'agent' }, actionKey: 'testModelConfig',
            messages: [{ role: 'assistant', content: 'previous', reasoning: 'provider trace' }, { role: 'user', content: 'Next' }],
            modelName: AIModels.MINIMAX_M4, reasoning_effort: 'minimal', maxTokens: 640,
            runtimeOverrides: credentials, onAssistantMessage,
        });
        expect(response).toMatchObject({ string: 'ok' });
        expect(onAssistantMessage).toHaveBeenCalledWith(expect.objectContaining({ reasoning: 'next trace' }));
        expect(fetch).toHaveBeenCalledTimes(1);
    });
});
