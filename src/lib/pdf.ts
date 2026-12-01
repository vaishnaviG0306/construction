import { jsPDF } from 'jspdf';

export function downloadAgreementPdf(agr: Record<string, unknown>): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  let y = 48;
  const left = 44;
  const maxWidth = 507;

  doc.setFillColor(16, 36, 58);
  doc.rect(0, 0, 595, 72, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.text('FLEETBRIDGE DIGITAL RENTAL AGREEMENT', left, 38);
  doc.setFontSize(10);
  doc.text(`Agreement No: ${String(agr.agreement_number)}  |  Version ${String(agr.version)}  |  Booking ${String(agr.booking_code)}`, left, 56);

  y = 96;
  doc.setTextColor(23, 32, 51);
  doc.setFontSize(11);

  const addLine = (label: string, val: string) => {
    doc.setFont('helvetica', 'bold');
    doc.text(`${label}:`, left, y);
    doc.setFont('helvetica', 'normal');
    const split = doc.splitTextToSize(val, maxWidth - 135);
    doc.text(split, left + 135, y);
    y += Math.max(18, split.length * 14 + 4);
  };

  addLine('Dumper Owner', `${String(agr.owner_business || agr.owner_name)} (${String(agr.owner_address || '')})`);
  addLine('Contractor', `${String(agr.contractor_business || agr.contractor_name)} (${String(agr.contractor_address || '')})`);
  addLine('Rental Period', `${String(agr.start_date)} to ${String(agr.end_date)} (${String(agr.pricing_model).toUpperCase()})`);
  addLine('Estimated Value', `INR ${(Number(agr.total_estimated_paise || 0) / 100).toLocaleString('en-IN')}`);
  addLine('Grace Period', `${String(agr.grace_period_days)} days after payment due date`);

  const vehicles = Array.isArray(agr.vehicles) ? agr.vehicles : [];
  if (vehicles.length > 0) {
    const vText = vehicles
      .map((v: Record<string, unknown>) => `${String(v.registration_number)} (${String(v.brand)} ${String(v.model)}, ${String(v.capacity_tonnes)}T)`)
      .join('; ');
    addLine('Assigned Fleet', vText);
  }

  y += 10;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('Operational & Payment Terms', left, y);
  y += 18;
  doc.setFontSize(10);

  const terms: Array<[string, unknown]> = [
    ['Driver Responsibility', agr.driver_responsibility],
    ['Fuel Responsibility', agr.fuel_responsibility],
    ['Routine Maintenance', agr.maintenance_responsibility],
    ['Major Repairs', agr.major_repair_responsibility],
    ['Damage & Inspection', agr.damage_terms],
    ['Cancellation Policy', agr.cancellation_terms],
    ['Dispute Resolution', agr.dispute_terms],
  ];
  for (const [label, body] of terms) {
    if (y > 740) {
      doc.addPage();
      y = 48;
    }
    addLine(label, String(body || ''));
  }

  y += 12;
  doc.setFont('helvetica', 'bold');
  doc.text('Digital Acceptance Record', left, y);
  y += 16;
  doc.setFont('helvetica', 'normal');
  doc.text(`Owner Accepted: ${agr.owner_accepted_at ? String(agr.owner_accepted_at) : 'Pending'}`, left, y);
  y += 15;
  doc.text(`Contractor Accepted: ${agr.contractor_accepted_at ? String(agr.contractor_accepted_at) : 'Pending'}`, left, y);
  y += 24;

  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  const disclaimer =
    'Notice: Generated from configurable FleetBridge commercial templates. Parties should ensure jurisdiction-specific legal review before commercial enforcement.';
  doc.text(doc.splitTextToSize(disclaimer, maxWidth), left, y);

  doc.save(`${String(agr.agreement_number)}_v${String(agr.version)}.pdf`);
}

export function downloadInvoicePdf(inv: Record<string, unknown>): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const left = 44;

  doc.setFillColor(16, 36, 58);
  doc.rect(0, 0, 595, 72, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.text('FLEETBRIDGE TAX / RENTAL INVOICE', left, 38);
  doc.setFontSize(10);
  doc.text(`Invoice: ${String(inv.invoice_number)}  |  Booking: ${String(inv.booking_code)}  |  Status: ${String(inv.status).toUpperCase()}`, left, 56);

  let y = 100;
  doc.setTextColor(23, 32, 51);
  doc.setFontSize(11);
  doc.text(`From (Owner): ${String(inv.owner_business || inv.owner_name)}`, left, y);
  y += 18;
  doc.text(`Billed To (Contractor): ${String(inv.contractor_business || inv.contractor_name)}`, left, y);
  y += 18;
  doc.text(`Due Date: ${String(inv.due_date)}   |   Grace Period Ends: ${String(inv.grace_end_date)}`, left, y);
  y += 28;

  doc.setFont('helvetica', 'bold');
  doc.text('Line Item Description', left, y);
  doc.text('Amount (INR)', 460, y);
  y += 8;
  doc.line(left, y, 550, y);
  y += 18;
  doc.setFont('helvetica', 'normal');

  const items = Array.isArray(inv.items) ? inv.items : [];
  for (const item of items) {
    const it = item as Record<string, unknown>;
    doc.text(String(it.description || 'Rental Service'), left, y);
    doc.text(`INR ${(Number(it.total_paise || 0) / 100).toLocaleString('en-IN')}`, 460, y);
    y += 18;
  }

  y += 12;
  doc.line(left, y, 550, y);
  y += 20;
  const totalInr = (Number(inv.totalDuePaise ?? inv.amount_paise ?? 0) / 100).toLocaleString('en-IN');
  const paidInr = (Number(inv.paid_paise || 0) / 100).toLocaleString('en-IN');
  const outInr = (Number(inv.outstandingPaise ?? 0) / 100).toLocaleString('en-IN');

  doc.setFont('helvetica', 'bold');
  doc.text(`Total Invoice Amount: INR ${totalInr}`, left, y);
  y += 18;
  doc.text(`Verified Paid Amount: INR ${paidInr}`, left, y);
  y += 18;
  doc.text(`Outstanding Balance: INR ${outInr}`, left, y);

  doc.save(`${String(inv.invoice_number)}.pdf`);
}
