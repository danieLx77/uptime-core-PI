import { jest } from '@jest/globals';
import { attachMonitors } from '../../services/incidents/src/coreClient.js';

const monitor = {
  id: 'm1',
  userId: 'u1',
  name: 'Monitor',
  url: 'https://example.test',
  status: 'ACTIVE',
};
const record = { monitorId: monitor.id };
let mockFetch;

beforeEach(() => {
  process.env.CORE_URL = 'http://core.example.test';
  mockFetch = jest.spyOn(globalThis, 'fetch');
});

afterEach(() => {
  mockFetch.mockRestore();
  delete process.env.CORE_URL;
});

test('preserva a projeção válida e representa uma ausência real com monitor nulo', async () => {
  mockFetch.mockResolvedValue(Response.json([monitor]));
  await expect(attachMonitors([record, { monitorId: 'm2' }])).resolves.toEqual([
    { ...record, monitor },
    { monitorId: 'm2', monitor: null },
  ]);
});

test.each([
  ['objeto em vez de lista', {}],
  ['sem identificador', [{ ...monitor, id: undefined }]],
  ['campo obrigatório ausente', [{ ...monitor, userId: undefined }]],
  ['tipo incorreto', [{ ...monitor, url: null }]],
  ['estado inválido', [{ ...monitor, status: 'UNKNOWN' }]],
  ['identificador não solicitado', [{ ...monitor, id: 'm2' }]],
  ['identificador repetido', [monitor, monitor]],
])('rejeita projeção com %s como indisponibilidade, sem simular ausência', async (_label, body) => {
  mockFetch.mockResolvedValue(Response.json(body));
  await expect(attachMonitors([record])).rejects.toMatchObject({
    status: 503,
    message: 'Núcleo indisponível.',
  });
});

test.each([
  () => new Response('{', { headers: { 'content-type': 'application/json' } }),
  () => new Response(JSON.stringify([monitor]), { status: 200 }),
])('rejeita JSON malformado ou tipo de conteúdo incompatível', async (response) => {
  mockFetch.mockResolvedValue(response());
  await expect(attachMonitors([record])).rejects.toMatchObject({ status: 503 });
});
