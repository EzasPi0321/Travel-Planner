// Which way a Claude request goes: an own key straight to Anthropic, a group access to the trip server's relay.
import { describe, expect, it } from 'vitest';
import { claudeClient, groupClaude, isGroupClaude } from './claudeClient';

describe('reaching Claude', () => {
  it('CL1 an own key goes to Anthropic; a group access goes to that trip\'s relay with the member secret and no real key', async () => {
    const own = await claudeClient('sk-ant-test-own');
    expect(own.baseURL).toBe('https://api.anthropic.com');
    expect(own.apiKey).toBe('sk-ant-test-own');
    const access = groupClaude('http://192.168.0.213:8787/', 'abcd1234', 'member-secret');
    expect(isGroupClaude(access)).toBe(true);
    expect(isGroupClaude('sk-ant-test-own')).toBe(false);
    const viaGroup = await claudeClient(access);
    expect(viaGroup.baseURL).toBe('http://192.168.0.213:8787/api/shared/abcd1234/claude');
    expect(viaGroup.apiKey).toBe('group');
    expect((viaGroup as unknown as { _options: { defaultHeaders: Record<string, string> } })._options.defaultHeaders['x-member-token']).toBe('member-secret');
  });
});
