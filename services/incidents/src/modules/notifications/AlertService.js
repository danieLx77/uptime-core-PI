class AlertService {
  /**
   * Registra o e-mail simulado junto com a transição do incidente.
   */
  async sendMockEmail(tx, monitorId, incidentId, status, reason, monitor) {
    const enrollment = await tx.alertEnrollment.findUnique({ where: { monitorId } });
    if (enrollment && (enrollment.state !== 'ACTIVE' || enrollment.channel !== 'EMAIL')) return;
    let subject = '';
    let message = '';

    if (status === 'FALHA') {
      subject = `[ALERTA CRÍTICO] O monitor "${monitor.name}" caiu`;
      message = `Olá, ${monitor.ownerName}. Detectamos que o serviço associado à URL (${monitor.url}) parou de responder. Motivo: ${reason}`;
    } else {
      subject = `[RECUPERAÇÃO] O monitor "${monitor.name}" voltou a operar`;
      message = `Olá, ${monitor.ownerName}. Boas notícias! O serviço associado à URL (${monitor.url}) voltou a responder com sucesso (200 OK).`;
    }

    return tx.alert.create({
      data: {
        monitorId,
        incidentId,
        type: 'EMAIL',
        message: `${subject} - ${message}`,
      },
    });
  }
}

export default new AlertService();
