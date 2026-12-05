import assert from 'node:assert/strict';
import { isDocumentAiTask, resolveNvidiaModel } from '../src/lib/ai/modelRouting';

const original = {
  NVIDIA_MODEL: process.env.NVIDIA_MODEL,
  NVIDIA_DOCUMENT_MODEL: process.env.NVIDIA_DOCUMENT_MODEL,
};

try {
  process.env.NVIDIA_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';
  process.env.NVIDIA_DOCUMENT_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';

  assert.equal(isDocumentAiTask('document_translation'), true);
  assert.equal(isDocumentAiTask('document_chat'), true);
  assert.equal(isDocumentAiTask('support_qa'), false);
  assert.equal(isDocumentAiTask('tool_instruction_parser'), false);

  assert.equal(
    resolveNvidiaModel('document_translation'),
    'nvidia/nemotron-3-ultra-550b-a55b'
  );
  assert.equal(
    resolveNvidiaModel('document_chat'),
    'nvidia/nemotron-3-ultra-550b-a55b'
  );
  assert.equal(
    resolveNvidiaModel('support_qa'),
    'nvidia/nemotron-3.5-lightning-30b-a3b'
  );
  assert.equal(
    resolveNvidiaModel('document_translation', 'nvidia/custom-approved-model'),
    'nvidia/custom-approved-model'
  );

  delete process.env.NVIDIA_DOCUMENT_MODEL;
  assert.throws(
    () => resolveNvidiaModel('document_translation'),
    /NVIDIA_DOCUMENT_MODEL is not configured/
  );
} finally {
  if (original.NVIDIA_MODEL === undefined) delete process.env.NVIDIA_MODEL;
  else process.env.NVIDIA_MODEL = original.NVIDIA_MODEL;
  if (original.NVIDIA_DOCUMENT_MODEL === undefined) delete process.env.NVIDIA_DOCUMENT_MODEL;
  else process.env.NVIDIA_DOCUMENT_MODEL = original.NVIDIA_DOCUMENT_MODEL;
}

console.log('AI model routing tests passed.');
