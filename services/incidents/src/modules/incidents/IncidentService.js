import { openIfAbsent } from './persistence.js';

class IncidentService {
  async handleStatus(tx, { monitorId, success, errorLog, checkedAt }) {
    const timestamp = new Date(checkedAt);
    if (!success) {
      const incident = await openIfAbsent(tx, monitorId, errorLog, timestamp);
      if (incident) {
        return { stateChanged: true, incident };
      }

      const openIncident = await tx.incident.findFirst({
        where: { monitorId, status: 'OPEN' },
      });
      return { stateChanged: false, incident: openIncident };
    }

    const [incident] = await tx.incident.updateManyAndReturn({
      where: { monitorId, status: 'OPEN' },
      data: { status: 'RESOLVED', resolvedAt: timestamp },
    });
    if (!incident) return { stateChanged: false, incident: null };

    return { stateChanged: true, incident };
  }
}

export default new IncidentService();
