import {firstByte} from './task_runtime.mjs';
export async function* readSseFrames(stream,sourceSignal) {
  sourceSignal?.throwIfAborted();
  const reader = stream.getReader();
  const cancel=()=>{void reader.cancel(sourceSignal.reason).catch(()=>{})};
  sourceSignal?.addEventListener('abort',cancel,{once:true});
  const dec = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      sourceSignal?.throwIfAborted();
      if(value?.length)firstByte(sourceSignal);
      if (done) break;
      buf = (buf+dec.decode(value,{stream:true})).replace(/\r\n/g,'\n');
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        sourceSignal?.throwIfAborted();
        const chunk = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const data = chunk.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
        const id = chunk.split('\n').find((l) => l.startsWith('id:'))?.slice(3).trim();
        if (!data || data === '[DONE]') continue;
        try { yield { id, event: JSON.parse(data) }; } catch { /* line not JSON */ }
      }
    }
  } finally {
    sourceSignal?.removeEventListener('abort',cancel);
    reader.releaseLock();
  }
}

export async function* readSse(stream,sourceSignal) {
  for await (const frame of readSseFrames(stream,sourceSignal)) yield frame.event;
}

/** Reattach to a chat stream after a transport interruption, when the API supplied an SSE id. */

export function normalizeProviderTokenUsage(usage) {
  if (!usage || typeof usage !== 'object') return null;
  const value = (keys) => {
    for (const key of keys) {
      const candidate = Number(usage[key]);
      if (Number.isFinite(candidate) && candidate >= 0) return candidate;
    }
    return undefined;
  };
  const inputTokens = value(['input_tokens', 'prompt_tokens', 'inputTokens', 'promptTokenCount']);
  const outputTokens = value(['output_tokens', 'completion_tokens', 'outputTokens', 'candidatesTokenCount']);
  const totalTokens = value(['total_tokens', 'totalTokens', 'totalTokenCount']);
  const reasoningTokens = value(['reasoning_tokens', 'reasoningTokens', 'reasoningTokenCount']);
  if ([inputTokens, outputTokens, totalTokens, reasoningTokens].every((item) => item === undefined)) return null;
  return {
    source: 'provider',
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
    ...(reasoningTokens !== undefined ? { reasoningTokens } : {}),
  };
}



// Un identifiant de service reste lié à une seule opération pendant la génération.
export function executeToolOnce(seen, call, run) {
  if (!call.callId) return run(call);
  const key=JSON.stringify([call.name,call.arguments]);
  const prior=seen.get(call.callId);
  if(prior) return prior.key===key ? prior.result :
    {isError:true,output:'Identifiant déjà utilisé pour une autre opération.'};
  const result=Promise.resolve().then(()=>run(call));
  seen.set(call.callId,{key,result});
  return result;
}
