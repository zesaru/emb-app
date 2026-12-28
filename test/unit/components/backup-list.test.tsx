import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { BackupList } from "@/app/(dashboard)/(routes)/backups/components/backup-list";

it("mantiene la descarga y explica por qué no se puede restaurar una copia completada", async () => {
  const user = userEvent.setup();
  render(<BackupList initialBackups={[{
    id: "1", filename: "copia.json", size: 100, status: "completed", type: "full",
    createdAt: new Date(), storageLocation: ["local"], checksum: "test", tablesCount: 4,
  }]} />);
  await user.click(screen.getByRole("button", { name: "Abrir menú" }));
  expect(await screen.findByRole("menuitem", { name: "Descargar" })).toBeVisible();
  expect(screen.queryByRole("menuitem", { name: "Restaurar" })).toBeNull();
  expect(screen.getByText(/restauración desactivada/i)).toBeVisible();
});
