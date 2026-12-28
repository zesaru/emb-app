export interface BackupMetadata {
  id: string;
  filename: string;
  createdAt: Date;
  size: number;
  type: 'full';
  status: 'pending' | 'completed' | 'failed';
  storageLocation: ('local' | 'cloud')[];
  checksum: string;
  tablesCount: number;
}

export interface BackupResult {
  success: boolean;
  metadata?: BackupMetadata;
  error?: string;
  duration: number;
}

export const RESTORE_DISABLED_MESSAGE =
  "Restauración desactivada. Estas copias no incluyen los permisos ni los consumos de vacaciones. Restaurarlas podría borrar esos datos.";

export interface RestoreResult {
  code?: 'RESTORE_DISABLED' | 'FORBIDDEN';
  success: boolean;
  restoredAt: Date;
  tablesAffected: string[];
  error?: string;
}

export interface BackupConfig {
  retentionDays: number;
  localPath: string;
  storageBucket: string;
  notifyOnSuccess: boolean;
  notifyOnFailure: boolean;
  notificationEmail: string;
}
