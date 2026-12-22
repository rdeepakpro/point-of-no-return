import { messageToText, type JsonObject, type ModelRequest } from '@future-agi/omega-core';
import { createOmegaModelProviderAdapter } from '@future-agi/omega-model-provider-adapter';
import { record } from '../sandbox/protocol.js';
import type { Crew } from './ports.js';
import { ask } from './tirion.js';

function prompt(request: ModelRequest) {
  const turns = request.messages.map(m => ({ role: m.role, text: messageToText(m), toolCallId: m.toolCallId, toolCalls: m.toolCalls }));
  const tools = request.tools?.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));
  return 'Act as the assistant in these turns. Never execute tools yourself. Return ONLY one JSON object {"text":"final answer as a string","toolCalls":[]}. For tool use supply {"id":"unique","name":"tool name","arguments":{}} entries.\n' + JSON.stringify({ turns, tools });
}
function parse(raw: string, request: ModelRequest) {
  const result: unknown = JSON.parse(raw);
  if (!record(result) || typeof result.text !== 'string' || !Array.isArray(result.toolCalls)) throw new Error('Invalid envelope');
  const ids = new Set<string>();
  const toolCalls = (result.toolCalls as unknown[]).map(call => {
    if (!record(call) || typeof call.id !== 'string' || !call.id || ids.has(call.id) || typeof call.name !== 'string' ||
      !request.tools?.some(t => t.name === call.name) || !record(call.arguments)) throw new Error('Invalid tool call');
    ids.add(call.id);
    return { id: call.id, name: call.name, arguments: call.arguments as JsonObject };
  });
  if (!toolCalls.length && !result.text.trim()) throw new Error('Empty answer');
  return { content: result.text, toolCalls };
}
export function provider(c: Crew, key: string, member: string) {
  let turn = 0;
  return createOmegaModelProviderAdapter({ id: 'tirion', providerKind: 'cli', providerModel: 'tirion', supports: ['text'],
    async generate({ request }) {
      const text = prompt(request);
      const call = `${key}_turn${++turn}`;
      for (const attempt of [1, 2]) {
        const id = `${call}_${attempt}`;
        const raw = await c.effects.run(id, () => ask(c, id, member, text));
        try { return parse(raw, request); }
        catch (error) {
          c.log.emit('malformed', { attempt }, id, member);
          if (attempt === 2) throw error;
        }
      }
      throw new Error('No answer');
    } });
}
