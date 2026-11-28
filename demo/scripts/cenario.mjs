import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [monitorId, action = 'ciclo'] = process.argv.slice(2);
const modes = { falha: [false], recuperacao: [true], ciclo: [false, true] };
if (
  !monitorId ||
  !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(monitorId) ||
  !Object.hasOwn(modes, action)
) {
  throw new Error(
    'Use npm --prefix demo run cenario -- <id-do-monitor> [falha|recuperacao|ciclo].'
  );
}
if (!process.env.COMPOSE_PROJECT_NAME) {
  throw new Error('Defina COMPOSE_PROJECT_NAME para a composição descartável da vitrine.');
}

const compose = fileURLToPath(new URL('../../docker-compose.yml', import.meta.url));
const program = `
import prisma from './services/core/src/config/database.js';
import { recordCheck } from './services/core/src/modules/monitoring/index.js';

const [id, outcomes] = process.argv.slice(1);
try {
  await prisma.monitor.findUniqueOrThrow({ where: { id } });
  for (const success of JSON.parse(outcomes)) {
    await recordCheck(id, {
      success,
      statusCode: success ? 200 : 503,
      responseTimeMs: success ? 16 : 32,
      errorLog: success ? null : 'HTTP Error 503',
    });
    console.log(success ? 'Checagem 200 registrada.' : 'Checagem 503 registrada.');
  }
} finally {
  await prisma.$disconnect();
}
`;

execFileSync(
  'docker',
  [
    'compose',
    '-f',
    compose,
    'exec',
    '-T',
    'core',
    'node',
    '--input-type=module',
    '-e',
    program,
    monitorId,
    JSON.stringify(modes[action]),
  ],
  { stdio: 'inherit' }
);
