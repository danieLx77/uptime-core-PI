import { Router } from 'express';
import AdminCheckExecutionController from './AdminCheckExecutionController.js';
import prisma from './persistence.js';

export { default as monitorRoutes } from './monitorRoutes.js';
export { default as scheduler } from './SchedulerService.js';
export { default as provisioningRoutes } from './provisioning.js';
export {
  default as availabilityRoutes,
  projectAvailability,
  replayAvailability,
} from './availability.js';

export const adminRoutes = Router();
adminRoutes.get('/check-executions', AdminCheckExecutionController.index);
adminRoutes.get('/check-executions/:id', AdminCheckExecutionController.show);
adminRoutes.delete('/check-executions/:id', AdminCheckExecutionController.delete);

export function countMonitors() {
  return prisma.monitor.count();
}

export {
  advanceProvisioning,
  expireProvisionings,
  publishNextCheck,
  recordCheck,
} from './persistence.js';

export function findMonitorSummaries(ids) {
  return prisma.monitor.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, url: true, status: true, userId: true },
  });
}
