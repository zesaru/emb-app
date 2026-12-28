import { NextResponse } from "next/server";
import { restoreBackup } from "@/actions/restore-backup";

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { backupId } = body;

    if (!backupId || typeof backupId !== 'string') {
      return NextResponse.json(
        {
          success: false,
          error: "backupId es requerido y debe ser una cadena"
        },
        { status: 400 }
      );
    }

    const result = await restoreBackup(backupId);

    if (result.code === "FORBIDDEN") {
      return NextResponse.json({ success: false, error: "Acceso denegado" }, { status: 403 });
    }
    if (result.code === "RESTORE_DISABLED") {
      return NextResponse.json(result, { status: 409 });
    }
    if (result.success) {
      return NextResponse.json(result, { status: 200 });
    } else {
      return NextResponse.json(result, { status: 500 });
    }
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        restoredAt: new Date(),
        tablesAffected: [],
        error: error instanceof Error ? error.message : "Error desconocido"
      },
      { status: 500 }
    );
  }
}
