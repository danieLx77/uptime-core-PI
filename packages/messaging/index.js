import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import amqp from 'amqplib';

const exchange = 'uptime.events';
const deadLetters = 'uptime.invalid';
const bindings = {
  'uptime.incidents.checks': ['check.recorded.v1'],
  'uptime.core.availability': ['check.recorded.v1'],
  'uptime.incidents.provisioning': ['alert.configure.v1', 'alert.cancel.v1'],
  'uptime.core.provisioning': ['alert.configured.v1', 'alert.rejected.v1', 'alert.cancelled.v1'],
};

export function provisioningId(payload) {
  const id = payload?.provisioningId;
  if (typeof id !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) {
    throw new InvalidEvent('Identificador de provisionamento inválido.');
  }
  return id;
}

export class InvalidEvent extends Error {}

async function declareTopology(channel) {
  await channel.assertExchange(exchange, 'topic', { durable: true });
  await channel.assertQueue(deadLetters, { durable: true });
  for (const [queue, routes] of Object.entries(bindings)) {
    await channel.assertQueue(queue, {
      durable: true,
      arguments: {
        'x-single-active-consumer': true,
        'x-dead-letter-exchange': '',
        'x-dead-letter-routing-key': deadLetters,
      },
    });
    for (const route of routes) await channel.bindQueue(queue, exchange, route);
  }
}

export async function publish(channel, { id, type, payload }) {
  let returned = false;
  const onReturn = () => {
    returned = true;
  };
  channel.once('return', onReturn);
  try {
    await new Promise((resolve, reject) => {
      channel.publish(
        exchange,
        type,
        Buffer.from(JSON.stringify(payload)),
        { messageId: id, persistent: true, mandatory: true, contentType: 'application/json' },
        (error) => (error ? reject(error) : resolve())
      );
    });
    if (returned) throw new Error(`Evento sem fila para ${type}.`);
  } finally {
    channel.removeListener('return', onReturn);
  }
}

export async function consume(channel, queue, handlers, signal) {
  await channel.prefetch(1);
  const cancelled = Promise.withResolvers();
  await channel.consume(queue, async (delivery) => {
    if (!delivery) return cancelled.reject(new Error(`Consumo cancelado em ${queue}.`));
    try {
      const route = delivery.fields.routingKey;
      let payload;
      try {
        payload = JSON.parse(delivery.content.toString());
      } catch {
        throw new InvalidEvent('JSON inválido.');
      }
      const id = delivery.properties.messageId;
      if (!id || !Object.hasOwn(handlers, route)) throw new InvalidEvent('Envelope inválido.');
      await handlers[route](id, payload);
      if (!signal.aborted) channel.ack(delivery);
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof InvalidEvent) {
        channel.reject(delivery, false);
      } else {
        console.error(`Falha ao consumir ${queue}:`, error.code ?? error.name);
        await wait(1000, undefined, { signal }).catch(() => {});
        if (!signal.aborted) channel.nack(delivery, false, true);
      }
    }
  });
  await Promise.race([once(channel, 'close', { signal }), cancelled.promise]);
}

export function runMessaging(url, worker) {
  if (!url) throw new Error('Configure AMQP_URL para iniciar o serviço.');
  const controller = new AbortController();
  const { signal } = controller;
  void (async () => {
    while (!signal.aborted) {
      let connection;
      const session = new AbortController();
      try {
        connection = await amqp.connect(url, { timeout: 5000 });
        connection.on('error', () => {});
        const channel = await connection.createConfirmChannel();
        channel.on('error', () => {});
        const cycle = AbortSignal.any([signal, session.signal]);
        channel.once('close', () => session.abort());
        const closed = once(channel, 'close', { signal: cycle });
        await Promise.race([
          closed,
          (async () => {
            await declareTopology(channel);
            await worker(channel, cycle);
          })(),
        ]);
      } catch (error) {
        if (!signal.aborted) console.error('Falha na mensageria:', error.code ?? error.name);
      } finally {
        session.abort();
        await connection?.close().catch(() => {});
      }
      await wait(1000, undefined, { signal }).catch(() => {});
    }
  })();
  return () => controller.abort();
}

export async function relayOutbox(channel, signal, publishNext) {
  while (!signal.aborted) {
    const published = await publishNext((event) => publish(channel, event));
    if (!published) await wait(250, undefined, { signal });
  }
}

export async function dispatchNext(prisma, send) {
  return prisma.$transaction(
    async (tx) => {
      const [{ acquired }] = await tx.$queryRaw`
      SELECT pg_try_advisory_xact_lock(405601) AS acquired
    `;
      if (!acquired) return false;
      const event = await tx.outboxEvent.findFirst({
        where: { publishedAt: null },
        orderBy: { sequence: 'asc' },
      });
      if (!event) return false;
      const controller = new AbortController();
      const deadline = setTimeout(
        () => controller.abort(new Error('Confirmação AMQP expirada.')),
        5000
      );
      const confirmation = new Promise((_, reject) => {
        controller.signal.addEventListener('abort', () => reject(controller.signal.reason), {
          once: true,
        });
      });
      try {
        await Promise.race([send(event), confirmation]);
      } finally {
        clearTimeout(deadline);
      }
      await tx.outboxEvent.update({ where: { id: event.id }, data: { publishedAt: new Date() } });
      return true;
    },
    { timeout: 10000 }
  );
}
