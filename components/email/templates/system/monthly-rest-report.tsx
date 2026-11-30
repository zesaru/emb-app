import * as React from "react";
import { formatVacationDate } from "@/lib/vacations/dates";
import type { MonthlyRestReportRow } from "@/lib/reporting/monthly-rest-report";
import EmailLayout from "../../base/email-layout";
import { EmailCard } from "../../base/email-card";
import { EmailHeading, EmailParagraph } from "../../base/email-text";
import { colors } from "../../utils/email-constants";

const cell: React.CSSProperties = {
  padding: "8px 5px",
  borderBottom: `1px solid ${colors.border}`,
  color: colors.textDark,
  fontSize: "13px",
  lineHeight: "19px",
  textAlign: "left",
  verticalAlign: "top",
};
const numberCell: React.CSSProperties = { ...cell, textAlign: "right" };
const detail: React.CSSProperties = { display: "block", color: colors.textMuted, fontSize: "12px" };

type MonthlyRestReportProps = {
  rows: MonthlyRestReportRow[];
  date: string;
};

export function MonthlyRestReport({ rows, date }: MonthlyRestReportProps) {
  const withoutVacation = rows.filter((row) => !row.vacationInProgress && !row.latestVacation);
  const nameList = new Intl.ListFormat("es", { type: "conjunction" }).format(withoutVacation.map((row) => row.name));

  return (
    <EmailLayout previewText={`Saldos de vacaciones y descansos compensatorios al ${formatVacationDate(date)}`}>
      <EmailHeading level={1}>Informe mensual de vacaciones y descansos compensatorios</EmailHeading>
      <EmailParagraph>Estimados funcionarios diplomáticos:</EmailParagraph>
      <EmailParagraph>
        Compartimos el reporte mensual del personal colaborador, con saldos al <strong>{formatVacationDate(date)}</strong>.
      </EmailParagraph>
      <EmailCard padding="12px 14px">
        <table width="100%" cellPadding={0} cellSpacing={0} style={{ borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th scope="col" style={cell}>Colaborador</th>
              <th scope="col" style={numberCell}>Vacaciones</th>
              <th scope="col" style={numberCell}>Compensatorios</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th scope="row" style={{ ...cell, fontWeight: 400 }}>
                  <strong>{row.name}</strong>
                  <span style={detail}>
                    {row.vacationInProgress ? "Vacaciones en curso" : row.latestVacation
                      ? `Último descanso por vacaciones: ${formatVacationDate(row.latestVacation)}`
                      : "Sin vacaciones disfrutadas registradas"}
                  </span>
                </th>
                <td style={numberCell}>
                  {row.vacationDays} d
                  {row.firstExpiration && (
                    <span style={detail}>
                      {row.firstExpiration.days} d vencen el {formatVacationDate(row.firstExpiration.date)}
                    </span>
                  )}
                </td>
                <td style={numberCell}>{row.compensatoryHours} h</td>
              </tr>
            ))}
          </tbody>
        </table>
      </EmailCard>
      <EmailHeading level={3}>Planificación del descanso</EmailHeading>
      <EmailParagraph>
        Se recomienda utilizar esta información para preparar un calendario de descanso escalonado.
        Para establecer prioridades, conviene considerar los saldos, sus vencimientos y el tiempo
        transcurrido desde las últimas vacaciones. Cada período puede coordinarse con el colaborador
        y su área para asegurar la cobertura de funciones.
      </EmailParagraph>
      {withoutVacation.length > 0 && (
        <EmailParagraph>
          El sistema indica que {nameList} {withoutVacation.length === 1 ? "está" : "están"} aún
          sin vacaciones disfrutadas registradas. Conviene consultar su disponibilidad para el calendario.
        </EmailParagraph>
      )}
      <EmailHeading level={3}>Reconocimiento</EmailHeading>
      <EmailParagraph>
        Agradecemos al personal que apoyó las actividades de la Embajada durante fines de semana y
        feriados. Se recomienda acompañar este reconocimiento con facilidades para programar el descanso.
      </EmailParagraph>
      <EmailParagraph>
        Para consultas o correcciones sobre el reporte, comuníquese con el área de Administración.
      </EmailParagraph>
    </EmailLayout>
  );
}
